export interface AudioDriver {
  state(): Promise<'ready' | 'error'>;
  setTime(seconds: number): Promise<void>;
  play(seconds: number): Promise<void>;
  pause(): Promise<void>;
  cancelPending?(): Promise<void>;
  setVolume(value: number): void;
  setMuted(value: boolean): void;
  cancel(): void;
  abort?(signal: AbortSignal): void;
  dispose(): void;
}

/** Deterministic, muted fallback: real timing, deliberately not a sound source. */
export class SilentFallback implements AudioDriver {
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
  private pending: Promise<void> | null = null;
  private startLock() {
    const predecessor = this.pending;
    let finish!: () => void;
    const lock = new Promise<void>(resolve => { finish = resolve; });
    this.pending = lock;
    return { predecessor, finish, lock };
  }
  private async queue<T>(operation: () => Promise<T>): Promise<T> {
    const { predecessor, finish, lock: lockQueue } = this.startLock();
    try { if (predecessor) await predecessor; return await operation(); }
    finally { if (this.pending === lockQueue) this.pending = null; finish(); }
  }
  private teardown() {
    const nodes = this.nodes.splice(0);
    // Release each branch in reverse wiring order before releasing the bus.
    for (const node of nodes) node.gain.disconnect();
    for (const node of nodes) { node.osc.stop(); node.osc.disconnect(); }
  }
  async cancelPending() {
    this.generation++; this.teardown();
    const predecessor = this.pending;
    const context = this.context;
    if (predecessor) await predecessor;
    if (context && context.state !== "closed" && !this.disposed) await context.suspend();
  }
  // Explicit pause/suspend is never quiescent while recovery or cancellation is queued.
  async pause() {
    const predecessor = this.pending;
    this.generation++; this.teardown();
    const context = this.context;
    if (predecessor) await predecessor;
    if (context && context.state !== "closed" && !this.disposed) await context.suspend();
  }
  async play(seconds: number, signal?: AbortSignal) {
    if (signal?.aborted) throw new Error("Audio cancelled");
    if (this.disposed) throw new Error("音频已释放");
    await this.queue(async () => {
      if (signal?.aborted || this.disposed) throw new Error(signal?.aborted ? "Audio cancelled" : "Audio unavailable");
      const Factory = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Factory) throw new Error("Audio unavailable");
      const context = this.context ?? (this.context = new Factory());
      if (context.state === "closed") throw new Error("音频已释放");
      if (context.state === "suspended") {
        const host: AudioContext = context;
        try { await Promise.resolve(host.resume()); }
        catch (error) {
          if (host.state === "running") await host.suspend().catch(() => {});
          else if (context.state === "suspended") { /* host already reports stopped */ }
          throw error;
        }
      }
      if (signal?.aborted || this.disposed) {
        if (context.state === "running") await context.suspend();
        throw new Error("Audio cancelled");
      }
      this.generation++; this.teardown();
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
        osc.connect(gain).connect(this.output);
        // Register ownership before starting: a host gesture may suspend during pairing.
        this.nodes.push({ osc, gain });
        osc.start(start);
        if (!this.nodes.some(entry => entry.osc === osc)) osc.stop(start + seconds + 0.03);
      }
    });
  }
  abort(signal: AbortSignal) { if (signal.aborted) { this.generation++; void this.queue(() => { this.teardown(); return Promise.resolve(); }); } }
  async state(): Promise<"ready" | "error"> { return this.disposed ? "error" : "ready"; }
  async setTime(_seconds: number): Promise<void> {}
  setVolume(value: number): void { this.volume = value; this.output?.gain.setValueAtTime(this.muted ? 0 : 0.085 * value, this.context?.currentTime ?? 0); }
  setMuted(value: boolean): void { this.muted = value; this.output?.gain.setValueAtTime(value ? 0 : 0.085 * this.volume, this.context?.currentTime ?? 0); }
  cancel(): void { this.generation++; if (this.nodes.length) void this.queue(() => { this.teardown(); return Promise.resolve(); }); }

  dispose(): void {
    this.disposed = true; this.generation++; this.teardown();
    const context = this.context;
    void Promise.resolve(this.pending).then(async () => { if (context && context.state !== 'closed') await context.close(); }).catch(() => {});
  }
  suspendAll(): void { if (this.context?.state === 'running') void this.pause().catch(() => {}); }
}
