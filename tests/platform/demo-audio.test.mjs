// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { DemoAudio } from '../../src/platform/audio/DemoAudio';
import { createPlaybackRuntime } from '../../src/app/playback';
import { AudioDecor, deferred, tick, until } from '../helpers/player-matrix';

/** Controlled global HTMLAudioElement host in a Node (non-browser) environment. */
class ControlledAudioElement {
  static failNextPlay = 0;
  static created = [];
  static log = [];
  paused = true;
  currentTime = 0;
  volume = 1;
  muted = false;
  error = null;
  src = '';
  loaded = false;
  constructor() { ControlledAudioElement.created.push(this); }
  play() {
    ControlledAudioElement.log.push('play');
    if (ControlledAudioElement.failNextPlay > 0) {
      ControlledAudioElement.failNextPlay--;
      return Promise.reject(new Error('受控原生播放失败'));
    }
    this.paused = false;
    return Promise.resolve();
  }
  pause() { ControlledAudioElement.log.push('pause'); this.paused = true; }
  load() { this.loaded = true; ControlledAudioElement.log.push('load'); }
  removeAttribute(name) { if (name === 'src') this.src = ''; }
}

describe('DemoAudio actual adapter under a controlled global HTMLAudioElement', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'HTMLAudioElement');
  function install() {
    ControlledAudioElement.failNextPlay = 0;
    ControlledAudioElement.created = [];
    ControlledAudioElement.log = [];
    Object.defineProperty(globalThis, 'HTMLAudioElement', { configurable: true, value: ControlledAudioElement });
  }
  afterEach(() => {
    if (previous) Object.defineProperty(globalThis, 'HTMLAudioElement', previous);
    else Reflect.deleteProperty(globalThis, 'HTMLAudioElement');
  });

  it('constructs the real adapter in Node, preserves decorator delegation and original receipts', async () => {
    install();
    const audio = new DemoAudio();
    expect(audio.element).toBeInstanceOf(ControlledAudioElement);
    const hooks = { calls: [] };
    const decor = new AudioDecor(audio, {
      beforePlay: async () => { hooks.calls.push('before-play'); },
      afterPause: async () => { hooks.calls.push('after-pause'); },
    });
    const runtime = createPlaybackRuntime(decor);
    const started = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(started.result).toBe('accepted');
    expect(audio.element.paused).toBe(false);
    const paused = await runtime.commands.dispatch({ type: 'toggle' });
    expect(paused.result).toBe('accepted');
    expect(paused.projection.phase).toBe('idle');
    expect(audio.element.paused).toBe(true);
    expect(hooks.calls).toEqual(['before-play', 'after-pause']);
    expect(decor.calls).toEqual(expect.arrayContaining(['state', ['play', 0], 'pause']));
    expect(runtime.reader.receiptLog()).toEqual([started, paused]);
    expect(runtime.reader.snapshot()).toBe(paused.projection);
    await runtime.release();
    expect(audio.element.paused).toBe(true);
    expect(audio.element.loaded).toBe(true);
  });

  it('maps a native play refusal to a rejected receipt and allows retry; pending release rejects new starts', async () => {
    install();
    ControlledAudioElement.failNextPlay = 1;
    const audio = new DemoAudio();
    const releaseGate = deferred();
    const decor = new AudioDecor(audio, { beforeRelease: async () => { await releaseGate.promise; } });
    const runtime = createPlaybackRuntime(decor);
    const failed = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(failed.result).toBe('rejected');
    expect(failed.projection).toMatchObject({ phase: 'error', failedId: 'golden-hour', trackId: null });
    const retry = await runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    expect(retry.result).toBe('accepted');
    expect(runtime.reader.receiptLog()).toEqual(expect.arrayContaining([failed, retry]));
    const releasing = runtime.release();
    await tick();
    expect(runtime.reader.snapshot().message).toBe('正在释放播放器…');
    const during = await runtime.commands.dispatch({ type: 'start', trackId: 'blue-hour' });
    expect(during.result).toBe('rejected');
    releaseGate.resolve();
    await releasing;
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    expect(runtime.reader.receiptLog()).toEqual([failed, retry]);
  });

  it('a release before an in-flight play settles cancels it without logging a late receipt', async () => {
    install();
    let playGate;
    const Original = ControlledAudioElement;
    class DeferredAudio extends Original {
      play() {
        ControlledAudioElement.log.push('play');
        playGate = deferred();
        return playGate.promise.then(() => { this.paused = false; });
      }
    }
    Object.defineProperty(globalThis, 'HTMLAudioElement', { configurable: true, value: DeferredAudio });
    const audio = new DemoAudio();
    const runtime = createPlaybackRuntime(audio);
    const pending = runtime.commands.dispatch({ type: 'start', trackId: 'golden-hour' });
    await until(() => playGate !== undefined, 'element play pending');
    const releasing = runtime.release();
    await releasing;
    playGate.reject(new Error('late native refusal'));
    const late = await pending;
    expect(late.result).toBe('rejected');
    expect(runtime.reader.snapshot().message).toBe('播放器已释放，请重新开始试听');
    expect(runtime.reader.receiptLog()).toEqual([]);
  });
});
