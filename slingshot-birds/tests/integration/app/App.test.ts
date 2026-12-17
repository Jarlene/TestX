import { describe, expect, it } from 'vitest';
import {
  createApp,
  type AppAudio,
  type AppOptions,
  type AppRenderer,
  type AppResources,
  type AppWindowLike,
  type VisibilityDocumentLike,
} from '../../../src/app/App';
import type { AppUi, UiRenderState } from '../../../src/app/BrowserUi';
import {
  DebugPort,
  createTestDriver,
  exposeDebugPort,
  exposeTestDriver,
  resolveDebugExposure,
} from '../../../src/app/DebugPort';
import type { ChapterLoader } from '../../../src/app/LevelController';
import type { GameSessionState, SaveData } from '../../../src/app/GameSession';
import type { BgmTrack } from '../../../src/core/stateMachine';
import { SAVE_KEYS } from '../../../src/core/saveSchema';
import type { AudioSettings } from '../../../src/core/settings';
import type { SettingsPatch } from '../../../src/ui/views/SettingsView';
import { FixedClock } from '../../../src/platform/clock';
import type { ErrorEventListener, ErrorEventTarget } from '../../../src/platform/errors';
import type {
  ResourceFailure,
  ResourceLoadResult,
  ResourceProgress,
} from '../../../src/platform/resources';
import type { StoragePort } from '../../../src/platform/storage';
import {
  type ViewportChangeListener,
  type ViewportMetrics,
  type ViewportPort,
} from '../../../src/platform/viewport';
import { CollectingLogger } from '../../fixtures/fakes';
import {
  APP_LEVEL_FIXTURES,
  RecordingChapterLoader,
  levelChapters,
} from '../../fixtures/appFixtures';
import { FIXED_NOW_ISO } from '../../fixtures/saveFixtures';
import { applyResetProgress } from '../../../src/core/scoring';
import type { LevelId } from '../../../src/core/levelOrder';

const FIXED_ISO = FIXED_NOW_ISO;

type Log = string[];

function defaultSettings() {
  return {
    masterVolume: 80,
    musicVolume: 60,
    sfxVolume: 80,
    muted: false,
    trajectoryPreview: true,
  };
}

function makeSave(overrides: Partial<SaveData> = {}): SaveData {
  return {
    schemaVersion: 1,
    unlockedLevelId: '1-1',
    levels: {},
    settings: defaultSettings(),
    tutorial: { introSeen: true, abilityTipsSeen: [] },
    ...overrides,
  };
}

class FakeStorage implements StoragePort {
  readonly data = new Map<string, string>();
  getCalls = 0;
  setCalls = 0;

  constructor(private readonly log?: Log) {}

  getItem(key: string): string | null {
    this.getCalls += 1;
    this.log?.push('storage:get');
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.setCalls += 1;
    this.log?.push('storage:set');
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }

  seed(save: SaveData = makeSave()): void {
    this.data.set(SAVE_KEYS.main, JSON.stringify(save));
  }

  readMainJson(): SaveData {
    const raw = this.data.get(SAVE_KEYS.main);
    if (raw === undefined) {
      throw new Error('save is missing');
    }
    return JSON.parse(raw) as SaveData;
  }
}

class FakeResources implements AppResources {
  loadCalls = 0;
  failures: ResourceFailure[] = [];
  private pending: ((result: ResourceLoadResult) => void) | null = null;
  holdNext = false;

  constructor(private readonly log?: Log) {}

  loadFirst(onProgress: (progress: ResourceProgress) => void): Promise<ResourceLoadResult> {
    this.loadCalls += 1;
    this.log?.push('resources:loadFirst');
    onProgress({ phase: 'first', loaded: 0, total: 1, percent: 0 });
    if (this.holdNext) {
      this.holdNext = false;
      return new Promise<ResourceLoadResult>((resolve) => {
        this.pending = resolve;
      });
    }
    return Promise.resolve(this.result());
  }

  complete(failures: ResourceFailure[] = []): void {
    this.failures = failures;
    const result = this.result();
    const pending = this.pending;
    this.pending = null;
    pending?.(result);
  }

  get(): unknown {
    return undefined;
  }

  private result(): ResourceLoadResult {
    if (this.failures.length > 0) {
      return {
        phase: 'first',
        progress: { phase: 'first', loaded: 0, total: 1, percent: 0 },
        failures: [...this.failures],
      };
    }
    return {
      phase: 'first',
      progress: { phase: 'first', loaded: 1, total: 1, percent: 100 },
      failures: [],
    };
  }
}

class FakeUi implements AppUi {
  mounted = false;
  renders: UiRenderState[] = [];
  last: UiRenderState | null = null;
  private lastTag = '';

  constructor(private readonly log?: Log) {}

  mount(): void {
    this.mounted = true;
    this.log?.push('ui:mount');
  }

  render(state: UiRenderState): void {
    this.last = state;
    this.renders.push(state);
    const tag = `render:${state.session.topState}${state.loading.failed ? ':failed' : ''}`;
    if (this.log && this.lastTag !== tag) {
      this.lastTag = tag;
      this.log?.push(tag);
    }
  }

