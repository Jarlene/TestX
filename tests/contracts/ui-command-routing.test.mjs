// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createPlaybackRuntime } from '../../src/app/playback';
import { CollectionCommands, PlaybackCommands } from '../../src/app/commands';
import { CollectionController } from '../../src/domain/collection';
import { PlaybackEventChannel, validateCollectionAnswer, validatePlaybackAnswer } from '../../src/contracts/events';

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

describe('independent public consumers, envelopes and failure identity', () => {
  it('two channels on one assembly keep independent sequences, request ids and original receipts', async () => {
    const runtime = createPlaybackRuntime(driver());
    const secondary = new PlaybackEventChannel(runtime.events, 'ui-secondary');
    const first = await runtime.commands.send({ type: 'start', trackId: 'golden-hour' });
    const second = await secondary.send({ type: 'volume', value: 0.3 });
    expect(first.sequence).toBe(1);
    expect(second.sequence).toBe(1);
    expect(first.requestId).toBe('primary:1');
    expect(second.requestId).toBe('ui-secondary:1');
    expect(first.requestId).not.toBe(second.requestId);
    const firstReceipt = validatePlaybackAnswer(first.answer, first.sequence, first.requestId);
    const secondReceipt = validatePlaybackAnswer(second.answer, second.sequence, second.requestId);
    expect(firstReceipt.actionId).toBe('player-1');
    expect(secondReceipt.actionId).toBe('player-2');
    expect(second.answer.scope).toBe('player');
    expect(second.answer.failedId).toBeNull();
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([firstReceipt, secondReceipt]));
    expect(runtime.reader.snapshot()).toBe(secondReceipt.projection);
    // A duplicate sequence on one channel is rejected without mutating state or the other channel.
    await expect(runtime.events.send({
      scope: 'player', channelId: 'ui-secondary', requestId: 'ui-secondary:1', sequence: 1,
      event: { type: 'player', intent: { type: 'mute' } },
    })).rejects.toThrow('重复或过时的公开事件序号');
    expect(runtime.reader.snapshot().muted).toBe(false);
    const third = await secondary.send({ type: 'mute' });
    expect(third.sequence).toBe(2);
    expect(validatePlaybackAnswer(third.answer, third.sequence, third.requestId).result).toBe('accepted');
    expect(runtime.reader.snapshot().muted).toBe(true);
    await runtime.release();
  });

  it('rejects tampered failure identity, projection drift, wrong request correlation and malformed intents', async () => {
    const failing = createPlaybackRuntime(driver({ play: () => Promise.reject(new Error('受控拒绝')) }));
    const failed = await failing.commands.send({ type: 'start', trackId: 'golden-hour' });
    expect(failed.answer.failedId).toBe('golden-hour');
    expect(failed.answer.receipt.projection).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    expect(validatePlaybackAnswer(failed.answer, failed.sequence, failed.requestId).result).toBe('rejected');
    expect(() => validatePlaybackAnswer({ ...failed.answer, failedId: 'blue-hour' }, failed.sequence, failed.requestId))
      .toThrow('无效的公开事件回执');
    expect(() => validatePlaybackAnswer({ ...failed.answer, requestId: 'wrong:1' }, failed.sequence, failed.requestId))
      .toThrow('无效的公开事件回执');
    expect(() => validatePlaybackAnswer({
      ...failed.answer, projection: { ...failed.answer.projection, phase: 'idle' },
    }, failed.sequence, failed.requestId)).toThrow('无效的公开事件回执');
    await failing.release();

    const runtime = createPlaybackRuntime(driver());
    await expect(runtime.commands.send({ type: 'bogus' })).rejects.toThrow('无效的公开播放意图');
    const before = runtime.reader.snapshot();
    await expect(runtime.events.send({
      scope: 'player', channelId: 'primary', sequence: 1, event: { type: 'bogus' },
    })).rejects.toThrow('无效的公开播放事件');
    await expect(runtime.events.send({
      scope: 'player', channelId: 'primary', sequence: 1, event: { type: 'player', intent: { type: 'bogus' } },
    })).rejects.toThrow('无效的公开播放事件');
    await expect(runtime.events.send({
      scope: 'collection', channelId: 'primary', sequence: 1, event: { type: 'read' },
    })).rejects.toThrow('无效的公开播放事件');
    expect(runtime.reader.snapshot()).toBe(before);
    // Malformed envelopes did not consume the legitimate sequence.
    const valid = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(valid.result).toBe('accepted');
    await runtime.release();
  });
});

