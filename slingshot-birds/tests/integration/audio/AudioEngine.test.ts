import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../../src/audio/AudioEngine';
import type {
  AudioAssetProvider,
  AudioBufferLike,
  AudioContextLike,
  AudioEngineOptions,
  AudioSourceLike,
  GainNodeLike,
} from '../../../src/audio/AudioEngine';
import {
  AUDIO_ASSET_KEYS,
  BGM_KEYS,
  BGM_TRACK_ASSET_KEYS,
  SFX_KEYS,
  resolveBgmTrack,
} from '../../../src/audio/sounds';
import type { AudioSettings } from '../../../src/core/settings';
import type { BgmTrack, ReturnState } from '../../../src/core/stateMachine';
import type { TopState } from '../../../src/core/types';
import { FixedClock } from '../../../src/platform/clock';
import { createLogger } from '../../../src/platform/logger';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const externalUrlPattern = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/)/;

afterEach(() => {
  vi.unstubAllGlobals();
});

class FakeAudioParam {
  value = Number.NaN;
  readonly setCalls: Array<{ readonly value: number; readonly time: number }> = [];

  setValueAtTime(value: number, time: number): void {
    this.value = value;
    this.setCalls.push({ value, time });
  }
}

class FakeGainNode implements GainNodeLike {
  readonly gain = new FakeAudioParam();
  readonly connectedTo: unknown[] = [];

  connect(destination: unknown): unknown {
    this.connectedTo.push(destination);
    return destination;
  }
}

class FakeAudioSource implements AudioSourceLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  onended: (() => void) | null = null;
  readonly connectedTo: unknown[] = [];
  readonly started: Array<{ readonly when: number; readonly offset: number }> = [];
  readonly stops: Array<number | undefined> = [];

  connect(destination: unknown): unknown {
    this.connectedTo.push(destination);
    return destination;
  }

  start(when?: number, offset?: number): void {
    this.started.push({ when: when ?? 0, offset: offset ?? 0 });
  }

  stop(when?: number): void {
    this.stops.push(when);
  }

  emitEnded(): void {
    this.onended?.();
  }
}

class FakeAudioContext implements AudioContextLike {
  currentTime = 0;
  readonly destination: unknown = { kind: 'destination' };
  readonly gainNodes: FakeGainNode[] = [];
  readonly sources: FakeAudioSource[] = [];
  readonly decoded: ArrayBuffer[] = [];
  decodeError: Error | null = null;

  createGain(): GainNodeLike {
    const node = new FakeGainNode();
    this.gainNodes.push(node);
    return node;
  }

  createBufferSource(): AudioSourceLike {
    const source = new FakeAudioSource();
    this.sources.push(source);
    return source;
  }

  async decodeAudioData(data: ArrayBuffer): Promise<AudioBufferLike> {
    if (this.decodeError) {
      throw this.decodeError;
    }
    this.decoded.push(data);
    return { duration: 1 };
  }
}

interface RecordingAssets extends AudioAssetProvider {
  readonly requested: string[];
}

function createAssets(): RecordingAssets {
  const buffers = new Map<string, ArrayBuffer>();
  AUDIO_ASSET_KEYS.forEach((key, index) => {
    buffers.set(key, new Uint8Array([index + 1]).buffer);
  });
  const requested: string[] = [];
  return {
    requested,
    get(key: string): ArrayBuffer | undefined {
      requested.push(key);
      return buffers.get(key);
    },
  };
}

function decodedKeys(context: FakeAudioContext): Array<string | undefined> {
  return context.decoded.map((buffer) => {
    const [byte] = new Uint8Array(buffer);
    return AUDIO_ASSET_KEYS[(byte ?? 0) - 1];
  });
}

function loopSources(context: FakeAudioContext): FakeAudioSource[] {
  return context.sources.filter((source) => source.loop);
}

function nonLoopSources(context: FakeAudioContext): FakeAudioSource[] {
  return context.sources.filter((source) => !source.loop);
}

