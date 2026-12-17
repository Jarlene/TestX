import { DemoAudio } from '../../src/platform/audio/DemoAudio';
import { SynthDriver } from '../../src/platform/media';

export function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
export const tick = () => new Promise(resolve => setTimeout(resolve, 0));
export async function until(predicate, label = 'condition') {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await tick(); }
  throw new Error(`timed out waiting for ${label}`);
}

/** Controlled AudioContext host for the real SynthDriver (not a native output claim). */
export class SynthHost {
  constructor() {
    this.log = [];
    this.resumeGates = [];
    this.suspendGates = [];
    this.closeGate = null;
    this.failResume = 0;
    this.suspendMode = 'manual';
    this.active = 0;
    this.live = new Set();
    this.state = 'suspended';
    this.currentTime = 1;
    this.original = Object.getOwnPropertyDescriptor(window, 'AudioContext');
    const host = this;
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: class {
      get currentTime() { return host.currentTime; }
      set currentTime(value) { host.currentTime = value; }
      destination = {};
      get state() { return host.state; }
      set state(value) { host.state = value; }
      resume() {
        host.log.push('resume');
        if (host.failResume > 0) {
          host.failResume--;
          return Promise.reject(new Error('受控恢复失败'));
        }
        if (host.nextResumeGate) {
          const gate = host.nextResumeGate; host.nextResumeGate = null;
          host.resumeGates.push(gate);
          return gate.promise.then(() => { host.state = 'running'; });
        }
        host.state = 'running';
        return Promise.resolve();
      }
      suspend() {
        host.log.push('suspend');
        if (host.suspendMode === 'resolve') { host.state = 'suspended'; return Promise.resolve(); }
        if (host.suspendMode === 'reject') return Promise.reject(new Error('受控停稳拒绝'));
        const gate = deferred();
        host.suspendGates.push(gate);
        return gate.promise.then(() => { host.state = 'suspended'; });
      }
      close() {
        host.log.push('close');
        if (host.closeGate) return host.closeGate.promise.then(() => { host.state = 'closed'; });
        host.state = 'closed';
        return Promise.resolve();
      }
      createGain() {
        return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() { return this; }, disconnect() { host.log.push('gain-disconnect'); } };
      }
      createOscillator() {
        const osc = {};
        return { frequency: {}, type: '', connect() { return this; },
          start() { host.live.add(osc); host.active = host.live.size; host.log.push('start'); },
          stop() { if (host.live.delete(osc)) { host.active = host.live.size; host.log.push('stop'); } },
          disconnect() { host.log.push('osc-disconnect'); } };
      }
    } });
  }
  deferNextResume() { const gate = deferred(); this.nextResumeGate = gate; return gate; }
  lastSuspend() { return this.suspendGates[this.suspendGates.length - 1]; }
  restore() {
    if (this.original) Object.defineProperty(window, 'AudioContext', this.original);
    else Reflect.deleteProperty(window, 'AudioContext');
  }
}

/** Controlled HTMLAudioElement host for the real DemoAudio adapter. */
export class AudioElementHost {
  constructor() {
    this.log = [];
    this.created = [];
    this.playGates = [];
    this.pauseGates = [];
    this.failPlay = 0;
    this.nextPlayGate = null;
    this.nextPauseGate = null;
    this.original = Object.getOwnPropertyDescriptor(globalThis, 'HTMLAudioElement');
    const host = this;
    class ControlledAudioElement {
      paused = true;
      currentTime = 0;
      volume = 1;
      muted = false;
      error = null;
      src = '';
      constructor() {
        this.attributeRemoved = false;
        this.loaded = false;
        host.created.push(this);
      }
      play() {
        host.log.push('play');
        if (host.failPlay > 0) {
          host.failPlay--;
          return Promise.reject(new Error('受控播放失败'));
        }
        if (host.nextPlayGate) {
          const gate = host.nextPlayGate; host.nextPlayGate = null;
          host.playGates.push(gate);
          return gate.promise.then(flag => {
            if (flag && typeof flag === 'object') throw flag;
            this.paused = false;
          });
        }
        this.paused = false;
        return Promise.resolve();
      }
      pause() {
        host.log.push('pause');
        if (host.nextPauseGate) {
          const gate = host.nextPauseGate; host.nextPauseGate = null;
          host.pauseGates.push(gate);
          return gate.promise.then(() => { this.paused = true; });
        }
        this.paused = true;
      }
      load() { this.loaded = true; host.log.push('load'); }
      removeAttribute(name) { if (name === 'src') { this.src = ''; this.attributeRemoved = true; } }
    }
    Object.defineProperty(globalThis, 'HTMLAudioElement', { configurable: true, value: ControlledAudioElement });
  }
  deferNextPlay() { const gate = deferred(); this.nextPlayGate = gate; return gate; }
  deferNextPause() { const gate = deferred(); this.nextPauseGate = gate; return gate; }
  lastPlayGate() { return this.playGates[this.playGates.length - 1]; }
  lastPauseGate() { return this.pauseGates[this.pauseGates.length - 1]; }
  restore() {
    if (this.original) Object.defineProperty(globalThis, 'HTMLAudioElement', this.original);
    else Reflect.deleteProperty(globalThis, 'HTMLAudioElement');
  }
}

/**
 * Test-only AudioPort decorator: delegates every call to the real DemoAudio
 * instance, optionally injecting delay/refusal before or after, and preserves
 * the adapter's original return value or error.
 */
export class AudioDecor {
  constructor(inner, hooks = {}) {
    this.inner = inner;
    this.hooks = hooks;
    this.calls = [];
  }
  async state() { this.calls.push('state'); return this.inner.state(); }
  async play(seconds, signal) {
    this.calls.push(['play', seconds]);
    if (this.hooks.beforePlay) await this.hooks.beforePlay(seconds, signal);
    const value = await this.inner.play(seconds, signal);
    if (this.hooks.afterPlay) await this.hooks.afterPlay(seconds);
    return value;
  }
  async pause() {
    this.calls.push('pause');
    if (this.hooks.beforePause) await this.hooks.beforePause();
    const value = await this.inner.pause();
    if (this.hooks.afterPause) await this.hooks.afterPause();
    return value;
  }
  async cancelPending() {
    this.calls.push('cancelPending');
    if (this.hooks.beforePause) await this.hooks.beforePause();
    const value = this.inner.cancelPending ? await this.inner.cancelPending() : await this.inner.pause();
    if (this.hooks.afterPause) await this.hooks.afterPause();
    return value;
  }
  async setTime(seconds) { this.calls.push(['setTime', seconds]); return this.inner.setTime(seconds); }
  transportPosition() { return this.inner.transportPosition?.(); }
  setVolume(value) { this.calls.push(['volume', value]); return this.inner.setVolume(value); }
  setMuted(value) { this.calls.push(['muted', value]); return this.inner.setMuted(value); }
  cancel() { return this.inner.cancel(); }
  abort(signal) { return this.inner.abort?.(signal); }
  async release() {
    this.calls.push('release');
    if (this.hooks.beforeRelease) await this.hooks.beforeRelease();
    const value = await this.inner.release();
    if (this.hooks.afterRelease) await this.hooks.afterRelease();
    return value;
  }
  dispose() { return this.inner.dispose?.(); }
}

export function backendPair(host) {
  if (host.kind === 'synth') {
    const driver = new SynthDriver();
    return { driver, inner: driver, host };
  }
  const demo = new DemoAudio(() => new globalThis.HTMLAudioElement());
  const decoratorHooks = host.decoratorHooks;
  const driver = new AudioDecor(demo, decoratorHooks);
  return { driver, inner: demo, host };
}
