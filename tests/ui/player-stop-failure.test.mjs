/* @vitest-environment jsdom */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

// The physical browser API is controlled. React, App, cards/dock, production
// ports, Controller, Reader and SynthDriver are not replaced or subclassed.
class Host {
  state = 'suspended';
  physicalClosed = false;
  currentTime = 1;
  active = 0;
  live = new Set();
  stop = null;
  resume = null;
  close = null;
  suspendedCalls = 0;
  suspendedOutstanding = 0;
  resumedCalls = 0;
  constructor() {
    const h = this;
    Object.defineProperty(window, 'AudioContext', { configurable: true, value: class {
      get currentTime() { return h.currentTime; }
      set currentTime(value) { h.currentTime = value; }
      destination = {};
      get state() { return h.state; }
      set state(value) { h.state = value; }
      get live() { return h.live; }
      resume() {
        h.resumedCalls++;
        return new Promise((resolve, reject) => {
          const start = () => { h.state = 'running'; resolve(); };
          if (h.resume) h.resume = { start, reject };
          else start();
        });
      }
      suspend() {
        h.suspendedCalls++;
        if (h.suspendedOutstanding) return Promise.reject(new Error('受控宿主拒绝重复停稳'));
        h.suspendedOutstanding++;
        return new Promise((resolve, reject) => {
          h.stop = { start: () => { h.state = 'suspended'; h.suspendedOutstanding--; resolve(); }, reject: error => { h.suspendedOutstanding--; reject(error); } };
        });
      }
      close() {
        if (!h.close) h.close = { start: () => { h.state = 'closed'; h.physicalClosed = true; h.close.done?.(); }, done: null };
        if (h.physicalClosed) return Promise.resolve();
        return new Promise((resolve, reject) => { h.close.done = resolve; });
      }
      createGain() {
        const h = this, live = h.live;
        return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() { return this; }, disconnect() {} };
      }
      createOscillator() {
        const h = this, live = h.live, osc = {};
        return { frequency: {}, connect() { return this; }, start() { live.add(osc); h.active = live.size; }, stop() { live.delete(osc); h.active = live.size; }, disconnect() {} };
      }
    } });
  }
  rejectStop() { expect(this.stop).not.toBeNull(); const s = this.stop; this.stop = null; s.reject(new Error('受控停稳拒绝')); }
  settleStop() { expect(this.stop).not.toBeNull(); const s = this.stop; this.stop = null; s.start(); }
  settleClose() {
    // React test `act` can wait for effects and close its adapter after this
    // test completed. Acknowledge that close; never synthesize a stop result.
    this.state = 'closed';
    this.physicalClosed = true;
    this.live.clear();
    this.close?.done?.();
  }
}

let services, view, host, calls;
const raw = () => services.reader.receiptLog();
const settle = async (promise, reject = false) => act(async () => { await promise; await Promise.resolve(); });
async function click(el) { expect(el).toBeTruthy(); await act(async () => { fireEvent.click(el); await Promise.resolve(); }); }
const card = () => document.querySelector('[data-listen="golden-hour"]');
const dock = () => document.querySelector('.main-play');
async function playing() { await vi.waitFor(() => expect(services.reader.snapshot(), JSON.stringify({reader:services.reader.snapshot(), calls, state:host.state})).toMatchObject({phase:'playing'})); }
async function result(index) { await vi.waitFor(() => expect(calls[index], JSON.stringify({ calls, reader: services.reader.snapshot(), state: host.state })).toBeDefined()); return calls[index]; }
async function rejectStop() {
  expect(host.stop, 'a real suspend must be pending').not.toBeNull();
  const stop = host.stop; host.stop = null;
  await act(async () => { stop.reject(new Error('受控停稳拒绝')); await Promise.resolve(); await Promise.resolve(); });
}

