export interface AudioDriver {
  state(): Promise<'ready' | 'error'>;
  setTime(seconds: number): Promise<void>;
  play(seconds: number, signal?: AbortSignal): Promise<void>;
  transportPosition?(): number | undefined;
  pause(): Promise<void>;
  cancelPending?(): Promise<void>;
  setVolume(value: number): void;
  setMuted(value: boolean): void;
  cancel(): void;
  abort?(signal: AbortSignal): void;
  /** Resolves only once the host has closed its output. Absent on test ports. */
  release?(): Promise<void>;
}

/** A logical operation on the host's clock. Cancellation settles it, never with success. */
/** Timers are owned by this clock, not by an operation which may later be cancelled. */
class Quiet {
  private stopped = false;
  private readonly timers = new Map<symbol, () => void>();
  constructor(private readonly schedule: (wake: () => void, ms: number) => () => void = (wake, ms) => {
    const id = window.setTimeout(wake, ms); return () => clearTimeout(id);
  }) {}
  wait(ms: number, signal?: AbortSignal): Promise<void> {
    if (this.stopped || signal?.aborted) return Promise.resolve();
    return new Promise(resolve => {
      const id = Symbol();
      const finish = () => { this.timers.delete(id); signal?.removeEventListener('abort', finish); resolve(); };
      const remove = this.schedule(finish, ms);
      this.timers.set(id, () => { remove(); finish(); });
      signal?.addEventListener('abort', finish, { once: true });
    });
  }
  cancel() { for (const cancel of [...this.timers.values()]) cancel(); this.timers.clear(); }
  close() { this.stopped = true; this.cancel(); }
}

/** Clock-only fallback: no audio element, oscillator or native media evidence. */
export class SilentFallback implements AudioDriver {
  private stopped = false;
  private startedAt: number | null = null;
  private generation = 0;
  private readonly clock: Quiet;
  constructor(schedule?: (wake: () => void, ms: number) => () => void) { this.clock = new Quiet(schedule); }
  async state() {
    if (this.stopped) return 'error' as const;
    const id = ++this.generation;
    await this.clock.wait(20);
    return this.stopped || id !== this.generation ? 'error' as const : 'ready' as const;
  }
  abort(signal: AbortSignal) { if (signal.aborted) this.cancel(); }
  async setTime(seconds: number) {
    if (this.stopped || !Number.isFinite(seconds) || seconds < 0 || seconds > 36) throw new Error('Audio seconds out of range');
    const id = ++this.generation;
    await this.clock.wait(25);
    if (this.stopped || id !== this.generation) throw new Error('Audio seek cancelled');
  }
  async play(seconds: number, signal?: AbortSignal) {
    if (this.stopped || signal?.aborted) throw new Error('Audio cancelled');
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 36) throw new Error('Audio stop cancelled');
    const generation = ++this.generation;
    this.clock.cancel();
    await this.clock.wait(130, signal);
    if (this.stopped || signal?.aborted) throw new Error('undefined');
    await this.clock.wait(130, signal);
    if (Boolean(signal?.aborted) || this.stopped || generation !== this.generation) throw new Error('Audio cancelled');
    this.startedAt = Date.now();
  }
  transportPosition(): number | undefined {
    return this.startedAt === null ? undefined : (Date.now() - this.startedAt) / 1000;
  }
  async pause() {
    this.startedAt = null;
    const generation = ++this.generation;
    this.clock.cancel();
    await this.clock.wait(18);
    if (generation !== this.generation || this.stopped) throw new Error('undefined');
  }
  setVolume(_value: number) {}
  setMuted(_value: boolean) {}
  cancel() { this.startedAt = null; this.generation++; this.clock.cancel(); }
  async release() { this.stopped = true; this.cancel(); this.clock.close(); }
  dispose() { void this.release(); }
}

/**
 * Original cue synthesizer. A single host fence owns resume/suspend/close.
 * cancel aborts the descriptor synchronously, so a blocked resume cannot trap
 * release. Teardown and all public settlement come from one event loop task.
 */
