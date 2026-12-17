// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PlayerController } from '../../../src/domain/player';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
function driver() {
  const pauseGate = deferred();
  let pauseCalls = 0;
  return {
    pauseGate,
    get pauseCalls() { return pauseCalls; },
    async state() { return 'ready'; },
    async play() {},
    pause() { pauseCalls++; return pauseGate.promise; },
    async setTime() {},
    transportPosition() { return undefined; },
    setVolume() {},
    setMuted() {},
    cancel() {},
    async release() {},
  };
}

describe('stop outcomes are tied to their own physical call', () => {
  it('release during a pending pause rejects the pause; it cannot be accepted from a stale idle view', async () => {
    const host = driver();
    const player = new PlayerController(host);
    const started = await player.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(started.result).toBe('accepted');
    const pause = player.dispatch({ type: 'toggle' });
    await tick();
    expect(host.pauseCalls).toBe(1);
    expect(player.snapshot().phase).toBe('stopping');
    const releasing = player.dispose();
    await releasing;
    host.pauseGate.resolve();
    const pauseReceipt = await pause;
    expect(pauseReceipt.result).toBe('rejected');
    expect(pauseReceipt.reason).toContain('已释放');
    expect(player.snapshot().message).toBe('播放器已释放，请重新开始试听');
    const after = await player.dispatch({ type: 'toggle' });
    expect(after.result).toBe('rejected');
  });

  it('a stop rejection receipt reports rejected and matches the published error identity', async () => {
    const host = driver();
    const player = new PlayerController(host);
    await player.dispatch({ type: 'start', trackId: 'golden-hour' });
    const pause = player.dispatch({ type: 'toggle' });
    await tick();
    host.pauseGate.reject(new Error('受控停稳拒绝'));
    const receipt = await pause;
    expect(receipt.result).toBe('rejected');
    expect(receipt.projection).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    expect(player.snapshot()).toEqual(receipt.projection);
    await player.dispose();
  });
});