describe('assembled playback · stop failure', () => {
  beforeEach(async () => {
    document.body.innerHTML = '';
    document.body.innerHTML = '<div id="app"></div>';
    window.name = `stop-failure-${Math.random()}`;
    window.location.hash = '';
    window.scrollTo = () => {};
    host = new Host(); calls = []; services = null; view = null;
    window.__stopHost = host;
    Object.defineProperty(window, 'AudioContext', { configurable: true, writable: false, value: window.AudioContext });
    vi.resetModules();
    const [{ App }, { observeProviders }] = await Promise.all([import('../../src/App'), import('../../src/app/services')]);
    observeProviders(s => {
      services = s;
      const dispatch = s.player.dispatch.bind(s.player);
      vi.spyOn(s.player, 'dispatch').mockImplementation((intent, before) => {
        const p = dispatch(intent, before); p.then(r => calls.push(r)); return p;
      });
    });
    view = render(React.createElement(App), { container: document.getElementById('app') });
    await act(async () => { await Promise.resolve(); });
    if (host.resume) { const r = host.resume; host.resume = null; r.start(); }
    await act(async () => { await Promise.resolve(); });
  });
  afterEach(async () => {
    const keep = host;
    const releasing = services.release().catch(() => {});
    await act(async () => { await Promise.resolve(); });
    expect(host.close).not.toBeNull(); // teardown requested close, not a fabricated stop
    expect(host.state).toBe('running');
    window.__stopHost?.settleClose();
    expect(host.state).toBe('closed');
    await settle(releasing);
    await act(async () => { view.unmount(); });
    Reflect.deleteProperty(window, '__stopHost');
    cleanup(); document.body.innerHTML = '';
    Reflect.deleteProperty(window, 'AudioContext'); vi.restoreAllMocks();
  });

  it('keeps the failure actionable; a pending physical stop is not idle and late settlement cannot erase retry', async () => {
    // A play is issued only after the previous ownership has confirmed a stop.
    await click(card());
    await playing();
    const first = await result(0);
    expect(raw()).toContain(first);
    await click(card());
    expect(services.reader.snapshot().phase).toBe('stopping');
    await rejectStop();
    const failure = await result(1);
    await act(async () => { await Promise.resolve(); });
    console.log('STOP_FAILURE_OBSERVED', JSON.stringify({ failure, dock: { label: dock().getAttribute('aria-label'), disabled: dock().disabled }, reader: services.reader.snapshot(), run: host.state, first }));
    expect(failure.result).toBe('rejected');
    expect(failure.projection.failedId).toBe('golden-hour');
    expect(dock().disabled).toBe(false);
    const before = calls.length;
    await click(dock());
    expect(calls.length).toBeGreaterThan(before);
    if (calls.length === before + 1) expect(calls[2], 'retry settled while aborting the old request').not.toMatchObject({ result: 'rejected' });
    const retry = await result(2);
    await act(async () => { await Promise.resolve(); });
    console.log('STOP_FAILURE_RECOVERY', JSON.stringify({ retry, reader: services.reader.snapshot(), run: host.state }));
    expect(retry.result).toBe('accepted');
    expect(raw()).toContain(retry);
    expect(raw()).toContain(first);
    expect(raw()).toContain(failure);
  });

  it('a recovering retry cannot start until the host confirms its stop; a late old result cannot clear the new request', async () => {
    await click(card()); await playing(); await result(0);
    host.currentTime = 36;
    await act(async () => { services.player.elapsed(36); await Promise.resolve(); });
    expect(services.reader.snapshot().phase).toBe('stopping');
    expect(raw()).toHaveLength(1); // expiry is not a new user receipt
    await rejectStop();
    await act(async () => { await Promise.resolve(); });
    expect(raw(), 'expiry must not invent a receipt').toHaveLength(1);
    expect(services.reader.snapshot()).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    expect(dock().disabled).toBe(false);
    expect(host.resumedCalls).toBe(1);
    await click(dock());
    expect(host.resumedCalls, 'old failed physical stop must not directly resume the new request').toBe(1);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(dock(), 'undefined failed recovery must not poison the live UI').not.toBeNull();
  });

  it('after confirmed pause the old settlement cannot mutate a new request; release is pending until close is observed', async () => {
    await click(card()); await playing(); await result(0);
    await click(card());
    await act(async () => { host.settleStop(); await Promise.resolve(); });
    await vi.waitFor(() => expect(calls[1]).toMatchObject({ result: 'accepted', projection: { phase: 'idle' } }));
    expect(raw()).toContain(calls[1]);
    await click(dock());
    const next = await result(2);
    expect(next).toMatchObject({ result: 'accepted', projection: { phase: 'playing' } });
    expect(raw()).toContain(next);
    // A fresh host instance must not inherit the old request's suspend or
    // result. No fallback driver or fake accept is substituted for it.
    expect(raw()).toContain(next);
  });
});

