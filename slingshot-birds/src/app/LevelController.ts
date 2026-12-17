/**
 * Level runtime orchestration: fixed-step scheduling, ability dispatch,
 * round timers, pause/replay/exit semantics and chapter loading.
 */

import {
  canTriggerAbility,
  resolveAbilityEffect,
  type AbilityContactStartContext,
  type AbilityEffect,
  type AbilityEvent,
  type AbilityFixedStepContext,
  type BirdSpawnSpec,
  type BirdView,
  type NextBirdPatch,
  type RadialBlast,
  type ResolvedAbilityEffect,
  type SessionGate,
} from '../core/abilities';
import {
  KEYBOARD_ANGLE_DEFAULT,
  KEYBOARD_POWER_DEFAULT,
  MAX_BIRD_PROJECTILES,
  MAX_LAUNCH_SPEED,
  MAX_STRETCH,
  MIN_LAUNCH_STRETCH,
  NEXT_BIRD_DELAY_TICKS,
  SLING_ANCHOR,
  STABLE_ANGULAR_SPEED,
  STABLE_LINEAR_SPEED,
  TICKS_PER_SECOND,
} from '../core/constants';
import {
  applyDamageBatch,
  collectDamageEvents,
  type DamageEntity,
  type DamageEvent,
  type EntityHpView,
  type EntityTransition,
} from '../core/damage';
import { computeExplosion, type ExplosionEntity } from '../core/explosion';
import { add, normalize, scale, subtract } from '../core/geometry';
import { clampKeyboardAngle, clampKeyboardPower, computeKeyboardAim } from '../core/keyboardAim';
import { LEVEL_ORDER, type ChapterNumber, type LevelId } from '../core/levelOrder';
import { validateLevel, type LevelValidationIssue } from '../core/levelValidator';
import { getAbilityHandler, getBirdType, getBlockMaterial, getPigType } from '../core/registry';
import { resolveSettleOutcome, stepBirdQuiet, stepSettling } from '../core/rounds';
import { buildScoreDetails, isLevelUnlocked, type ScoreDetails } from '../core/scoring';
import { transitionTopState, type PauseTrigger } from '../core/stateMachine';
import type {
  BirdState,
  BirdTypeId,
  BlockMaterialId,
  BlockState,
  EntityId,
  Phase,
  PigState,
  PigTypeId,
  Vec2,
} from '../core/types';
import { chapter1 } from '../data/levels/chapter1';
import { computeStretch, hitTest } from '../input/PointerInput';
import type {
  AimInputMode,
  LaunchCommand,
  PendingCommand,
  PendingTriggerAbilityCommand,
} from '../input/types';
import type { LoggerPort } from '../platform/logger';
import { PhysicsWorld, type ImpulseEvent, type StepResult } from '../physics/PhysicsWorld';
import type { PhysicsBodySnapshot, PhysicsSnapshot } from '../physics/snapshot';
import type { GameSession, OverlayState, PausedAimSnapshot } from './GameSession';
import type { EventDispatcher } from './events';

export type ChapterLoadPhase = 'chapter1' | 'chapter2' | 'chapter3';

export interface ChapterLoader {
  load(phase: ChapterLoadPhase): Promise<readonly unknown[]>;
}

