import { byId, type CatalogItem } from './catalog';
import type { AudioDriver } from '../platform/media';


export interface PlayerProjection {
  readonly revision: number;
  readonly phase: 'idle' | 'checking' | 'playing' | 'stopping' | 'error' | 'exhausted';
  readonly trackId: string | null;
  readonly requestedId: string | null;
  readonly position: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly message: string;
  readonly failedId: string | null;
  readonly requestId: string;
  readonly actionId: string;
}
export type PlayerIntent =
  | { type: 'start'; trackId: string }
  | { type: 'toggle' }
  | { type: 'seek'; seconds: number }
  | { type: 'volume'; value: number }
  | { type: 'mute' };
export interface PlayerReceipt {
  readonly actionId: string;
  readonly kind: 'player';
  readonly version: number;
  readonly result: 'accepted' | 'no-change' | 'rejected';
  readonly reason?: string;
  readonly projection: PlayerProjection;
}
const initial = (): PlayerProjection => Object.freeze({
  revision: 0, phase: 'idle', trackId: null, requestedId: null, position: 0, volume: 0.65,
  muted: false, message: '选择一首音乐，从这一秒开始。', failedId: null, requestId: '', actionId: '',
});
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const message = (error: unknown) => error instanceof Error ? error.message : '音频未能开始';

type StopOutcome =
  | { readonly status: 'confirmed' }
  | { readonly status: 'rejected'; readonly error: unknown }
  | { readonly status: 'stale' };
type StopKind = 'pause' | 'expiry';
/** One logical playback intent and its physical-stop fence. */
type Lease = {
  readonly actionId: string;
  readonly id: string;
  readonly controller: AbortController;
  draining?: Promise<StopOutcome>;
  /** The host stop which precedes returning ownership to idle/error. */
};
/** One controller transition has one immutable observation shared with its receipt. */
const owned = <T extends object>(value: T): T => Object.freeze(value);

/**
 * Controller owns live physical arbitration. Its outputs are observations of
 * completed transitions; only dispatch returns action receipts. Time passing
 * and host disposal never invent a user action or receipt.
 */
export class PlayerController {
  private current = initial();
  private sequence = 0;
  private lease: Lease | null = null;
  private readonly listeners = new Set<() => void>();
  private lifecycle: 'live' | 'releasing' | 'closed' = 'live';
  private releasing: Promise<void> | undefined;
  readonly driver: AudioDriver;
  constructor(driver: AudioDriver) { this.driver = driver; }
  snapshot = (): PlayerProjection => this.current;
  publicView = (): PlayerProjection => this.current;
  private observation(view: PlayerProjection): PlayerProjection { return Object.freeze({ ...view }); }
  private isLive(): boolean { return this.lifecycle === 'live'; }
  private releaseReason(): string {
    return this.lifecycle === 'releasing' ? '播放器正在释放，请稍后' : '播放器已释放，请重新开始试听';
  }

