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
const actionSequence = (id: string) => Number(id.slice(id.lastIndexOf('-') + 1));
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Exclusive playback. Every new request invalidates older responses, including stop responses. */
export class PlayerController {
  private current = initial();
  private sequence = 0;
  private pendingStart = 0;
  private gates: (() => void)[] = [];

  // Capture the independent pause fence; receipt ids serialize through the shared counter.
  private active = 0;

  private readonly listeners = new Set<() => void>();
  readonly driver: AudioDriver;
  constructor(driver: AudioDriver) { this.driver = driver; }
  snapshot = (): PlayerProjection => this.current;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(update: Partial<PlayerProjection>, actionId = this.current.actionId): void {
    this.current = { ...this.current, ...update, revision: this.current.revision + 1, actionId };
    for (const listener of [...this.listeners]) listener();
  }
  private receipt(actionId: string, result: PlayerReceipt['result'], reason?: string): PlayerReceipt {
    return { actionId, kind: 'player', version: this.current.revision, result, ...(reason ? { reason } : {}), projection: this.current };
  }
  async dispatch(intent: PlayerIntent): Promise<PlayerReceipt> {
    const actionId = `player-${++this.sequence}`;
    if (intent.type === 'start' || intent.type === 'toggle') {
      this.active = this.sequence;
      this.sequence = actionSequence(actionId); this.pendingStart++;

      this.driver.cancel();
    }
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
          if (this.active === this.sequence) return this.receipt(actionId, 'rejected', error instanceof Error ? error.message : '跳转未完成');
        }
      }
      this.publish({ position: seconds }, actionId);
      return this.receipt(actionId, 'accepted');
    }
    if (intent.type === 'toggle') {
      if (this.current.phase === 'playing') {
        this.active = this.sequence = actionSequence(actionId);

        this.publish({ phase: 'stopping', message: '正在暂停…' }, actionId);
        try { await this.driver.pause(); } catch { /* cancellation is judged by the active operation */ }
        if (this.active !== this.sequence) return this.receipt(actionId, 'rejected', '操作已被新的播放请求取代');
        this.publish({ phase: 'idle', message: '已暂停，可以继续播放。' }, actionId);
        return this.receipt(actionId, 'accepted');
      }
      if (this.current.trackId && this.current.phase === 'idle') { if(this.active === this.sequence) this.driver.cancel(); return this.start(this.current.trackId, false); }
      return this.receipt(actionId, 'no-change', '尚未选择音乐');
    }
    if (this.current.phase === 'exhausted') {
      this.publish({ phase: 'checking', requestedId: intent.trackId, failedId: null, message: '正在重新准备音频…' });
      this.driver.dispose();
    }
    return this.start(intent.trackId, true);
  }

  private async start(id: string, explicit: boolean): Promise<PlayerReceipt> {
    const actionId = `player-${this.sequence}`;
    const track: CatalogItem | undefined = byId(id);
    if (!track) {
      this.publish({ phase: 'error', requestedId: id, failedId: id, message: '资源不可用，请重新选择。' });
      return this.receipt(actionId, 'rejected', '未知的音乐资源');
    }
    if (track.kind !== 'song') return this.receipt(actionId, 'no-change', '这是歌单，请选择其中一首歌曲');
    const token = ++this.pendingStart;
    this.active = this.sequence;
    this.driver.cancel();
    const previous = this.current.phase === 'playing' ? this.current.trackId : null;
    this.publish({
      phase: 'stopping', requestedId: id,
      ...(explicit && this.current.trackId !== id ? { position: 0 } : {}),
      message: '正在切换至新音频…', failedId: null,
    });
    const active = () => this.active === this.sequence && token === this.pendingStart;
    // Do not hold React in a commit while awaiting a platform transition; publish its current state first.
    await Promise.resolve();
    if (!active()) return { ...this.receipt(actionId, 'rejected', '操作已取消'), projection: { ...this.current } };
    this.publish({ phase: 'checking' });
    try {
      const status = await this.driver.state();
      if (!active()) return this.cancelled(actionId);
      if (status === 'error') throw new Error('音频后端不可用');
      if (this.current.phase === 'error' && this.current.failedId === id) {
        // Retried media keeps its current controller slot; no fabricated success or new owner.
        await this.driver.play(this.current.position);
      } else {
        const outcome = await new Promise<'played' | 'cancelled'>(async (resolve, reject) => {
          let settled = false;
          const finish = (value: 'played' | 'cancelled') => {
            settled = true; this.gates = this.gates.filter(f => f !== rejectOld); resolve(value);
          };
          const rejectOld = () => { if (!settled) { settled = true; resolve('cancelled'); } };
          this.gates.push(rejectOld);
          try {
            if (previous && previous !== id) {
              const paused = this.driver.pause();
              // Late platform rejection is consumed, but does not authorize a new start.
              paused.catch(() => {});
              await paused;
              if (!active() || settled) { finish('cancelled'); return; }
              // A late suspension may resume, never publish playback or construct a new player.
              await this.driver.play(this.current.position);
            } else {
              await this.driver.play(this.current.position);
            }
            finish('played');
          } catch (error) { if (settled) resolve('cancelled'); else { settled = true; this.gates = this.gates.filter(f => f !== rejectOld); reject(error); } }
        });
        if (outcome === 'cancelled') return this.cancelled(actionId, true);
      }
      if (!active() || this.current.requestedId !== id) return this.cancelled(actionId);
      this.publish({ phase: 'playing', trackId: id, requestedId: null, message: '正在播放', failedId: null });
      return { ...this.receipt(actionId, 'accepted'), projection: { ...this.current } };    } catch (error) {
      if (!active()) return { ...this.receipt(actionId, 'rejected', '操作已取消'), projection: { ...this.current } };
      this.publish({
        phase: 'error', trackId: null, requestedId: null, failedId: id,
        message: `${error instanceof Error ? error.message : '音频未能开始'}。可以重试或返回选择。`,
      });
      return { ...this.receipt(actionId, 'rejected', error instanceof Error ? error.message : '音频未能开始'), projection: { ...this.current } };
    }
  }
  private cancelled(actionId: string, stale = false): PlayerReceipt {
    const current = this.current; const projection = stale ? { ...current, phase: 'idle' as const, trackId: null, requestedId: null, failedId: null, message: '旧操作已取消，请确认播放状态。' } : { ...current };
    if (stale && this.active === this.sequence) this.publish(projection, actionId);
    return { actionId, kind: 'player', version: current.revision, result: 'rejected', reason: '操作已取消', projection: stale ? projection : { ...current } };
  }
  /** At 00:36 the last cue is a definite end, not a new loop or an invented next track. */  elapsed(seconds: number): void {
    const token = this.sequence;
    if (!Number.isFinite(seconds) || seconds < 0 || this.current.phase !== 'playing') return;
    if (token !== this.active) return;
    if (seconds >= 36) {
      this.publish({ phase: 'idle', position: 35, message: '这段音频已播放完毕，可以重新试听。' });
    } else {
      this.publish({ position: Math.floor(seconds) });
    }
  }
  dispose(): void {
    this.sequence++; this.active = this.sequence; this.driver.dispose(); this.listeners.clear();
  }
}

export const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