  destroy(): void {
    this.mounted = false;
  }
}

class FakeErrorTarget implements ErrorEventTarget {
  readonly listeners = new Map<string, Set<ErrorEventListener>>();
  readonly added: string[] = [];
  private readonly log: Log | undefined;

  constructor(log?: Log) {
    this.log = log;
  }

  addEventListener(type: string, listener: ErrorEventListener): void {
    const bucket = this.listeners.get(type) ?? new Set<ErrorEventListener>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
    this.added.push(type);
    this.log?.push(`error-target:add:${type}`);
  }

  removeEventListener(type: string, listener: ErrorEventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }
}

class FakeWindow implements AppWindowLike, ErrorEventTarget {
  readonly innerWidth = 1280;
  readonly innerHeight = 720;
  readonly devicePixelRatio = 1;
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  constructor(private readonly log?: Log) {}

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const bucket = this.listeners.get(type) ?? new Set<(event: unknown) => void>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
    this.log?.push(`window:add:${type}`);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
}

class FakeViewport implements ViewportPort {
  private current: ViewportMetrics;
  private readonly listeners = new Set<ViewportChangeListener>();

  constructor(initial: ViewportMetrics = { width: 1280, height: 720, dpr: 1, isPortrait: false }) {
    this.current = initial;
  }

  getMetrics(): ViewportMetrics {
    return this.current;
  }

  onChange(callback: ViewportChangeListener): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  getFullscreenSupport(): null {
    return null;
  }

  emit(metrics: ViewportMetrics): void {
    this.current = metrics;
    for (const listener of [...this.listeners]) {
      listener(metrics);
    }
  }
}

class FakeDocument implements VisibilityDocumentLike {
  hidden = false;
  visibilityState = 'visible';
  readonly listeners = new Map<string, Set<() => void>>();

  getElementById(): unknown {
    return null;
  }

  addEventListener(type: string, listener: () => void): void {
    const bucket = this.listeners.get(type) ?? new Set<() => void>();
    bucket.add(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.visibilityState = hidden ? 'hidden' : 'visible';
    for (const listener of [...(this.listeners.get('visibilitychange') ?? [])]) {
      listener();
    }
  }
}

class FakeAudio implements AppAudio {
  currentBgmTrack: BgmTrack | null = null;
  unlocked = false;
  pausedCount = 0;
  resumedCount = 0;
  readonly trackHistory: (BgmTrack | null)[] = [];
  readonly settingsHistory: AudioSettings[] = [];
  readonly sfx: string[] = [];

  unlock(): Promise<void> {
    this.unlocked = true;
    return Promise.resolve();
  }

  setBgmTrack(track: BgmTrack | null): Promise<void> {
    this.currentBgmTrack = track;
    this.trackHistory.push(track);
    return Promise.resolve();
  }

  pauseBgm(): void {
    this.pausedCount += 1;
  }

  resumeBgm(): Promise<void> {
    this.resumedCount += 1;
    return Promise.resolve();
  }

  updateSettings(settings: AudioSettings): void {
    this.settingsHistory.push(settings);
  }

  playSfx(key: string): boolean {
    this.sfx.push(key);
    return true;
  }
}

class FakeRenderer implements AppRenderer {
  resizeCount = 0;
  frameCount = 0;

  resize(): void {
    this.resizeCount += 1;
  }

  renderFrame(): void {
    this.frameCount += 1;
  }
}

interface HarnessConfig {
  readonly log?: Log;
  readonly seed?: SaveData | null;
  readonly window?: FakeWindow;
  readonly useRealViewport?: boolean;
  readonly viewport?: FakeViewport;
  readonly document?: FakeDocument;
  readonly errorTarget?: FakeErrorTarget;
  readonly resources?: FakeResources;
  readonly audio?: FakeAudio;
  readonly renderer?: FakeRenderer;
  readonly chapterLoader?: ChapterLoader;
  readonly clock?: FixedClock;
  readonly ui?: FakeUi;
  readonly logger?: CollectingLogger;
  readonly storage?: FakeStorage;
}

class Harness {
  app: ReturnType<typeof createApp> | null = null;

  constructor(
    readonly log: Log,
    readonly storage: FakeStorage,
    readonly resources: FakeResources,
    readonly ui: FakeUi,
    readonly viewport: FakeViewport,
    readonly doc: FakeDocument,
    readonly errorTarget: FakeErrorTarget,
    readonly audio: FakeAudio,
    readonly renderer: FakeRenderer,
    readonly logger: CollectingLogger,
    readonly clock: FixedClock,
    readonly loader: ChapterLoader,
    readonly options: AppOptions,
  ) {}

  create(): ReturnType<typeof createApp> {
    this.app = createApp(this.options);
    return this.app;
  }

  async start(): Promise<ReturnType<typeof createApp>> {
    const app = this.create();
    await app.start();
    return app;
  }

