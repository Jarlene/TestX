/* @vitest-environment jsdom */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { PlaybackControls } from '../../src/ui/adapters/PlaybackControls';
import { createPlaybackRuntime } from '../../src/app/playback';
import { SynthHost, AudioElementHost, backendPair, deferred, tick as matrixTick, until } from '../helpers/player-matrix';

// The only substitute is the browser audio host, with deferred completions.
// App, cards/dock, real adapter, commands, Controller, Reader and both actual
// drivers run. No native-audio, audible-output or real music claim is implied.
class Host {
  log = []; nativeContexts = []; started = new Set(); active = 0; gate = null; failResume = 0; traces = [];
  constructor() {
    const h = this, record = x => h.log.push(x);
    this.boundRecord = record;
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: class {
      currentTime = 1; destination = {}; _state = 'suspended';
      get state() { return this._state; } set state(value) { this._state = value; }
     

      resume() {
        record('resume');
        const refusal = h.failResume; if (refusal) { h.failResume--; this._state = 'running'; queueMicrotask(() => { this._state = 'suspended'; }); } else this._state = 'running'; return refusal ? Promise.reject(new Error('受控恢复失败')) : Promise.resolve();
      }
      suspend() {
        record('suspend');
        const parked = this;

        return new Promise(resolve => { const gated = () => { parked.state = 'suspended'; record('suspend-settled'); resolve(); }; if (h.gate) { const earlier = h.gate; h.gate = () => { earlier(); gated(); }; } else h.gate = gated; });

      }

      async close() { record('close'); this._state = 'closed'; }
      createGain() {
        const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
        return { gain, connect() { return this; }, disconnect() { record('gain-disconnect'); } };
      }
    
      createOscillator() {
        const node = { frequency: { value: 0 }, type: '', connect() { return this; },
          start() { h.started.add(node); h.active++; record('start'); },
          stop() { if (h.started.delete(node)) { h.active--; record('stop'); } },
          disconnect() { record('osc-disconnect'); } };
        return node;
      }
    } });
  }
  settlePause() { expect(this.gate).not.toBeNull(); const f = this.gate; this.gate = null; f(); }
}

let services, renderView, host, nextTab = 100, calls;
const tick = ms => new Promise(resolve => window.setTimeout(resolve, ms));
const card = id => document.getElementById('sandbox-root').querySelector(`[data-listen="${id}"]`);
const dock = () => document.getElementById('sandbox-root').querySelector('.main-play');
async function click(el) {
  expect(el).not.toBeNull();
  // fireEvent runs the real React gesture in a realistic synchronous host tick;
  // suspend cannot complete until the test's explicit host gate is settled.
  await act(async () => { fireEvent.click(el); await Promise.resolve(); });
}

async function waitForPhase(phase) {
  await vi.waitFor(() => expect(services.reader.snapshot().phase).toBe(phase), {timeout:900});
  await act(async () => { await Promise.resolve(); });
}
async function result(index) {
  await vi.waitFor(() => expect(calls[index]).toBeDefined());
  return calls[index];
}
function identities(receipts) {
  for (const r of receipts) {
    expect(services.reader.receiptLog()).toContain(r);
    expect(r.version).toBe(r.projection.revision);
  }
  return receipts.map(r => ({ version: r.version, result: r.result, actionId: r.actionId, phase: r.projection.phase }));
}