describe('collection public command routing with real writer and controlled storage', () => {
  function storage(initial = null) {
    const value = { text: initial, writes: 0, fail: false };
    return {
      value,
      read: () => value.text,
      write: text => { value.writes++; if (value.fail) throw new Error('quota'); value.text = text; return true; },
    };
  }
  function setup(initial = null) {
    const disk = storage(initial);
    const writer = new CollectionController(disk);
    const commands = new CollectionCommands(writer);
    return { disk, writer, commands };
  }
  const base = (actionId, extra) => ({
    actionId, expectedUserRevision: 0, ...extra,
  });

  it('routes favorite/unfavorite with original action, scope, version and write isolation', async () => {
    const { disk, writer, commands } = setup();
    const favorite = await commands.dispatch(base('c-1', { kind: 'favorite', scope: 'favorites', targetId: 'golden-hour' }));
    expect(favorite).toMatchObject({
      actionId: 'c-1', kind: 'collection', domain: 'collection', scope: 'favorites',
      version: 1, result: 'accepted',
    });
    expect(disk.value.writes).toBe(1);
    expect(writer.snapshot().songs).toEqual(['golden-hour']);

    const replay = await commands.dispatch(base('c-2', {
      kind: 'favorite', scope: 'favorites', targetId: 'golden-hour', expectedUserRevision: 1,
    }));
    expect(replay).toMatchObject({ actionId: 'c-2', result: 'no-change', version: 1 });
    expect(disk.value.writes).toBe(1);

    const stale = await commands.dispatch(base('c-3', {
      kind: 'unfavorite', scope: 'favorites', targetId: 'golden-hour', expectedUserRevision: 0,
    }));
    expect(stale).toMatchObject({ actionId: 'c-3', result: 'rejected', reason: 'versionConflict', version: 1 });
    expect(disk.value.writes).toBe(1);

    const wrongScope = await commands.dispatch(base('c-4', {
      kind: 'favorite', scope: 'preferences', targetId: 'golden-hour', expectedUserRevision: 1,
    }));
    expect(wrongScope).toMatchObject({ result: 'rejected', reason: 'invalidScope', version: 1 });

    const unknown = await commands.dispatch(base('c-5', {
      kind: 'favorite', scope: 'both', targetId: 'missing-track', expectedUserRevision: 1,
    }));
    expect(unknown).toMatchObject({ result: 'rejected', reason: 'unknownTarget', version: 1 });

    const unfavorite = await commands.dispatch(base('c-6', {
      kind: 'unfavorite', scope: 'both', targetId: 'golden-hour', expectedUserRevision: 1,
    }));
    expect(unfavorite).toMatchObject({ actionId: 'c-6', scope: 'both', result: 'accepted', version: 2 });
    expect(writer.snapshot().songs).toEqual([]);
    expect(disk.value.writes).toBe(2);

    const noop = await commands.dispatch(base('c-7', {
      kind: 'unfavorite', scope: 'favorites', targetId: 'golden-hour', expectedUserRevision: 2,
    }));
    expect(noop).toMatchObject({ result: 'no-change', version: 2 });
    expect(disk.value.writes).toBe(2);
  });

  it('routes setPreference and clearAll by scope, rejects bad values and failed writes without drift', async () => {
    const { disk, writer, commands } = setup();
    await commands.dispatch(base('p-1', { kind: 'favorite', scope: 'favorites', targetId: 'blue-hour' }));
    const volume = await commands.dispatch(base('p-2', {
      kind: 'setPreference', scope: 'preferences', expectedUserRevision: 1, value: { volume: 0.3 },
    }));
    expect(volume).toMatchObject({ actionId: 'p-2', scope: 'preferences', result: 'accepted', version: 2 });
    expect(writer.snapshot().preferences.volume).toBe(0.3);
    const same = await commands.dispatch(base('p-3', {
      kind: 'setPreference', scope: 'both', expectedUserRevision: 2, value: { volume: 0.3 },
    }));
    expect(same).toMatchObject({ result: 'no-change', version: 2 });
    const badValue = await commands.dispatch(base('p-4', {
      kind: 'setPreference', scope: 'preferences', expectedUserRevision: 2, value: { volume: 2 },
    }));
    expect(badValue).toMatchObject({ result: 'rejected', reason: 'invalidInput', version: 2 });
    const wrongScope = await commands.dispatch(base('p-5', {
      kind: 'setPreference', scope: 'favorites', expectedUserRevision: 2, value: { reduceMotion: true },
    }));
    expect(wrongScope).toMatchObject({ result: 'rejected', reason: 'invalidScope', version: 2 });
    const motion = await commands.dispatch(base('p-6', {
      kind: 'setPreference', scope: 'preferences', expectedUserRevision: 2, value: { reduceMotion: true },
    }));
    expect(motion).toMatchObject({ result: 'accepted', version: 3 });

    disk.value.fail = true;
    const failedWrite = await commands.dispatch(base('p-7', {
      kind: 'setPreference', scope: 'preferences', expectedUserRevision: 3, value: { soundEffect: 'subtle' },
    }));
    expect(failedWrite).toMatchObject({ result: 'rejected', reason: 'writeFailed', version: 3 });
    expect(writer.snapshot().preferences.soundEffect).toBe('loud');
    disk.value.fail = false;

    // Favorites-only clear keeps preferences; then preferences clear restores defaults.
    const clearFavorites = await commands.dispatch(base('p-8', {
      kind: 'clearAll', scope: 'favorites', expectedUserRevision: 3,
    }));
    expect(clearFavorites).toMatchObject({ result: 'accepted', version: 4 });
    expect(writer.snapshot().songs).toEqual([]);
    expect(writer.snapshot().preferences.volume).toBe(0.3);
    expect(writer.snapshot().preferences.reduceMotion).toBe(true);
    const clearPrefs = await commands.dispatch(base('p-9', {
      kind: 'clearAll', scope: 'preferences', expectedUserRevision: 4,
    }));
    expect(clearPrefs).toMatchObject({ result: 'accepted', version: 5 });
    expect(writer.snapshot().preferences).toEqual({ volume: 0.65, soundEffect: 'loud', reduceMotion: false });
    const emptyClear = await commands.dispatch(base('p-10', {
      kind: 'clearAll', scope: 'both', expectedUserRevision: 5,
    }));
    expect(emptyClear).toMatchObject({ result: 'no-change', version: 5 });
    expect(disk.value.writes).toBe(6);
  });

  it('unavailable storage rejects without writes and malformed envelopes are rejected before dispatch', async () => {
    const bad = setup('{"songs":"not-list"}');
    const unavailable = await bad.commands.dispatch(base('u-1', {
      kind: 'favorite', scope: 'favorites', targetId: 'golden-hour',
    }));
    expect(unavailable).toMatchObject({ result: 'rejected', reason: 'storageUnavailable' });
    expect(bad.disk.value.writes).toBe(0);
    await expect(bad.commands.send(base('', { kind: 'favorite', scope: 'favorites', targetId: 'golden-hour' })))
      .rejects.toThrow('无效的公开收藏意图');
    await expect(bad.commands.send(base('u-2', { kind: 'favorite', scope: 'favorites', targetId: 'golden-hour', value: 1 })))
      .rejects.toThrow('无效的公开收藏意图');
    const ok = setup();
    const sent = await ok.commands.send(base('u-3', {
      kind: 'setPreference', scope: 'preferences', value: { soundEffect: 'subtle' },
    }));
    expect(sent.sequence).toBe(1);
    expect(validateCollectionAnswer(sent.answer, sent.sequence, sent.requestId)).toBe(sent.answer.receipt);
    expect(sent.answer.receipt).toMatchObject({ actionId: 'u-3', scope: 'preferences', result: 'accepted' });
    expect(() => validateCollectionAnswer({ ...sent.answer, requestId: 'wrong:1' }, sent.sequence, sent.requestId))
      .toThrow('无效的公开收藏回执');
    expect(() => validateCollectionAnswer({ ...sent.answer, result: 'rejected' }, sent.sequence, sent.requestId))
      .toThrow('无效的公开收藏回执');
    expect(ok.disk.value.writes).toBe(1);
  });
});