  async enterLevel(levelId: LevelId = '1-1'): Promise<ReturnType<typeof createApp>> {
    const app = this.app ?? (await this.start());
    if (app.getSession()?.topState === 'main_menu') {
      app.startGame();
    }
    const entered = await app.selectLevel(levelId);
    expect(entered).toBe(true);
    return app;
  }
}

function createHarness(config: HarnessConfig = {}): Harness {
  const log: Log = config.log ?? [];
  const storage = new FakeStorage(log);
  if (config.seed !== null) {
    storage.seed(config.seed ?? makeSave());
  }
  const resources = config.resources ?? new FakeResources(log);
  const ui = config.ui ?? new FakeUi(log);
  const viewport = config.viewport ?? new FakeViewport();
  const doc = config.document ?? new FakeDocument();
  const errorTarget = config.errorTarget ?? new FakeErrorTarget(log);
  const audio = config.audio ?? new FakeAudio();
  const renderer = config.renderer ?? new FakeRenderer();
  const logger = config.logger ?? new CollectingLogger();
  const clock = config.clock ?? new FixedClock(1_700_000_000_000, FIXED_ISO);
  const level = APP_LEVEL_FIXTURES.nextBird;
  const loader = config.chapterLoader ?? new RecordingChapterLoader(levelChapters(level));
  const baseOptions: AppOptions = {
    logger,
    clock,
    storage,
    resources,
    ui,
    audio,
    renderer,
    chapterLoader: loader,
    ...(config.window !== undefined && config.useRealViewport === true
      ? { window: config.window }
      : { viewport, document: doc, errorTarget }),
    ...(config.window !== undefined && config.useRealViewport !== true
      ? { window: config.window }
      : {}),
  };
  const options: AppOptions = baseOptions;
  return new Harness(
    log,
    storage,
    resources,
    ui,
    viewport,
    doc,
    errorTarget,
    audio,
    renderer,
    logger,
    clock,
    loader,
    options,
  );
}

function errorPromptState(app: ReturnType<typeof createApp>): GameSessionState {
  const state = app.getSession()?.getState();
  if (!state) {
    throw new Error('session is missing');
  }
  return state;
}

function posBefore(log: Log, token: string): number {
  const index = log.indexOf(token);
  expect(index, `缺少启动日志 ${token}: ${JSON.stringify(log)}`).toBeGreaterThanOrEqual(0);
  return index;
}

describe('App 启动流程与首屏加载', () => {
  it('启动顺序：错误处理先于平台端口，平台端口先于存档读取，首屏加载先于 loading/main_menu', async () => {
    const log: Log = [];
    const fakeWindow = new FakeWindow(log);
    const harness = createHarness({ log, window: fakeWindow, useRealViewport: true });
    const app = await harness.start();

    expect(app.getSession()?.topState).toBe('main_menu');
    expect(harness.ui.mounted).toBe(true);
    expect(harness.ui.last?.session.topState).toBe('main_menu');
    expect(harness.resources.loadCalls).toBe(1);
    expect(harness.storage.getCalls).toBeGreaterThanOrEqual(1);

    const errorAdd = posBefore(log, 'window:add:error');
    const rejectionAdd = posBefore(log, 'window:add:unhandledrejection');
    const resizeAdd = posBefore(log, 'window:add:resize');
    const storageGet = posBefore(log, 'storage:get');
    const resourceLoad = posBefore(log, 'resources:loadFirst');
    const loadingRender = posBefore(log, 'render:loading');
    const menuRender = posBefore(log, 'render:main_menu');
    expect(errorAdd).toBeLessThan(rejectionAdd);
    expect(errorAdd).toBeLessThan(resizeAdd);
    expect(resizeAdd).toBeLessThan(storageGet);
    expect(storageGet).toBeLessThan(resourceLoad);
    expect(resourceLoad).toBeLessThan(loadingRender);
    expect(loadingRender).toBeLessThan(menuRender);
    expect(harness.errorTarget.added).toEqual([]);
  });

  it('首屏加载失败进入 loading 失败态且不进入 main_menu，重试成功后进入 main_menu', async () => {
    const harness = createHarness();
    harness.resources.failures = [
      { phase: 'first', resourceKey: 'world.background', message: 'HTTP 500' },
    ];
    const app = await harness.start();

    expect(app.getSession()?.topState).toBe('loading');
    expect(app.getSession()?.errorFreeze).toBe(true);
    expect(harness.ui.last?.loading.failed).toBe(true);
    expect(harness.ui.renders.some((state) => state.session.topState === 'main_menu')).toBe(false);
    expect(
      harness.logger.errors.some((record) => record.errorType === 'RESOURCE_LOAD_FAILED'),
    ).toBe(true);

    harness.resources.failures = [];
    await app.retryLoading();

    expect(harness.resources.loadCalls).toBe(2);
    expect(app.getSession()?.topState).toBe('main_menu');
    expect(app.getSession()?.errorFreeze).toBe(false);
    expect(harness.ui.last?.loading.failed).toBe(false);
    expect(harness.ui.renders.some((state) => state.session.topState === 'main_menu')).toBe(true);
  });

  it('首屏加载成功并释放 loading 视图，随后可进入主菜单', async () => {
    const harness = createHarness();
    const app = await harness.start();
    expect(app.getSession()?.topState).toBe('main_menu');
    expect(harness.ui.last?.loading).toEqual({ percent: 100, failed: false });
    expect(harness.ui.last?.session.overlays.portrait).toBe(false);
  });
});

describe('App 主循环累加器与步长上限', () => {
  it('onFrame 仅在 playing 且非 errorFreeze 时推进物理', async () => {
    const harness = createHarness();
    const app = await harness.start();
    const runtimeBefore = app.getLevelController()?.getRuntime();
    expect(runtimeBefore).toBeNull();
    app.onFrame(100);
    expect(harness.ui.last?.session.topState).toBe('main_menu');
    expect(app.getDebugSnapshot().frameStats.accumulatorMs).toBe(0);
    expect(app.getDebugSnapshot().frameStats.lastFrameSteps).toBe(0);
  });

  it('frameDtMs 超过 250ms 被钳制为 250ms，每帧最多执行 5 个固定步', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const controller = app.getLevelController();
    expect(controller).not.toBeNull();
    const startTick = controller?.getRuntime()?.tick ?? -1;

    app.onFrame(1000);

    expect(controller?.getRuntime()?.tick).toBe(startTick + 5);
    const stats = app.getDebugSnapshot().frameStats;
    expect(stats.lastFrameDtMs).toBe(250);
    expect(stats.lastFrameSteps).toBe(5);
    expect(stats.maxFrameSteps).toBe(5);
    expect(stats.totalSteps).toBe(5);
    expect(stats.accumulatorMs).toBeLessThan(0.001);
  });

  it('跨帧累加器保留余数并在累计达到一帧时结算固定步', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const controller = app.getLevelController();
    const startTick = controller?.getRuntime()?.tick ?? -1;

    app.onFrame(30);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 1);
    let stats = app.getDebugSnapshot().frameStats;
    expect(stats.lastFrameSteps).toBe(1);
    expect(stats.accumulatorMs).toBeCloseTo(30 - 16.6667, 3);

    app.onFrame(30);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 3);
    stats = app.getDebugSnapshot().frameStats;
    expect(stats.lastFrameSteps).toBe(2);
    expect(stats.accumulatorMs).toBeCloseTo(60 - 3 * 16.6667, 3);