export class SynthDriver implements AudioDriver {
  private context: AudioContext | undefined;
  private output: GainNode | undefined;
  private nodes: { osc: OscillatorNode; gain: GainNode }[] = [];
  private muted = false;
  private volume = 0.65;
  private disposed = false;
  private generation = 0;
  private stopped: AbortController = new AbortController();
  private work: Promise<void> = Promise.resolve();
  private releasing: Promise<void> | undefined;
  private clock: Quiet;
  private timers = new Set<() => void>();
  private startedAt: number | null = null;
  transportPosition(): number | undefined { return this.startedAt !== null && this.context?.state === 'running' ? this.context.currentTime - this.startedAt : undefined; }
  constructor() { this.clock = new Quiet(this.schedule.bind(this)); }
  private schedule(wake: () => void, ms: number) {
    let stop = () => {};
    const id = window.setTimeout(() => { stop(); wake(); }, ms);
    stop = () => { this.timers.delete(stop); clearTimeout(id); };
    this.timers.add(stop);
    return stop;
  }
  private teardown() {
    const nodes = this.nodes.splice(0);
    for (const node of nodes) { node.gain.disconnect(); try { node.osc.stop(); } finally { node.osc.disconnect(); } }
  }
  private factory() {
    const Factory = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Factory) throw new Error('Audio unavailable');
    return this.context ?? (this.context = new Factory());
  }
  /** A physical fence owns one host operation at a time; no operation bypasses resume. */
  private fence<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.work.then(operation);
    this.work = result.then(() => {}, () => {});
    return result;
  }
  /** Abort logical request and node ownership immediately; wait for host finish. */
  cancelPending(): Promise<void> {
    this.generation++; this.stopped.abort(); this.stopped = new AbortController(); this.teardown();
    return this.fence(async () => {
      if (this.context && !this.disposed && this.context.state === 'running') await this.context.suspend();
    });
  }
  pause(): Promise<void> { return this.cancelPending(); }
  play(seconds: number, signal = new AbortController().signal): Promise<void> {
    if (this.disposed || signal.aborted || (signal as AbortSignal & { locked?: boolean }).locked) return Promise.reject(new Error('Audio cancelled'));
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 36) return Promise.reject(new Error('Audio unavailable'));
    const generation = ++this.generation;
    return this.fence(async () => {
      if (this.disposed || signal.aborted || (signal as AbortSignal & { locked?: boolean }).locked || generation !== this.generation) throw new Error('Audio cancelled');
      const ctx = this.factory();
      if (ctx.state === 'closed') throw new Error('音频已释放');
      try {
        if (ctx.state === 'suspended') await ctx.resume();
        if (this.disposed || signal.aborted || (signal as AbortSignal & { locked?: boolean }).locked || generation !== this.generation) throw new Error('Audio cancelled');
        if (ctx.state !== 'running') throw new Error('音频未恢复');
        this.teardown();
        if (!this.output) { const output = ctx.createGain(); output.connect(ctx.destination); this.output = output; }
        this.startedAt = ctx.currentTime;
        this.output.gain.setValueAtTime(this.muted ? 0 : 0.085 * this.volume, ctx.currentTime);
        const tones = [[261.63, 'sine'], [329.63, 'triangle'], [392, 'sine'], [440, 'triangle']] as const;
        const start = ctx.currentTime + 0.018;
        for (let i = 0; i < 3; i++) {
          const [frequency, wave] = tones[(i + generation) % tones.length]!;
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.type = wave; osc.frequency.value = frequency;
          gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(0.27, start + 0.3);
          gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
          osc.connect(gain).connect(this.output);
          const entry = { osc, gain }; this.nodes.push(entry);
          try { osc.start(start); } finally { /* ownership is withdrawn only by the fence */ }
        }
      } catch (error) {
        this.startedAt = null; this.teardown();
        await this.suspendNow(ctx);
        throw error;
      }
    });
  }
  /** One host stop at a time, including a host recovery triggered by the first suspend. */
  private async suspendNow(ctx: AudioContext) {
    if (ctx.state !== 'running') return;
    await ctx.suspend();
    while (ctx.state === 'running') await ctx.suspend();
  }
  async state() { return this.disposed ? 'error' as const : 'ready' as const; }
  async setTime(_seconds: number) {}
  setVolume(value: number) { this.volume = value; this.output?.gain.setValueAtTime(this.muted ? 0 : 0.085 * value, this.context?.currentTime ?? 0); }
  setMuted(value: boolean) { this.muted = value; this.output?.gain.setValueAtTime(value ? 0 : 0.085 * this.volume, this.context?.currentTime ?? 0); }
  cancel() { void this.pause().catch(() => {}); }
  abort(signal: AbortSignal) { if (signal.aborted) this.cancel(); }
  release(): Promise<void> {
    if (this.releasing) return this.releasing;
    this.disposed = true; this.generation++;
    this.startedAt = null; this.stopped.abort(); this.teardown(); this.clock.cancel();
    // Close belongs to the context, not to the resume/suspend queue. A blocked
    // queue operation must never delay release or issue a second close.
    for (const stop of this.timers) stop(); this.timers.clear();
    const ctx = this.context;
    if (!ctx || (ctx.state as AudioContextState) === 'closed') return Promise.resolve();
    this.releasing = Promise.resolve(ctx.close()).then(() => {
      if ((ctx.state as AudioContextState) !== 'closed') throw new Error('Audio close not confirmed');
    });
    return this.releasing;
  }
  dispose(): void { void this.release().catch(() => {}); }
  suspendAll(): void { this.cancel(); }
}
