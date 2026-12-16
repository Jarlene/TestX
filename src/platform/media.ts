export interface AudioDriver {
  state(): Promise<'ready' | 'error'>;
  setTime(seconds: number): Promise<void>;
  play(seconds: number): Promise<void>;
  pause(): Promise<void>;
  setVolume(value: number): void;
  setMuted(value: boolean): void;
  cancel(): void;
  abort?(signal: AbortSignal): void;
  dispose(): void;
}

/** Deterministic, muted fallback: real timing, deliberately not a sound source. */
export class SilentDriver implements AudioDriver {
  private stopped = false;
  private wake: (() => void) | undefined;
  private timer = 0;
  private generation = 0;
  private readonly delay = (ms: number) => new Promise<void>(resolve => {
    this.wake = () => { this.wake = undefined; clearTimeout(this.timer); resolve(); };
    this.timer = window.setTimeout(() => this.wake?.(), ms) as unknown as number;
  });
  abort(signal: AbortSignal) { if (!signal.aborted) return; this.stopped = true; this.cancel(); }
  async state() { await this.delay(20); return this.stopped ? 'error' as const : 'ready' as const; }
  private begin(signal: AbortSignal) {
    if (signal.aborted) throw new Error('Audio cancelled');
    this.cancel();
    signal.addEventListener('abort', () => { this.abort(signal); }, { once: true });
  }
  async setTime(seconds: number) {
    await this.delay(25); if (!Number.isFinite(seconds) || seconds < 0 || seconds > 36) throw new Error("Audio unavailable");
  }
  async play(seconds: number, signal = new AbortController().signal) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 36) throw new Error("Audio unavailable");
    this.begin(signal);
    const generation = ++this.generation;
    await this.delay(130);
    if (this.stopped || generation !== this.generation) throw new Error("Audio cancelled");
  }
  async pause() { this.cancel(); await this.delay(18); }
  setVolume(_value: number) {}
  setMuted(_value: boolean) {}
  cancel() { this.generation++; this.wake?.(); }
  dispose() { this.stopped = true; this.cancel(); }
}



/**
 * Local synthetic multi-tone cue (not music recordings or licensed audio). This output is original, not the
 * commercial recordings or artwork referenced by the design. Native audio is
 * started only from a user's play gesture.
 */
export class SynthDriver implements AudioDriver {
  private context: AudioContext | undefined;
  private output: GainNode | undefined;
  private nodes: { osc: OscillatorNode; gain: GainNode }[] = [];
  private muted = false;
  private volume = 0.65;
  private disposed = false;
  private generation = 0;
  private begin(signal: AbortSignal) {
    if (signal.aborted) throw new Error("Audio cancelled"); this.cancel();
    signal.addEventListener("abort", () => this.abort(signal), { once: true });
  }
  async pause() {
    const context = this.context; this.cancel();
    if (context?.state === "running") await Promise.resolve(context.suspend());
  }
  private clean() {
    for (const { osc, gain } of this.nodes.splice(0)) { try { osc.stop(); osc.disconnect(); gain.disconnect(); } catch { /* already stopped */ } }
  }
  async play(seconds: number, signal = new AbortController().signal) {
    this.begin(signal); const generation = ++this.generation; if (this.disposed) throw new Error("Audio unavailable");
    const Factory = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Factory) throw new Error("Audio unavailable");
    let context = this.context;
    if (!context) { context = new Factory(); this.context = context; }
    if (context.state !== 'running') await Promise.resolve(context.resume());
    if (this.disposed || this.generation !== generation) throw new Error("Audio cancelled");
    if (!this.output) { const output = context.createGain(); output.connect(context.destination); this.output = output; }
    this.output.gain.setValueAtTime(this.muted ? 0 : 0.085 * this.volume, context.currentTime);
    const tones = [[261.63, "sine"], [329.63, "triangle"], [392, "sine"], [440, "triangle"]] as const;
    const start = context.currentTime + 0.018;
    for (let i = 0; i < 3; i++) {
      const [frequency, wave] = tones[(i + this.generation) % tones.length]!;
      const osc = context.createOscillator(); const gain = context.createGain();
      osc.type = wave; osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(0.27, start + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
      osc.connect(gain).connect(this.output); osc.start(start); osc.stop(start + seconds + 0.03);
      this.nodes.push({ osc, gain });
    }
  }
  async resumeFor(signal: AbortSignal) {
    if (this.disposed || this.context?.state === 'running') return;
    if (this.context?.state !== 'suspended') throw new Error('Audio unavailable');
    await this.context.resume();
    if (signal.aborted) { await this.context.suspend(); throw new Error('Audio cancelled'); }
  }
  abort(signal: AbortSignal) { if (signal.aborted) this.cancel(); }
  async state(): Promise<"ready" | "error"> { return this.disposed ? "error" : "ready"; }
  async setTime(_seconds: number): Promise<void> {}
  setVolume(value: number): void { this.volume = value; this.output?.gain.setValueAtTime(this.muted ? 0 : 0.085 * value, this.context?.currentTime ?? 0); }
  setMuted(value: boolean): void { this.muted = value; this.output?.gain.setValueAtTime(value ? 0 : 0.085 * this.volume, this.context?.currentTime ?? 0); }
  cancel(): void { this.generation++; this.clean(); }
  dispose(): void { this.disposed = true; this.cancel(); void this.context?.close(); }

  suspendAll(): void { if (this.context?.state === 'running') { void this.pause().catch(() => {}); } }
}