    app.onFrame(250);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 8);
    stats = app.getDebugSnapshot().frameStats;
    expect(stats.lastFrameSteps).toBe(5);
    expect(stats.maxFrameSteps).toBe(5);
    expect(stats.accumulatorMs).toBeLessThan(0.001);
  });

  it('非 playing 状态调用 onFrame 跳过物理并清零累加器', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const controller = app.getLevelController();
    app.onFrame(30);
    const tickBeforePause = controller?.getRuntime()?.tick ?? -1;
    const statsBefore = app.getDebugSnapshot().frameStats;
    expect(statsBefore.accumulatorMs).toBeGreaterThan(0);

    app.pauseGame('button');
    app.onFrame(16.6667);
    const statsPaused = app.getDebugSnapshot().frameStats;
    expect(controller?.getRuntime()?.tick).toBe(tickBeforePause);
    expect(statsPaused.accumulatorMs).toBe(0);
    expect(statsPaused.lastFrameSteps).toBe(0);

    app.resumeGame();
    app.onFrame(10);
    expect(app.getDebugSnapshot().frameStats.accumulatorMs).toBeGreaterThan(0);
    app.returnToMainMenu();
    app.onFrame(16.6667);
    expect(app.getDebugSnapshot().frameStats.accumulatorMs).toBe(0);
    expect(app.getDebugSnapshot().frameStats.lastFrameSteps).toBe(0);
  });

  it('errorFreeze 时 onFrame 跳过物理、清零累加器并冻结关卡 tick', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const controller = app.getLevelController();
    const startTick = controller?.getRuntime()?.tick ?? -1;
    app.onFrame(20);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 1);

    harness.errorTarget.emit('error', { error: new Error('boom') });
    expect(app.getSession()?.errorFreeze).toBe(true);
    expect(app.getSession()?.overlays.errorPrompt).toBe(true);

    const frozenTick = controller?.getRuntime()?.tick ?? -1;
    app.onFrame(250);
    expect(controller?.getRuntime()?.tick).toBe(frozenTick);
    const stats = app.getDebugSnapshot().frameStats;
    expect(stats.accumulatorMs).toBe(0);
    expect(stats.lastFrameSteps).toBe(0);
    expect(stats.lastFrameDtMs).toBe(250);
  });
});