  subscribe = (listener: () => void): (() => void) => {
    if (!this.isLive()) return () => {};
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private notify(): void { for (const listener of [...this.listeners]) listener(); }
  private publish(update: Partial<PlayerProjection>, actionId = this.current.actionId): PlayerProjection {
    if (!this.isLive()) return this.current;
    this.current = owned({ ...this.current, ...update, revision: this.current.revision + 1, actionId }) as PlayerProjection;
    this.notify();
    return this.current;
  }
  private receipt(actionId: string, result: PlayerReceipt['result'], reason?: string, projection?: PlayerProjection): PlayerReceipt {
    const view = owned({ ...(projection ?? this.current), actionId });
    return owned({ actionId, kind: 'player' as const, version: view.revision, result,
      ...(reason ? { reason } : {}), projection: this.observation(view) });
  }
  async dispatch(intent: PlayerIntent, _before?: { readonly revision: number; readonly epoch: number }): Promise<PlayerReceipt> {
    const actionId = `player-${++this.sequence}`;
    if (!this.isLive()) return this.receipt(actionId, 'rejected', this.releaseReason());
    if (intent.type === 'volume') {
      if (!Number.isFinite(intent.value) || intent.value < 0 || intent.value > 1) return this.receipt(actionId, 'rejected', '音量需在 0–100% 之间');
      const value = clamp(intent.value, 0, 1);
      if (value === this.current.volume) return this.receipt(actionId, 'no-change');
      this.driver.setVolume(value); this.publish({ volume: value }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    if (intent.type === 'mute') {
      this.driver.setMuted(!this.current.muted); this.publish({ muted: !this.current.muted }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    if (intent.type === 'seek') {
      if (this.current.phase !== 'playing' && this.current.phase !== 'idle') return this.receipt(actionId, 'rejected', '请先播放音乐');
      if (!Number.isFinite(intent.seconds) || intent.seconds < 0) return this.receipt(actionId, 'rejected', '请选择有效时间');
      const seconds = clamp(Math.round(intent.seconds), 0, 35);
      if (this.current.phase === 'playing') {
        const owner = this.lease;
        try { await this.driver.setTime(seconds); }
        catch (error) { return this.receipt(actionId, 'rejected', message(error)); }
        if (!this.isLive() || !owner || owner !== this.lease) return this.cancelled(actionId);
      }
      this.publish({ position: seconds }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    // Enter the transition synchronously. Provider previews can re-enter the
    // controller from this publication before the caller receives its receipt.
    return intent.type === 'toggle' ? await this.toggle(actionId) : await this.start(actionId, intent.trackId, true);
  }

  /**
   * A stop owns the slot while host confirmation is outstanding. The returned
   * outcome is tied to this physical call, never inferred from a later global
   * snapshot; only the owning live lease can publish its settlement.
   */
  private stop(owner: Lease, kind: StopKind): Promise<StopOutcome> {
    return Promise.resolve().then(() => this.driver.pause()).then(
      () => {
        if (this.isLive() && this.lease === owner) {
          this.lease = null;
          this.publish({
            phase: 'idle', trackId: owner.id, requestedId: null, failedId: null,
            message: kind === 'expiry' ? '试听已结束，请选择下一首。' : '已暂停，可以继续播放。',
          });
        }
        return this.isLive() ? { status: 'confirmed' as const } : { status: 'stale' as const };
      },
      (error: unknown) => {
        if (this.isLive() && this.lease === owner) {
          this.lease = null;
          this.publish({ phase: 'error', trackId: null, requestedId: null, failedId: owner.id, message: '音频停稳失败，请重新播放。' });
        }
        return this.isLive() ? { status: 'rejected' as const, error } : { status: 'stale' as const };
      },
    );
  }
  private async toggle(actionId: string): Promise<PlayerReceipt> {
    const liveLease = this.lease;
    if ((this.current.phase === 'playing' || this.current.phase === 'checking') && liveLease) {
      const owner = liveLease;
      this.publish({ phase: 'stopping', message: '正在暂停…' }, actionId);
      const intentView = this.current;
      owner.controller.abort();
      const draining = owner.draining ?? this.stop(owner, 'pause');
      owner.draining = draining;
      const outcome = await draining;
      if (!this.isLive()) return this.receipt(actionId, 'rejected', this.releaseReason());
      if (outcome.status === 'confirmed' && this.lease === null && (this.current as PlayerProjection).phase === 'idle') {
        const accepted = this.ownedReceipt(intentView, this.current, actionId, 'accepted');
        this.current = accepted.projection;
        this.notify();
        return accepted;
      }
      if (outcome.status === 'rejected' && this.lease === null && (this.current as PlayerProjection).phase === 'error' && this.current.failedId === owner.id) {
        return this.receipt(actionId, 'rejected', '音频停稳失败');
      }
      return this.cancelled(actionId);
    }
    if (this.current.phase === 'idle' && this.current.trackId) return this.start(actionId, this.current.trackId, false);
    return this.receipt(actionId, 'no-change', '当前没有可继续播放的音乐');
  }
  /** Revocation is synchronous. Every in-flight start is also bounded by its host close. */
  private async start(actionId: string, id: string, explicit: boolean, continuing = false): Promise<PlayerReceipt> {
    if (!this.isLive()) return this.receipt(actionId, 'rejected', this.releaseReason());
    const old = this.lease;
    if (old) (old.controller.signal as unknown as { locked?: boolean }).locked = true;
    const previous = this.current.phase !== 'stopping' ? this.current.trackId : null;
    const track: CatalogItem | undefined = byId(id);
    const controller = new AbortController();
    const owner: Lease = { actionId, id, controller };
    this.lease = owner;
    if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
    // A successor may join an already-running stop, but never issue a second one.
    if (old) old.controller.abort();
    if (old && !old.draining) old.draining = this.stop(old, 'pause');
    if (old?.draining) {
      const outcome = await old.draining;
      if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      // A failed physical stop must reject the successor instead of letting it
      // start a new output. The failure identity belongs to the old lease.
      if (outcome.status === 'rejected') {
        this.lease = null;
        const previousView = this.current;
        this.publish({ phase: 'error', trackId: null, requestedId: null, failedId: old.id, message: '音频停稳失败，请重新播放。' });
        return this.ownedReceipt(previousView, this.current, actionId, 'rejected', '音频停稳失败', true);
      }
      if (outcome.status === 'stale') return this.cancelled(actionId);
    }
    if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
    if (!track || track.kind !== 'song') {
      this.lease = null;
      const previousView = this.current;
      this.publish({ phase: 'error', requestedId: id, trackId: old ? this.current.trackId : null, failedId: id, message: '资源不可用，请重新选择。' });
      if (track && track.kind !== 'song') this.driver.cancel();
      return this.ownedReceipt(previousView, this.current, actionId, 'rejected', track ? '这是歌单，请选择其中一首歌曲' : '未知的音乐资源');
    }
    const requesting = owned({ ...this.current, phase: 'checking' as const, requestedId: id, failedId: null, message: 'checking', revision: this.current.revision + 1, actionId, ...(explicit && id !== previous ? { position: 0 } : {}) }); this.current = requesting; this.notify();
    try {
      if (await this.driver.state() === 'error') throw new Error('音频后端不可用');
      if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      // A play is issued only after the previous ownership has confirmed a stop.
      if (previous && previous !== id) await this.driver.pause();
      if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      await this.driver.play(this.current.position, controller.signal);
      if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      const previousView = this.current;
      const next = owned({ ...previousView, phase: 'playing' as const, trackId: id, requestedId: null,
        message: '正在播放', failedId: null, revision: this.current.revision + 1 }) as PlayerProjection;
      const accepting = this.ownedReceipt(requesting, next, actionId, 'accepted');
      this.current = owned({ ...accepting.projection });
      this.notify();
      return accepting;
    } catch (error) {
      if (!this.isLive() || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      const previousView = this.current;
      const next = owned({ ...previousView, phase: 'error' as const, trackId: continuing ? id : null,
        requestedId: null, failedId: id, message: `${message(error)}。可以重试或返回选择。`, revision: previousView.revision + 1 }) as PlayerProjection;
      this.current = next;
      this.driver.cancel();
      this.lease = null;
      this.notify();
      return this.ownedReceipt(requesting, next, actionId, 'rejected', message(error), true);
    }
  }
  private ownedReceipt(previousView: PlayerProjection, next: PlayerProjection, actionId: string, result: 'accepted' | 'rejected', reason?: string, withReason = false, withIntent = false): PlayerReceipt {
    const projection = owned({ revision: next.revision, phase: next.phase, trackId: next.trackId, requestedId: next.requestedId,
      position: previousView.position, volume: next.volume, muted: next.muted,
      message: withReason || !withIntent ? next.message : previousView.message,
      failedId: next.failedId, requestId: next.requestId, actionId });
    return owned({ actionId, kind: 'player' as const, version: projection.revision, result,
      ...(reason ? { reason } : {}), projection: this.observation(projection) });
  }
  private cancelled(actionId: string): PlayerReceipt {
    return this.receipt(actionId, 'rejected', '此次操作已失效，未改变当前状态');
  }
  elapsed(seconds: number): void {
    if (!this.isLive() || !Number.isFinite(seconds) || seconds < 0 || this.current.phase !== 'playing' || !this.lease) return;
    if (seconds >= 35) {
      const owner = this.lease;
      if (owner.draining) return;
      this.publish({ phase: 'stopping', message: '试听已结束，请选择下一首。' });
      // The expiry is an autonomous timeout, not a second command. Stop ties
      // directly to this lease; close of a fresh physical stop must be observed.
      owner.draining = this.stop(owner, 'expiry');
    } else if (Math.floor(seconds) !== this.current.position) {
      this.publish({ position: Math.floor(seconds) });
    }
  }
  /** Host teardown freezes public output immediately; the Promise means physical confirmation. */
  dispose(): Promise<void> {
    if (this.releasing) return this.releasing;
    if (this.lifecycle === 'closed') return Promise.resolve();
    this.lifecycle = 'releasing';
    const owner = this.lease;
    this.lease = null;
    owner?.controller.abort();
    this.current = owned({ ...this.current, phase: 'idle', trackId: null, requestedId: null, failedId: null,
      message: '正在释放播放器…', revision: this.current.revision + 1, actionId: '' });
    this.notify();
    const driver = this.driver;
    const finish = Promise.resolve().then(() => 'release' in driver && driver.release ? driver.release() :
      driver.pause().then(() => { if ('dispose' in driver && typeof driver.dispose === 'function') driver.dispose(); }));
    this.releasing = finish.then(
      () => {
        this.lifecycle = 'closed';
        this.current = owned({ ...this.current, phase: 'idle', message: '播放器已释放，请重新开始试听', revision: this.current.revision + 1, actionId: '' });
        this.notify();
        this.listeners.clear();
      },
      (error: unknown) => {
        this.lifecycle = 'closed';
        this.current = owned({ ...this.current, phase: 'error', message: '播放器释放失败，请重新开始页面。', revision: this.current.revision + 1, actionId: '' });
        this.notify();
        this.listeners.clear();
        throw error;
      },
    );
    return this.releasing;
  }
}
/** Host-owned physical resources, separate from transient UI sessions. */
export class PlayerBoundary {
  private readonly sessions = new Map<string, { player: PlayerController; driver: AudioDriver; collection?: unknown }>();
  get(key: string, offer: () => { player: PlayerController; driver: AudioDriver; collection?: unknown }) {
    const old = this.sessions.get(key);
    if (old && old.player.snapshot().phase !== 'idle') return old;
    if (old) void old.player.dispose();
    const fresh = offer();
    this.sessions.set(key, fresh);
    return fresh;
  }
  async release(key: string) {
    const old = this.sessions.get(key);
    if (!old) return;
    this.sessions.delete(key);
    await old.player.dispose();
  }
}
export const playerBoundary = new PlayerBoundary();
export const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
