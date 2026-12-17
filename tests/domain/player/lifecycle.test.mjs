// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createPlaybackRuntime } from '../../../src/app/playback';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
async function until(predicate, label = 'condition') {
  for (let i = 0; i < 100; i++) { if (predicate()) return; await tick(); }
  throw new Error(`timed out waiting for ${label}`);
}

/** Controlled host for controller lifecycle rules; not a native-media claim. */
function hostDriver() {
  const plays = [];
  const pauses = [];
  let pauseCalls = 0;
  const driver = {
    plays, pauses,
    get pauseCalls() { return pauseCalls; },
    async state() { return 'ready'; },
    play() { const gate = deferred(); plays.push(gate); return gate.promise; },
    pause() { const gate = deferred(); pauseCalls++; pauses.push(gate); return gate.promise; },
    async setTime() {},
    transportPosition() { return undefined; },
    setVolume() {},
    setMuted() {},
    cancel() {},
    async release() {},
  };
  return driver;
}

describe('longest playback path: initial resume in flight → pause → same-object retry', () => {
  it('rejects the retry when the superseding physical stop rejects, preserving failure identity and original receipts', async () => {
    const driver = hostDriver();
    const runtime = createPlaybackRuntime(driver);
    const initial = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await until(() => driver.plays.length === 1, 'initial play');
    expect(runtime.reader.snapshot().phase).toBe('checking');

    const pause = runtime.commands.dispatch({ type: 'toggle' });
    await until(() => driver.pauses.length === 1, 'physical stop');
    expect(runtime.reader.snapshot().phase).toBe('stopping');

    const retry = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await tick();
    // The in-flight initial resume settles after cancellation; its receipt must be rejected.
    driver.plays[0].reject(new Error('Audio cancelled'));
    const initialReceipt = await initial;
    expect(initialReceipt.result).toBe('rejected');

    driver.pauses[0].reject(new Error('受控停稳拒绝'));
    const retryReceipt = await retry;
    const pauseReceipt = await pause;
    expect(retryReceipt.result).toBe('rejected');
    expect(retryReceipt.projection.phase).toBe('error');
    expect(retryReceipt.projection.failedId).toBe('golden-hour');
    expect(retryReceipt.projection.trackId).toBeNull();
    expect(pauseReceipt.result).toBe('rejected');
    expect(runtime.reader.snapshot()).toEqual(retryReceipt.projection);
    expect(driver.plays).toHaveLength(1);
    expect(driver.pauseCalls).toBe(1);

    // The failure remains actionable: the next same-object retry issues a fresh play.
    const again = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await until(() => driver.plays.length === 2, 'recovery play');
    driver.plays[1].resolve();
    const recovery = await again;
    expect(recovery.result).toBe('accepted');
    expect(recovery.projection.phase).toBe('playing');
    expect(runtime.reader.snapshot()).toBe(recovery.projection);
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([initialReceipt, pauseReceipt, retryReceipt, recovery]));
    for (const receipt of [initialReceipt, pauseReceipt, retryReceipt, recovery]) {
      expect(runtime.reader.receiptLog()).toContain(receipt);
      expect(receipt.version).toBe(receipt.projection.revision);
    }
    await runtime.release();
  });

  it('accepts the retry only after the superseding physical stop confirms', async () => {
    const driver = hostDriver();
    const runtime = createPlaybackRuntime(driver);
    const initial = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await until(() => driver.plays.length === 1, 'initial play');
    const pause = runtime.commands.dispatch({ type: 'toggle' });
    await until(() => driver.pauses.length === 1, 'physical stop');
    const retry = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await tick();

    driver.plays[0].reject(new Error('Audio cancelled'));
    const initialReceipt = await initial;
    expect(initialReceipt.result).toBe('rejected');

    driver.pauses[0].resolve();
    await until(() => driver.plays.length === 2, 'retry play after confirmed stop');
    driver.plays[1].resolve();
    const retryReceipt = await retry;
    const pauseReceipt = await pause;
    expect(retryReceipt.result).toBe('accepted');
    expect(retryReceipt.projection.phase).toBe('playing');
    expect(retryReceipt.projection.trackId).toBe('golden-hour');
    expect(pauseReceipt.result).toBe('rejected');
    expect(runtime.reader.snapshot()).toBe(retryReceipt.projection);
    expect(runtime.reader.receiptLog()).toContain(retryReceipt);
    expect(runtime.reader.receiptLog()).toContain(initialReceipt);
    expect(driver.pauseCalls).toBe(1);
    await runtime.release();
  });

  it('a release during a pending pause rejects the pause instead of accepting a stale idle view', async () => {
    const driver = hostDriver();
    const runtime = createPlaybackRuntime(driver);
    const start = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await until(() => driver.plays.length === 1, 'play');
    driver.plays[0].resolve();
    const first = await start;
    expect(first.result).toBe('accepted');
    const pause = runtime.commands.dispatch({ type: 'toggle' });
    await until(() => driver.pauses.length === 1, 'pause');
    const releasing = runtime.release();
    await releasing;
    driver.pauses[0].resolve();
    const pauseReceipt = await pause;
    expect(pauseReceipt.result).toBe('rejected');
    expect(pauseReceipt.reason).toContain('已释放');
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    expect(runtime.reader.receiptLog()).toEqual([first]);
  });
});