describe('App 可见性、竖屏与状态自动暂停', () => {
  it('visibilitychange 隐藏且 playing 时自动暂停，恢复可见后保持暂停', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    expect(app.getSession()?.topState).toBe('playing');

    harness.doc.setHidden(true);
    const paused = errorPromptState(app);
    expect(paused.topState).toBe('paused');
    expect(paused.pausedSubState).toBe('ready');
    expect(paused.errorFreeze).toBe(false);

    harness.doc.setHidden(false);
    expect(app.getSession()?.topState).toBe('paused');
  });

  it('竖屏时 playing 自动暂停并显示竖屏遮罩，转横屏保持暂停并隐藏遮罩', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    expect(app.getSession()?.topState).toBe('playing');

    harness.viewport.emit({ width: 390, height: 844, dpr: 1, isPortrait: true });
    let state = errorPromptState(app);
    expect(state.topState).toBe('paused');
    expect(state.overlays.portrait).toBe(true);
    expect(state.pausedSubState).toBe('ready');

    harness.viewport.emit({ width: 844, height: 390, dpr: 1, isPortrait: false });
    state = errorPromptState(app);
    expect(state.overlays.portrait).toBe(false);
    expect(state.topState).toBe('paused');
    expect(app.resumeGame()).toBe(true);
    expect(app.getSession()?.topState).toBe('playing');
  });

  it('非 playing 状态下竖屏只显示遮罩而不改变 topState', async () => {
    const harness = createHarness();
    const app = await harness.start();
    harness.viewport.emit({ width: 390, height: 844, dpr: 1, isPortrait: true });
    const state = errorPromptState(app);
    expect(state.topState).toBe('main_menu');
    expect(state.overlays.portrait).toBe(true);
    harness.viewport.emit({ width: 1280, height: 720, dpr: 1, isPortrait: false });
    expect(app.getSession()?.overlays.portrait).toBe(false);
    expect(harness.renderer.resizeCount).toBeGreaterThanOrEqual(2);
  });
});

describe('App 重置进度与存档写入', () => {
  it('重置进度不改变 topState/returnState，仅清空关卡进度并写入完整 SaveData', async () => {
    const harness = createHarness({
      seed: makeSave({
        unlockedLevelId: '1-2',
        levels: {
          '1-1': { stars: 3, bestScore: 15000, clearedAt: FIXED_ISO },
        },
      }),
    });
    const app = await harness.start();
    app.openSettings();
    expect(app.getSession()?.topState).toBe('settings');
    expect(app.getSession()?.returnState).toBe('main_menu');
    const initialTutorial = app.getSession()?.tutorial;
    const initialSettings = app.getSession()?.settings;

    expect(app.requestResetProgress()).toBe(true);
    expect(app.getSession()?.overlays.dialog?.kind).toBe('resetProgress');
    expect(app.confirmDialog()).toBe(true);

    const state = errorPromptState(app);
    expect(state.topState).toBe('settings');
    expect(state.returnState).toBe('main_menu');
    expect(state.levels).toEqual({});
    expect(state.unlockedLevelId).toBe('1-1');
    expect(state.overlays.dialog).toBeNull();

    const saved = harness.storage.readMainJson();
    const expected = applyResetProgress(makeSave());
    expect(saved).toEqual({
      schemaVersion: expected.schemaVersion,
      unlockedLevelId: expected.unlockedLevelId,
      levels: expected.levels,
      settings: initialSettings,
      tutorial: initialTutorial,
    });
    expect(Object.keys(saved).sort()).toEqual([
      'levels',
      'schemaVersion',
      'settings',
      'tutorial',
      'unlockedLevelId',
    ]);
  });

  it('设置变更写入完整 SaveData（schemaVersion/unlockedLevelId/levels/settings/tutorial）并同步音频', async () => {
    const harness = createHarness({
      seed: makeSave({
        unlockedLevelId: '1-2',
        levels: { '1-1': { stars: 2, bestScore: 9000, clearedAt: FIXED_ISO } },
      }),
    });
    const app = await harness.start();
    const patch: SettingsPatch = {
      masterVolume: 50,
      musicVolume: 30,
      sfxVolume: 70,
      muted: true,
      trajectoryPreview: false,
    };
    expect(app.updateSettings(patch)).toBe(true);

    expect(app.getSession()?.settings).toEqual({
      masterVolume: 50,
      musicVolume: 30,
      sfxVolume: 70,
      muted: true,
      trajectoryPreview: false,
    });
    const lastAudioSettings =
      harness.audio.settingsHistory[harness.audio.settingsHistory.length - 1];
    expect(lastAudioSettings).toEqual({
      master: 50,
      music: 30,
      sfx: 70,
      muted: true,
    });

    const saved = harness.storage.readMainJson();
    expect(saved.schemaVersion).toBe(1);
    expect(saved.unlockedLevelId).toBe('1-2');
    expect(saved.levels).toEqual({ '1-1': { stars: 2, bestScore: 9000, clearedAt: FIXED_ISO } });
    expect(saved.settings).toEqual({
      masterVolume: 50,
      musicVolume: 30,
      sfxVolume: 70,
      muted: true,
      trajectoryPreview: false,
    });
    expect(saved.tutorial).toEqual({ introSeen: true, abilityTipsSeen: [] });
  });
});