function gainNodeForSource(context: FakeAudioContext, source: FakeAudioSource): FakeGainNode {
  const gain = context.gainNodes.find((node) => source.connectedTo.includes(node));
  expect(gain).toBeDefined();
  if (!gain) {
    throw new Error('audio source is not connected to a gain node');
  }
  return gain;
}

function settingsOf(master: number, music: number, sfx: number, muted = false): AudioSettings {
  return { master, music, sfx, muted };
}

function createSilentLogger() {
  return createLogger({
    sink: { error() {}, warn() {}, info() {} },
    clock: new FixedClock(0, new Date(0).toISOString()),
  });
}

interface EngineHarness {
  readonly engine: AudioEngine;
  readonly context: FakeAudioContext;
  readonly clock: FixedClock;
  readonly assets: RecordingAssets;
  readonly contextCreations: () => number;
}

interface HarnessOptions {
  readonly clockStartMs?: number;
  readonly omitCreateContext?: boolean;
  readonly createContextError?: Error;
}

function createHarness(settings: AudioSettings, options: HarnessOptions = {}): EngineHarness {
  const clockStartMs = options.clockStartMs ?? 0;
  const clock = new FixedClock(clockStartMs, new Date(clockStartMs).toISOString());
  const context = new FakeAudioContext();
  const assets = createAssets();
  let creations = 0;
  const base: AudioEngineOptions = {
    settings,
    assets,
    clock,
    logger: createSilentLogger(),
  };
  const engine = options.omitCreateContext
    ? new AudioEngine(base)
    : new AudioEngine({
        ...base,
        createContext: () => {
          creations += 1;
          if (options.createContextError) {
            throw options.createContextError;
          }
          return context;
        },
      });
  return { engine, context, clock, assets, contextCreations: () => creations };
}

interface ManifestAudioEntry {
  readonly key: string;
  readonly path: string;
  readonly type: string;
}