export interface LevelConfigBlock {
  readonly id: string;
  readonly kind: 'block';
  readonly material: BlockMaterialId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

export interface LevelConfigPig {
  readonly id: string;
  readonly kind: 'pig';
  readonly pigType: PigTypeId;
  readonly x: number;
  readonly y: number;
}

export type LevelConfigEntity = LevelConfigBlock | LevelConfigPig;

export interface LevelConfig {
  readonly schemaVersion: 1;
  readonly id: LevelId;
  readonly chapter: ChapterNumber;
  readonly name: string;
  readonly world: {
    readonly width: number;
    readonly height: number;
    readonly gravity: number;
  };
  readonly birdQueue: readonly BirdTypeId[];
  readonly star2Score: number;
  readonly star3Score: number;
  readonly entities: readonly LevelConfigEntity[];
}

export interface RoundTimers {
  birdQuietTicks: Record<string, number>;
  stableTicks: number;
  settleTicks: number;
  nextBirdDelayTicks: number | null;
}

export interface AimRuntime {
  mode: AimInputMode | null;
  stretch: number;
  stretchVec: Vec2;
  angleDeg: number | null;
  power: number | null;
  pointerId: number | null;
  launchDirection: Vec2;
  launchVelocity: Vec2;
}

export interface BirdRuntime {
  id: EntityId;
  birdType: BirdTypeId;
  state: BirdState;
  abilityUsed: boolean;
  isClone: boolean;
  radius: number;
  mass: number;
  position: Vec2;
  velocity: Vec2;
  angle: number;
  abilityState: Record<string, number | boolean | string | null>;
  scheduledSpentAtTick: number | null;
}

export interface PigRuntime {
  id: EntityId;
  pigType: PigTypeId;
  hp: number;
  maxHp: number;
  state: PigState;
  position: Vec2;
  radius: number;
}

export interface BlockRuntime {
  id: EntityId;
  material: BlockMaterialId;
  hp: number;
  maxHp: number;
  state: BlockState;
  position: Vec2;
  width: number;
  height: number;
  rotation: number;
}

export interface LevelRoundStats {
  smallPigsDefeated: number;
  bigPigsDefeated: number;
  blocksDestroyed: number;
}

export interface LevelRuntime {
  levelId: LevelId;
  phase: Phase;
  currentBird: BirdRuntime | null;
  roundBirds: BirdRuntime[];
  birdQueue: BirdTypeId[];
  pigs: PigRuntime[];
  blocks: BlockRuntime[];
  score: number;
  elapsedMs: number;
  tick: number;
  roundStats: LevelRoundStats;
  timers: RoundTimers;
  aim: AimRuntime;
}

export interface LevelSettlementHandler {
  handleComplete(levelId: LevelId, runtime: LevelRuntime): void;
  handleFailed(levelId: LevelId, runtime: LevelRuntime): void;
}

export interface LevelControllerOptions {
  readonly session: GameSession;
  readonly events: EventDispatcher;
  readonly logger: LoggerPort;
  readonly settlement?: LevelSettlementHandler;
  readonly chapterLoader?: ChapterLoader;
  readonly onChapterLoadFailed?: (phase: ChapterLoadPhase, error: unknown) => void;
  readonly createPhysicsWorld?: () => PhysicsWorld;
}

export type EnterLevelResult =
  | { readonly ok: true; readonly runtime: LevelRuntime }
  | {
      readonly ok: false;
      readonly reason: 'locked' | 'invalid_config' | 'chapter_load_failed';
      readonly issues?: readonly LevelValidationIssue[];
    };

interface OutOfBoundsTerminal {
  readonly entityId: EntityId;
  readonly category: 'pig' | 'block';
  readonly from: PigState | BlockState;
  readonly to: 'defeated' | 'destroyed';
  readonly score: number;
}

interface SpentNarration {
  readonly birdId: EntityId;
  readonly reason: 'out_of_bounds' | 'quiet' | 'exploded';
}

interface EntityStateHp {
  readonly state: PigState | BlockState;
  readonly hp: number;
}

const CHAPTER_PHASE: Readonly<Record<ChapterNumber, ChapterLoadPhase>> = {
  1: 'chapter1',
  2: 'chapter2',
  3: 'chapter3',
};

const DEFAULT_CHAPTER_LOADER: ChapterLoader = {
  async load(phase: ChapterLoadPhase): Promise<readonly unknown[]> {
    if (phase === 'chapter1') {
      return chapter1;
    }
    if (phase === 'chapter2') {
      const module = await import('../data/levels/chapter2');
      return module.chapter2;
    }
    const module = await import('../data/levels/chapter3');
    return module.chapter3;
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function createEmptyAim(): AimRuntime {
  return {
    mode: null,
    stretch: 0,
    stretchVec: { x: 0, y: 0 },
    angleDeg: null,
    power: null,
    pointerId: null,
    launchDirection: { x: 1, y: 0 },
    launchVelocity: { x: 0, y: 0 },
  };
}

function createEmptyTimers(): RoundTimers {
  return {
    birdQuietTicks: {},
    stableTicks: 0,
    settleTicks: 0,
    nextBirdDelayTicks: null,
  };
}

function chapterOfLevel(levelId: LevelId): ChapterNumber {
  return Number(levelId.split('-')[0]) as ChapterNumber;
}

function isAcceptedTransition(transition: { readonly rejected?: boolean }): boolean {
  return transition.rejected !== true;
}

function negate(v: Vec2): Vec2 {
  return { x: v.x === 0 ? 0 : -v.x, y: v.y === 0 ? 0 : -v.y };
}

function isTerminalPigState(state: PigState): boolean {
  return state === 'defeated';
}

function isTerminalBlockState(state: BlockState): boolean {
  return state === 'destroyed';
}

export class LevelController {
  private readonly options: LevelControllerOptions;
  private readonly chapterCache = new Map<ChapterLoadPhase, readonly unknown[]>();
  private runtime: LevelRuntime | null = null;
  private physics: PhysicsWorld | null = null;
  private config: LevelConfig | null = null;
  private pendingCommands: PendingCommand[] = [];
  private pendingDamage: DamageEvent[] = [];
  private pendingImpulses: ImpulseEvent[] = [];
  private spawnedBirdIds = new Set<EntityId>();
  private removedBodyIds = new Set<EntityId>();
  private outOfBoundsTerminalIds = new Set<EntityId>();
  private birdSequence = 0;
  private introStep: 1 | 2 | 3 | null = null;

  constructor(options: LevelControllerOptions) {
    this.options = options;
  }

  getRuntime(): LevelRuntime | null {
    return this.runtime;
  }

  getPhysicsWorld(): PhysicsWorld | null {
    return this.physics;
  }

  getIntroStep(): number | null {
    return this.introStep;
  }

  async enterLevel(levelId: LevelId): Promise<EnterLevelResult> {
    const index = LEVEL_ORDER.indexOf(levelId);
    if (index < 0) {
      this.reportInvalidConfig(String(levelId), 'unknown level id');
      return { ok: false, reason: 'invalid_config' };
    }
    if (!isLevelUnlocked(levelId, this.options.session.unlockedLevelId)) {
      return { ok: false, reason: 'locked' };
    }

    const chapter = chapterOfLevel(levelId);
    const phase = CHAPTER_PHASE[chapter];
    let chapterLevels = this.chapterCache.get(phase);
    if (chapterLevels === undefined) {
      const loader = this.options.chapterLoader ?? DEFAULT_CHAPTER_LOADER;
      try {
        chapterLevels = await loader.load(phase);
      } catch (error) {
        this.options.logger.error('levels', 'CHAPTER_LOAD_FAILED', errorMessage(error));
        this.options.onChapterLoadFailed?.(phase, error);
        this.options.events.dispatch('NoticeRaised', { key: 'chapter.loadFailed' });
        return { ok: false, reason: 'chapter_load_failed' };
      }
      this.chapterCache.set(phase, chapterLevels);
    }

    const level = chapterLevels.find(
      (candidate) => isRecord(candidate) && candidate.id === levelId,
    );
    if (level === undefined) {
      this.reportInvalidConfig(String(levelId), `level not found in ${phase}`);
      return { ok: false, reason: 'invalid_config' };
    }
    const issues = validateLevel(level, index);
    if (issues.length > 0) {
      const detail = issues.map((issue) => `RULE ${issue.rule}: ${issue.message}`).join('; ');
      this.reportInvalidConfig(String(levelId), detail);
      return { ok: false, reason: 'invalid_config', issues };
    }

    const config = level as unknown as LevelConfig;
    this.config = config;
    this.resetRuntime(config);
    return { ok: true, runtime: this.runtime as LevelRuntime };
  }

  enqueueCommand(command: PendingCommand): void {
    this.pendingCommands.push(command);
  }

  pointerAimStart(world: Vec2, pointerId = 0): boolean {
    const runtime = this.runtime;
    if (
      runtime === null ||
      runtime.currentBird === null ||
      this.options.session.topState !== 'playing'
    ) {
      return false;
    }
    if (runtime.phase === 'ready') {
      if (!hitTest(world, runtime.currentBird.position)) {
        return false;
      }
      const previous = runtime.phase;
      runtime.phase = 'aiming';
      runtime.currentBird.state = 'aiming';
      runtime.aim = createEmptyAim();
      runtime.aim.mode = 'pointer';
      runtime.aim.pointerId = pointerId;
      runtime.currentBird.velocity = { x: 0, y: 0 };
      runtime.aim.launchVelocity = { x: 0, y: 0 };
      this.dispatchPhase(previous, 'aiming');
      return true;
    }
    if (
      runtime.phase === 'aiming' &&
      runtime.aim.mode === 'pointer' &&
      runtime.aim.pointerId === null
    ) {
      if (!hitTest(world, runtime.currentBird.position)) {
        return false;
      }
      runtime.aim.pointerId = pointerId;
      return true;
    }
    return false;
  }

  pointerAimMove(world: Vec2): boolean {
    const runtime = this.runtime;
    if (
      runtime === null ||
      runtime.currentBird === null ||
      runtime.phase !== 'aiming' ||
      runtime.aim.mode !== 'pointer' ||
      runtime.aim.pointerId === null
    ) {
      return false;
    }
    return this.applyPointerStretch(world);
  }

  pointerAimEnd(world?: Vec2, stretchOverride?: number): boolean {
    const runtime = this.runtime;
    if (
      runtime === null ||
      runtime.currentBird === null ||
      runtime.phase !== 'aiming' ||
      runtime.aim.mode !== 'pointer'
    ) {
      return false;
    }
    if (world !== undefined && !this.applyPointerStretch(world)) {
      return false;
    }
    if (stretchOverride !== undefined && Number.isFinite(stretchOverride)) {
      const stretch = Math.min(MAX_STRETCH, Math.max(0, stretchOverride));
      runtime.aim.stretch = stretch;
      const direction = normalize(runtime.aim.stretchVec);
      runtime.aim.launchDirection = negate(direction);
      runtime.aim.launchVelocity = scale(
        runtime.aim.launchDirection,
        (stretch / MAX_STRETCH) * MAX_LAUNCH_SPEED,
      );
    }
    if (runtime.aim.stretch + 1e-9 < MIN_LAUNCH_STRETCH) {
      this.cancelAim();
      return false;
    }
    return this.startFlight({ ...runtime.aim.launchVelocity }, undefined, true);
  }

  pointerCancel(): boolean {
    const runtime = this.runtime;
    if (runtime === null || runtime.phase !== 'aiming' || runtime.aim.mode !== 'pointer') {
      return false;
    }
    this.cancelAim();
    return true;
  }

  keyboardAimStart(): boolean {
    const runtime = this.runtime;
    if (
      runtime === null ||
      runtime.currentBird === null ||
      runtime.phase !== 'ready' ||
      this.options.session.topState !== 'playing'
    ) {
      return false;
    }
    const previous = runtime.phase;
    runtime.phase = 'aiming';
    runtime.currentBird.state = 'aiming';
    runtime.aim = createEmptyAim();
    runtime.aim.mode = 'keyboard';
    runtime.aim.angleDeg = KEYBOARD_ANGLE_DEFAULT;
    runtime.aim.power = KEYBOARD_POWER_DEFAULT;
    this.applyKeyboardSolution();
    this.dispatchPhase(previous, 'aiming');
    return true;
  }

  keyboardAimAdjust(axis: 'angle' | 'power', delta: number): boolean {
    const runtime = this.runtime;
    if (
      runtime === null ||
      runtime.currentBird === null ||
      runtime.phase !== 'aiming' ||
      runtime.aim.mode !== 'keyboard' ||
      !Number.isFinite(delta)
    ) {
      return false;
    }
    if (axis === 'angle') {
      runtime.aim.angleDeg = clampKeyboardAngle(
        (runtime.aim.angleDeg ?? KEYBOARD_ANGLE_DEFAULT) + delta,
      );
    } else {
      runtime.aim.power = clampKeyboardPower((runtime.aim.power ?? KEYBOARD_POWER_DEFAULT) + delta);
    }
    this.applyKeyboardSolution();
    return true;
  }

  keyboardAimConfirm(): boolean {
    const runtime = this.runtime;
    if (
      runtime === null ||
      runtime.currentBird === null ||
      runtime.phase !== 'aiming' ||
      runtime.aim.mode !== 'keyboard'
    ) {
      return false;
    }
    return this.startFlight({ ...runtime.aim.launchVelocity }, undefined, true);
  }

  keyboardAimCancel(): boolean {
    const runtime = this.runtime;
    if (runtime === null || runtime.phase !== 'aiming' || runtime.aim.mode !== 'keyboard') {
      return false;
    }
    this.cancelAim();
    return true;
  }

  launchBird(overrides?: { readonly position?: Vec2; readonly velocity?: Vec2 }): boolean {
    return this.startFlight(
      overrides?.velocity !== undefined ? { ...overrides.velocity } : null,
      overrides?.position,
      true,
    );
  }

  pauseGame(trigger: PauseTrigger = 'button'): boolean {
    const runtime = this.runtime;
    if (runtime === null || this.options.session.topState !== 'playing') {
      return false;
    }
    const transition = transitionTopState('playing', 'PAUSE', {
      phase: runtime.phase,
      pauseTrigger: trigger,
    });
    if (!isAcceptedTransition(transition)) {
      return false;
    }
    const snapshot = this.buildPausedSnapshot();
    runtime.aim.pointerId = null;
    this.options.session.update({
      topState: 'paused',
      pausedSubState: runtime.phase,
      pausedSnapshot: snapshot,
    });
    return true;
  }

  resumeGame(): boolean {
    const runtime = this.runtime;
    const session = this.options.session;
    if (runtime === null || session.topState !== 'paused') {
      return false;
    }
    const pausedSubState = session.pausedSubState ?? runtime.phase;
    const transition = transitionTopState('paused', 'RESUME', { pausedSubState });
    if (!isAcceptedTransition(transition)) {
      return false;
    }
    const snapshot = session.pausedSnapshot;
    session.update({
      topState: 'playing',
      pausedSubState: null,
      pausedSnapshot: null,
      errorFreeze: false,
    });
    runtime.phase = pausedSubState;
    if (runtime.currentBird !== null) {
      if (pausedSubState === 'aiming') {
        runtime.currentBird.state = 'aiming';
      } else if (pausedSubState === 'ready') {
        runtime.currentBird.state = 'on_sling';
      }
    }
    if (pausedSubState === 'aiming' && snapshot !== null) {
      this.restoreAim(snapshot);
    }
    return true;
  }

  replayLevel(): boolean {
    const session = this.options.session;
    const current = session.topState;
    if (
      this.config === null ||
      this.runtime === null ||
      (current !== 'paused' && current !== 'level_complete' && current !== 'level_failed')
    ) {
      return false;
    }
    const transition = transitionTopState(current, 'REPLAY', {});
    if (!isAcceptedTransition(transition)) {
      return false;
    }
    this.resetRuntime(this.config);
    return true;
  }

  requestExitLevel(): boolean {
    const session = this.options.session;
    if (session.topState !== 'paused' || this.runtime === null) {
      return false;
    }
    session.update({
      overlays: { ...session.overlays, dialog: { kind: 'exitLevel' } },
    });
    return true;
  }

  cancelExitLevel(): boolean {
    const session = this.options.session;
    if (session.overlays.dialog?.kind !== 'exitLevel') {
      return false;
    }
    session.update({
      overlays: { ...session.overlays, dialog: null },
    });
    return true;
  }

  confirmExitLevel(): boolean {
    const session = this.options.session;
    if (
      session.topState !== 'paused' ||
      this.runtime === null ||
      session.overlays.dialog?.kind !== 'exitLevel'
    ) {
      return false;
    }
    const transition = transitionTopState('paused', 'CONFIRM_EXIT', {});
    if (!isAcceptedTransition(transition)) {
      return false;
    }
    this.runtime = null;
    this.physics = null;
    this.config = null;
    this.introStep = null;
    this.clearLevelTransientState();
    session.update({
      topState: 'level_select',
      currentLevelId: null,
      pausedSubState: null,
      pausedSnapshot: null,
      overlays: { ...session.overlays, dialog: null },
      errorFreeze: false,
    });
    return true;
  }

  stepFixedTick(): void {
    const runtime = this.runtime;
    const physics = this.physics;
    const session = this.options.session;
    if (
      session.topState !== 'playing' ||
      session.errorFreeze ||
      runtime === null ||
      physics === null
    ) {
      return;
    }

    runtime.tick += 1;
    runtime.elapsedMs = Math.round((runtime.tick * 1000) / TICKS_PER_SECOND);

    const commands = this.pendingCommands;
    this.pendingCommands = [];
    const handledBirds = new Set<EntityId>();
    for (const command of commands) {
      if (command.type === 'Launch') {
        this.handleLaunchCommand(command);
      } else {
        this.handleTriggerCommand(command, handledBirds);
      }
    }

    this.runAutoAbilitySteps(runtime);

    const stepResult = physics.stepFixed();
    const snapshot = physics.getSnapshot();
    const snapshotById = this.syncRuntimeFromPhysics(runtime, snapshot);

    this.runContactAbilityHooks(runtime, stepResult.contacts);

    const startStateHp = new Map<EntityId, EntityStateHp>();
    for (const block of runtime.blocks) {
      startStateHp.set(block.id, { state: block.state, hp: block.hp });
    }
    for (const pig of runtime.pigs) {
      startStateHp.set(pig.id, { state: pig.state, hp: pig.hp });
    }

    this.outOfBoundsTerminalIds = new Set<EntityId>();
    const outOfBoundsTerminals: OutOfBoundsTerminal[] = [];
    const pendingSpent: SpentNarration[] = [];
    this.processOutOfBounds(
      runtime,
      physics,
      stepResult.outOfBounds,
      outOfBoundsTerminals,
      pendingSpent,
    );

    this.collectContactDamage(runtime, stepResult.contacts);
    this.commitStepDamage(
      runtime,
      physics,
      stepResult.contacts,
      startStateHp,
      outOfBoundsTerminals,
    );
    this.processBirdSpent(runtime, physics, snapshotById, pendingSpent);
  }

  private reportInvalidConfig(levelId: string, detail: string): void {
    this.options.logger.error('levels', 'INVALID_LEVEL_CONFIG', `${levelId}: ${detail}`);
    this.options.events.dispatch('NoticeRaised', { key: 'notice.levelConfigError' });
  }

  private clearLevelTransientState(): void {
    this.pendingCommands = [];
    this.pendingDamage = [];
    this.pendingImpulses = [];
    this.spawnedBirdIds = new Set<EntityId>();
    this.removedBodyIds = new Set<EntityId>();
    this.outOfBoundsTerminalIds = new Set<EntityId>();
    this.birdSequence = 0;
  }

  private resetRuntime(config: LevelConfig): void {
    this.physics = (this.options.createPhysicsWorld ?? (() => new PhysicsWorld()))();
    this.clearLevelTransientState();
    const blocks: BlockRuntime[] = [];
    const pigs: PigRuntime[] = [];
    for (const entity of config.entities) {
      if (entity.kind === 'block') {
        const spec = getBlockMaterial(entity.material);
        if (spec === undefined) {
          throw new Error(`Unknown block material: ${entity.material}`);
        }
        this.physics.addBlock({
          entityId: entity.id,
          material: entity.material,
          position: { x: entity.x, y: entity.y },
          width: entity.width,
          height: entity.height,
          rotation: entity.rotation,
        });
        blocks.push({
          id: entity.id,
          material: entity.material,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          state: 'intact',
          position: { x: entity.x, y: entity.y },
          width: entity.width,
          height: entity.height,
          rotation: entity.rotation,
        });
      } else {
        const spec = getPigType(entity.pigType);
        if (spec === undefined) {
          throw new Error(`Unknown pig type: ${entity.pigType}`);
        }
        this.physics.addPig({
          entityId: entity.id,
          pigTypeId: entity.pigType,
          position: { x: entity.x, y: entity.y },
        });
        pigs.push({
          id: entity.id,
          pigType: entity.pigType,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          state: 'alive',
          position: { x: entity.x, y: entity.y },
          radius: spec.radius,
        });
      }
    }
    const runtime: LevelRuntime = {
      levelId: config.id,
      phase: 'ready',
      currentBird: null,
      roundBirds: [],
      birdQueue: [...config.birdQueue],
      pigs,
      blocks,
      score: 0,
      elapsedMs: 0,
      tick: 0,
      roundStats: { smallPigsDefeated: 0, bigPigsDefeated: 0, blocksDestroyed: 0 },
      timers: createEmptyTimers(),
      aim: createEmptyAim(),
    };
    this.runtime = runtime;
    this.introStep = config.id === '1-1' && !this.options.session.tutorial.introSeen ? 1 : null;
    this.options.session.update({
      topState: 'playing',
      currentLevelId: config.id,
      pausedSubState: null,
      pausedSnapshot: null,
      errorFreeze: false,
      overlays: { ...this.options.session.overlays, dialog: null },
    });
    this.loadNextBird();
  }

  private loadNextBird(): boolean {
    const runtime = this.runtime;
    if (runtime === null || runtime.birdQueue.length === 0) {
      return false;
    }
    const birdType = runtime.birdQueue.shift() as BirdTypeId;
    const spec = getBirdType(birdType);
    if (spec === undefined) {
      return false;
    }
    this.birdSequence += 1;
    const bird: BirdRuntime = {
      id: `bird_${this.birdSequence}`,
      birdType,
      state: 'on_sling',
      abilityUsed: false,
      isClone: false,
      radius: spec.radius,
      mass: spec.relativeMass,
      position: { x: SLING_ANCHOR.x, y: SLING_ANCHOR.y },
      velocity: { x: 0, y: 0 },
      angle: 0,
      abilityState: {},
      scheduledSpentAtTick: null,
    };
    const previousPhase = runtime.phase;
    runtime.currentBird = bird;
    runtime.phase = 'ready';
    runtime.aim = createEmptyAim();
    runtime.timers.birdQuietTicks = {};
    runtime.timers.stableTicks = 0;
    runtime.timers.settleTicks = 0;
    runtime.timers.nextBirdDelayTicks = null;
    if (previousPhase !== 'ready') {
      this.dispatchPhase(previousPhase, 'ready');
    }
    this.options.events.dispatch('BirdLoaded', {
      birdId: bird.id,
      birdType,
      queueRemaining: runtime.birdQueue.length,
    });
    return true;
  }

  private dispatchPhase(from: Phase, to: Phase): void {
    if (from === to) {
      return;
    }
    this.options.events.dispatch('PhaseChanged', { from, to });
  }

  private applyPointerStretch(world: Vec2): boolean {
    const runtime = this.runtime;
    if (runtime === null || runtime.currentBird === null) {
      return false;
    }
    const stretch = computeStretch(world);
    if (stretch === null) {
      return false;
    }
    runtime.aim.stretch = stretch.stretch;
    runtime.aim.stretchVec = { ...stretch.stretchVec };
    runtime.aim.launchDirection = { ...stretch.launchDirection };
    runtime.aim.launchVelocity = { ...stretch.launchVelocity };
    runtime.aim.angleDeg = null;
    runtime.aim.power = null;
    runtime.currentBird.position = { ...stretch.birdPosition };
    runtime.currentBird.velocity = { x: 0, y: 0 };
    return true;
  }

  private applyKeyboardSolution(): void {
    const runtime = this.runtime;
    if (runtime === null || runtime.currentBird === null) {
      return;
    }
    const solution = computeKeyboardAim({
      angleDeg: runtime.aim.angleDeg ?? KEYBOARD_ANGLE_DEFAULT,
      power: runtime.aim.power ?? KEYBOARD_POWER_DEFAULT,
    });
    runtime.aim.stretch = solution.stretch;
    runtime.aim.stretchVec = subtract(solution.position, SLING_ANCHOR);
    runtime.aim.launchDirection = { ...solution.direction };
    runtime.aim.launchVelocity = { ...solution.velocity };
    runtime.aim.angleDeg = solution.angleDeg;
    runtime.aim.power = solution.power;
    runtime.currentBird.position = { ...solution.position };
    runtime.currentBird.velocity = { x: 0, y: 0 };
  }

  private cancelAim(): void {
    const runtime = this.runtime;
    if (runtime === null || runtime.currentBird === null) {
      return;
    }
    const previous = runtime.phase;
    runtime.phase = 'ready';
    runtime.currentBird.state = 'on_sling';
    runtime.currentBird.position = { x: SLING_ANCHOR.x, y: SLING_ANCHOR.y };
    runtime.currentBird.velocity = { x: 0, y: 0 };
    runtime.aim = createEmptyAim();
    this.dispatchPhase(previous, 'ready');
  }

  private buildPausedSnapshot(): PausedAimSnapshot | null {
    const runtime = this.runtime;
    if (runtime === null || runtime.phase !== 'aiming' || runtime.aim.mode === null) {
      return null;
    }
    if (runtime.aim.mode === 'pointer') {
      return {
        mode: 'pointer',
        stretch: runtime.aim.stretch,
        stretchVec: { ...runtime.aim.stretchVec },
      };
    }
    return {
      mode: 'keyboard',
      stretch: runtime.aim.stretch,
      stretchVec: { ...runtime.aim.stretchVec },
      angleDeg: runtime.aim.angleDeg ?? KEYBOARD_ANGLE_DEFAULT,
      power: runtime.aim.power ?? KEYBOARD_POWER_DEFAULT,
    };
  }

  private restoreAim(snapshot: PausedAimSnapshot): void {
    const runtime = this.runtime;
    if (runtime === null || runtime.currentBird === null) {
      return;
    }
    if (snapshot.mode === 'pointer') {
      const stretchVec = { ...snapshot.stretchVec };
      const direction = negate(normalize(stretchVec));
      const speed = (snapshot.stretch / MAX_STRETCH) * MAX_LAUNCH_SPEED;
      runtime.aim = {
        mode: 'pointer',
        stretch: snapshot.stretch,
        stretchVec,
        angleDeg: null,
        power: null,
        pointerId: null,
        launchDirection: direction,
        launchVelocity: scale(direction, speed),
      };
      runtime.currentBird.position = add(SLING_ANCHOR, stretchVec);
      runtime.currentBird.velocity = { x: 0, y: 0 };
      return;
    }
    runtime.aim = createEmptyAim();
    runtime.aim.mode = 'keyboard';
    runtime.aim.angleDeg = snapshot.angleDeg ?? KEYBOARD_ANGLE_DEFAULT;
    runtime.aim.power = snapshot.power ?? KEYBOARD_POWER_DEFAULT;
    this.applyKeyboardSolution();
  }

  private startFlight(
    velocity: Vec2 | null,
    position: Vec2 | undefined,
    enqueueCommand: boolean,
  ): boolean {
    const runtime = this.runtime;
    const session = this.options.session;
    if (runtime === null || runtime.currentBird === null || session.topState !== 'playing') {
      return false;
    }
    const bird = runtime.currentBird;
    if (bird.state !== 'on_sling' && bird.state !== 'aiming') {
      return false;
    }
    if (position !== undefined) {
      bird.position = { ...position };
    }
    let launchVelocity: Vec2;
    if (velocity !== null) {
      launchVelocity = { ...velocity };
    } else if (runtime.phase === 'aiming') {
      launchVelocity = { ...runtime.aim.launchVelocity };
    } else {
      launchVelocity = { x: 0, y: 0 };
    }
    const previousPhase = runtime.phase;
    bird.state = 'flying';
    bird.velocity = launchVelocity;
    runtime.phase = 'flying';
    runtime.roundBirds = [bird];
    runtime.aim = createEmptyAim();
    this.dispatchPhase(previousPhase, 'flying');
    this.noteIntroLaunch();
    if (enqueueCommand) {
      const speed = Math.hypot(launchVelocity.x, launchVelocity.y);
      const direction =
        speed > 0 ? { x: launchVelocity.x / speed, y: launchVelocity.y / speed } : { x: 1, y: 0 };
      const command: LaunchCommand = {
        type: 'Launch',
        source: 'pointer',
        direction,
        speed,
        stretch: Math.min(MAX_STRETCH, (speed / MAX_LAUNCH_SPEED) * MAX_STRETCH),
      };
      this.pendingCommands.push(command);
    }
    return true;
  }

  private noteIntroLaunch(): void {
    if (this.introStep === 1) {
      this.introStep = 2;
    }
  }

  private advanceIntroSkillInput(): void {
    if (this.introStep === 2) {
      this.introStep = 3;
    }
  }

  private handleLaunchCommand(command: LaunchCommand): void {
    const runtime = this.runtime;
    const physics = this.physics;
    if (runtime === null || physics === null) {
      return;
    }
    const bird = runtime.currentBird;
    if (bird === null) {
      return;
    }
    if (bird.state !== 'flying') {
      if (runtime.phase !== 'ready' && runtime.phase !== 'aiming') {
        return;
      }
      const speed = Number.isFinite(command.speed) ? command.speed : 0;
      const velocity = { x: command.direction.x * speed, y: command.direction.y * speed };
      if (!this.startFlight(velocity, undefined, false)) {
        return;
      }
    }
    if (this.spawnedBirdIds.has(bird.id)) {
      return;
    }
    const velocity = { ...bird.velocity };
    const spectrum: BirdSpawnSpec = {
      id: bird.id,
      birdType: bird.birdType,
      position: { ...bird.position },
      velocity,
      abilityUsed: bird.abilityUsed,
      isClone: bird.isClone,
      state: 'flying',
    };
    const entityId = physics.addBird(spectrum);
    this.spawnedBirdIds.add(entityId);
    const speed = Math.hypot(velocity.x, velocity.y);
    const direction = speed > 0 ? { x: velocity.x / speed, y: velocity.y / speed } : { x: 1, y: 0 };
    this.options.events.dispatch('BirdLaunched', {
      birdId: bird.id,
      birdType: bird.birdType,
      speed,
      direction,
    });
  }

  private handleTriggerCommand(
    command: PendingTriggerAbilityCommand,
    handledBirds: Set<EntityId>,
  ): void {
    const runtime = this.runtime;
    if (runtime === null) {
      return;
    }
    const bird = this.findRoundBird(command.birdId ?? runtime.currentBird?.id ?? null);
    if (bird === null || handledBirds.has(bird.id)) {
      return;
    }
    const view = this.toBirdView(bird);
    const gate = this.currentGate();
    const check = canTriggerAbility(view, gate);
    if (check === 'ignored') {
      return;
    }
    if (check === 'red_noop') {
      handledBirds.add(bird.id);
      this.advanceIntroSkillInput();
      return;
    }
    const birdSpec = getBirdType(bird.birdType);
    if (birdSpec === undefined) {
      return;
    }
    const handler = getAbilityHandler(birdSpec.ability);
    if (handler === undefined) {
      return;
    }
    if (handler.canTrigger !== undefined && !handler.canTrigger(view, gate)) {
      return;
    }
    handledBirds.add(bird.id);
    const resolution = resolveAbilityEffect({
      handler,
      bird: view,
      session: gate,
      tick: runtime.tick,
      activeBirdCount: this.activeBirdCount(runtime),
      activeBirdCap: MAX_BIRD_PROJECTILES,
    });
    this.applyAbilityResolution(bird, resolution);
    this.advanceIntroSkillInput();
  }

  private findRoundBird(birdId: EntityId | null): BirdRuntime | null {
    const runtime = this.runtime;
    if (runtime === null) {
      return null;
    }
    if (birdId === null) {
      return runtime.currentBird;
    }
    const mapped = runtime.roundBirds.find((bird) => bird.id === birdId);
    if (mapped !== undefined) {
      return mapped;
    }
    if (runtime.currentBird !== null && runtime.currentBird.id === birdId) {
      return runtime.currentBird;
    }
    return null;
  }

  private activeBirdCount(runtime: LevelRuntime): number {
    return runtime.roundBirds.filter((bird) => bird.state !== 'spent').length;
  }

  private toBirdView(bird: BirdRuntime): BirdView {
    return {
      id: bird.id,
      birdType: bird.birdType,
      position: { ...bird.position },
      velocity: { ...bird.velocity },
      state: bird.state,
      abilityUsed: bird.abilityUsed,
      isClone: bird.isClone,
    };
  }

  private currentGate(): SessionGate {
    const overlays: OverlayState = this.options.session.overlays;
    const overlayCount =
      (overlays.dialog !== null ? 1 : 0) +
      (overlays.portrait ? 1 : 0) +
      (overlays.errorPrompt ? 1 : 0);
    return {
      topState: this.options.session.topState,
      phase: this.runtime?.phase ?? 'ready',
      overlayCount,
    };
  }

  private runAutoAbilitySteps(runtime: LevelRuntime): void {
    for (const bird of [...runtime.roundBirds]) {
      if (bird.state !== 'flying') {
        continue;
      }
      const birdSpec = getBirdType(bird.birdType);
      if (birdSpec === undefined) {
        continue;
      }
      const handler = getAbilityHandler(birdSpec.ability);
      if (handler === undefined || handler.onFixedStep === undefined) {
        continue;
      }
      const birdView = this.toBirdView(bird);
      const contactTick = this.readContactTick(bird);
      const context: AbilityFixedStepContext =
        contactTick === undefined
          ? { bird: birdView, tick: runtime.tick }
          : { bird: birdView, tick: runtime.tick, contactTick };
      const effect = handler.onFixedStep(context);
      if (effect === undefined || effect === null) {
        continue;
      }
      this.applyAbilityResolution(bird, this.resolveRawEffect(bird, effect, runtime.tick));
    }
  }

  private runContactAbilityHooks(runtime: LevelRuntime, contacts: StepResult['contacts']): void {
    const processed = new Set<string>();
    for (const contact of contacts) {
      const actors = [contact.a, contact.b] as const;
      for (const [index, actor] of actors.entries()) {
        if (actor.category !== 'bird' || actor.entityId === undefined) {
          continue;
        }
        const bird = runtime.roundBirds.find((candidate) => candidate.id === actor.entityId);
        if (bird === undefined || bird.state !== 'flying') {
          continue;
        }
        const key = `${contact.pairKey}|${bird.id}`;
        if (processed.has(key)) {
          continue;
        }
        processed.add(key);
        const birdSpec = getBirdType(bird.birdType);
        if (birdSpec === undefined) {
          continue;
        }
        const handler = getAbilityHandler(birdSpec.ability);
        if (handler === undefined || handler.onContactStart === undefined) {
          continue;
        }
        const other = index === 0 ? contact.b : contact.a;
        const context: AbilityContactStartContext = {
          bird: this.toBirdView(bird),
          tick: runtime.tick,
          other: {
            id: other.entityId ?? other.category,
            category: other.category,
          },
          contactTick: this.readContactTick(bird),
        };
        const effect = handler.onContactStart(context);
        if (effect === undefined || effect === null) {
          continue;
        }
        this.applyAbilityResolution(bird, this.resolveRawEffect(bird, effect, runtime.tick));
      }
    }
  }

  private readContactTick(bird: BirdRuntime): number | null | undefined {
    const value = bird.abilityState.contactTick;
    if (typeof value === 'number') {
      return value;
    }
    if (value === null) {
      return null;
    }
    return undefined;
  }

  private resolveRawEffect(
    bird: BirdRuntime,
    effect: AbilityEffect,
    tick: number,
  ): ResolvedAbilityEffect {
    const patch: NextBirdPatch = {
      abilityUsed: effect.abilityUsed ?? bird.abilityUsed,
      ...(effect.velocity !== undefined ? { velocity: effect.velocity } : {}),
      ...(effect.removeBody !== undefined ? { removeBody: effect.removeBody } : {}),
      ...(effect.scheduleSpentAfterTicks !== undefined
        ? { scheduledSpentAtTick: tick + effect.scheduleSpentAfterTicks }
        : {}),
      ...(effect.statePatch !== undefined ? { statePatch: effect.statePatch } : {}),
    };
    const radialBlasts: RadialBlast[] =
      effect.radialBlast !== undefined ? [effect.radialBlast] : [];
    return {
      nextBirdPatch: patch,
      spawns: effect.spawns ?? [],
      radialBlasts,
      events: effect.events ?? [],
    };
  }

  private applyAbilityResolution(bird: BirdRuntime, resolution: ResolvedAbilityEffect): void {
    const physics = this.physics;
    const runtime = this.runtime;
    if (physics === null || runtime === null) {
      return;
    }
    const usedBefore = bird.abilityUsed;
    const patch = resolution.nextBirdPatch;
    bird.abilityUsed = patch.abilityUsed;
    if (patch.statePatch !== undefined) {
      this.mergeAbilityState(bird, patch.statePatch);
    }
    if (patch.scheduledSpentAtTick !== undefined) {
      bird.scheduledSpentAtTick = patch.scheduledSpentAtTick;
    }
    if (patch.velocity !== undefined) {
      bird.velocity = { ...patch.velocity };
      if (this.hasPhysicsBody(bird.id)) {
        physics.setVelocity(bird.id, patch.velocity);
      }
    }
    if (patch.removeBody === true) {
      this.removePhysicBody(bird.id);
    }
    for (const spawn of resolution.spawns) {
      this.spawnClone(spawn);
    }
    for (const blast of resolution.radialBlasts) {
      this.enqueueRadialBlast(runtime, blast);
    }
    let emittedTriggered = false;
    for (const event of resolution.events) {
      if (this.emitAbilityEvent(bird, event)) {
        emittedTriggered = true;
      }
    }
    if (!emittedTriggered && !usedBefore && bird.abilityUsed) {
      this.dispatchAbilityTriggered(bird);
    }
  }

  private mergeAbilityState(bird: BirdRuntime, patch: Readonly<Record<string, unknown>>): void {
    for (const [key, value] of Object.entries(patch)) {
      if (
        value === null ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        typeof value === 'string'
      ) {
        bird.abilityState[key] = value;
      }
    }
  }

  private hasPhysicsBody(entityId: EntityId): boolean {
    return this.spawnedBirdIds.has(entityId) && !this.removedBodyIds.has(entityId);
  }

  private removePhysicBody(entityId: EntityId): void {
    if (this.physics === null) {
      return;
    }
    this.physics.removeEntity(entityId);
    this.removedBodyIds.add(entityId);
  }

  private spawnClone(spec: BirdSpawnSpec): void {
    const physics = this.physics;
    const runtime = this.runtime;
    if (physics === null || runtime === null) {
      return;
    }
    const entityId = physics.addBird(spec);
    const typeSpec = getBirdType(spec.birdType);
    const clone: BirdRuntime = {
      id: entityId,
      birdType: spec.birdType,
      state: spec.state,
      abilityUsed: spec.abilityUsed,
      isClone: spec.isClone,
      radius: typeSpec?.radius ?? 0.3,
      mass: typeSpec?.relativeMass ?? 0.5,
      position: { ...spec.position },
      velocity: { ...spec.velocity },
      angle: 0,
      abilityState: {},
      scheduledSpentAtTick: null,
    };
    runtime.roundBirds.push(clone);
    this.spawnedBirdIds.add(entityId);
  }

  private enqueueRadialBlast(runtime: LevelRuntime, blast: RadialBlast): void {
    const entities: ExplosionEntity[] = [];
    for (const block of runtime.blocks) {
      const spec = getBlockMaterial(block.material);
      if (spec === undefined) {
        continue;
      }
      entities.push({
        entityId: block.id,
        category: 'block',
        type: block.material,
        state: block.state,
        hp: block.hp,
        maxHp: block.maxHp,
        score: spec.score,
        outOfBounds: this.outOfBoundsTerminalIds.has(block.id),
        position: { ...block.position },
      });
    }
    for (const pig of runtime.pigs) {
      const spec = getPigType(pig.pigType);
      if (spec === undefined) {
        continue;
      }
      entities.push({
        entityId: pig.id,
        category: 'pig',
        type: pig.pigType,
        state: pig.state,
        hp: pig.hp,
        maxHp: pig.maxHp,
        score: spec.score,
        outOfBounds: this.outOfBoundsTerminalIds.has(pig.id),
        position: { ...pig.position },
      });
    }
    const result = computeExplosion({
      center: blast.center,
      entities,
    });
    this.pendingDamage.push(...result.damages);
    this.pendingImpulses.push(...result.impulses);
  }

  private emitAbilityEvent(bird: BirdRuntime, event: AbilityEvent): boolean {
    if (event.kind !== 'triggerVfx') {
      return false;
    }
    this.dispatchAbilityTriggered(bird);
    return true;
  }

  private dispatchAbilityTriggered(bird: BirdRuntime): void {
    const birdSpec = getBirdType(bird.birdType);
    if (birdSpec === undefined) {
      return;
    }
    this.options.events.dispatch('AbilityTriggered', {
      birdId: bird.id,
      birdType: bird.birdType,
      ability: birdSpec.ability,
    });
  }

  private syncRuntimeFromPhysics(
    runtime: LevelRuntime,
    snapshot: PhysicsSnapshot,
  ): Map<EntityId, PhysicsBodySnapshot> {
    const snapshotById = new Map<EntityId, PhysicsBodySnapshot>();
    for (const entity of snapshot.entities) {
      if (entity.entityId !== null) {
        snapshotById.set(entity.entityId, entity);
      }
    }
    for (const block of runtime.blocks) {
      const body = snapshotById.get(block.id);
      if (body !== undefined) {
        block.position = { ...body.position };
      }
    }
    for (const pig of runtime.pigs) {
      const body = snapshotById.get(pig.id);
      if (body !== undefined) {
        pig.position = { ...body.position };
      }
    }
    for (const bird of runtime.roundBirds) {
      const body = snapshotById.get(bird.id);
      if (body !== undefined) {
        bird.position = { ...body.position };
        bird.velocity = { ...body.velocity };
        bird.angle = body.rotationRad;
      }
    }
    return snapshotById;
  }

  private processOutOfBounds(
    runtime: LevelRuntime,
    physics: PhysicsWorld,
    outOfBounds: StepResult['outOfBounds'],
    terminals: OutOfBoundsTerminal[],
    pendingSpent: SpentNarration[],
  ): void {
    const visited = new Set<EntityId>();
    for (const entityId of outOfBounds) {
      if (visited.has(entityId)) {
        continue;
      }
      visited.add(entityId);
      const bird = runtime.roundBirds.find((candidate) => candidate.id === entityId);
      if (bird !== undefined) {
        if (bird.state !== 'spent') {
          bird.state = 'spent';
          delete runtime.timers.birdQuietTicks[bird.id];
          physics.removeEntity(entityId);
          this.removedBodyIds.add(entityId);
          pendingSpent.push({ birdId: bird.id, reason: 'out_of_bounds' });
        } else {
          this.outOfBoundsTerminalIds.add(entityId);
        }
        this.outOfBoundsTerminalIds.add(entityId);
        continue;
      }
      const block = runtime.blocks.find((candidate) => candidate.id === entityId);
      if (block !== undefined) {
        if (!isTerminalBlockState(block.state)) {
          const spec = getBlockMaterial(block.material);
          const from = block.state;
          block.state = 'destroyed';
          block.hp = 0;
          this.outOfBoundsTerminalIds.add(entityId);
          terminals.push({
            entityId,
            category: 'block',
            from,
            to: 'destroyed',
            score: spec?.score ?? 0,
          });
          physics.removeEntity(entityId);
        }
        continue;
      }
      const pig = runtime.pigs.find((candidate) => candidate.id === entityId);
      if (pig !== undefined) {
        if (!isTerminalPigState(pig.state)) {
          const spec = getPigType(pig.pigType);
          const from = pig.state;
          pig.state = 'defeated';
          pig.hp = 0;
          this.outOfBoundsTerminalIds.add(entityId);
          terminals.push({
            entityId,
            category: 'pig',
            from,
            to: 'defeated',
            score: spec?.score ?? 0,
          });
          physics.removeEntity(entityId);
        }
      }
    }
  }

  private collectContactDamage(runtime: LevelRuntime, contacts: StepResult['contacts']): void {
    if (contacts.length === 0) {
      return;
    }
    const hpSnapshot = new Map<string, EntityHpView>();
    for (const block of runtime.blocks) {
      const spec = getBlockMaterial(block.material);
      if (spec === undefined) {
        continue;
      }
      hpSnapshot.set(block.id, {
        state: block.state,
        hp: block.hp,
        maxHp: block.maxHp,
        outOfBounds: this.outOfBoundsTerminalIds.has(block.id),
        targetDef: { vTh: spec.vTh, k: spec.k },
      });
    }
    for (const pig of runtime.pigs) {
      const spec = getPigType(pig.pigType);
      if (spec === undefined) {
        continue;
      }
      hpSnapshot.set(pig.id, {
        state: pig.state,
        hp: pig.hp,
        maxHp: pig.maxHp,
        outOfBounds: this.outOfBoundsTerminalIds.has(pig.id),
        targetDef: { vTh: spec.vTh, k: spec.k },
      });
    }
    for (const contact of contacts) {
      const events = collectDamageEvents(contact, hpSnapshot);
      this.pendingDamage.push(...events);
    }
  }

  private commitStepDamage(
    runtime: LevelRuntime,
    physics: PhysicsWorld,
    contacts: StepResult['contacts'],
    startStateHp: ReadonlyMap<EntityId, EntityStateHp>,
    outOfBoundsTerminals: readonly OutOfBoundsTerminal[],
  ): void {
    const entities: DamageEntity[] = [];
    for (const block of runtime.blocks) {
      const spec = getBlockMaterial(block.material);
      entities.push({
        entityId: block.id,
        category: 'block',
        state: block.state,
        hp: block.hp,
        maxHp: block.maxHp,
        score: spec?.score ?? 0,
        outOfBounds: false,
      });
    }
    for (const pig of runtime.pigs) {
      const spec = getPigType(pig.pigType);
      entities.push({
        entityId: pig.id,
        category: 'pig',
        state: pig.state,
        hp: pig.hp,
        maxHp: pig.maxHp,
        score: spec?.score ?? 0,
        outOfBounds: false,
      });
    }
    const commit = applyDamageBatch(entities, this.pendingDamage);
    const committedById = new Map(commit.entities.map((entity) => [entity.entityId, entity]));
    for (const block of runtime.blocks) {
      const next = committedById.get(block.id);
      if (next !== undefined) {
        block.hp = next.hp;
        block.state = next.state as BlockState;
      }
    }
    for (const pig of runtime.pigs) {
      const next = committedById.get(pig.id);
      if (next !== undefined) {
        pig.hp = next.hp;
        pig.state = next.state as PigState;
      }
    }

    const transitionsById = new Map<EntityId, EntityTransition>();
    for (const transition of commit.transitions) {
      transitionsById.set(transition.entityId, transition);
    }
    const outOfBoundsById = new Map<EntityId, OutOfBoundsTerminal>();
    for (const terminal of outOfBoundsTerminals) {
      outOfBoundsById.set(terminal.entityId, terminal);
    }

    let scoreDelta = 0;
    for (const block of runtime.blocks) {
      const start = startStateHp.get(block.id);
      const changed = start === undefined || start.state !== block.state || start.hp !== block.hp;
      if (changed) {
        this.options.events.dispatch('EntityDamaged', {
          entityId: block.id,
          kind: 'block',
          hp: block.hp,
          maxHp: block.maxHp,
          state: block.state,
        });
      }
      const transition = transitionsById.get(block.id);
      const outOfBounds = outOfBoundsById.get(block.id);
      const toDestroyed = transition?.to === 'destroyed' || outOfBounds !== undefined;
      if (toDestroyed) {
        this.options.events.dispatch('EntityDestroyed', {
          entityId: block.id,
          material: block.material,
        });
        runtime.roundStats.blocksDestroyed += 1;
        scoreDelta += transition?.scoreDelta ?? outOfBounds?.score ?? 0;
        physics.removeEntity(block.id);
      }
    }
    for (const pig of runtime.pigs) {
      const start = startStateHp.get(pig.id);
      const changed = start === undefined || start.state !== pig.state || start.hp !== pig.hp;
      if (changed) {
        this.options.events.dispatch('EntityDamaged', {
          entityId: pig.id,
          kind: 'pig',
          hp: pig.hp,
          maxHp: pig.maxHp,
          state: pig.state,
        });
      }
      const transition = transitionsById.get(pig.id);
      const outOfBounds = outOfBoundsById.get(pig.id);
      const toDefeated = transition?.to === 'defeated' || outOfBounds !== undefined;
      if (toDefeated) {
        this.options.events.dispatch('EntityDefeated', {
          entityId: pig.id,
          pigType: pig.pigType,
        });
        if (pig.pigType === 'big') {
          runtime.roundStats.bigPigsDefeated += 1;
        } else {
          runtime.roundStats.smallPigsDefeated += 1;
        }
        scoreDelta += transition?.scoreDelta ?? outOfBounds?.score ?? 0;
        physics.removeEntity(pig.id);
      }
    }

    if (scoreDelta > 0) {
      runtime.score += scoreDelta;
      const breakdown = this.buildBreakdown(runtime);
      this.options.events.dispatch('ScoreChanged', {
        score: runtime.score,
        breakdown,
      });
    }

    const aliveIds = new Set<EntityId>();
    for (const block of runtime.blocks) {
      if (!isTerminalBlockState(block.state) && !this.outOfBoundsTerminalIds.has(block.id)) {
        aliveIds.add(block.id);
      }
    }
    for (const pig of runtime.pigs) {
      if (!isTerminalPigState(pig.state) && !this.outOfBoundsTerminalIds.has(pig.id)) {
        aliveIds.add(pig.id);
      }
    }
    const impulses = this.pendingImpulses.filter((impulse) => aliveIds.has(impulse.targetId));
    if (impulses.length > 0) {
      physics.applyImpulses(impulses);
    }
    this.pendingDamage = [];
    this.pendingImpulses = [];

    if (contacts.length > 0) {
      this.options.events.dispatch('ContactDamageSettled', { events: contacts });
    }
  }

  private buildBreakdown(runtime: LevelRuntime): ScoreDetails {
    return buildScoreDetails({
      smallCount: runtime.roundStats.smallPigsDefeated,
      bigCount: runtime.roundStats.bigPigsDefeated,
      destroyedBlockCount: runtime.roundStats.blocksDestroyed,
      remainingBirdCount: 0,
    });
  }

  private processBirdSpent(
    runtime: LevelRuntime,
    physics: PhysicsWorld,
    snapshotById: ReadonlyMap<EntityId, PhysicsBodySnapshot>,
    pendingSpent: readonly SpentNarration[],
  ): void {
    for (const narration of pendingSpent) {
      this.options.events.dispatch('BirdSpent', {
        birdId: narration.birdId,
        reason: narration.reason,
      });
    }
    for (const bird of runtime.roundBirds) {
      if (bird.state === 'spent') {
        continue;
      }
      let reason: SpentNarration['reason'] | null = null;
      if (bird.scheduledSpentAtTick !== null) {
        if (runtime.tick >= bird.scheduledSpentAtTick) {
          reason = 'exploded';
        }
      } else {
        const body = snapshotById.get(bird.id);
        if (body !== undefined) {
          const previousTicks = runtime.timers.birdQuietTicks[bird.id] ?? 0;
          const quiet = stepBirdQuiet(
            { state: bird.state, ticks: previousTicks },
            body.velocity,
            body.angularVelocity,
          );
          runtime.timers.birdQuietTicks[bird.id] = quiet.ticks;
          if (quiet.spent) {
            reason = 'quiet';
          }
        }
      }
      if (reason !== null) {
        bird.state = 'spent';
        delete runtime.timers.birdQuietTicks[bird.id];
        if (this.hasPhysicsBody(bird.id)) {
          physics.removeEntity(bird.id);
          this.removedBodyIds.add(bird.id);
        }
        this.options.events.dispatch('BirdSpent', { birdId: bird.id, reason });
      }
    }

    let enteredSettling = false;
    if (
      runtime.phase === 'flying' &&
      runtime.roundBirds.length > 0 &&
      runtime.roundBirds.every((bird) => bird.state === 'spent')
    ) {
      const previous = runtime.phase;
      runtime.phase = 'settling';
      runtime.currentBird = null;
      runtime.roundBirds = [];
      runtime.timers.stableTicks = 0;
      runtime.timers.settleTicks = 0;
      runtime.timers.nextBirdDelayTicks = null;
      runtime.timers.birdQuietTicks = {};
      this.dispatchPhase(previous, 'settling');
      this.options.events.dispatch('RoundSettlingStarted', {});
      enteredSettling = true;
    }

    if (runtime.phase === 'settling' && !enteredSettling) {
      this.runSettling(runtime, snapshotById);
    }
  }

  private runSettling(
    runtime: LevelRuntime,
    snapshotById: ReadonlyMap<EntityId, PhysicsBodySnapshot>,
  ): void {
    if (runtime.timers.nextBirdDelayTicks !== null) {
      runtime.timers.nextBirdDelayTicks -= 1;
      if (runtime.timers.nextBirdDelayTicks <= 0) {
        runtime.timers.nextBirdDelayTicks = null;
        this.loadNextBird();
      }
      return;
    }
    const withinLimits = this.allDynamicWithinLimits(runtime, snapshotById);
    const result = stepSettling(
      runtime.timers.stableTicks,
      runtime.timers.settleTicks,
      withinLimits,
    );
    runtime.timers.stableTicks = result.stableTicks;
    runtime.timers.settleTicks = result.settleTicks;
    if (!result.completed) {
      return;
    }
    const alivePigs = runtime.pigs.filter((pig) => pig.state === 'alive').length;
    const outcome = resolveSettleOutcome(alivePigs, runtime.birdQueue.length);
    if (outcome === 'complete') {
      this.finishLevelComplete(runtime);
    } else if (outcome === 'next_bird') {
      runtime.timers.nextBirdDelayTicks = NEXT_BIRD_DELAY_TICKS;
    } else {
      this.finishLevelFailed(runtime);
    }
  }

  private allDynamicWithinLimits(
    runtime: LevelRuntime,
    snapshotById: ReadonlyMap<EntityId, PhysicsBodySnapshot>,
  ): boolean {
    for (const block of runtime.blocks) {
      if (isTerminalBlockState(block.state)) {
        continue;
      }
      const body = snapshotById.get(block.id);
      if (
        body !== undefined &&
        (body.speed > STABLE_LINEAR_SPEED || Math.abs(body.angularVelocity) > STABLE_ANGULAR_SPEED)
      ) {
        return false;
      }
    }
    for (const pig of runtime.pigs) {
      if (isTerminalPigState(pig.state)) {
        continue;
      }
      const body = snapshotById.get(pig.id);
      if (
        body !== undefined &&
        (body.speed > STABLE_LINEAR_SPEED || Math.abs(body.angularVelocity) > STABLE_ANGULAR_SPEED)
      ) {
        return false;
      }
    }
    return true;
  }

  private finishLevelComplete(runtime: LevelRuntime): void {
    const session = this.options.session;
    const handler = this.options.settlement;
    if (handler !== undefined) {
      handler.handleComplete(runtime.levelId, runtime);
    }
    if (session.topState === 'playing') {
      session.update({ topState: 'level_complete' });
    }
  }

  private finishLevelFailed(runtime: LevelRuntime): void {
    const session = this.options.session;
    const handler = this.options.settlement;
    if (handler !== undefined) {
      handler.handleFailed(runtime.levelId, runtime);
    } else {
      this.options.events.dispatch('LevelFailed', { levelId: runtime.levelId });
    }
    if (session.topState === 'playing') {
      session.update({ topState: 'level_failed' });
    }
  }
}