describe('App 错误恢复状态表', () => {
  it('loading 态未捕获错误被拒绝：不进入 errorFreeze、不显示错误提示', async () => {
    const harness = createHarness();
    harness.resources.holdNext = true;
    const app = harness.create();
    const startPromise = app.start();
    expect(app.getSession()?.topState).toBe('loading');
    expect(harness.errorTarget.added).toContain('error');

    harness.errorTarget.emit('error', { error: new Error('loading boom') });
    const state = errorPromptState(app);
    expect(state.topState).toBe('loading');
    expect(state.errorFreeze).toBe(false);
    expect(state.overlays.errorPrompt).toBe(false);
    expect(harness.logger.getCounters().uncaught).toBe(1);

    harness.resources.complete([]);
    await startPromise;
    expect(app.getSession()?.topState).toBe('main_menu');
  });

  it('非关卡状态未捕获错误设置 errorFreeze 与提示，重试后清除且保持原状态', async () => {
    const states: {
      readonly label: string;
      readonly enter: (app: ReturnType<typeof createApp>) => void;
      readonly expect: GameSessionState['topState'];
    }[] = [
      { label: 'main_menu', enter: () => {}, expect: 'main_menu' },
      {
        label: 'level_select',
        enter: (app) => {
          app.startGame();
        },
        expect: 'level_select',
      },
      {
        label: 'settings',
        enter: (app) => {
          app.openSettings();
        },
        expect: 'settings',
      },
      {
        label: 'help',
        enter: (app) => {
          app.openHelp();
        },
        expect: 'help',
      },
      {
        label: 'level_complete',
        enter: (app) => {
          app.getSession()?.update({ topState: 'level_complete' });
        },
        expect: 'level_complete',
      },
      {
        label: 'level_failed',
        enter: (app) => {
          app.getSession()?.update({ topState: 'level_failed' });
        },
        expect: 'level_failed',
      },
    ];
    for (const testCase of states) {
      const harness = createHarness();
      const app = await harness.start();
      testCase.enter(app);
      harness.errorTarget.emit('error', { error: new Error(`${testCase.label} boom`) });
      let state = errorPromptState(app);
      expect(state.topState, testCase.label).toBe(testCase.expect);
      expect(state.errorFreeze, testCase.label).toBe(true);
      expect(state.overlays.errorPrompt, testCase.label).toBe(true);

      await app.retryLastAction();
      state = errorPromptState(app);
      expect(state.topState, testCase.label).toBe(testCase.expect);
      expect(state.errorFreeze, testCase.label).toBe(false);
      expect(state.overlays.errorPrompt, testCase.label).toBe(false);
    }
  });

  it('playing 未捕获错误冻结并允许重试重建关卡运行时或返回主菜单', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    app.onFrame(50);
    const controller = app.getLevelController();
    expect(controller?.getRuntime()?.tick ?? 0).toBeGreaterThan(0);

    harness.errorTarget.emit('error', { error: new Error('playing boom') });
    expect(app.getSession()?.topState).toBe('playing');
    expect(app.getSession()?.errorFreeze).toBe(true);
    expect(app.getSession()?.overlays.errorPrompt).toBe(true);

    await app.retryLastAction();
    let state = errorPromptState(app);
    expect(state.topState).toBe('playing');
    expect(state.errorFreeze).toBe(false);
    expect(state.overlays.errorPrompt).toBe(false);
    expect(controller?.getRuntime()?.tick).toBe(0);
    expect(controller?.getRuntime()?.phase).toBe('ready');

    app.onFrame(30);
    harness.errorTarget.emit('unhandledrejection', { reason: new Error('again') });
    expect(app.getSession()?.overlays.errorPrompt).toBe(true);
    expect(app.returnToMainMenu()).toBe(true);
    state = errorPromptState(app);
    expect(state.topState).toBe('main_menu');
    expect(state.errorFreeze).toBe(false);
    expect(state.overlays.errorPrompt).toBe(false);
    expect(state.currentLevelId).toBeNull();
    expect(state.returnState).toBeNull();
  });

  it('paused 未捕获错误重试后保持 paused 并将暂停子状态重置为 ready', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    app.pauseGame('button');
    expect(app.getSession()?.topState).toBe('paused');

    harness.errorTarget.emit('error', { error: new Error('paused boom') });
    expect(app.getSession()?.errorFreeze).toBe(true);
    expect(app.getSession()?.overlays.errorPrompt).toBe(true);

    await app.retryLastAction();
    const state = errorPromptState(app);
    expect(state.topState).toBe('paused');
    expect(state.pausedSubState).toBe('ready');
    expect(state.pausedSnapshot).toBeNull();
    expect(state.errorFreeze).toBe(false);
    expect(state.overlays.errorPrompt).toBe(false);
    expect(app.getLevelController()?.getRuntime()?.tick).toBe(0);
  });
});

