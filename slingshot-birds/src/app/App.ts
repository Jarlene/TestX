import { FIXED_DT_MS, MAX_STEPS_PER_FRAME, SLING_ANCHOR } from '../core/constants';
import { LEVEL_ORDER, type LevelId } from '../core/levelOrder';
import { getAbilityTipBirdTypeIds } from '../core/registry';
import { SAVE_KEYS } from '../core/saveSchema';
import { applyResetProgress, isLevelUnlocked, nextLevelId } from '../core/scoring';
import { clampVolume } from '../core/settings';
import type { AudioSettings } from '../core/settings';
import { transitionTopState, type PauseTrigger } from '../core/stateMachine';
import type { BirdTypeId } from '../core/types';
import { chapter1 } from '../data/levels/chapter1';
import { AudioEngine } from '../audio/AudioEngine';
import { resolveBgmTrack } from '../audio/sounds';
import type { BgmTrack } from '../core/stateMachine';
import { KeyboardInput } from '../input/KeyboardInput';
import { PointerInput, type PointerCanvasLike } from '../input/PointerInput';
import type { InputCommand } from '../input/types';
import { SystemClock, type ClockPort } from '../platform/clock';
import {
  registerGlobalErrorHandlers,
  type ErrorEventTarget,
  type GlobalErrorHandlerHandle,
} from '../platform/errors';
import type { FullscreenAdapter, FullscreenDocumentLike } from '../platform/fullscreen';
import { createLogger, type LoggerPort } from '../platform/logger';
import {
  ResourceLoader,
  type ResourceFetch,
  type ResourceLoadResult,
  type ResourceManifestEntry,
  type ResourcePhase,
  type ResourceProgress,
} from '../platform/resources';
import { LocalStorageAdapter, type StoragePort } from '../platform/storage';
import {
  createViewport,
  type OrientationMediaQueryListLike,
  type ViewportMetrics,
  type ViewportPort,
  type ViewportWindowLike,
} from '../platform/viewport';
import { CanvasRenderer, type CanvasLike, type RenderState } from '../render/CanvasRenderer';
import type { RenderSceneSnapshot } from '../render/entityPainter';
import { createParticlePool, type ParticlePool } from '../render/particlePool';
import { SaveService, type NoticeKey, type SaveWriteTrigger } from '../save/SaveService';
import { predictTrajectory } from '../core/trajectory';
import {
  createTutorialView,
  type TutorialPrompt,
  type TutorialViewHandle,
} from '../ui/views/TutorialView';
import {
  createCompleteView,
  type CompleteActions,
  type CompleteViewHandle,
} from '../ui/views/CompleteView';
import { createDialogView, type DialogViewHandle } from '../ui/views/DialogView';
import { createErrorPromptView, type ErrorPromptViewHandle } from '../ui/views/ErrorPromptView';
import { createFailedView, type FailedViewHandle } from '../ui/views/FailedView';
import { createHelpView, type HelpViewHandle } from '../ui/views/HelpView';
import { createHudView, type HudViewHandle } from '../ui/views/HudView';
import { createLevelSelectView, type LevelSelectViewHandle } from '../ui/views/LevelSelectView';
import { createLoadingView, type LoadingViewHandle } from '../ui/views/LoadingView';
import { createMainMenuView, type MainMenuViewHandle } from '../ui/views/MainMenuView';
import { createNoticeView, type NoticeViewHandle } from '../ui/views/NoticeView';
import { createPauseView, type PauseViewHandle } from '../ui/views/PauseView';
import { createPortraitView, type PortraitViewHandle } from '../ui/views/PortraitView';
import {
  createSettingsView,
  type SettingsPatch,
  type SettingsViewHandle,
} from '../ui/views/SettingsView';
import { EventDispatcher } from './events';
import { GameSession, type GameSessionState, type Settings } from './GameSession';
import type { LevelRuntime } from './LevelController';
import { LevelController, type ChapterLoadPhase, type ChapterLoader } from './LevelController';
import { InputRouter, type InputActionHandlers, type InputRouteResult } from './InputRouter';
import { Settlement, type SettlementContext } from './Settlement';
import {
  createReadonlySnapshot,
  type DebugSnapshot,
  type DebugFrameStats,
  type TestDriverHost,
} from './DebugPort';

const MAX_FRAME_DT_MS = 250;

export interface AppWindowLike {
  readonly innerWidth?: number;
  readonly innerHeight?: number;
  readonly devicePixelRatio?: number;
  addEventListener(
    type: string,
    listener: (event: unknown) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: unknown) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  requestAnimationFrame?(callback: (timestamp: number) => void): number;
  cancelAnimationFrame?(handle: number): void;
  matchMedia?(query: string): OrientationMediaQueryListLike;
}

