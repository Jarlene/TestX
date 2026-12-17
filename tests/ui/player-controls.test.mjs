/* @vitest-environment jsdom */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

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