describe.each([['SynthDriver'], ['SilentFallback']])('%s · assembled App', backend => {
  beforeEach(async () => {
    document.body.innerHTML = '<div id="sandbox-root"></div>';
    host = null; calls = []; services = null; renderView = null;
    vi.resetModules();
    window.name = `delivery-host-${++nextTab}`;
    window.location.hash = ''; window.scrollTo = () => {};
    if (backend === 'SynthDriver') host = new Host();
    else Reflect.deleteProperty(window, 'AudioContext');
    const [{ App }, { observeProviders }] = await Promise.all([import('../../src/App'), import('../../src/app/services')]);
    observeProviders(s => { services = s;
      const original = s.player.dispatch.bind(s.player);
      vi.spyOn(s.player, 'dispatch').mockImplementation((intent, before) => {
        const p = original(intent, before); p.then(r => { calls.push(r); });
        return p;
      });
    });
        renderView = render(React.createElement(App), { container: document.getElementById('sandbox-root') });
    expect(services.player.driver.constructor.name).toBe(backend);


    await act(async () => { await Promise.resolve(); });
    if (host) {
      const r = services.reader.snapshot();
      host.traces.push({ event: 'mounted', reader: r });
    }
  });
  afterEach(async () => {
    services?.player.dispose();
    await act(async () => { renderView?.unmount(); });
    cleanup(); document.body.innerHTML = '';
    Reflect.deleteProperty(window, 'AudioContext'); vi.restoreAllMocks();
  });

  it('card double gesture: first starts, same card pauses instead of starting again; dock resumes', async () => {
    await click(card('golden-hour'));
    await waitForPhase('playing');
    const first = await result(0);
    expect(card('golden-hour').getAttribute('aria-pressed')).toBe('true');
    expect(dock().getAttribute('aria-label')).toBe('暂停播放');
    await click(card('golden-hour'));
    if (host) {
      await vi.waitFor(() => expect(host.gate).not.toBeNull());
      expect(services.reader.snapshot().phase).toBe('stopping');
      host.settlePause();
    }
    await waitForPhase('idle');
    const pause = await result(1);
    expect(card('golden-hour').getAttribute('aria-pressed')).toBe('false');
    if (host) await vi.waitFor(() => expect(host.log.filter(x => x === 'suspend-settled')).toHaveLength(1));
    if (host) expect(host.log).toContain('suspend');
    

    

    await click(dock());
    await waitForPhase('playing');
    await vi.waitFor(() => expect(calls[2]).toBeDefined());

        const resume = calls[2];
    
    expect(identities([first, pause, resume])).toEqual([
      { version: 2, result: 'accepted', actionId: 'player-1', phase: 'playing' },
      { version: 4, result: 'accepted', actionId: 'player-2', phase: 'idle' },
      { version: 6, result: 'accepted', actionId: 'player-3', phase: 'playing' },
    ]);
    expect(services.reader.snapshot()).toBe(resume.projection);
    expect(host?.active ?? 0).toBe(host ? 3 : 0);
    if (host) expect(host.log.filter(x => x === 'resume')).toHaveLength(2);
  });

  it('settled failure in card and dock is retried from the visible retry control', async () => {
    if (host) {
      host.failResume = 1;
      await click(card('golden-hour'));
      await waitForPhase('error');
      const failure = await result(0);
      await act(async () => { await tick(0); });
      expect(card('golden-hour').getAttribute('aria-pressed')).toBe('false');
      expect(dock().getAttribute('aria-label')).toBe('重试试听');
      expect(dock().disabled).toBe(false);
      await vi.waitFor(() => expect(host.started.size).toBe(0));
      await click(dock());
      await waitForPhase('playing');
      const retry = await result(1);
      expect(failure.result).toBe('rejected'); expect(failure.projection.phase).toBe('error');
      expect(failure.projection.failedId).toBe('golden-hour'); expect(failure.projection.trackId).toBeNull();
      
      expect(identities([failure, retry])).toEqual([
        { version: 2, result: 'rejected', actionId: 'player-1', phase: 'error' },
        { version: 4, result: 'accepted', actionId: 'player-2', phase: 'playing' },
      ]);
      if(host) await vi.waitFor(() => expect(host.active).toBe(3));
      return;
    }
    await click(card('golden-hour')); await waitForPhase('playing');
    expect(await result(0)).toMatchObject({ result: 'accepted' });
    expect(services.reader.snapshot().phase).toBe('playing');
    expect('AudioContext' in window).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Shared rule matrix across the two actual adapter paths, driven through the
// public PlaybackControls adapter, real PlaybackCommands/ProjectionPort,
// PlayerController, PlayerReader and original receipts.
// ---------------------------------------------------------------------------
describe.each([
  ['SynthDriver · controlled AudioContext', 'synth'],
  ['DemoAudio + AudioDecor · controlled HTMLAudioElement', 'demo'],
])('%s · shared public playback rules', (label, kind) => {
  let host, pair, runtime, api, view, controls;
  const play = intent => api.actions.play(intent);

  function armPause(error = null) {
    const gate = deferred();
    if (kind === 'synth') {
      const before = host.suspendGates.length;
      const wait = async () => {
        await until(() => host.suspendGates.length > before, 'controlled suspend');
        return host.lastSuspend();
      };
      return {
        wait,
        resolve: async () => { const g = await wait(); g.resolve(); },
        reject: async () => { const g = await wait(); g.reject(error ?? new Error('受控停稳拒绝')); },
      };
    }
    const state = { error: null };
    controls.beforePause = async () => {
      await gate.promise;
      if (state.error) throw state.error;
    };
    return {
      wait: async () => gate,
      resolve: async () => { gate.resolve(); },
      reject: async () => { state.error = error ?? new Error('受控停稳拒绝'); gate.resolve(); },
    };
  }
  function armRelease() {
    const gate = deferred();
    if (kind === 'synth') {
      host.closeGate = gate;
      return { resolve: () => gate.resolve(), wait: async () => gate };
    }
    controls.beforeRelease = async () => { await gate.promise; };
    return { resolve: () => gate.resolve(), wait: async () => gate };
  }
  function deferNextPlay() {
    if (kind === 'synth') return host.deferNextResume();
    return host.deferNextPlay();
  }
  async function waitForPlayPending(beforeResumes, beforePlays) {
    if (kind === 'synth') await until(() => host.resumeGates.length > beforeResumes, 'controlled resume');
    else await until(() => host.playGates.length > beforePlays, 'controlled element play');
  }
  function playLogCount() {
    return kind === 'synth' ? host.log.filter(x => x === 'start').length : host.log.filter(x => x === 'play').length;
  }

  beforeEach(() => {
    controls = { beforePause: null, afterPause: null, beforeRelease: null, afterRelease: null };
    if (kind === 'synth') host = new SynthHost();
    else { host = new AudioElementHost(); host.kind = 'demo'; host.decoratorHooks = controls; }
    host.kind = host.kind ?? 'synth';
    pair = backendPair(host);
    runtime = createPlaybackRuntime(pair.driver);
    api = { actions: null };
    function Probe() {
      return React.createElement(PlaybackControls, {
        channel: runtime.commands,
        subscribe: runtime.reader.subscribe,
        read: runtime.reader.snapshot,
      }, actions => { api.actions = actions; return null; });
    }
    view = render(React.createElement(Probe));
  });

  afterEach(async () => {
    try { await runtime.release(); } catch { /* release rejection is not the test subject here */ }
    view?.unmount();
    cleanup();
    host.restore();
    Reflect.deleteProperty(window, 'AudioContext');
  });

  it('start → pause → resume preserves original receipts and the atomic read model', async () => {
    const started = await play({ type: 'start', trackId: 'golden-hour' });
    expect(started.result).toBe('accepted');
    expect(started.projection).toMatchObject({ phase: 'playing', trackId: 'golden-hour' });
    const pauseArm = armPause();
    const pausePromise = play({ type: 'toggle' });
    await pauseArm.wait();
    await pauseArm.resolve();
    const paused = await pausePromise;
    expect(paused.result).toBe('accepted');
    expect(paused.projection.phase).toBe('idle');
    const resumed = await play({ type: 'start', trackId: 'golden-hour' });
    expect(resumed.result).toBe('accepted');
    expect(resumed.projection.phase).toBe('playing');
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([started, paused, resumed]));
    for (const receipt of [started, paused, resumed]) {
      expect(runtime.reader.receiptLog()).toContain(receipt);
      expect(receipt.version).toBe(receipt.projection.revision);
    }
    expect(runtime.reader.snapshot()).toBe(resumed.projection);
  });

  it('settled start failure is retried from a fresh public start intent', async () => {
    if (kind === 'synth') host.failResume = 1;
    else host.failPlay = 1;
    const failed = await play({ type: 'start', trackId: 'golden-hour' });
    expect(failed.result).toBe('rejected');
    expect(failed.projection).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    const retry = await play({ type: 'start', trackId: 'golden-hour' });
    expect(retry.result).toBe('accepted');
    expect(retry.projection.phase).toBe('playing');
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([failed, retry]));
    expect(runtime.reader.snapshot()).toBe(retry.projection);
  });

  it('longest path: in-flight initial resume → pause → same-object retry rejects when stop rejects', async () => {
    if (kind === 'synth') host.suspendMode = 'reject';
    const pauseArm = kind === 'demo' ? armPause() : null;
    const beforeResumes = kind === 'synth' ? host.resumeGates.length : 0;
    const beforePlays = kind === 'demo' ? host.playGates.length : 0;
    const playGate = deferNextPlay();
    const initialPromise = play({ type: 'start', trackId: 'golden-hour' });
    await waitForPlayPending(beforeResumes, beforePlays);
    expect(runtime.reader.snapshot().phase).toBe('checking');
    const pausePromise = play({ type: 'toggle' });
    await matrixTick();
    expect(runtime.reader.snapshot().phase).toBe('stopping');
    const retryPromise = play({ type: 'start', trackId: 'golden-hour' });
    await matrixTick();
    playGate.resolve();
    const initial = await initialPromise;
    expect(initial.result).toBe('rejected');
    if (pauseArm) {
      await pauseArm.wait();
      await pauseArm.reject();
    } else {
      await until(() => host.log.filter(x => x === 'suspend').length >= 2, 'play cleanup suspend and stop suspend');
    }
    const retry = await retryPromise;
    const pause = await pausePromise;
    expect(retry.result).toBe('rejected');
    expect(retry.projection).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    expect(pause.result).toBe('rejected');
    expect(playLogCount()).toBeLessThanOrEqual(kind === 'synth' ? 0 : 1);
    expect(runtime.reader.snapshot()).toEqual(retry.projection);

    const recovery = await play({ type: 'start', trackId: 'golden-hour' });
    expect(recovery.result).toBe('accepted');
    expect(recovery.projection.phase).toBe('playing');
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([initial, pause, retry, recovery]));
    expect(runtime.reader.snapshot()).toBe(recovery.projection);
  });

  it('longest path: in-flight initial resume → pause → same-object retry accepts only after stop confirms', async () => {
    if (kind === 'synth') host.suspendMode = 'resolve';
    const pauseArm = kind === 'demo' ? armPause() : null;
    const beforeResumes = kind === 'synth' ? host.resumeGates.length : 0;
    const beforePlays = kind === 'demo' ? host.playGates.length : 0;
    const playGate = deferNextPlay();
    const initialPromise = play({ type: 'start', trackId: 'golden-hour' });
    await waitForPlayPending(beforeResumes, beforePlays);
    const pausePromise = play({ type: 'toggle' });
    await matrixTick();
    const retryPromise = play({ type: 'start', trackId: 'golden-hour' });
    await matrixTick();
    playGate.resolve();
    const initial = await initialPromise;
    expect(initial.result).toBe('rejected');
    if (pauseArm) {
      await pauseArm.wait();
      await pauseArm.resolve();
    } else {
      await until(() => host.log.filter(x => x === 'suspend').length >= 1, 'play cleanup suspend');
    }
    const retry = await retryPromise;
    const pause = await pausePromise;
    expect(retry.result).toBe('accepted');
    expect(retry.projection).toMatchObject({ phase: 'playing', trackId: 'golden-hour' });
    expect(pause.result).toBe('rejected');
    expect(runtime.reader.snapshot()).toBe(retry.projection);
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([initial, pause, retry]));
  });

  it('expiry physical-stop rejection keeps the failed identity actionable and a retry starts', async () => {
    const started = await play({ type: 'start', trackId: 'golden-hour' });
    expect(started.result).toBe('accepted');
    const pauseArm = armPause();
    runtime.player.elapsed(36);
    expect(runtime.reader.snapshot().phase).toBe('stopping');
    await pauseArm.wait();
    await pauseArm.reject(new Error('受控到期停稳拒绝'));
    await matrixTick();
    expect(runtime.reader.snapshot()).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    expect(runtime.reader.receiptLog()).toHaveLength(1);
    const retry = await play({ type: 'start', trackId: 'golden-hour' });
    expect(retry.result).toBe('accepted');
    expect(retry.projection.phase).toBe('playing');
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([started, retry]));
    expect(runtime.reader.receiptLog()).toHaveLength(2);
  });

  it('release pending rejects attempts, confirms closed and seals the original receipt log', async () => {
    const first = await play({ type: 'start', trackId: 'golden-hour' });
    expect(first.result).toBe('accepted');
    const releaseArm = armRelease();
    const releasing = runtime.release();
    await matrixTick();
    expect(runtime.reader.snapshot().message).toBe('正在释放播放器…');
    const during = await play({ type: 'start', trackId: 'blue-hour' });
    expect(during.result).toBe('rejected');
    expect(during.reason).toContain('正在释放');
    releaseArm.resolve();
    await releasing;
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    const after = await play({ type: 'toggle' });
    expect(after.result).toBe('rejected');
    expect(after.reason).toContain('已释放');
    expect(runtime.reader.receiptLog()).toEqual([first]);
  });

  it('a late play refusal after release cannot alter closed output or enter the receipt log', async () => {
    const beforeResumes = kind === 'synth' ? host.resumeGates.length : 0;
    const beforePlays = kind === 'demo' ? host.playGates.length : 0;
    const playGate = deferNextPlay();
    const pendingStart = play({ type: 'start', trackId: 'golden-hour' });
    await waitForPlayPending(beforeResumes, beforePlays);
    const releaseArm = armRelease();
    const releasing = runtime.release();
    await matrixTick();
    releaseArm.resolve();
    await releasing;
    playGate.reject(new Error('late controlled refusal'));
    const late = await pendingStart;
    expect(late.result).toBe('rejected');
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    expect(runtime.reader.receiptLog()).toEqual([]);
  });
});