describe('DebugPort 与测试驱动', () => {
  it('getSnapshot 返回完整字段的只读深拷贝', async () => {
    const harness = createHarness({
      seed: makeSave({
        unlockedLevelId: '1-1',
        levels: { '1-1': { stars: 1, bestScore: 5000, clearedAt: FIXED_ISO } },
        tutorial: { introSeen: false, abilityTipsSeen: [] },
      }),
    });
    const app = await harness.enterLevel('1-1');
    const port = new DebugPort(app);
    const snapshot = port.getSnapshot();

    expect(Object.keys(snapshot).sort()).toEqual(
      [
        'birdQueue',
        'blocks',
        'frameStats',
        'levelId',
        'notices',
        'phase',
        'pigs',
        'roundBirds',
        'saveMode',
        'saveRaw',
        'score',
        'settings',
        'topState',
        'tutorial',
        'uncaughtErrorCount',
      ].sort(),
    );
    expect(snapshot.topState).toBe('playing');
    expect(snapshot.phase).toBe('ready');
    expect(snapshot.levelId).toBe('1-1');
    expect(snapshot.birdQueue).toEqual(['red']);
    expect(snapshot.pigs.length).toBe(1);
    expect(snapshot.blocks.length).toBeGreaterThanOrEqual(0);
    expect(snapshot.settings.muted).toBe(false);
    expect(snapshot.saveMode).toBe('normal');
    expect(snapshot.saveRaw).toBe(harness.storage.data.get(SAVE_KEYS.main));
    expect(snapshot.tutorial).toEqual({ introSeen: false, abilityTipsSeen: [] });
    expect(snapshot.frameStats.maxFrameSteps).toBe(0);
    expect(snapshot.uncaughtErrorCount).toBe(0);
    expect(snapshot.notices).toEqual([]);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.pigs)).toBe(true);
    expect(Object.isFrozen(snapshot.pigs[0])).toBe(true);
    expect(Object.isFrozen(snapshot.pigs[0]?.position)).toBe(true);
    expect(Object.isFrozen(snapshot.settings)).toBe(true);
    expect(Object.isFrozen(snapshot.frameStats)).toBe(true);
    expect(Object.isFrozen(snapshot.tutorial)).toBe(true);
    expect(Object.isFrozen(snapshot.birdQueue)).toBe(true);

    expect(() => {
      (snapshot as unknown as { topState: string }).topState = 'main_menu';
    }).toThrow(TypeError);
    expect(() => {
      (snapshot.settings as unknown as { muted: boolean }).muted = true;
    }).toThrow(TypeError);

    const again = port.getSnapshot();
    expect(again.topState).toBe('playing');
    expect(again.settings.muted).toBe(false);
    expect(again).not.toBe(snapshot);
  });

  it('生产/测试差异：仅 DEV 挂载只读调试端口，仅 TEST_HOOKS 挂载测试驱动', async () => {
    const harness = createHarness();
    const app = await harness.start();

    const productionTarget: Record<string, unknown> = {};
    expect(exposeDebugPort(productionTarget, app, { isDev: false, testHooks: false })).toBe(false);
    expect(exposeTestDriver(productionTarget, app, { isDev: false, testHooks: false })).toBe(false);
    expect(Object.keys(productionTarget)).toEqual([]);
    expect(resolveDebugExposure({ isDev: false, testHooks: false })).toEqual({
      debugPort: false,
      testDriver: false,
    });

    const devTarget: Record<string, unknown> = {};
    expect(exposeDebugPort(devTarget, app, { isDev: true, testHooks: false })).toBe(true);
    expect(exposeTestDriver(devTarget, app, { isDev: true, testHooks: false })).toBe(false);
    expect(devTarget['__SLINGSHOT_DEBUG_READONLY__']).toBeInstanceOf(DebugPort);
    expect('__SLINGSHOT_TEST__' in devTarget).toBe(false);
    const debugDescriptor = Object.getOwnPropertyDescriptor(
      devTarget,
      '__SLINGSHOT_DEBUG_READONLY__',
    );
    expect(debugDescriptor?.writable).toBe(false);
    expect(Object.isFrozen(devTarget['__SLINGSHOT_DEBUG_READONLY__'])).toBe(true);
    expect(resolveDebugExposure({ isDev: true, testHooks: false })).toEqual({
      debugPort: true,
      testDriver: false,
    });

    const testTarget: Record<string, unknown> = {};
    expect(exposeDebugPort(testTarget, app, { isDev: false, testHooks: true })).toBe(true);
    expect(exposeTestDriver(testTarget, app, { isDev: false, testHooks: true })).toBe(true);
    expect(testTarget['__SLINGSHOT_DEBUG_READONLY__']).toBeInstanceOf(DebugPort);
    const testDriver = testTarget['__SLINGSHOT_TEST__'];
    expect(typeof testDriver).toBe('object');
    expect(testDriver).not.toBeNull();
    expect(resolveDebugExposure({ isDev: false, testHooks: true })).toEqual({
      debugPort: true,
      testDriver: true,
    });
    const testDescriptor = Object.getOwnPropertyDescriptor(testTarget, '__SLINGSHOT_TEST__');
    expect(testDescriptor?.writable).toBe(false);
    expect(Object.isFrozen(testDriver)).toBe(true);
  });

  it('createTestDriver stepTicks 调用真实 LevelController.stepFixedTick 并支持暂停/恢复时钟', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const controller = app.getLevelController();
    const driver = createTestDriver(app);
    const startTick = controller?.getRuntime()?.tick ?? -1;

    driver.pauseClock();
    driver.stepTicks(7);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 7);
    const snapshot = driver.snapshot();
    expect(snapshot.phase).toBe('ready');
    expect(snapshot.frameStats.totalSteps).toBe(7);
    expect(Object.isFrozen(snapshot)).toBe(true);

    driver.stepTicks(0);
    driver.stepTicks(-3);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 7);

    driver.resumeClock();
    app.onFrame(50);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 9);
    app.onFrame(0.001);
    expect(controller?.getRuntime()?.tick).toBe(startTick + 10);
  });
});