describe('音频资源清单与 BGM 状态映射', () => {
  it('包含 8 类音效与 2 类 BGM，且全部映射到 manifest 中的本地音频资源', () => {
    expect(SFX_KEYS).toEqual([
      'sfx.launch',
      'sfx.collision',
      'sfx.blockDestroy',
      'sfx.pigDefeat',
      'sfx.skill',
      'sfx.button',
      'sfx.result',
      'sfx.star',
    ]);
    expect(BGM_KEYS).toEqual(['audio.bgm.menu', 'audio.bgm.level']);
    expect(BGM_TRACK_ASSET_KEYS).toEqual({
      menu: 'audio.bgm.menu',
      level: 'audio.bgm.level',
    });
    expect(AUDIO_ASSET_KEYS).toHaveLength(10);
    expect([...AUDIO_ASSET_KEYS].sort()).toEqual([...BGM_KEYS, ...SFX_KEYS].sort());

    const manifestPath = join(projectRoot, 'public', 'assets', 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ManifestAudioEntry[];
    const audioEntries = manifest.filter((entry) => entry.type === 'audio');
    const pathsByKey = new Map(audioEntries.map((entry) => [entry.key, entry.path]));

    expect([...pathsByKey.keys()].sort()).toEqual([...AUDIO_ASSET_KEYS].sort());
    for (const key of AUDIO_ASSET_KEYS) {
      const assetPath = pathsByKey.get(key);
      expect(assetPath).toBeDefined();
      expect(assetPath ?? '').not.toMatch(externalUrlPattern);
    }
  });

  it('resolveBgmTrack 覆盖全部 TopState 映射', () => {
    interface ResolveCase {
      readonly state: TopState;
      readonly context?: { readonly returnState: ReturnState };
      readonly expected: BgmTrack | null;
    }
    const cases: readonly ResolveCase[] = [
      { state: 'loading', expected: null },
      { state: 'main_menu', expected: 'menu' },
      { state: 'level_select', expected: 'menu' },
      { state: 'settings', expected: 'menu' },
      { state: 'settings', context: { returnState: 'main_menu' }, expected: 'menu' },
      { state: 'settings', context: { returnState: 'level_select' }, expected: 'menu' },
      { state: 'help', expected: 'menu' },
      { state: 'help', context: { returnState: 'level_select' }, expected: 'menu' },
      { state: 'playing', expected: 'level' },
      { state: 'paused', expected: null },
      { state: 'level_complete', expected: 'level' },
      { state: 'level_failed', expected: 'level' },
    ];

    for (const testCase of cases) {
      expect(resolveBgmTrack(testCase.state, testCase.context ?? {})).toBe(testCase.expected);
    }
    expect(new Set(cases.map((testCase) => testCase.state)).size).toBe(9);
  });

  it('paused 起源打开 settings/help 不切曲', () => {
    expect(resolveBgmTrack('settings', { returnState: 'paused' })).toBeNull();
    expect(resolveBgmTrack('help', { returnState: 'paused' })).toBeNull();
    expect(resolveBgmTrack('paused')).toBeNull();
  });
});

describe('首次手势解锁、BGM 启动与增益', () => {
  it('首次手势前不创建 AudioContext 且不播放，手势后解码并启动当前 BGM', async () => {
    const harness = createHarness(settingsOf(50, 60, 80));
    const { engine, context } = harness;

    await engine.setBgmTrack('menu');
    expect(harness.contextCreations()).toBe(0);
    expect(engine.isUnlocked).toBe(false);
    expect(context.sources).toHaveLength(0);
    expect(engine.playSfx('sfx.launch')).toBe(false);
    expect(context.sources).toHaveLength(0);

    await engine.unlock();
    expect(harness.contextCreations()).toBe(1);
    expect(engine.isUnlocked).toBe(true);
    expect(engine.currentBgmTrack).toBe('menu');
    expect(decodedKeys(context)).toContain('audio.bgm.menu');

    const bgmSources = loopSources(context);
    expect(bgmSources).toHaveLength(1);
    const bgmSource = bgmSources[0]!;
    expect(bgmSource.buffer).not.toBeNull();
    expect(bgmSource.started).toHaveLength(1);
    expect(bgmSource.started[0]!.offset).toBe(0);

    const musicGain = gainNodeForSource(context, bgmSource);
    expect(musicGain.gain.value).toBeCloseTo(0.3, 10);
    expect(musicGain.connectedTo).toContain(context.destination);

    expect(engine.playSfx('sfx.launch')).toBe(true);
    const sfxSources = nonLoopSources(context);
    expect(sfxSources).toHaveLength(1);
    const sfxGain = gainNodeForSource(context, sfxSources[0]!);
    expect(sfxGain.gain.value).toBeCloseTo(0.4, 10);
    expect(sfxGain.connectedTo).toContain(context.destination);
    expect(engine.activeSfxCount).toBe(1);

    await engine.unlock();
    expect(harness.contextCreations()).toBe(1);
    expect(loopSources(context)).toHaveLength(1);
  });

  it('静音仅将增益置 0，不修改保存值，也不停止 BGM 进度', async () => {
    const saved = Object.freeze(settingsOf(80, 60, 80, false));
    const harness = createHarness(saved);
    const { engine, context } = harness;
    context.currentTime = 5;

    await engine.setBgmTrack('level');
    await engine.unlock();
    expect(engine.playSfx('sfx.launch')).toBe(true);

    const bgmSource = loopSources(context)[0]!;
    const musicGain = gainNodeForSource(context, bgmSource);
    const sfxGain = gainNodeForSource(context, nonLoopSources(context)[0]!);
    expect(musicGain.gain.value).toBeCloseTo(0.48, 10);
    expect(sfxGain.gain.value).toBeCloseTo(0.64, 10);

    context.currentTime = 8;
    const muted = Object.freeze(settingsOf(80, 60, 80, true));
    engine.updateSettings(muted);

    expect(saved).toEqual({ master: 80, music: 60, sfx: 80, muted: false });
    expect(engine.getSettings()).toEqual({ master: 80, music: 60, sfx: 80, muted: true });
    expect(musicGain.gain.value).toBe(0);
    expect(sfxGain.gain.value).toBe(0);
    expect(bgmSource.stops).toHaveLength(0);
    expect(loopSources(context)).toHaveLength(1);
    expect(engine.playSfx('sfx.launch')).toBe(true);
    expect(sfxGain.gain.value).toBe(0);

    context.currentTime = 11;
    engine.updateSettings(saved);

    expect(musicGain.gain.value).toBeCloseTo(0.48, 10);
    expect(sfxGain.gain.value).toBeCloseTo(0.64, 10);
    expect(bgmSource.stops).toHaveLength(0);
    expect(loopSources(context)).toHaveLength(1);
    engine.pauseBgm();
    expect(engine.getBgmOffsetSeconds()).toBeCloseTo(6, 10);
  });

  it('切换 BGM 曲目时停止旧曲并启动新曲', async () => {
    const harness = createHarness(settingsOf(80, 60, 80));
    const { engine, context } = harness;

    await engine.setBgmTrack('menu');
    await engine.unlock();
    const menuSource = loopSources(context)[0]!;

    context.currentTime = 2;
    await engine.setBgmTrack('level');

    expect(engine.currentBgmTrack).toBe('level');
    expect(menuSource.stops).toHaveLength(1);
    const levelSources = loopSources(context);
    expect(levelSources).toHaveLength(2);
    const levelSource = levelSources[1]!;
    expect(levelSource.buffer).not.toBeNull();
    expect(levelSource.started).toHaveLength(1);
    expect(levelSource.started[0]!.offset).toBe(0);
    expect(decodedKeys(context)).toContain('audio.bgm.level');
  });
});

describe('BGM 暂停与续播', () => {
  it('暂停记录 offset，续播从记录位置开始，重复暂停累积 offset', async () => {
    const harness = createHarness(settingsOf(80, 60, 80));
    const { engine, context } = harness;
    context.currentTime = 10;

    await engine.setBgmTrack('level');
    await engine.unlock();
    const firstSource = loopSources(context)[0]!;
    expect(firstSource.started).toHaveLength(1);
    expect(firstSource.started[0]!.offset).toBe(0);

    context.currentTime = 12.5;
    engine.pauseBgm();
    expect(firstSource.stops).toHaveLength(1);
    expect(engine.getBgmOffsetSeconds()).toBeCloseTo(2.5, 10);

    context.currentTime = 20;
    await engine.resumeBgm();
    const afterResume = loopSources(context);
    expect(afterResume).toHaveLength(2);
    const secondSource = afterResume[1]!;
    expect(secondSource.started).toHaveLength(1);
    expect(secondSource.started[0]!.offset).toBeCloseTo(2.5, 10);

    context.currentTime = 21.5;
    engine.pauseBgm();
    expect(secondSource.stops).toHaveLength(1);
    expect(engine.getBgmOffsetSeconds()).toBeCloseTo(4, 10);
  });

  it('从 paused 起源进入 settings/help 不触发 BGM 切换', async () => {
    const harness = createHarness(settingsOf(80, 60, 80));
    const { engine, context } = harness;

    await engine.setBgmTrack('level');
    await engine.unlock();
    context.currentTime = 3;
    engine.pauseBgm();

    const settingsTrack = resolveBgmTrack('settings', { returnState: 'paused' });
    const helpTrack = resolveBgmTrack('help', { returnState: 'paused' });
    expect(settingsTrack).toBeNull();
    expect(helpTrack).toBeNull();
    if (settingsTrack !== null) {
      await engine.setBgmTrack(settingsTrack);
    }
    if (helpTrack !== null) {
      await engine.setBgmTrack(helpTrack);
    }

    expect(engine.currentBgmTrack).toBe('level');
    expect(loopSources(context)).toHaveLength(1);
    expect(context.sources).toHaveLength(1);
  });
});

describe('碰撞音效节流与并发上限', () => {
  it('碰撞音效 50 ms 节流：49 ms 丢弃、50 ms 播放', async () => {
    const harness = createHarness(settingsOf(80, 60, 80), { clockStartMs: 1000 });
    const { engine, context, clock } = harness;

    await engine.unlock();
    expect(engine.playSfx('sfx.collision')).toBe(true);
    expect(context.sources).toHaveLength(1);

    clock.advance(49);
    expect(engine.playSfx('sfx.collision')).toBe(false);
    expect(context.sources).toHaveLength(1);

    expect(engine.playSfx('sfx.launch')).toBe(true);
    expect(context.sources).toHaveLength(2);

    clock.advance(1);
    expect(engine.playSfx('sfx.collision')).toBe(true);
    expect(context.sources).toHaveLength(3);
  });

  it('音效并发上限 8：第 9 个丢弃，结束后释放名额', async () => {
    const harness = createHarness(settingsOf(80, 60, 80), { clockStartMs: 2000 });
    const { engine, context } = harness;

    await engine.unlock();
    for (const key of SFX_KEYS) {
      expect(engine.playSfx(key)).toBe(true);
    }
    expect(context.sources).toHaveLength(8);
    expect(engine.activeSfxCount).toBe(8);

    expect(engine.playSfx('sfx.launch')).toBe(false);
    expect(context.sources).toHaveLength(8);
    expect(engine.activeSfxCount).toBe(8);

    context.sources[0]!.emitEnded();
    expect(engine.activeSfxCount).toBe(7);
    expect(engine.playSfx('sfx.launch')).toBe(true);
    expect(context.sources).toHaveLength(9);
    expect(engine.activeSfxCount).toBe(8);
  });
});

describe('解码或上下文失败时静默降级', () => {
  it('AudioContext 构造失败时 unlock 与播放静默降级', async () => {
    const harness = createHarness(settingsOf(80, 60, 80), {
      createContextError: new Error('AudioContext unavailable'),
    });
    const { engine, context } = harness;

    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.isUnlocked).toBe(false);
    expect(() => engine.playSfx('sfx.launch')).not.toThrow();
    expect(engine.playSfx('sfx.launch')).toBe(false);
    await expect(engine.setBgmTrack('menu')).resolves.toBeUndefined();
    expect(context.sources).toHaveLength(0);
  });

  it('无 AudioContext 能力时静默降级', async () => {
    vi.stubGlobal('AudioContext', undefined);
    vi.stubGlobal('webkitAudioContext', undefined);
    const harness = createHarness(settingsOf(80, 60, 80), { omitCreateContext: true });
    const { engine } = harness;

    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(engine.isUnlocked).toBe(false);
    expect(engine.playSfx('sfx.launch')).toBe(false);
    await expect(engine.resumeBgm()).resolves.toBeUndefined();
    expect(() => engine.pauseBgm()).not.toThrow();
  });

  it('解码失败时静默降级，不抛出且不播放', async () => {
    const harness = createHarness(settingsOf(80, 60, 80));
    const { engine, context } = harness;
    context.decodeError = new Error('decodeAudioData failed');

    await engine.setBgmTrack('menu');
    await expect(engine.unlock()).resolves.toBeUndefined();
    expect(context.sources).toHaveLength(0);
    expect(() => engine.playSfx('sfx.launch')).not.toThrow();
    expect(engine.playSfx('sfx.launch')).toBe(false);
    expect(engine.playSfx('sfx.collision')).toBe(false);
    expect(engine.activeSfxCount).toBe(0);
    await expect(engine.resumeBgm()).resolves.toBeUndefined();
  });
});

describe('无外部 URL 请求', () => {
  it('完整音频流程只使用本地资源 key，不发起外部 URL 请求', async () => {
    const fetchSpy = vi.fn(async (url: string): Promise<Response> => {
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchSpy);
    const harness = createHarness(settingsOf(80, 60, 80));
    const { engine, context, assets } = harness;

    await engine.setBgmTrack('menu');
    await engine.unlock();
    for (const key of SFX_KEYS) {
      engine.playSfx(key);
    }
    context.currentTime = 4;
    engine.pauseBgm();
    await engine.resumeBgm();
    await engine.setBgmTrack('level');

    for (const call of fetchSpy.mock.calls) {
      const url = String(call[0]);
      expect(url).not.toMatch(externalUrlPattern);
    }
    expect(assets.requested.length).toBeGreaterThan(0);
    for (const key of assets.requested) {
      expect(AUDIO_ASSET_KEYS).toContain(key);
      expect(key).not.toMatch(externalUrlPattern);
    }
  });
});