export interface VisibilityDocumentLike {
  readonly hidden?: boolean;
  readonly visibilityState?: string;
  readonly body?: unknown;
  getElementById?(elementId: string): unknown;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface AppResources {
  loadFirst(onProgress: (progress: ResourceProgress) => void): Promise<ResourceLoadResult>;
  loadPhase?(
    phase: ResourcePhase,
    onProgress?: (progress: ResourceProgress) => void,
  ): Promise<ResourceLoadResult>;
  get(key: string): unknown;
}

export interface AppAudio {
  readonly currentBgmTrack?: BgmTrack | null;
  unlock(): Promise<void> | void;
  setBgmTrack(track: BgmTrack | null): Promise<void> | void;
  pauseBgm(): void;
  resumeBgm(): Promise<void> | void;
  updateSettings(settings: AudioSettings): void;
  playSfx?(key: string): boolean;
  dispose?(): void;
}

export interface AppRenderer {
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  renderFrame(renderState: RenderState): void;
}

export interface AppOptions {
  readonly window?: AppWindowLike;
  readonly document?: VisibilityDocumentLike;
  readonly logger?: LoggerPort;
  readonly clock?: ClockPort;
  readonly storage?: StoragePort;
  readonly viewport?: ViewportPort;
  readonly resources?: AppResources;
  readonly fetch?: ResourceFetch;
  readonly audio?: AppAudio;
  readonly renderer?: AppRenderer;
  readonly ui?: AppUi;
  readonly errorTarget?: ErrorEventTarget;
  readonly chapterLoader?: ChapterLoader;
  readonly createPhysicsWorld?: () => import('../physics/PhysicsWorld').PhysicsWorld;
  readonly raf?: (callback: (timestamp: number) => void) => number;
  readonly cancelRaf?: (handle: number) => void;
}

interface BrowserCanvasLike extends CanvasLike, PointerCanvasLike {
  getBoundingClientRect(): {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
}

interface NoticeEntry {
  readonly key: string;
  readonly params?: Readonly<Record<string, string>>;
}

interface LevelThresholds {
  readonly star2Score: number;
  readonly star3Score: number;
}

interface DebugRuntimeMaps {
  readonly blocks: readonly {
    readonly id: string;
    readonly material: 'glass' | 'wood' | 'stone';
    readonly hp: number;
    readonly maxHp: number;
    readonly state: 'intact' | 'damaged' | 'destroyed';
    readonly position: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
    readonly rotation: number;
  }[];
  readonly pigs: readonly {
    readonly id: string;
    readonly pigType: 'small' | 'big';
    readonly hp: number;
    readonly maxHp: number;
    readonly state: 'alive' | 'defeated';
    readonly position: { readonly x: number; readonly y: number };
    readonly radius: number;
  }[];
  readonly roundBirds: readonly {
    readonly id: string;
    readonly birdType: BirdTypeId;
    readonly state: 'queued' | 'on_sling' | 'aiming' | 'flying' | 'spent';
    readonly abilityUsed: boolean;
    readonly isClone: boolean;
    readonly radius: number;
    readonly position: { readonly x: number; readonly y: number };
    readonly velocity: { readonly x: number; readonly y: number };
    readonly angle: number;
  }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toAudioSettings(settings: Settings): AudioSettings {
  return {
    master: settings.masterVolume,
    music: settings.musicVolume,
    sfx: settings.sfxVolume,
    muted: settings.muted,
  };
}

function emptyFrameStats(): DebugFrameStats {
  return {
    frames: 0,
    lastFrameDtMs: 0,
    lastFrameSteps: 0,
    maxFrameSteps: 0,
    totalSteps: 0,
    accumulatorMs: 0,
    lastSubsteps: 0,
    maxSubsteps: 0,
  };
}

function emptyResources(): AppResources {
  return {
    async loadFirst(): Promise<ResourceLoadResult> {
      return {
        phase: 'first',
        progress: { phase: 'first', loaded: 0, total: 0, percent: 100 },
        failures: [],
      };
    },
    get(): unknown {
      return undefined;
    },
  };
}

function createBrowserResources(fetchFn: ResourceFetch | null): AppResources {
  if (fetchFn === null) {
    return emptyResources();
  }
  let loader: ResourceLoader | null = null;
  let progressListener: ((progress: ResourceProgress) => void) | null = null;

  const ensureLoader = async (): Promise<ResourceLoader> => {
    if (loader !== null) {
      return loader;
    }
    const response = await fetchFn('assets/manifest.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const manifest = (await response.json()) as unknown;
    if (!Array.isArray(manifest)) {
      throw new Error('Invalid resource manifest');
    }
    loader = new ResourceLoader({
      manifest: manifest as readonly ResourceManifestEntry[],
      baseUrl: './',
      fetch: fetchFn,
      onProgress: (progress) => {
        progressListener?.(progress);
      },
    });
    return loader;
  };

  const loadPhase = async (
    phase: ResourcePhase,
    onProgress?: (progress: ResourceProgress) => void,
  ): Promise<ResourceLoadResult> => {
    progressListener = onProgress ?? null;
    try {
      const activeLoader = await ensureLoader();
      return await activeLoader.loadPhase(phase);
    } catch (error) {
      return {
        phase,
        progress: { phase, loaded: 0, total: 0, percent: 0 },
        failures: [{ phase, resourceKey: 'assets.manifest', message: errorMessage(error) }],
      };
    } finally {
      progressListener = null;
    }
  };

  return {
    loadFirst(onProgress: (progress: ResourceProgress) => void): Promise<ResourceLoadResult> {
      return loadPhase('first', onProgress);
    },
    loadPhase,
    get(key: string): unknown {
      return loader?.get(key);
    },
  };
}

export class App implements TestDriverHost {
  private readonly options: AppOptions;
  private logger: LoggerPort | null = null;
  private clock: ClockPort | null = null;
  private storage: StoragePort | null = null;
  private viewport: ViewportPort | null = null;
  private resources: AppResources | null = null;
  private audio: AppAudio | null = null;
  private renderer: AppRenderer | null = null;
  private ui: AppUi | null = null;
  private windowLike: AppWindowLike | null = null;
  private visibilityDoc: VisibilityDocumentLike | null = null;
  private errorTarget: ErrorEventTarget | undefined;
  private errorHandle: GlobalErrorHandlerHandle | null = null;
  private session: GameSession | null = null;
  private events: EventDispatcher | null = null;
  private saveService: SaveService | null = null;
  private levelController: LevelController | null = null;
  private inputRouter: InputRouter | null = null;
  private settlement: Settlement | null = null;
  private pointerInput: PointerInput | null = null;
  private keyboardInput: KeyboardInput | null = null;
  private fullscreenAdapter: FullscreenAdapter | null = null;
  private fullscreenUnsubscribe: (() => void) | null = null;
  private viewportUnsubscribe: (() => void) | null = null;

  private started = false;
  private destroyed = false;
  private clockPaused = false;
  private animationHandle: number | null = null;
  private lastTimestamp: number | null = null;
  private accumulatorMs = 0;
  private frameStats: DebugFrameStats = emptyFrameStats();
  private loadingState: UiLoadingState = { percent: 0, failed: false };
  private chapterLoading: UiLoadingState | null = null;
  private loadingInFlight = false;
  private pendingLevelId: LevelId | null = null;
  private lastLevelId: LevelId | null = null;
  private lastComplete: CompleteUiResult | null = null;
  private tutorialPrompt: TutorialPrompt | null = null;
  private pendingNotices: NoticeEntry[] = [];
  private raisedNotices: string[] = [];
  private levelNames: Record<string, string> = {};
  private levelThresholds = new Map<LevelId, LevelThresholds>();
  private readonly particles: ParticlePool = createParticlePool({ next: () => Math.random() });
  private audioPausedByApp = false;
  private lastStepSubsteps = 0;

  private readonly unlockAudio = (): void => {
    const audio = this.audio;
    if (!audio) {
      return;
    }
    void Promise.resolve(audio.unlock())
      .then(() => {
        this.syncAudioForState();
      })
      .catch(() => {});
  };

  private readonly onVisibilityChange = (): void => {
    this.handleVisibilityChange();
  };

  private readonly frameLoop = (timestamp: number): void => {
    this.animationHandle = null;
    if (this.destroyed || this.clockPaused) {
      return;
    }
    const delta = this.lastTimestamp === null ? 0 : Math.max(0, timestamp - this.lastTimestamp);
    this.lastTimestamp = timestamp;
    this.onFrame(delta);
    this.scheduleFrame();
  };

  constructor(options: AppOptions = {}) {
    this.options = options;
  }

  async start(): Promise<void> {
    if (this.started || this.destroyed) {
      return;
    }
    this.started = true;

    this.logger = this.options.logger ?? createLogger();
    this.windowLike =
      this.options.window ?? (globalThis as { window?: AppWindowLike }).window ?? null;
    this.errorTarget = this.options.errorTarget ?? this.resolveErrorTarget();
    this.bindErrorHandlers();

    this.clock = this.options.clock ?? new SystemClock();
    this.storage = this.options.storage ?? new LocalStorageAdapter();
    this.visibilityDoc = this.options.document ?? null;
    this.viewport =
      this.options.viewport ??
      createViewport({
        window: (this.windowLike ?? undefined) as unknown as ViewportWindowLike | undefined,
        document: this.options.document as unknown as FullscreenDocumentLike | undefined,
        logger: this.logger,
      });
    this.resources =
      this.options.resources ??
      createBrowserResources(this.options.fetch ?? this.resolveGlobalFetch());
    this.ui = this.options.ui ?? this.createDefaultUi();

    this.saveService = new SaveService({
      storage: this.storage,
      clock: this.clock,
      logger: this.logger,
      notify: (key) => this.handleSaveNotice(key),
    });
    const loadResult = this.saveService.load();
    this.session = new GameSession(loadResult);

    this.events = new EventDispatcher();
    this.recordLevels(chapter1);
    this.settlement = new Settlement((levelId) => this.createSettlementContext(levelId));
    this.levelController = new LevelController({
      session: this.session,
      events: this.events,
      logger: this.logger,
      settlement: this.settlement,
      chapterLoader: this.createChapterLoader(),
      onChapterLoadFailed: () => {
        if (this.chapterLoading !== null) {
          this.chapterLoading = { ...this.chapterLoading, failed: true };
        }
      },
      ...(this.options.createPhysicsWorld !== undefined
        ? { createPhysicsWorld: this.options.createPhysicsWorld }
        : {}),
    });
    this.inputRouter = new InputRouter({
      session: this.session,
      getRuntime: () => this.getInputRuntimeSnapshot(),
      actions: this.createInputActions(),
    });
    this.wireDomainEvents();

    this.audio =
      this.options.audio ??
      new AudioEngine({
        settings: toAudioSettings(this.session.settings),
        assets: { get: (key: string) => this.getAudioAsset(key) },
        clock: this.clock,
        logger: this.logger,
      });
    this.audio.updateSettings(toAudioSettings(this.session.settings));
    this.renderer = this.options.renderer ?? this.createDefaultRenderer();
    this.fullscreenAdapter = this.viewport.getFullscreenSupport();
    if (this.fullscreenAdapter !== null) {
      this.fullscreenUnsubscribe = this.fullscreenAdapter.onChange((isFullscreen) => {
        this.fullscreenActive = isFullscreen;
        this.render();
      });
      this.fullscreenActive = this.fullscreenAdapter.isFullscreen();
    }
    this.ui.mount();
    this.bindPlatformListeners();
    this.bindInputAdapters();
    this.bindAudioUnlock();

    this.applyInitialViewport();
    await this.startFirstScreenLoad();
  }

  private fullscreenActive = false;

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clockPaused = true;
    this.cancelScheduledFrame();
    this.viewportUnsubscribe?.();
    this.viewportUnsubscribe = null;
    this.fullscreenUnsubscribe?.();
    this.fullscreenUnsubscribe = null;
    this.unbindPlatformListeners();
    this.pointerInput?.dispose();
    this.pointerInput = null;
    this.keyboardInput?.dispose();
    this.keyboardInput = null;
    this.errorHandle?.unbind();
    this.errorHandle = null;
    this.ui?.destroy();
    this.audio?.dispose?.();
  }

  onFrame(frameDtMs: number): void {
    const raw = Number.isFinite(frameDtMs) ? Math.max(0, frameDtMs) : 0;
    const session = this.session;
    const baseStats: DebugFrameStats = {
      ...this.frameStats,
      frames: this.frameStats.frames + 1,
    };
    if (session === null || session.topState !== 'playing' || session.errorFreeze) {
      this.accumulatorMs = 0;
      this.frameStats = {
        ...baseStats,
        lastFrameDtMs: raw,
        lastFrameSteps: 0,
        accumulatorMs: 0,
      };
      this.render();
      return;
    }

    const dt = Math.min(raw, MAX_FRAME_DT_MS);
    this.accumulatorMs = Math.min(this.accumulatorMs + dt, MAX_STEPS_PER_FRAME * FIXED_DT_MS);
    const steps = Math.floor(this.accumulatorMs / FIXED_DT_MS);
    for (let index = 0; index < steps; index += 1) {
      this.runSingleFixedTick();
    }
    this.accumulatorMs -= steps * FIXED_DT_MS;
    this.frameStats = {
      ...this.frameStats,
      frames: baseStats.frames,
      lastFrameDtMs: dt,
      lastFrameSteps: steps,
      maxFrameSteps: Math.max(this.frameStats.maxFrameSteps, steps),
      accumulatorMs: this.accumulatorMs,
    };
    this.particles.update(raw);
    this.render();
  }

  stepTicks(count: number): void {
    const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    for (let index = 0; index < total; index += 1) {
      this.runSingleFixedTick();
    }
    this.render();
  }

  pauseClock(): void {
    this.clockPaused = true;
    this.cancelScheduledFrame();
  }

  resumeClock(): void {
    this.clockPaused = false;
    this.lastTimestamp = null;
    this.scheduleFrame();
  }

  routeCommand(command: InputCommand): InputRouteResult {
    const router = this.inputRouter;
    if (router === null) {
      return { accepted: false, reason: 'top_state' };
    }
    const result = router.route(command);
    if (result.accepted) {
      this.render();
    }
    return result;
  }

  getSession(): GameSession | null {
    return this.session;
  }

  getLevelController(): LevelController | null {
    return this.levelController;
  }

  getEvents(): EventDispatcher | null {
    return this.events;
  }

  getDebugSnapshot(): DebugSnapshot {
    return createReadonlySnapshot(this.buildDebugSnapshot());
  }

  buildDebugSnapshot(): DebugSnapshot {
    const session = this.session;
    const runtime = this.activeRuntime();
    const maps = this.buildRuntimeMaps(runtime);
    const frameStats = { ...this.frameStats };
    const settings: Settings = session?.settings
      ? { ...session.settings }
      : {
          masterVolume: 80,
          musicVolume: 60,
          sfxVolume: 80,
          muted: false,
          trajectoryPreview: true,
        };
    const tutorial = session?.tutorial
      ? {
          introSeen: session.tutorial.introSeen,
          abilityTipsSeen: [...session.tutorial.abilityTipsSeen],
        }
      : { introSeen: false, abilityTipsSeen: [] };
    const saveRaw = this.readSaveRaw();
    const snapshot = {
      topState: session?.topState ?? 'loading',
      phase: runtime?.phase ?? null,
      levelId: session?.currentLevelId ?? null,
      score: runtime?.score ?? 0,
      birdQueue: runtime ? [...runtime.birdQueue] : [],
      pigs: maps.pigs,
      blocks: maps.blocks,
      roundBirds: maps.roundBirds,
      settings,
      saveMode: session?.saveMode ?? 'normal',
      ...(saveRaw !== undefined ? { saveRaw } : {}),
      frameStats,
      uncaughtErrorCount: this.logger?.getCounters().uncaught ?? 0,
      notices: [...this.raisedNotices],
      tutorial,
    };
    return snapshot;
  }

  async retryLoading(): Promise<void> {
    if (this.session === null || this.session.topState !== 'loading' || this.loadingInFlight) {
      return;
    }
    this.session.update({
      errorFreeze: false,
      overlays: { ...this.session.overlays, errorPrompt: false },
    });
    this.loadingState = { percent: 0, failed: false };
    await this.startFirstScreenLoad();
  }

  startGame(): boolean {
    if (this.session === null) {
      return false;
    }
    const transition = transitionTopState(this.session.topState, 'START_GAME', {});
    if (transition.rejected) {
      return false;
    }
    this.session.update({ topState: transition.next });
    this.render();
    return true;
  }

  openSettings(): boolean {
    if (this.session === null) {
      return false;
    }
    const transition = transitionTopState(this.session.topState, 'OPEN_SETTINGS', {});
    if (transition.rejected) {
      return false;
    }
    this.session.update({
      topState: transition.next,
      returnState: transition.sideEffects?.returnState ?? null,
    });
    this.render();
    return true;
  }

  openHelp(): boolean {
    if (this.session === null) {
      return false;
    }
    const transition = transitionTopState(this.session.topState, 'OPEN_HELP', {});
    if (transition.rejected) {
      return false;
    }
    this.session.update({
      topState: transition.next,
      returnState: transition.sideEffects?.returnState ?? null,
    });
    this.render();
    return true;
  }

  closeOverlay(): boolean {
    const session = this.session;
    if (session === null) {
      return false;
    }
    if (session.topState !== 'settings' && session.topState !== 'help') {
      return false;
    }
    const transition = transitionTopState(session.topState, 'CLOSE_OVERLAY', {
      returnState: session.returnState,
    });
    if (transition.rejected) {
      return false;
    }
    session.update({ topState: transition.next, returnState: null });
    this.render();
    return true;
  }

  backFromLevelSelect(): boolean {
    const session = this.session;
    if (session === null || session.topState !== 'level_select') {
      return false;
    }
    const transition = transitionTopState('level_select', 'BACK', {});
    if (transition.rejected) {
      return false;
    }
    session.update({ topState: transition.next });
    this.render();
    return true;
  }

  async selectLevel(levelId: LevelId): Promise<boolean> {
    const session = this.session;
    if (session === null || session.topState !== 'level_select' || this.chapterLoading !== null) {
      return false;
    }
    const transition = transitionTopState('level_select', 'SELECT_LEVEL', {
      canSelectLevel: isLevelUnlocked(levelId, session.unlockedLevelId),
    });
    if (transition.rejected) {
      return false;
    }
    return this.enterLevelInternal(levelId);
  }

  async retryChapter(): Promise<boolean> {
    if (this.pendingLevelId === null || this.chapterLoading === null) {
      return false;
    }
    this.chapterLoading = { percent: 0, failed: false };
    this.render();
    return this.enterLevelInternal(this.pendingLevelId);
  }

  cancelChapter(): void {
    this.chapterLoading = null;
    this.pendingLevelId = null;
    this.render();
  }

  pauseGame(trigger: PauseTrigger = 'button'): boolean {
    if (this.levelController === null || this.session === null) {
      return false;
    }
    const paused = this.levelController.pauseGame(trigger);
    if (paused) {
      this.render();
    }
    return paused;
  }

  resumeGame(): boolean {
    if (this.levelController === null) {
      return false;
    }
    const resumed = this.levelController.resumeGame();
    if (resumed) {
      this.render();
    }
    return resumed;
  }

  replayLevel(): boolean {
    if (this.levelController === null || this.session === null) {
      return false;
    }
    const replayed = this.levelController.replayLevel();
    if (!replayed) {
      return false;
    }
    this.accumulatorMs = 0;
    this.lastComplete = null;
    this.tutorialPrompt = null;
    this.particles.clear();
    this.session.update({
      overlays: { ...this.session.overlays, dialog: null },
      errorFreeze: false,
    });
    this.syncTutorialForLevel();
    this.render();
    return true;
  }

  async nextLevel(): Promise<boolean> {
    const session = this.session;
    if (session === null || session.topState !== 'level_complete') {
      return false;
    }
    const target =
      this.lastComplete?.nextLevelId ??
      (session.currentLevelId !== null ? nextLevelId(session.currentLevelId) : null);
    if (target === null) {
      return false;
    }
    return this.enterLevelInternal(target);
  }

  backToLevelSelect(): boolean {
    const session = this.session;
    if (session === null) {
      return false;
    }
    if (session.topState !== 'level_complete' && session.topState !== 'level_failed') {
      return false;
    }
    const transition = transitionTopState(session.topState, 'BACK_TO_LEVEL_SELECT', {});
    if (transition.rejected) {
      return false;
    }
    session.update({
      topState: transition.next,
      currentLevelId: null,
      pausedSubState: null,
      pausedSnapshot: null,
      overlays: { ...session.overlays, dialog: null },
    });
    this.lastComplete = null;
    this.tutorialPrompt = null;
    this.accumulatorMs = 0;
    this.render();
    return true;
  }

  requestExitLevel(): boolean {
    if (this.levelController === null) {
      return false;
    }
    const requested = this.levelController.requestExitLevel();
    if (requested) {
      this.render();
    }
    return requested;
  }

  cancelExitLevel(): boolean {
    if (this.levelController === null) {
      return false;
    }
    const cancelled = this.levelController.cancelExitLevel();
    if (cancelled) {
      this.render();
    }
    return cancelled;
  }

  confirmExitLevel(): boolean {
    if (this.levelController === null || this.session === null) {
      return false;
    }
    const confirmed = this.levelController.confirmExitLevel();
    if (!confirmed) {
      return false;
    }
    this.lastComplete = null;
    this.tutorialPrompt = null;
    this.accumulatorMs = 0;
    this.render();
    return true;
  }

  requestResetProgress(): boolean {
    if (this.session === null) {
      return false;
    }
    this.session.update({
      overlays: { ...this.session.overlays, dialog: { kind: 'resetProgress' } },
    });
    this.render();
    return true;
  }

  cancelDialog(): boolean {
    const session = this.session;
    if (session === null || session.overlays.dialog === null) {
      return false;
    }
    if (session.overlays.dialog.kind === 'exitLevel' && this.levelController !== null) {
      return this.cancelExitLevel();
    }
    session.update({ overlays: { ...session.overlays, dialog: null } });
    this.render();
    return true;
  }

  confirmDialog(): boolean {
    const session = this.session;
    if (session === null || session.overlays.dialog === null) {
      return false;
    }
    if (session.overlays.dialog.kind === 'exitLevel') {
      return this.confirmExitLevel();
    }
    return this.confirmResetProgress();
  }

  confirmResetProgress(): boolean {
    const session = this.session;
    if (session === null || session.overlays.dialog?.kind !== 'resetProgress') {
      return false;
    }
    const reset = applyResetProgress(session.toSaveData());
    this.persistSave('reset_progress', reset);
    session.update({
      levels: reset.levels,
      unlockedLevelId: reset.unlockedLevelId,
      overlays: { ...session.overlays, dialog: null },
      saveMode: this.saveService?.mode ?? session.saveMode,
    });
    this.render();
    return true;
  }

  updateSettings(patch: import('../ui/views/SettingsView').SettingsPatch): boolean {
    const session = this.session;
    if (session === null) {
      return false;
    }
    const previous = session.settings;
    const next: Settings = {
      masterVolume:
        patch.masterVolume === undefined
          ? previous.masterVolume
          : clampVolume(patch.masterVolume, previous.masterVolume),
      musicVolume:
        patch.musicVolume === undefined
          ? previous.musicVolume
          : clampVolume(patch.musicVolume, previous.musicVolume),
      sfxVolume:
        patch.sfxVolume === undefined
          ? previous.sfxVolume
          : clampVolume(patch.sfxVolume, previous.sfxVolume),
      muted: patch.muted ?? previous.muted,
      trajectoryPreview: patch.trajectoryPreview ?? previous.trajectoryPreview,
    };
    session.update({ settings: next });
    this.audio?.updateSettings(toAudioSettings(next));
    this.events?.dispatch('SettingsChanged', { settings: next });
    this.persistSave('settings_change');
    this.render();
    return true;
  }

  toggleFullscreen(): void {
    const adapter = this.fullscreenAdapter;
    if (adapter === null) {
      return;
    }
    if (adapter.isFullscreen()) {
      void adapter.exit();
    } else {
      void adapter.request();
    }
  }

  dismissNotice(): void {
    const session = this.session;
    if (session === null) {
      return;
    }
    session.update({ overlays: { ...session.overlays, notice: null } });
    this.activateNextNotice();
    this.render();
  }

  tutorialAdvance(): void {
    const prompt = this.tutorialPrompt;
    if (prompt === null) {
      return;
    }
    if (prompt.kind === 'ability') {
      this.abilityTipDismiss();
      return;
    }
    const step = prompt.step ?? 1;
    if (step < 3) {
      this.tutorialPrompt = { kind: 'intro', step: (step + 1) as 1 | 2 | 3 };
      this.render();
      return;
    }
    this.finishIntroTutorial();
  }

  tutorialSkip(): void {
    const prompt = this.tutorialPrompt;
    if (prompt === null) {
      return;
    }
    if (prompt.kind === 'ability') {
      this.abilityTipDismiss();
      return;
    }
    this.finishIntroTutorial();
  }

  abilityTipDismiss(): void {
    const prompt = this.tutorialPrompt;
    const session = this.session;
    if (
      prompt === null ||
      prompt.kind !== 'ability' ||
      prompt.birdType === undefined ||
      session === null
    ) {
      return;
    }
    const birdType = prompt.birdType;
    const already = session.tutorial.abilityTipsSeen;
    const ordered = getAbilityTipBirdTypeIds()
      .filter((id) => id === birdType || already.includes(id as BirdTypeId))
      .map((id) => id as BirdTypeId);
    const nextTutorial = {
      introSeen: session.tutorial.introSeen,
      abilityTipsSeen: ordered,
    };
    session.update({ tutorial: nextTutorial });
    this.persistSave('ability_tip_seen');
    this.events?.dispatch('TutorialSeen', { kind: 'ability', birdType });
    this.tutorialPrompt = null;
    this.render();
  }

  async retryLastAction(): Promise<boolean> {
    const session = this.session;
    if (session === null) {
      return false;
    }
    const current = session.topState;
    const transition = transitionTopState(current, 'RETRY_LAST_ACTION', {});
    if (transition.rejected) {
      return false;
    }
    if (current === 'loading') {
      await this.retryLoading();
      return true;
    }
    this.clearErrorPrompt();
    if (current === 'playing' || (current === 'paused' && this.levelController !== null)) {
      const levelId = session.currentLevelId ?? this.lastLevelId;
      if (levelId !== null) {
        const entered = await this.enterLevelInternal(levelId);
        if (current === 'paused' && entered) {
          session.update({
            topState: 'paused',
            pausedSubState: 'ready',
            pausedSnapshot: null,
            errorFreeze: false,
            overlays: { ...session.overlays, errorPrompt: false },
          });
        } else if (current === 'paused' && !entered) {
          session.update({
            topState: 'paused',
            pausedSubState: 'ready',
            pausedSnapshot: null,
            errorFreeze: false,
            overlays: { ...session.overlays, errorPrompt: false },
          });
        }
        this.render();
        return true;
      }
    }
    this.rebindErrorHandlers();
    this.render();
    return true;
  }

  returnToMainMenu(): boolean {
    const session = this.session;
    if (session === null) {
      return false;
    }
    const transition = transitionTopState(session.topState, 'RETURN_TO_MAIN_MENU', {});
    if (transition.rejected) {
      return false;
    }
    session.update({
      topState: transition.next,
      returnState: null,
      currentLevelId: null,
      pausedSubState: null,
      pausedSnapshot: null,
      errorFreeze: false,
      overlays: {
        dialog: null,
        portrait: session.overlays.portrait,
        notice: session.overlays.notice,
        errorPrompt: false,
      },
    });
    this.chapterLoading = null;
    this.pendingLevelId = null;
    this.lastComplete = null;
    this.tutorialPrompt = null;
    this.accumulatorMs = 0;
    this.rebindErrorHandlers();
    this.render();
    return true;
  }

  handleVisibilityChange(): void {
    const session = this.session;
    if (session === null) {
      return;
    }
    const doc = this.visibilityDoc;
    const hidden = doc?.hidden === true || doc?.visibilityState === 'hidden';
    if (hidden && session.topState === 'playing' && this.levelController !== null) {
      if (this.levelController.pauseGame('hidden')) {
        this.render();
      }
    }
  }

  handleViewportChange(metrics: ViewportMetrics, initial = false): void {
    this.renderer?.resize(metrics.width, metrics.height, metrics.dpr);
    const session = this.session;
    if (session === null) {
      return;
    }
    const portrait = metrics.isPortrait;
    if (portrait === session.overlays.portrait) {
      return;
    }
    session.update({ overlays: { ...session.overlays, portrait } });
    if (portrait && !initial && session.topState === 'playing' && this.levelController !== null) {
      this.levelController.pauseGame('portrait');
    }
    this.render();
  }

  private async startFirstScreenLoad(): Promise<void> {
    const resources = this.resources;
    if (resources === null || this.loadingInFlight) {
      return;
    }
    this.loadingInFlight = true;
    this.loadingState = { percent: this.loadingState.percent, failed: false };
    let loadPromise: Promise<ResourceLoadResult>;
    try {
      loadPromise = resources.loadFirst((progress) => this.onLoadingProgress(progress));
    } catch (error) {
      loadPromise = Promise.reject(error);
    }
    this.render();
    let result: ResourceLoadResult;
    try {
      result = await loadPromise;
    } catch (error) {
      result = {
        phase: 'first',
        progress: { phase: 'first', loaded: 0, total: 0, percent: 0 },
        failures: [{ phase: 'first', resourceKey: 'first', message: errorMessage(error) }],
      };
    }
    this.loadingInFlight = false;
    this.handleFirstScreenResult(result);
  }

  private onLoadingProgress(progress: ResourceProgress): void {
    this.loadingState = { percent: progress.percent, failed: false };
    this.events?.dispatch('LoadingProgress', progress);
    this.render();
  }

  private handleFirstScreenResult(result: ResourceLoadResult): void {
    const session = this.session;
    if (session === null) {
      return;
    }
    if (result.failures.length > 0) {
      for (const failure of result.failures) {
        this.logger?.error(
          'resources',
          'RESOURCE_LOAD_FAILED',
          `${failure.resourceKey}: ${failure.message}`,
        );
        this.events?.dispatch('LoadingFailed', failure);
      }
      this.loadingState = { percent: result.progress.percent, failed: true };
      session.update({ errorFreeze: true });
      this.render();
      return;
    }
    this.loadingState = { percent: 100, failed: false };
    const transition = transitionTopState('loading', 'LOAD_SUCCEEDED', {
      hasOneTimeNotice: this.pendingNotices.length > 0,
    });
    if (!transition.rejected) {
      session.update({ topState: transition.next, errorFreeze: false });
    }
    this.activateNextNotice();
    this.render();
    this.startFrameLoop();
    this.loadChapterResourcesInBackground();
  }

  private loadChapterResourcesInBackground(): void {
    const loadPhase = this.resources?.loadPhase;
    if (!loadPhase || !this.resources) {
      return;
    }
    try {
      void Promise.resolve(loadPhase.call(this.resources, 'chapter1')).catch(() => {});
    } catch {
      // Background warm-up failures are non-fatal.
    }
  }

  private async enterLevelInternal(levelId: LevelId): Promise<boolean> {
    const session = this.session;
    const controller = this.levelController;
    if (session === null || controller === null) {
      return false;
    }
    const fromLevelSelect = session.topState === 'level_select';
    this.tutorialPrompt = null;
    this.pendingLevelId = levelId;
    this.chapterLoading = { percent: 0, failed: false };
    this.render();
    const result = await controller.enterLevel(levelId);
    if (result.ok) {
      this.chapterLoading = null;
      this.pendingLevelId = null;
      this.lastLevelId = levelId;
      this.lastComplete = null;
      this.accumulatorMs = 0;
      this.particles.clear();
      this.syncTutorialForLevel();
      this.render();
      return true;
    }
    if (result.reason === 'chapter_load_failed' && fromLevelSelect) {
      this.chapterLoading = { percent: 0, failed: true };
    } else {
      this.chapterLoading = null;
      this.pendingLevelId = null;
    }
    this.render();
    return false;
  }

  private runSingleFixedTick(): void {
    const controller = this.levelController;
    if (controller === null) {
      return;
    }
    const runtimeBefore = controller.getRuntime();
    const tickBefore = runtimeBefore?.tick ?? 0;
    const pending = this.inputRouter?.consumePendingCommands() ?? [];
    for (const command of pending) {
      controller.enqueueCommand(command);
    }
    controller.stepFixedTick();
    const runtimeAfter = controller.getRuntime();
    let substeps = 0;
    if (runtimeAfter !== null && runtimeAfter.tick > tickBefore) {
      substeps = controller.getPhysicsWorld()?.getSnapshot().substepCount ?? 0;
    }
    this.lastStepSubsteps = substeps;
    this.frameStats = {
      ...this.frameStats,
      totalSteps: this.frameStats.totalSteps + 1,
      lastSubsteps: substeps,
      maxSubsteps: Math.max(this.frameStats.maxSubsteps, substeps),
    };
  }

  private createDefaultUi(): AppUi {
    const document = this.options.document as unknown as Partial<Document> | undefined;
    if (!document || typeof document.createElement !== 'function' || !document.body) {
      return new NullUi();
    }
    return createBrowserUi(document as Document, this.createUiActions());
  }

  private createUiActions(): AppUiActions {
    return {
      retryLoading: () => {
        void this.retryLoading();
      },
      startGame: () => {
        this.startGame();
      },
      openSettings: () => {
        this.openSettings();
      },
      openHelp: () => {
        this.openHelp();
      },
      closeOverlay: () => {
        this.closeOverlay();
      },
      selectLevel: (levelId) => {
        void this.selectLevel(levelId);
      },
      backFromLevelSelect: () => {
        this.backFromLevelSelect();
      },
      requestResetProgress: () => {
        this.requestResetProgress();
      },
      retryChapter: () => {
        void this.retryChapter();
      },
      cancelChapter: () => {
        this.cancelChapter();
      },
      updateSettings: (patch) => {
        this.updateSettings(patch);
      },
      toggleFullscreen: () => {
        this.toggleFullscreen();
      },
      pauseGame: () => {
        this.pauseGame('button');
      },
      resumeGame: () => {
        this.resumeGame();
      },
      replayLevel: () => {
        this.replayLevel();
      },
      nextLevel: () => {
        void this.nextLevel();
      },
      backToLevelSelect: () => {
        this.backToLevelSelect();
      },
      requestExitLevel: () => {
        this.requestExitLevel();
      },
      cancelDialog: () => {
        this.cancelDialog();
      },
      confirmDialog: () => {
        this.confirmDialog();
      },
      retryLastAction: () => {
        void this.retryLastAction();
      },
      returnToMainMenu: () => {
        this.returnToMainMenu();
      },
      dismissNotice: () => {
        this.dismissNotice();
      },
      tutorialAdvance: () => {
        this.tutorialAdvance();
      },
      tutorialSkip: () => {
        this.tutorialSkip();
      },
      abilityTipDismiss: () => {
        this.abilityTipDismiss();
      },
    };
  }

  private createDefaultRenderer(): AppRenderer | null {
    if (this.options.renderer) {
      return this.options.renderer;
    }
    const document = this.options.document;
    const canvas = document?.getElementById?.('game-canvas') as unknown as CanvasLike | null;
    if (!canvas) {
      return null;
    }
    return new CanvasRenderer(canvas);
  }

  private resolveErrorTarget(): ErrorEventTarget | undefined {
    const win = this.windowLike as unknown as Partial<ErrorEventTarget> | null;
    if (
      win &&
      typeof win.addEventListener === 'function' &&
      typeof win.removeEventListener === 'function'
    ) {
      return win as ErrorEventTarget;
    }
    const scope = globalThis as unknown as Partial<ErrorEventTarget>;
    if (
      typeof scope.addEventListener === 'function' &&
      typeof scope.removeEventListener === 'function'
    ) {
      return scope as ErrorEventTarget;
    }
    return undefined;
  }

  private resolveGlobalFetch(): ResourceFetch | null {
    const fetchFn = (globalThis as { fetch?: ResourceFetch }).fetch;
    if (typeof fetchFn !== 'function') {
      return null;
    }
    return (url: string) => fetchFn.call(globalThis, url);
  }

  private bindErrorHandlers(): void {
    if (!this.errorTarget || !this.logger) {
      return;
    }
    this.errorHandle = registerGlobalErrorHandlers({
      logger: this.logger,
      target: this.errorTarget,
      onErrorPrompt: () => this.handleUncaughtError(),
    });
  }

  private rebindErrorHandlers(): void {
    this.errorHandle?.unbind();
    this.errorHandle = null;
    this.bindErrorHandlers();
  }

  private handleUncaughtError(): void {
    const session = this.session;
    if (session === null) {
      return;
    }
    const transition = transitionTopState(session.topState, 'UNCAUGHT_ERROR', {
      errorFreeze: session.errorFreeze,
    });
    if (transition.rejected) {
      this.render();
      return;
    }
    session.update({
      errorFreeze: true,
      overlays: { ...session.overlays, errorPrompt: true },
    });
    this.render();
  }

  private clearErrorPrompt(): void {
    const session = this.session;
    if (session === null) {
      return;
    }
    session.update({
      errorFreeze: false,
      overlays: { ...session.overlays, errorPrompt: false },
    });
    this.rebindErrorHandlers();
  }

  private createSettlementContext(levelId: LevelId): SettlementContext {
    const thresholds = this.levelThresholds.get(levelId) ?? {
      star2Score: Number.POSITIVE_INFINITY,
      star3Score: Number.POSITIVE_INFINITY,
    };
    if (
      this.session === null ||
      this.events === null ||
      this.saveService === null ||
      this.clock === null
    ) {
      throw new Error('App settlement context is unavailable');
    }
    return {
      session: this.session,
      events: this.events,
      saveService: this.saveService,
      clock: this.clock,
      level: thresholds,
    };
  }

  private createChapterLoader(): ChapterLoader {
    const provided = this.options.chapterLoader;
    return {
      load: async (phase: ChapterLoadPhase): Promise<readonly unknown[]> => {
        let levels: readonly unknown[];
        if (provided !== undefined) {
          levels = await provided.load(phase);
        } else if (phase === 'chapter1') {
          levels = chapter1;
        } else if (phase === 'chapter2') {
          const module = await import('../data/levels/chapter2');
          levels = module.chapter2;
        } else {
          const module = await import('../data/levels/chapter3');
          levels = module.chapter3;
        }
        this.recordLevels(levels);
        return levels;
      },
    };
  }

  private recordLevels(levels: readonly unknown[]): void {
    for (const candidate of levels) {
      if (!isRecord(candidate)) {
        continue;
      }
      const id = candidate.id;
      if (typeof id !== 'string' || !(LEVEL_ORDER as readonly string[]).includes(id)) {
        continue;
      }
      const levelId = id as LevelId;
      if (typeof candidate.name === 'string') {
        this.levelNames[levelId] = candidate.name;
      }
      const star2Score = candidate.star2Score;
      const star3Score = candidate.star3Score;
      if (typeof star2Score === 'number' && typeof star3Score === 'number') {
        this.levelThresholds.set(levelId, { star2Score, star3Score });
      }
    }
  }

  private createInputActions(): InputActionHandlers {
    const controller = () => this.levelController;
    return {
      pointerAimStart: (command) => {
        controller()?.pointerAimStart(command.world, command.pointerId);
      },
      pointerAimMove: (command) => {
        controller()?.pointerAimMove(command.world);
      },
      pointerAimEnd: (command) => {
        controller()?.pointerAimEnd(command.world, command.stretch);
      },
      pointerCancel: () => {
        controller()?.pointerCancel();
      },
      keyboardAimStart: () => {
        controller()?.keyboardAimStart();
      },
      keyboardAimAdjust: (command) => {
        controller()?.keyboardAimAdjust(command.axis, command.delta);
      },
      keyboardAimConfirm: () => {
        controller()?.keyboardAimConfirm();
      },
      keyboardAimCancel: () => {
        controller()?.keyboardAimCancel();
      },
      pauseGame: () => {
        this.pauseGame('button');
      },
      resumeGame: () => {
        this.resumeGame();
      },
      closeOverlay: () => {
        this.closeOverlay();
      },
    };
  }

  private getInputRuntimeSnapshot(): {
    readonly phase: 'ready' | 'aiming' | 'flying' | 'settling';
    readonly isPortrait: boolean;
    readonly activeBird: {
      readonly birdId: string;
      readonly birdType: BirdTypeId;
      readonly state: 'queued' | 'on_sling' | 'aiming' | 'flying' | 'spent';
      readonly abilityUsed: boolean;
      readonly isClone: boolean;
    } | null;
  } {
    const runtime = this.activeRuntime();
    const metrics = this.viewport?.getMetrics();
    const bird = runtime?.currentBird ?? null;
    return {
      phase: runtime?.phase ?? 'ready',
      isPortrait: this.session?.overlays.portrait === true || metrics?.isPortrait === true,
      activeBird:
        bird === null
          ? null
          : {
              birdId: bird.id,
              birdType: bird.birdType,
              state: bird.state,
              abilityUsed: bird.abilityUsed,
              isClone: bird.isClone,
            },
    };
  }

  private bindPlatformListeners(): void {
    const viewport = this.viewport;
    if (viewport !== null) {
      this.viewportUnsubscribe = viewport.onChange((metrics) => {
        this.handleViewportChange(metrics);
      });
    }
    const doc = this.visibilityDoc;
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private unbindPlatformListeners(): void {
    const doc = this.visibilityDoc;
    if (doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private applyInitialViewport(): void {
    const viewport = this.viewport;
    if (viewport === null) {
      return;
    }
    this.handleViewportChange(viewport.getMetrics(), true);
  }

  private bindAudioUnlock(): void {
    const win = this.windowLike;
    if (!win || typeof win.addEventListener !== 'function') {
      return;
    }
    win.addEventListener('pointerdown', this.unlockAudio, true);
    win.addEventListener('keydown', this.unlockAudio, true);
  }

  private bindInputAdapters(): void {
    const doc = this.options.document;
    const win = this.windowLike;
    if (!doc || !win) {
      return;
    }
    const canvas = doc.getElementById?.('game-canvas') as unknown as BrowserCanvasLike | null;
    if (!canvas || this.inputRouter === null) {
      return;
    }
    const pointerCanvas = canvas;
    this.pointerInput = new PointerInput({
      canvas: pointerCanvas,
      windowTarget: {
        addEventListener: (type, listener, options) => {
          win.addEventListener(type, (event) => listener(event), options);
        },
        removeEventListener: (type, listener, options) => {
          win.removeEventListener(type, (event) => listener(event), options);
        },
      },
      getLayout: () => {
        const rect = pointerCanvas.getBoundingClientRect();
        const metrics = this.viewport?.getMetrics() ?? {
          width: rect.width,
          height: rect.height,
          dpr: 1,
          isPortrait: false,
        };
        return {
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          viewport: { cssWidth: metrics.width, cssHeight: metrics.height },
        };
      },
      getContext: () => {
        const runtime = this.activeRuntime();
        return {
          topState: this.session?.topState ?? 'loading',
          phase: runtime?.phase ?? 'ready',
          aimMode: this.inputRouter?.getAimMode() ?? null,
          birdPosition: runtime?.currentBird?.position ?? { x: SLING_ANCHOR.x, y: SLING_ANCHOR.y },
          blocked: this.isInputBlocked(),
        };
      },
      onCommand: (command) => {
        this.routeCommand(command);
      },
    });
    this.keyboardInput = new KeyboardInput({
      windowTarget: {
        addEventListener: (type, listener, options) => {
          win.addEventListener(type, (event) => listener(event), options);
        },
        removeEventListener: (type, listener, options) => {
          win.removeEventListener(type, (event) => listener(event), options);
        },
      },
      getContext: () => {
        const runtime = this.activeRuntime();
        return {
          topState: this.session?.topState ?? 'loading',
          phase: runtime?.phase ?? 'ready',
          aimMode: this.inputRouter?.getAimMode() ?? null,
          blocked: this.isInputBlocked(),
        };
      },
      onCommand: (command) => {
        this.routeCommand(command);
      },
    });
  }

  private isInputBlocked(): boolean {
    const session = this.session;
    if (session === null) {
      return true;
    }
    return (
      session.overlays.dialog !== null || session.overlays.errorPrompt || session.overlays.portrait
    );
  }

  private wireDomainEvents(): void {
    const events = this.events;
    if (events === null) {
      return;
    }
    events.subscribe('LevelCompleted', (payload) => {
      this.lastComplete = {
        levelId: payload.levelId,
        details: payload.details,
        finalScore: payload.finalScore,
        stars: payload.stars,
        newRecord: payload.newRecord,
        nextLevelId: nextLevelId(payload.levelId),
      };
      this.syncSaveModeFromService();
      this.audio?.playSfx?.('sfx.result');
      this.render();
    });
    events.subscribe('LevelFailed', () => {
      this.syncSaveModeFromService();
      this.audio?.playSfx?.('sfx.result');
      this.render();
    });
    events.subscribe('BirdLoaded', (payload) => {
      const session = this.session;
      if (
        session !== null &&
        session.topState === 'playing' &&
        this.tutorialPrompt === null &&
        payload.birdType !== 'red' &&
        !session.tutorial.abilityTipsSeen.includes(payload.birdType)
      ) {
        this.tutorialPrompt = { kind: 'ability', birdType: payload.birdType };
        events.dispatch('TutorialShown', { kind: 'ability', birdType: payload.birdType });
        this.render();
      }
    });
    events.subscribe('BirdLaunched', () => {
      this.audio?.playSfx?.('sfx.launch');
    });
    events.subscribe('AbilityTriggered', () => {
      this.audio?.playSfx?.('sfx.skill');
      this.render();
    });
    events.subscribe('ContactDamageSettled', () => {
      this.audio?.playSfx?.('sfx.collision');
    });
    events.subscribe('EntityDestroyed', (payload) => {
      this.audio?.playSfx?.('sfx.blockDestroy');
      const block = this.levelController
        ?.getRuntime()
        ?.blocks.find((candidate) => candidate.id === payload.entityId);
      if (block !== undefined) {
        this.particles.spawnExplosion({
          x: block.position.x,
          y: block.position.y,
          colorKey: 'explosion',
          count: 10,
          speed: 2.4,
          lifeTicks: 24,
          size: 0.14,
        });
      }
      this.render();
    });
    events.subscribe('EntityDefeated', (payload) => {
      this.audio?.playSfx?.('sfx.pigDefeat');
      const pig = this.levelController
        ?.getRuntime()
        ?.pigs.find((candidate) => candidate.id === payload.entityId);
      if (pig !== undefined) {
        this.particles.spawnExplosion({
          x: pig.position.x,
          y: pig.position.y,
          colorKey: 'spark',
          count: 12,
          speed: 2.8,
          lifeTicks: 26,
          size: 0.16,
        });
      }
      this.render();
    });
    events.subscribe('EntityDamaged', () => {
      this.render();
    });
    events.subscribe('ScoreChanged', () => {
      this.render();
    });
    events.subscribe('PhaseChanged', () => {
      this.render();
    });
    events.subscribe('NoticeRaised', (payload) => {
      this.raiseNotice(payload.key, payload.params);
    });
  }

  private syncTutorialForLevel(): void {
    const session = this.session;
    const runtime = this.activeRuntime();
    if (session === null || runtime === null) {
      this.tutorialPrompt = null;
      return;
    }
    if (runtime.levelId === '1-1' && !session.tutorial.introSeen) {
      if (this.tutorialPrompt?.kind !== 'intro') {
        this.tutorialPrompt = { kind: 'intro', step: 1 };
        this.events?.dispatch('TutorialShown', { kind: 'intro' });
      }
      return;
    }
    if (this.tutorialPrompt?.kind === 'intro') {
      this.tutorialPrompt = null;
    }
  }

  private finishIntroTutorial(): void {
    const session = this.session;
    this.tutorialPrompt = null;
    if (session === null) {
      return;
    }
    if (!session.tutorial.introSeen) {
      const nextTutorial = { ...session.tutorial, introSeen: true };
      session.update({ tutorial: nextTutorial });
      this.persistSave('tutorial_update');
    }
    this.events?.dispatch('TutorialSeen', { kind: 'intro' });
    this.render();
  }

  private handleSaveNotice(key: NoticeKey): void {
    this.raiseNotice(key);
    this.syncSaveModeFromService();
  }

  private raiseNotice(key: string, params?: Readonly<Record<string, string>>): void {
    if (!this.raisedNotices.includes(key)) {
      this.raisedNotices.push(key);
    }
    const session = this.session;
    if (
      session !== null &&
      session.overlays.notice !== null &&
      session.overlays.notice.key === key
    ) {
      return;
    }
    if (this.pendingNotices.some((entry) => entry.key === key)) {
      return;
    }
    this.pendingNotices.push(params === undefined ? { key } : { key, params });
    if (session !== null && session.overlays.notice === null) {
      this.activateNextNotice();
      this.render();
    }
  }

  private activateNextNotice(): void {
    const session = this.session;
    if (session === null || session.overlays.notice !== null) {
      return;
    }
    const next = this.pendingNotices.shift();
    if (next === undefined) {
      return;
    }
    session.update({ overlays: { ...session.overlays, notice: next } });
  }

  private syncSaveModeFromService(): void {
    const session = this.session;
    const service = this.saveService;
    if (session === null || service === null) {
      return;
    }
    if (session.saveMode !== service.mode) {
      session.update({ saveMode: service.mode });
    }
  }

  private persistSave(trigger: SaveWriteTrigger, save?: import('./GameSession').SaveData): void {
    const session = this.session;
    const service = this.saveService;
    if (session === null || service === null) {
      return;
    }
    const result = service.write(save ?? session.toSaveData(), trigger);
    if (!('skipped' in result) && !result.ok) {
      this.syncSaveModeFromService();
    }
  }

  private readSaveRaw(): string | undefined {
    if (!this.storage) {
      return undefined;
    }
    try {
      const raw = this.storage.getItem(SAVE_KEYS.main);
      return typeof raw === 'string' ? raw : undefined;
    } catch {
      return undefined;
    }
  }

  private activeRuntime(): LevelRuntime | null {
    const session = this.session;
    if (session === null || session.currentLevelId === null) {
      return null;
    }
    return this.levelController?.getRuntime() ?? null;
  }

  private buildRuntimeMaps(runtime: LevelRuntime | null): DebugRuntimeMaps {
    if (runtime === null) {
      return { blocks: [], pigs: [], roundBirds: [] };
    }
    const blocks: DebugRuntimeMaps['blocks'] = runtime.blocks.map((block) => ({
      id: block.id,
      material: block.material,
      hp: block.hp,
      maxHp: block.maxHp,
      state: block.state,
      position: { x: block.position.x, y: block.position.y },
      width: block.width,
      height: block.height,
      rotation: block.rotation,
    }));
    const pigs: DebugRuntimeMaps['pigs'] = runtime.pigs.map((pig) => ({
      id: pig.id,
      pigType: pig.pigType,
      hp: pig.hp,
      maxHp: pig.maxHp,
      state: pig.state,
      position: { x: pig.position.x, y: pig.position.y },
      radius: pig.radius,
    }));
    const roundBirds: DebugRuntimeMaps['roundBirds'] = runtime.roundBirds.map((bird) => ({
      id: bird.id,
      birdType: bird.birdType,
      state: bird.state,
      abilityUsed: bird.abilityUsed,
      isClone: bird.isClone,
      radius: bird.radius,
      position: { x: bird.position.x, y: bird.position.y },
      velocity: { x: bird.velocity.x, y: bird.velocity.y },
      angle: bird.angle,
    }));
    return { blocks, pigs, roundBirds };
  }

  private startFrameLoop(): void {
    if (this.destroyed) {
      return;
    }
    this.scheduleFrame();
  }

  private scheduleFrame(): void {
    if (this.destroyed || this.clockPaused || this.animationHandle !== null) {
      return;
    }
    const raf =
      this.options.raf ??
      (this.windowLike?.requestAnimationFrame
        ? this.windowLike.requestAnimationFrame.bind(this.windowLike)
        : null);
    if (!raf) {
      return;
    }
    this.animationHandle = raf(this.frameLoop);
  }

  private cancelScheduledFrame(): void {
    if (this.animationHandle === null) {
      return;
    }
    const cancel =
      this.options.cancelRaf ??
      (this.windowLike?.cancelAnimationFrame
        ? this.windowLike.cancelAnimationFrame.bind(this.windowLike)
        : null);
    cancel?.(this.animationHandle);
    this.animationHandle = null;
  }

  private getAudioAsset(key: string): ArrayBuffer | undefined {
    const value = this.resources?.get(key);
    return value instanceof ArrayBuffer ? value : undefined;
  }

  private syncAudioForState(): void {
    const audio = this.audio;
    const session = this.session;
    if (!audio || !session) {
      return;
    }
    const track = resolveBgmTrack(session.topState, { returnState: session.returnState });
    const pausedContext =
      session.topState === 'paused' ||
      ((session.topState === 'settings' || session.topState === 'help') &&
        session.returnState === 'paused');
    if (track === null) {
      if (pausedContext) {
        this.audioPausedByApp = true;
        audio.pauseBgm();
      }
      return;
    }
    if (this.audioPausedByApp) {
      this.audioPausedByApp = false;
      const current = audio.currentBgmTrack;
      if (current !== undefined && current === track) {
        void Promise.resolve(audio.resumeBgm());
      } else {
        void Promise.resolve(audio.setBgmTrack(track));
      }
      return;
    }
    void Promise.resolve(audio.setBgmTrack(track));
  }

  private buildUiState(): UiRenderState {
    const session = this.session;
    if (session === null) {
      throw new Error('App is not started');
    }
    return {
      session: session.getState(),
      runtime: this.activeRuntime(),
      loading: { ...this.loadingState },
      chapterLoading: this.chapterLoading === null ? null : { ...this.chapterLoading },
      complete: this.lastComplete,
      tutorialPrompt: this.tutorialPrompt,
      fullscreenSupported: this.fullscreenAdapter?.isSupported() === true,
      fullscreenActive: this.fullscreenActive,
      levelNames: { ...this.levelNames },
    };
  }

  private render(): void {
    if (this.destroyed || this.ui === null || this.session === null) {
      return;
    }
    this.ui.render(this.buildUiState());
    this.syncAudioForState();
    this.renderCanvas();
  }

  private renderCanvas(): void {
    const renderer = this.renderer;
    const session = this.session;
    if (!renderer || !session) {
      return;
    }
    const runtime = this.activeRuntime();
    if (runtime === null) {
      return;
    }
    const blocks = runtime.blocks.map((block) => ({
      id: block.id,
      material: block.material,
      state: block.state,
      position: { x: block.position.x, y: block.position.y },
      width: block.width,
      height: block.height,
      rotationDeg: block.rotation,
    }));
    const pigs = runtime.pigs.map((pig) => ({
      id: pig.id,
      pigType: pig.pigType,
      state: pig.state,
      position: { x: pig.position.x, y: pig.position.y },
      radius: pig.radius,
    }));
    const birds = runtime.roundBirds.map((bird) => ({
      id: bird.id,
      birdType: bird.birdType,
      state: bird.state,
      position: { x: bird.position.x, y: bird.position.y },
      radius: bird.radius,
      rotationRad: bird.angle,
    }));
    if (runtime.currentBird !== null && !runtime.roundBirds.includes(runtime.currentBird)) {
      birds.push({
        id: runtime.currentBird.id,
        birdType: runtime.currentBird.birdType,
        state: runtime.currentBird.state,
        position: { x: runtime.currentBird.position.x, y: runtime.currentBird.position.y },
        radius: runtime.currentBird.radius,
        rotationRad: runtime.currentBird.angle,
      });
    }
    const particleSnapshots: {
      active: boolean;
      x: number;
      y: number;
      size: number;
      colorKey: string;
    }[] = [];
    this.particles.forEachActive((particle) => {
      particleSnapshots.push({
        active: particle.active,
        x: particle.x,
        y: particle.y,
        size: particle.size,
        colorKey: particle.colorKey,
      });
    });
    const trajectory =
      runtime.phase === 'aiming' &&
      session.settings.trajectoryPreview &&
      runtime.currentBird !== null
        ? predictTrajectory(
            runtime.currentBird.position,
            runtime.aim.launchVelocity,
            runtime.aim.stretch,
          )
        : [];
    const scene: RenderSceneSnapshot = {
      slingshot: {
        anchor: { x: SLING_ANCHOR.x, y: SLING_ANCHOR.y },
        bandTarget: runtime.currentBird !== null ? { ...runtime.currentBird.position } : null,
      },
      blocks,
      pigs,
      birds,
      particles: particleSnapshots,
      trajectory,
    };
    renderer.renderFrame({
      phase: runtime.phase,
      settings: {
        trajectoryPreview: session.settings.trajectoryPreview,
        debugOverlay: false,
      },
      scene,
    });
  }
}

export function createApp(options: AppOptions = {}): App {
  return new App(options);
}

export interface UiLoadingState {
  readonly percent: number;
  readonly failed: boolean;
}

export interface CompleteUiResult {
  readonly levelId: LevelId;
  readonly details: {
    readonly pigScore: number;
    readonly blockScore: number;
    readonly remainingBirdScore: number;
    readonly finalScore: number;
  };
  readonly finalScore: number;
  readonly stars: 1 | 2 | 3;
  readonly newRecord: boolean;
  readonly nextLevelId: LevelId | null;
}

export interface UiRenderState {
  readonly session: GameSessionState;
  readonly runtime: LevelRuntime | null;
  readonly loading: UiLoadingState;
  readonly chapterLoading: UiLoadingState | null;
  readonly complete: CompleteUiResult | null;
  readonly tutorialPrompt: TutorialPrompt | null;
  readonly fullscreenSupported: boolean;
  readonly fullscreenActive: boolean;
  readonly levelNames: Readonly<Record<string, string>>;
}

export interface AppUi {
  mount(): void;
  render(state: UiRenderState): void;
  destroy(): void;
}

export interface AppUiActions {
  retryLoading(): void;
  startGame(): void;
  openSettings(): void;
  openHelp(): void;
  closeOverlay(): void;
  selectLevel(levelId: LevelId): void;
  backFromLevelSelect(): void;
  requestResetProgress(): void;
  retryChapter(): void;
  cancelChapter(): void;
  updateSettings(patch: SettingsPatch): void;
  toggleFullscreen(): void;
  pauseGame(): void;
  resumeGame(): void;
  replayLevel(): void;
  nextLevel(): void;
  backToLevelSelect(): void;
  requestExitLevel(): void;
  cancelDialog(): void;
  confirmDialog(): void;
  retryLastAction(): void;
  returnToMainMenu(): void;
  dismissNotice(): void;
  tutorialAdvance(): void;
  tutorialSkip(): void;
  abilityTipDismiss(): void;
}

export class NullUi implements AppUi {
  mount(): void {}
  render(): void {}
  destroy(): void {}
}

export function createBrowserUi(document: Document, actions: AppUiActions): AppUi {
  let mounted = false;

  const loadingView: LoadingViewHandle = createLoadingView({
    retryLoading: () => actions.retryLoading(),
  });
  const mainMenuView: MainMenuViewHandle = createMainMenuView({
    startGame: () => actions.startGame(),
    openHelp: () => actions.openHelp(),
    openSettings: () => actions.openSettings(),
  });
  const levelSelectView: LevelSelectViewHandle = createLevelSelectView({
    selectLevel: (levelId) => actions.selectLevel(levelId),
    requestResetProgress: () => actions.requestResetProgress(),
    back: () => actions.backFromLevelSelect(),
    openHelp: () => actions.openHelp(),
    openSettings: () => actions.openSettings(),
    retryChapter: () => actions.retryChapter(),
    cancelChapter: () => actions.cancelChapter(),
  });
  const hudView: HudViewHandle = createHudView({
    pauseGame: () => actions.pauseGame(),
  });
  const pauseView: PauseViewHandle = createPauseView({
    resumeGame: () => actions.resumeGame(),
    replayLevel: () => actions.replayLevel(),
    openSettings: () => actions.openSettings(),
    openHelp: () => actions.openHelp(),
    requestExitLevel: () => actions.requestExitLevel(),
  });
  const completeActions: CompleteActions = {
    nextLevel: () => actions.nextLevel(),
    replayLevel: () => actions.replayLevel(),
    backToLevelSelect: () => actions.backToLevelSelect(),
  };
  const completeView: CompleteViewHandle = createCompleteView(completeActions);
  const failedView: FailedViewHandle = createFailedView({
    replayLevel: () => actions.replayLevel(),
    backToLevelSelect: () => actions.backToLevelSelect(),
  });
  const settingsView: SettingsViewHandle = createSettingsView({
    updateSettings: (patch) => actions.updateSettings(patch),
    requestResetProgress: () => actions.requestResetProgress(),
    toggleFullscreen: () => actions.toggleFullscreen(),
    closeOverlay: () => actions.closeOverlay(),
  });
  const helpView: HelpViewHandle = createHelpView({
    closeOverlay: () => actions.closeOverlay(),
  });
  const dialogView: DialogViewHandle = createDialogView({
    confirm: () => actions.confirmDialog(),
    cancel: () => actions.cancelDialog(),
  });
  const errorPromptView: ErrorPromptViewHandle = createErrorPromptView({
    retryLastAction: () => actions.retryLastAction(),
    returnToMainMenu: () => actions.returnToMainMenu(),
  });
  const tutorialView: TutorialViewHandle = createTutorialView({
    onTutorialAdvance: () => actions.tutorialAdvance(),
    onTutorialSkip: () => actions.tutorialSkip(),
    onAbilityTipDismiss: () => actions.abilityTipDismiss(),
  });
  const noticeView: NoticeViewHandle = createNoticeView({
    dismiss: () => actions.dismissNotice(),
  });
  const portraitView: PortraitViewHandle = createPortraitView();

  return {
    mount(): void {
      if (mounted) {
        return;
      }
      const root = document.body;
      if (!root) {
        return;
      }
      mounted = true;
      loadingView.mount(root);
      mainMenuView.mount(root);
      levelSelectView.mount(root);
      hudView.mount(root);
      pauseView.mount(root);
      completeView.mount(root);
      failedView.mount(root);
      settingsView.mount(root);
      helpView.mount(root);
      dialogView.mount(root);
      errorPromptView.mount(root);
      tutorialView.mount(root);
      noticeView.mount(root);
      portraitView.mount(root);
    },

    render(state: UiRenderState): void {
      const { session, runtime } = state;
      const topState = session.topState;
      const overlays = session.overlays;

      loadingView.update({
        percent: state.loading.percent,
        failed: state.loading.failed,
        hidden: topState !== 'loading',
      });

      mainMenuView.update({ hidden: topState !== 'main_menu' });

      const levels: Partial<
        Record<
          LevelId,
          { readonly name: string; readonly stars: number; readonly bestScore?: number }
        >
      > = {};
      for (const levelId of LEVEL_ORDER) {
        const record = session.levels[levelId];
        const name = state.levelNames[levelId] ?? '';
        levels[levelId] = {
          name,
          stars: record?.stars ?? 0,
          ...(record !== undefined ? { bestScore: record.bestScore } : {}),
        };
      }
      levelSelectView.update({
        unlockedLevelId: session.unlockedLevelId,
        levels,
        chapterLoading:
          state.chapterLoading === null
            ? null
            : { percent: state.chapterLoading.percent, failed: state.chapterLoading.failed },
        hidden: topState !== 'level_select',
      });

      const keyboardAim =
        runtime !== null &&
        runtime.phase === 'aiming' &&
        runtime.aim.mode === 'keyboard' &&
        runtime.aim.angleDeg !== null &&
        runtime.aim.power !== null
          ? { angleDeg: runtime.aim.angleDeg, power: runtime.aim.power }
          : null;
      hudView.update({
        score: runtime?.score ?? 0,
        ...(runtime !== null
          ? { birdQueueLength: runtime.birdQueue.length, phase: runtime.phase }
          : { remainingBirds: 0 }),
        keyboardAim,
        hidden: topState !== 'playing' && topState !== 'paused',
      });

      pauseView.update({ hidden: topState !== 'paused' });

      const complete = state.complete;
      completeView.update({
        ...(complete !== null
          ? {
              levelId: complete.levelId,
              details: complete.details,
              finalScore: complete.finalScore,
              stars: complete.stars,
              newRecord: complete.newRecord,
              nextLevelId: complete.nextLevelId,
            }
          : {}),
        hidden: topState !== 'level_complete' || complete === null,
      });

      failedView.update({
        hidden: topState !== 'level_failed',
        ...(runtime !== null ? { levelId: runtime.levelId } : {}),
      });

      settingsView.update({
        settings: session.settings,
        fullscreenSupported: state.fullscreenSupported,
        fullscreen: state.fullscreenActive,
        hidden: topState !== 'settings',
      });

      helpView.update({ hidden: topState !== 'help' });

      dialogView.update({
        kind: overlays.dialog?.kind ?? 'exitLevel',
        hidden: overlays.dialog === null,
      });

      errorPromptView.update({ hidden: !overlays.errorPrompt });

      tutorialView.update({
        prompt: state.tutorialPrompt,
        hidden: state.tutorialPrompt === null || (topState !== 'playing' && topState !== 'paused'),
      });

      const notice = overlays.notice;
      noticeView.update(
        notice === null
          ? { key: null, hidden: true }
          : notice.params === undefined
            ? { key: notice.key, hidden: false }
            : { key: notice.key, params: notice.params, hidden: false },
      );

      portraitView.update({ hidden: !overlays.portrait });
    },

    destroy(): void {
      if (!mounted) {
        return;
      }
      mounted = false;
      loadingView.destroy();
      mainMenuView.destroy();
      levelSelectView.destroy();
      hudView.destroy();
      pauseView.destroy();
      completeView.destroy();
      failedView.destroy();
      settingsView.destroy();
      helpView.destroy();
      dialogView.destroy();
      errorPromptView.destroy();
      tutorialView.destroy();
      noticeView.destroy();
      portraitView.destroy();
    },
  };
}
