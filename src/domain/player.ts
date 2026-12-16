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

/** One logical playback intent and its physical-stop fence. */
type Lease = {
  readonly actionId: string;
  readonly id: string;
  readonly controller: AbortController;
  draining?: Promise<void>;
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
  private disposed = false;
  private releasing: Promise<void> | undefined;
  readonly driver: AudioDriver;
  constructor(driver: AudioDriver) { this.driver = driver; }
  snapshot = (): PlayerProjection => this.current;
  publicView = (): PlayerProjection => this.current;
  private observation(view: PlayerProjection): PlayerProjection { return Object.freeze({ ...view }); }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(update: Partial<PlayerProjection>, actionId = this.current.actionId): PlayerProjection {
    if (this.disposed) return this.current;
    this.current = owned({ ...this.current, ...update, revision: this.current.revision + 1, actionId }) as PlayerProjection;
    for (const listener of [...this.listeners]) listener();
    return this.current;
  }
  private receipt(actionId: string, result: PlayerReceipt['result'], reason?: string): PlayerReceipt {
    const projection = owned({ ...this.current, actionId });
    return owned({ actionId, kind: 'player' as const, version: projection.revision, result,
      ...(reason ? { reason } : {}), projection: this.observation(projection) });
  }
  async dispatch(intent: PlayerIntent, _before?: { readonly revision: number; readonly epoch: number }): Promise<PlayerReceipt> {
    const actionId = `player-${++this.sequence}`;
    if (this.disposed) return this.receipt(actionId, 'rejected', '播放已释放，请重新开始试听');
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
        if (this.disposed || !owner || owner !== this.lease) return this.cancelled(actionId);
      }
      this.publish({ position: seconds }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    // Enter the transition synchronously. Provider previews can re-enter the
    // controller from this publication before the caller receives its receipt.
    return intent.type === 'toggle' ? await this.toggle(actionId) : await this.start(actionId, intent.trackId, true);
  }
  /** A stop owns the slot while host confirmation is outstanding. No second stop command. */
  private stop(owner: Lease, outcome: 'idle' | 'error'): Promise<void> {
    return Promise.resolve().then(() => this.driver.pause()).then(
      () => { if (this.lease === owner && !this.disposed) { this.lease = null;
        this.publish(outcome === 'idle' ? { phase: 'idle', message: '已暂停，可以继续播放。' } : { phase: 'error', message: '音频停稳失败，请重新播放。' });
      } },
      () => { if (this.lease === owner && !this.disposed) {
        // The no-longer-owned lease cannot authorize a retry or a new play,
        // but its identity remains available for the user's recovery intent.
        this.lease = null;
        this.publish({ phase: 'error', trackId: null, requestedId: null, failedId: owner.id, message: '音频停稳失败，请重新播放。' });
      } },
    );
  }
  private async toggle(actionId: string): Promise<PlayerReceipt> {
    if (this.current.phase === 'playing' && this.lease) {
      const owner = this.lease;
      this.publish({ phase: 'stopping', message: '正在暂停…' }, actionId);
      const intentView = this.current;
      owner.draining = this.stop(owner, 'idle');
      await owner.draining;
      if (this.lease === null && (this.current.phase as string) === 'idle') {
        const accepted = this.ownedReceipt(intentView, this.current, actionId, 'accepted');
        this.current = accepted.projection;
        for (const listener of [...this.listeners]) listener();
        return accepted;
      }
      return this.receipt(actionId, 'rejected', '音频停稳失败');
    }
    if (this.current.phase === 'idle' && this.current.trackId) return this.start(actionId, this.current.trackId, false);
    return this.receipt(actionId, 'no-change', '当前没有可继续播放的音乐');
  }
  /** Revocation is synchronous. Every in-flight start is also bounded by its host close. */
  private async start(actionId: string, id: string, explicit: boolean, continuing = false): Promise<PlayerReceipt> {
    const old = this.lease;
    if (old) (old.controller.signal as unknown as { locked?: boolean }).locked = true;
    const previous = this.current.phase !== 'stopping' ? this.current.trackId : null;
    const track: CatalogItem | undefined = byId(id);
    const controller = new AbortController();
    const owner: Lease = { actionId, id, controller };
    this.lease = owner;
    if (this.disposed || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
    // A successor may join an already-running stop, but never issue a second one.
    if (old && !old.draining) old.draining = this.stop(old, 'idle');
    if (old) old.controller.abort();
    if (old?.draining) {
      await old.draining;
      // An unresolved physical stop may be followed by a new start only if
      // the host has actually settled that stop. Reject the recovery intent
      // otherwise; never let it authorize an untracked `driver.play()`.
      const stopFailed = this.lease === owner && this.current.phase === 'error'
        && this.current.failedId !== null && this.current.failedId === old.id && id === old.id;
      if (stopFailed) return this.cancelled(actionId);
    }
    if (this.disposed || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
    if (!track || track.kind !== 'song') {
      this.lease = null;
      const previousView = this.current;
      this.publish({ phase: 'error', requestedId: id, trackId: old ? this.current.trackId : null, failedId: id, message: '资源不可用，请重新选择。' });
      if (track && track.kind !== 'song') this.driver.cancel();
      return this.ownedReceipt(previousView, this.current, actionId, 'rejected', track ? '这是歌单，请选择其中一首歌曲' : '未知的音乐资源');
    }
    const requesting = owned({ ...this.current, phase: 'checking' as const, requestedId: id, failedId: null, message: 'checking', revision: this.current.revision + 1, actionId, ...(explicit && id !== previous ? { position: 0 } : {}) }); this.current = requesting; for (const listener of [...this.listeners]) listener();
    try {
      if (await this.driver.state() === 'error') throw new Error('音频后端不可用');
      if (this.disposed || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      // A play is issued only after the previous ownership has confirmed a stop.
      if (previous && previous !== id) await this.driver.pause();
      if (this.disposed || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      await this.driver.play(this.current.position, controller.signal);
      if (this.disposed || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      const previousView = this.current;
      const next = owned({ ...previousView, phase: 'playing' as const, trackId: id, requestedId: null,
        message: '正在播放', failedId: null, revision: this.current.revision + 1 }) as PlayerProjection;
      const accepting = this.ownedReceipt(requesting, next, actionId, 'accepted');
      this.current = owned({ ...accepting.projection });
      for (const listener of [...this.listeners]) listener();
      return accepting;
    } catch (error) {
      if (this.disposed || controller.signal.aborted || this.lease !== owner) return this.cancelled(actionId);
      const previousView = this.current;
      const next = owned({ ...previousView, phase: 'error' as const, trackId: continuing ? id : null,
        requestedId: null, failedId: id, message: `${message(error)}。可以重试或返回选择。`, revision: previousView.revision + 1 }) as PlayerProjection;
      this.current = next;
      this.driver.cancel();
      this.lease = null;
      for (const listener of [...this.listeners]) listener();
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
    if (!Number.isFinite(seconds) || seconds < 0 || this.current.phase !== 'playing' || !this.lease) return;
    if (seconds >= 35) {
      const owner = this.lease;
      if (owner.draining) return;
      this.publish({ phase: 'stopping', message: '试听已结束，请选择下一首。' });
      owner.draining = this.stop(owner, 'idle');
      // The expiry is an autonomous timeout, not a second command. Stop ties
      // directly to this lease; close of a fresh physical stop must be observed.
    } else if (Math.floor(seconds) !== this.current.position) {
      this.publish({ position: Math.floor(seconds) });
    }
  }
  /** Host teardown freezes public output immediately; the Promise means physical confirmation. */
  dispose(): Promise<void> {
    if (this.releasing) return this.releasing;
    this.disposed = true;
    const owner = this.lease;
    this.lease = null;
    owner?.controller.abort();
    this.current = owned({ ...this.current, phase: 'idle', requestedId: null, message: '正在释放播放器…', revision: this.current.revision + 1, actionId: '' });
    for (const listener of [...this.listeners]) listener();
    this.listeners.clear();
    const driver = this.driver;
    this.releasing = Promise.resolve().then(() => 'release' in driver && driver.release ? driver.release() :
      driver.pause().then(() => { if ('dispose' in driver && typeof driver.dispose === 'function') driver.dispose(); }));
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
