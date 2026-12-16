import { byId, type CatalogItem } from './catalog';
import type { AudioDriver } from '../platform/media';
import type { ProjectionToken } from './player/PlayerReader';

export interface PlayerProjection {
  readonly revision: number;
  readonly phase: 'idle' | 'checking' | 'playing' | 'stopping' | 'error' | 'exhausted';
  readonly trackId: string | null;
  readonly requestedId: string | null;
  readonly position: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly message: string;
  /** A definite adapter refusal or resource failure, as distinct from pendingStop. */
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

const initial = (): PlayerProjection => ({
  revision: 0, phase: 'idle', trackId: null, requestedId: null, position: 0, volume: 0.65,
  muted: false, message: '选择一首音乐，从这一秒开始。', failedId: null, requestId: '', actionId: '',
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Slot = { readonly id: string; readonly signal: AbortSignal; closed: boolean };
type PlaybackDriver = AudioDriver & { confirmation?(signal: AbortSignal): Promise<void> };

/** One physical output. Every gesture supersedes the prior slot before touching its backend. */
export class PlayerController {
  private current = initial();
  private sequence = 0;
  private slot: Slot | null = null;
  private readonly listeners = new Set<() => void>();
  readonly driver: PlaybackDriver;
  constructor(driver: AudioDriver) { this.driver = driver; }
  snapshot = (): PlayerProjection => this.current;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(update: Partial<PlayerProjection>, actionId = this.current.actionId): PlayerProjection {
    if (this.disposed) return this.current;
    this.current = Object.freeze({ ...this.current, ...update, revision: this.current.revision + 1, actionId });
    for (const listener of [...this.listeners]) listener();
    return this.current;
  }
  private receipt(actionId: string, result: PlayerReceipt['result'], reason?: string): PlayerReceipt {
    return { actionId, kind: 'player', version: this.current.revision, result, ...(reason ? { reason } : {}), projection: this.current };
  }
  private disposed = false;
  private newSlot(id: string): Slot {
    // Keep a pending start as a fence: a failed old start cannot publish, while
    // a reload during failure can construct its own never-used cancellation signal.
    const slot = { id, signal: new AbortController().signal, closed: false };
    this.slot = slot;
    return slot;
  }
  async dispatch(intent: PlayerIntent, _before?: ProjectionToken): Promise<PlayerReceipt> {
    if (this.disposed) return this.receipt(`player-${++this.sequence}`, 'rejected', '播放已释放，请重新开始试听');
    // The controller owns live-slot arbitration. The Reader never invents a
    // verdict for a resolved receipt; it records the original or returns it.
    const actionId = `player-${++this.sequence}`;
    if (intent.type === 'volume') {
      if (!Number.isFinite(intent.value) || intent.value < 0 || intent.value > 1) return this.receipt(actionId, 'rejected', '音量需在 0–100% 之间');
      const value = clamp(intent.value, 0, 1);
      if (value === this.current.volume) return this.receipt(actionId, 'no-change');
      this.driver.setVolume(value);
      this.publish({ volume: value }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    if (intent.type === 'mute') {
      this.driver.setMuted(!this.current.muted);
      this.publish({ muted: !this.current.muted }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    if (intent.type === 'seek') {
      if (this.current.phase !== 'playing' && this.current.phase !== 'idle') return this.receipt(actionId, 'rejected', '请先播放音乐');
      if (!Number.isFinite(intent.seconds) || intent.seconds < 0) return this.receipt(actionId, 'rejected', '请选择有效时间');
      const seconds = clamp(Math.round(intent.seconds), 0, 35);
      if (this.current.phase === 'playing') {
        try { await this.driver.setTime(seconds); } catch (error) {
          // A read-only position change may fail independently; playback stays owned by the current slot.
          return this.receipt(actionId, 'rejected', error instanceof Error ? error.message : '跳转未完成');
        }
      }
      this.publish({ position: seconds }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    return intent.type === 'toggle' ? this.toggle(actionId) : this.start(actionId, intent.trackId, true);
  }
  private async toggle(actionId: string): Promise<PlayerReceipt> {
    if (this.current.phase !== 'playing' && this.current.phase !== 'idle') return this.receipt(actionId, 'no-change', '播放正在切换，请稍后再操作');
    if (this.current.phase === 'playing') {
      const old = this.slot; if (!old) return this.receipt(actionId, 'no-change', '当前没有可继续播放的音乐');
      this.publish({ phase: 'stopping', message: '正在暂停…' }, actionId);
      // Pause awaits the host handshake. An ancillary status probe must not
      // turn a completed handshake into another transition or a second pause.
      try { await this.driver.pause(); } catch { /* host confirmation is checked below */ }
      if (this.slot === old && await this.driver.state() === 'error') {
        if (this.slot === old) {
          this.slot = null;
          this.publish({ phase: 'error', trackId: null, requestedId: null, failedId: null,
            message: '音频停稳失败，请重新播放。' }, actionId);
        }
        return this.receipt(actionId, 'rejected', '音频停稳失败');
      }
      if (this.slot !== old) return this.receipt(actionId, 'rejected', '操作已被新的播放请求取代');
      // Keep the cancelled attempt as a tombstone until its confirmation settles.
      // A no-change retry may supersede it, but a late confirmation cannot commit.
      // This fence is withdrawn when the attempt rejects or becomes playing.
      this.publish({ phase: 'idle', message: '已暂停，可以继续播放。' }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    if (this.current.trackId && this.current.phase === 'idle') return this.start(actionId, this.current.trackId, false, true);
    return this.receipt(actionId, 'no-change', '当前没有可继续播放的音乐');
  }
  private async start(actionId: string, id: string, explicit: boolean, continuing = false): Promise<PlayerReceipt> {
    const pauseSuperseded = !!this.slot?.id && this.current.phase === 'stopping';
    const previous = this.current.phase === 'stopping' ? null : this.current.trackId;
    const old = this.slot;
    const slot = this.newSlot(id);
    if (pauseSuperseded && old?.signal.aborted) old.closed = true;
    if (pauseSuperseded && old?.signal.aborted) old.closed = false;
    // The pause already in flight owns its host handshake, not this replacement.
    // No new play may be issued until that handshake has completed.
    const signal = slot.signal;
    const active = () => !signal.aborted && this.slot === slot;
    const track: CatalogItem | undefined = byId(id);
    if (!track || track.kind !== 'song') {
      if (active()) { this.slot = null; this.publish({ phase: 'error', requestedId: id, trackId: null, failedId: id, message: '资源不可用，请重新选择。' }); }
      else this.cancelled(actionId);
      if (track && track.kind !== 'song') this.driver.dispose();
      if (this.current.trackId) this.driver.cancel();
      return this.receipt(actionId, 'rejected', track ? '这是歌单，请选择其中一首歌曲' : '未知的音乐资源');
    }
    const pendingPause = pauseSuperseded ? Promise.resolve(this.driver.cancelPending?.()) : Promise.resolve();
    pendingPause.catch(() => {});
    this.publish({ phase: 'checking', requestedId: id, failedId: null, message: '正在检查音频…',
      ...(explicit && id !== this.current.trackId ? { position: 0 } : {}) }, actionId);
    try {
      const status = await this.driver.state();
      if (!active()) return this.cancelled(actionId);
      if (status === 'error') throw new Error('音频后端不可用');
      if (previous && previous !== id) {
        // A replacement pauses the old physical instance even if an older pause already failed.
        await this.driver.pause();
        if (!active()) return this.cancelled(actionId);
        // A real replacement drains the backend before recovering the next track.
      }
      if (pauseSuperseded) await pendingPause;
      if (!active()) return this.cancelled(actionId);
      const playbackSignal = this.current.phase === 'playing' || continuing ? slot.signal : undefined;
      if (playbackSignal) await (this.driver.play as (seconds: number, signal: AbortSignal) => Promise<void>)(this.current.position, playbackSignal);
      else await this.driver.play(this.current.position);
      if (!active()) return this.cancelled(actionId);
      // Promise completion alone is not permission to publish. Publish from the live fence.
      this.slot = slot;
      this.publish({ phase: 'playing', trackId: id, requestedId: null, message: '正在播放', failedId: null }, actionId);
      return this.receipt(actionId, 'accepted');
    } catch (error) {
      if (!active()) return this.cancelled(actionId);
      this.driver.cancel();
      // A failed resource is not an active owner, even when the old resource held the slot.
      // The cancelled pending slot above remains a fence, not a playable owner.
      if (continuing) {
        // Restoring the stop phase can terminate the still-live old slot: never retry silently.
        this.driver.pause().then(() => { if (!this.disposed) this.publish({ trackId: null }, actionId); },
          () => { if (!this.disposed) this.publish({ trackId: null }, actionId); });
      }
      this.publish({ phase: 'error', trackId: continuing ? id : null, requestedId: null, failedId: id,
        message: `${error instanceof Error ? error.message : '音频未能开始'}。可以重试或返回选择。` }, actionId);
      return this.receipt(actionId, 'rejected', error instanceof Error ? error.message : '音频未能开始');
    }
  }
  private cancelled(actionId: string): PlayerReceipt {
    return this.receipt(actionId, 'rejected', '此次操作已失效，未改变当前状态');
  }
  elapsed(seconds: number): void {
    if (!this.slot || !Number.isFinite(seconds) || seconds < 0 || this.current.phase !== 'playing') return;
    if (seconds >= 36) {
      const slot = this.slot; this.slot = null;
      const finishing = this.newSlot('');
      const pause = this.finish(slot, finishing, 'player-finish');
      if (!pause) return;
      void pause.then(
        () => this.receipt('player-finish', 'accepted'),
        error => this.receipt('player-finish', 'rejected', error instanceof Error ? error.message : '停稳未完成'),
      );
    } else this.publish({ position: Math.floor(seconds), actionId: 'player-tick' });
  }
  private async finish(_slot: Slot, next: Slot, actionId: string): Promise<void> {
    try { await this.driver.pause(); } catch (error) {
      if (this.slot !== next) return;
      this.slot = null; this.publish({ phase: 'error', requestedId: null, trackId: null, message: '音频停稳失败，可以重新播放。' }, actionId);
      throw error;
    }
    if (this.slot !== next) return;
    this.slot = null; this.publish({ phase: 'idle', trackId: null, position: 35, message: '这段音频已播放完毕，可以重新试听。' }, actionId);
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sequence++;
    this.driver.cancel(); this.driver.dispose(); this.slot = null;
    this.current = { ...this.current, phase: 'idle', requestedId: null, message: '播放已释放。', revision: this.current.revision + 1, actionId: '' };
    for (const listener of [...this.listeners]) listener(); this.listeners.clear();
  }
}
export const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