describe('App 其它 UI 状态流', () => {
  it('pause/replay/exit 对话框与设置/帮助返回状态', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const controller = app.getLevelController();

    app.onFrame(50);
    expect(controller?.getRuntime()?.tick ?? 0).toBeGreaterThan(0);
    expect(app.replayLevel()).toBe(false);
    app.pauseGame('button');
    expect(app.getSession()?.topState).toBe('paused');
    expect(app.openSettings()).toBe(true);
    expect(app.getSession()?.topState).toBe('settings');
    expect(app.getSession()?.returnState).toBe('paused');
    expect(app.closeOverlay()).toBe(true);
    expect(app.getSession()?.topState).toBe('paused');
    expect(app.getSession()?.returnState).toBeNull();

    expect(app.requestExitLevel()).toBe(true);
    expect(app.getSession()?.overlays.dialog?.kind).toBe('exitLevel');
    expect(app.cancelDialog()).toBe(true);
    expect(app.getSession()?.overlays.dialog).toBeNull();

    expect(app.replayLevel()).toBe(true);
    expect(app.getSession()?.topState).toBe('playing');
    expect(controller?.getRuntime()?.tick).toBe(0);

    app.pauseGame('button');
    expect(app.requestExitLevel()).toBe(true);
    expect(app.confirmDialog()).toBe(true);
    expect(app.getSession()?.topState).toBe('level_select');
    expect(app.getSession()?.currentLevelId).toBeNull();
  });

  it('1-1 首次进入展示三段教程并可通过跳过落盘 introSeen', async () => {
    const harness = createHarness({
      seed: makeSave({ tutorial: { introSeen: false, abilityTipsSeen: [] } }),
    });
    const app = await harness.enterLevel('1-1');
    expect(harness.ui.last?.tutorialPrompt).toEqual({ kind: 'intro', step: 1 });

    app.tutorialAdvance();
    expect(harness.ui.last?.tutorialPrompt).toEqual({ kind: 'intro', step: 2 });
    app.tutorialAdvance();
    expect(harness.ui.last?.tutorialPrompt).toEqual({ kind: 'intro', step: 3 });
    app.tutorialAdvance();
    expect(harness.ui.last?.tutorialPrompt).toBeNull();
    expect(app.getSession()?.tutorial.introSeen).toBe(true);
    expect(harness.storage.readMainJson().tutorial.introSeen).toBe(true);
  });

  it('技能提示在对应小鸟首次上弓时展示，关闭后记入 abilityTipsSeen', async () => {
    const level = APP_LEVEL_FIXTURES.woodChuck;
    const harness = createHarness({
      seed: makeSave({
        unlockedLevelId: '1-3',
        tutorial: { introSeen: true, abilityTipsSeen: [] },
      }),
      chapterLoader: new RecordingChapterLoader(levelChapters(level)),
    });
    const app = await harness.enterLevel('1-3');
    expect(harness.ui.last?.tutorialPrompt).toEqual({ kind: 'ability', birdType: 'chuck' });
    app.abilityTipDismiss();
    expect(harness.ui.last?.tutorialPrompt).toBeNull();
    expect(app.getSession()?.tutorial.abilityTipsSeen).toEqual(['chuck']);
    expect(harness.storage.readMainJson().tutorial.abilityTipsSeen).toEqual(['chuck']);
  });

  it('失败与通关事件同步完成视图模型并推进到下一关', async () => {
    const harness = createHarness();
    const app = await harness.enterLevel('1-1');
    const session = app.getSession();
    const runtime = app.getLevelController()?.getRuntime();
    expect(session).not.toBeNull();
    expect(runtime).not.toBeNull();
    app.getEvents()?.dispatch('LevelCompleted', {
      levelId: '1-1',
      finalScore: 12000,
      details: { pigScore: 5000, blockScore: 1000, remainingBirdScore: 6000, finalScore: 12000 },
      stars: 2,
      newRecord: true,
      unlockedLevelId: '1-2',
    });
    expect(harness.ui.last?.complete).toEqual({
      levelId: '1-1',
      details: { pigScore: 5000, blockScore: 1000, remainingBirdScore: 6000, finalScore: 12000 },
      finalScore: 12000,
      stars: 2,
      newRecord: true,
      nextLevelId: '1-2',
    });
    app.getEvents()?.dispatch('LevelFailed', { levelId: '1-1' });
    expect(harness.ui.last?.complete?.nextLevelId).toBe('1-2');
  });

  it('NoticeRaised 进入提示队列并在关闭后推进下一条', async () => {
    const harness = createHarness();
    const app = await harness.start();
    app.getEvents()?.dispatch('NoticeRaised', { key: 'notice.storageUnavailable' });
    app.getEvents()?.dispatch('NoticeRaised', { key: 'chapter.loadFailed' });
    expect(app.getSession()?.overlays.notice?.key).toBe('notice.storageUnavailable');
    expect(app.getDebugSnapshot().notices).toContain('notice.storageUnavailable');
    app.dismissNotice();
    expect(app.getSession()?.overlays.notice?.key).toBe('chapter.loadFailed');
    app.dismissNotice();
    expect(app.getSession()?.overlays.notice).toBeNull();
  });
});
