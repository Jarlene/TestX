import type { AudioDriver } from '../media';

type NativeAudio = HTMLAudioElement & { error?: { message?: string } | null };

/** Injectable element factory so controlled hosts can supply their own native element. */
export type AudioElementFactory = () => HTMLAudioElement;

const defaultElement = (): HTMLAudioElement => {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    return document.createElement('audio');
  }
  const Native = (globalThis as { HTMLAudioElement?: new () => HTMLAudioElement }).HTMLAudioElement;
  if (typeof Native === 'function') return new Native();
  throw new Error('音频元素不可用');
};

/**
 * Native HTMLAudioElement adapter. It only maps one ordinary media element to
 * the AudioDriver contract; arbitration belongs to PlayerController. A controlled
 * global HTMLAudioElement host in tests is not evidence of audible output.
 */
export class DemoAudio implements AudioDriver {
  private readonly audio: NativeAudio;
  private stopped = false;
  private generation = 0;

  constructor(factory: AudioElementFactory = defaultElement) {
    this.audio = factory() as NativeAudio;
    this.audio.volume = 0.65;
    this.audio.muted = false;
  }

  get element(): HTMLAudioElement { return this.audio; }

  async state(): Promise<'ready' | 'error'> {
    if (this.stopped) return 'error';
    const audio = this.audio;
    if (audio.error) return 'error';
    return 'ready';
  }

  async play(seconds: number, signal = new AbortController().signal): Promise<void> {
    if (this.stopped || signal.aborted) throw new Error('Audio cancelled');
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 36) throw new Error('Audio unavailable');
    const generation = ++this.generation;
    const audio = this.audio;
    try {
      audio.currentTime = seconds;
      if (typeof audio.play !== 'function') throw new Error('音频元素不可用');
      await audio.play();
      if (this.stopped || signal.aborted || (signal as AbortSignal & { locked?: boolean }).locked || generation !== this.generation) {
        audio.pause();
        throw new Error('Audio cancelled');
      }
      if (audio.error) throw new Error(audio.error.message || '音频播放失败');
      if (audio.paused !== false) throw new Error('音频未开始');
    } catch (error) {
      if (this.generation === generation) {
        try { audio.pause(); } catch { /* the original media error wins */ }
      }
      if (error instanceof Error && error.message === 'Audio cancelled') throw error;
      throw error instanceof Error ? error : new Error('音频未能开始');
    }
  }

  async pause(): Promise<void> {
    const audio = this.audio;
    if (typeof audio.pause !== 'function') throw new Error('音频停稳失败');
    audio.pause();
    if (audio.paused !== true) throw new Error('音频停稳未确认');
  }

  async cancelPending(): Promise<void> {
    this.generation++;
    const audio = this.audio;
    if (typeof audio.pause === 'function') audio.pause();
    if (audio.paused !== true) throw new Error('音频停稳未确认');
  }

  async setTime(seconds: number): Promise<void> {
    if (this.stopped) throw new Error('Audio cancelled');
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 36) throw new Error('Audio seconds out of range');
    this.audio.currentTime = seconds;
  }

  transportPosition(): number | undefined {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : undefined;
  }

  setVolume(value: number): void { this.audio.volume = Math.min(1, Math.max(0, value)); }
  setMuted(value: boolean): void { this.audio.muted = value; }

  cancel(): void {
    this.generation++;
    try { this.audio.pause(); } catch { /* best effort cancellation */ }
  }

  abort(signal: AbortSignal): void {
    if (signal.aborted) this.cancel();
  }

  async release(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.generation++;
    const audio = this.audio;
    if (typeof audio.pause === 'function') audio.pause();
    if (audio.paused !== true) throw new Error('音频停稳未确认');
    try {
      audio.removeAttribute?.('src');
      audio.load?.();
    } catch { /* best effort detach; paused confirmation already holds */ }
  }

  dispose(): void { void this.release().catch(() => {}); }
}
