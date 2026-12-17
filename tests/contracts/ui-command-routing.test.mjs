// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createPlaybackRuntime } from '../../src/app/playback';
import { PlaybackCommands } from '../../src/app/commands';
import { validatePlaybackAnswer } from '../../src/contracts/events';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function gate() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function driver(overrides = {}) {
  const driver = {
    calls: [],
    async state() { this.calls.push('state'); return 'ready'; },
    async play(seconds, signal) { this.calls.push(['play', seconds]); this.signal = signal; },
    async pause() { this.calls.push('pause'); },
    async setTime(seconds) { this.calls.push(['setTime', seconds]); },
    transportPosition() { return undefined; },
    setVolume(value) { this.calls.push(['volume', value]); },
    setMuted(value) { this.calls.push(['muted', value]); },
    cancel() { this.calls.push('cancel'); },
    ...overrides,
  };
  return driver;
}

describe('public command routing and instance isolation', () => {
  it('independent assemblies own their own channel sequence, reader and original receipts', async () => {
    const a = createPlaybackRuntime(driver());
    const b = createPlaybackRuntime(driver());
    const receiptA = await a.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    const receiptB = await b.commands.dispatch({ type: 'start', trackId: 'blue-hour' });
    expect(receiptA.actionId).toBe('player-1');
    expect(receiptB.actionId).toBe('player-1');
    expect(receiptA.projection.trackId).toBe('golden-hour');
    expect(receiptB.projection.trackId).toBe('blue-hour');
    expect(a.reader.receiptLog()).toContain(receiptA);
    expect(a.reader.receiptLog()).not.toContain(receiptB);
    expect(b.reader.receiptLog()).toContain(receiptB);
    expect(b.reader.receiptLog()).not.toContain(receiptA);
    expect(a.reader.publicReceipt(receiptA)).not.toBe(receiptA);
    expect(a.reader.publicReceipt(receiptA).projection).not.toBe(receiptA.projection);
    await a.release();
    await b.release();
  });

  it('two independent consumers on one channel get distinct sequences and original domain receipts', async () => {
    const runtime = createPlaybackRuntime(driver());
    const [first, second] = await Promise.all([
      runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' }),
      runtime.commands.dispatch({ type: 'volume', value: 0.25 }),
    ]);
    await tick();
    expect(first.actionId).toBe('player-1');
    expect(second.actionId).toBe('player-2');
    expect(second.result).toBe('accepted');
    expect(runtime.reader.receiptLog()).toContain(first);
    await tick();
    expect(runtime.reader.receiptLog()).toContain(second);
    expect(runtime.commands.send).toBeTypeOf('function');
    await runtime.release();
  });

  it('rejects malformed envelopes and duplicate/out-of-order sequence numbers without mutation', async () => {
    const runtime = createPlaybackRuntime(driver());
    const good = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    const before = runtime.reader.snapshot();
    const logBefore = runtime.reader.receiptLog();
    await expect(runtime.events.send({ scope: 'player', sequence: 1, event: { type: 'player', intent: { type: 'mute' } } }))
      .rejects.toThrow('重复或过时的公开事件序号');
    await expect(runtime.events.send({ scope: 'player', sequence: 0, event: { type: 'player', intent: { type: 'mute' } } }))
      .rejects.toThrow('重复或过时的公开事件序号');
    expect(runtime.reader.snapshot()).toBe(before);
    expect(runtime.reader.receiptLog()).toEqual(logBefore);
    expect(runtime.reader.receiptLog()).toContain(good);

    const badPort = {
      send: async () => ({ actionId: 'player-9', domain: 'player', scope: 'player', sequence: 1, version: 2,
        receipt: { actionId: 'player-8', kind: 'player', version: 2, result: 'accepted', projection: before } }),
      read: () => ({ actionId: null, domain: 'player', scope: 'player', version: 0 }),
    };
    const commands = new PlaybackCommands(badPort);
    await expect(commands.dispatch({ type: 'mute' })).rejects.toThrow('无效的公开事件回执');
    expect(() => validatePlaybackAnswer({ actionId: 'x', domain: 'player', scope: 'player', sequence: 1, version: 2,
      receipt: { actionId: 'x', kind: 'player', version: 2, result: 'rejected', projection: before }, result: 'accepted' }, 1))
      .toThrow('无效的公开事件回执');
    await runtime.release();
  });
});

describe('release matrix: pending, closed and late rejection', () => {
  it('pending release rejects new intents, closed rejects after confirmation, and no receipt enters during release', async () => {
    const releaseGate = gate();
    const runtime = createPlaybackRuntime(driver({ release: () => releaseGate.promise }));
    const first = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(runtime.reader.receiptLog()).toEqual([first]);
    const releasing = runtime.release();
    expect(runtime.reader.snapshot().message).toBe('正在释放播放器…');
    const pendingAttempt = await runtime.commands.dispatch({ type: 'start', trackId: 'blue-hour' });
    expect(pendingAttempt.result).toBe('rejected');
    expect(pendingAttempt.reason).toContain('正在释放');
    expect(runtime.reader.receiptLog()).toEqual([first]);
    releaseGate.resolve();
    await releasing;
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    const closedAttempt = await runtime.commands.dispatch({ type: 'toggle' });
    expect(closedAttempt.result).toBe('rejected');
    expect(closedAttempt.reason).toContain('已释放');
    expect(runtime.reader.receiptLog()).toEqual([first]);
  });

  it('a late start rejection after close cannot publish an accepted projection or receipt', async () => {
    const playGate = gate();
    const releaseGate = gate();
    const runtime = createPlaybackRuntime(driver({
      play: () => playGate.promise,
      release: () => releaseGate.promise,
    }));
    const start = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await tick();
    const releasing = runtime.release();
    releaseGate.resolve();
    await releasing;
    playGate.reject(new Error('late host refusal'));
    const late = await start;
    expect(late.result).toBe('rejected');
    expect(runtime.reader.snapshot().phase).toBe('idle');
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    expect(runtime.reader.receiptLog()).toEqual([]);
  });

  it('a pending stop rejection during release is rejected and cannot overwrite closed output', async () => {
    const pauseGate = gate();
    const releaseGate = gate();
    const runtime = createPlaybackRuntime(driver({
      pause: () => pauseGate.promise,
      release: () => releaseGate.promise,
    }));
    const first = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    const pause = runtime.commands.dispatch({ type: 'toggle' });
    await tick();
    expect(runtime.reader.snapshot().phase).toBe('stopping');
    const releasing = runtime.release();
    expect(runtime.reader.snapshot().message).toBe('正在释放播放器…');
    pauseGate.reject(new Error('late stop refusal'));
    const pauseReceipt = await pause;
    expect(pauseReceipt.result).toBe('rejected');
    expect(runtime.reader.receiptLog()).toEqual([first]);
    releaseGate.resolve();
    await releasing;
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    expect(runtime.reader.snapshot().phase).toBe('idle');
    expect(runtime.reader.receiptLog()).toEqual([first]);
  });
});
