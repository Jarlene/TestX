/**
 * Shared application-layer fixtures for LevelController integration tests.
 *
 * Every level fixture satisfies level validator rules 1-8. Platforms, sessions,
 * chapter loaders and settlement recorders are deterministic test doubles with
 * no global state; PhysicsWorld itself is always the real implementation.
 */

import { DOMAIN_EVENT_NAMES, EventDispatcher } from '../../src/app/events';
import type { DomainEventMap, DomainEventName } from '../../src/app/events';
import { GameSession } from '../../src/app/GameSession';
import type { SaveData, SaveLoadMode } from '../../src/app/GameSession';
import { LevelController } from '../../src/app/LevelController';
import type {
  ChapterLoadPhase,
  ChapterLoader,
  LevelConfig,
  LevelConfigBlock,
  LevelConfigPig,
  LevelControllerOptions,
  LevelRuntime,
  LevelSettlementHandler,
} from '../../src/app/LevelController';
import type { ChapterNumber, LevelId } from '../../src/core/levelOrder';
import { getPigType } from '../../src/core/registry';
import {
  buildScoreDetails,
  computeUnlockedAfterClear,
  evaluateStars,
  updateBestRecord,
  type ScoreDetails,
} from '../../src/core/scoring';
import type { BirdTypeId } from '../../src/core/types';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { CollectingLogger } from './fakes';
import { FIXED_NOW_ISO } from './saveFixtures';

export const APP_FIXED_CLEARED_AT = FIXED_NOW_ISO;

export type LevelConfigEntity = LevelConfigBlock | LevelConfigPig;

export interface TestSessionOptions {
  readonly unlockedLevelId?: LevelId;
  readonly introSeen?: boolean;
  readonly levels?: SaveData['levels'];
  readonly mode?: SaveLoadMode;
}

export function createTestSession(options: TestSessionOptions = {}): GameSession {
  const save: SaveData = {
    schemaVersion: 1,
    unlockedLevelId: options.unlockedLevelId ?? '1-1',
    levels: options.levels ?? {},
    settings: {
      masterVolume: 80,
      musicVolume: 60,
      sfxVolume: 80,
      muted: false,
      trajectoryPreview: true,
    },
    tutorial: {
      introSeen: options.introSeen ?? true,
      abilityTipsSeen: [],
    },
  };
  const session = new GameSession({ mode: options.mode ?? 'normal', save });
  session.update({ topState: 'level_select' });
  return session;
}

export interface LevelConfigInput {
  readonly id: LevelId;
  readonly birdQueue: readonly BirdTypeId[];
  readonly entities: readonly LevelConfigEntity[];
  readonly name?: string;
  readonly star2Score?: number;
  readonly star3Score?: number;
}

function chapterOf(levelId: LevelId): ChapterNumber {
  return Number(levelId.split('-')[0]) as ChapterNumber;
}

export function chapterPhaseFor(chapter: ChapterNumber): ChapterLoadPhase {
  if (chapter === 1) return 'chapter1';
  if (chapter === 2) return 'chapter2';
  return 'chapter3';
}

export function makeLevelConfig(input: LevelConfigInput): LevelConfig {
  let pigScore = 0;
  let blockCount = 0;
  for (const entity of input.entities) {
    if (entity.kind === 'block') {
      blockCount += 1;
    } else {
      pigScore += getPigType(entity.pigType)?.score ?? 0;
    }
  }
  const baseScore = pigScore + blockCount * 500;
  const remainingCap = Math.max(0, input.birdQueue.length - 1) * 10000;
  const star2Score = input.star2Score ?? Math.max(1, baseScore);
  const star3Score =
    input.star3Score ?? Math.max(baseScore + 1, baseScore + Math.min(remainingCap, 10000));
  return {
    schemaVersion: 1,
    id: input.id,
    chapter: chapterOf(input.id),
    name: input.name ?? `关卡 ${input.id}`,
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: [...input.birdQueue],
    star2Score,
    star3Score,
    entities: input.entities.map((entity) => ({ ...entity })),
  };
}

function woodBlock(id = 'b1'): LevelConfigBlock {
  return { id, kind: 'block', material: 'wood', x: 8, y: 10, width: 1, height: 1, rotation: 0 };
}

function groundPig(id = 'p1'): LevelConfigPig {
  return { id, kind: 'pig', pigType: 'small', x: 18, y: 0.5 };
}

export const APP_LEVEL_FIXTURES = {
  woodRed: makeLevelConfig({
    id: '1-1',
    name: '红鸟木块',
    birdQueue: ['red', 'red'],
    entities: [woodBlock(), groundPig()],
  }),
  woodChuck: makeLevelConfig({
    id: '1-3',
    name: '黄鸟木块',
    birdQueue: ['chuck', 'red'],
    entities: [woodBlock(), groundPig()],
  }),
  pigSmall: makeLevelConfig({
    id: '1-1',
    name: '普通猪',
    birdQueue: ['red', 'red'],
    entities: [{ id: 'p1', kind: 'pig', pigType: 'small', x: 8, y: 10 }],
  }),
  pigBig: makeLevelConfig({
    id: '1-1',
    name: '大猪',
    birdQueue: ['red', 'red'],
    entities: [{ id: 'p1', kind: 'pig', pigType: 'big', x: 8, y: 10 }],
  }),
  pigPair: makeLevelConfig({
    id: '1-1',
    name: '双猪',
    birdQueue: ['red', 'red'],
    entities: [
      { id: 'p1', kind: 'pig', pigType: 'small', x: 6, y: 10 },
      { id: 'p2', kind: 'pig', pigType: 'small', x: 8, y: 10 },
    ],
  }),
  sprint: makeLevelConfig({
    id: '1-3',
    name: '冲刺',
    birdQueue: ['chuck', 'red'],
    entities: [groundPig()],
  }),
  split: makeLevelConfig({
    id: '2-1',
    name: '分裂',
    birdQueue: ['blues', 'red'],
    entities: [groundPig()],
  }),
  bombExplosion: makeLevelConfig({
    id: '3-1',
    name: '爆炸',
    birdQueue: ['bomb', 'red'],
    entities: [
      { id: 'b1', kind: 'block', material: 'stone', x: 10, y: 8, width: 1, height: 1, rotation: 0 },
      { id: 'b2', kind: 'block', material: 'wood', x: 10, y: 8, width: 1, height: 1, rotation: 0 },
      {
        id: 'b3',
        kind: 'block',
        material: 'stone',
        x: 11.1,
        y: 8,
        width: 1,
        height: 1,
        rotation: 0,
      },
      { id: 'p1', kind: 'pig', pigType: 'small', x: 10, y: 8 },
      { id: 'p2', kind: 'pig', pigType: 'big', x: 10, y: 8 },
    ],
    star2Score: 12000,
    star3Score: 20000,
  }),
  bombAuto: makeLevelConfig({
    id: '3-1',
    name: '自动爆炸',
    birdQueue: ['bomb', 'red'],
    entities: [{ id: 'p1', kind: 'pig', pigType: 'small', x: 19.5, y: 0.5 }],
  }),
  nextBird: makeLevelConfig({
    id: '1-1',
    name: '回合流转',
    birdQueue: ['red', 'red'],
    entities: [groundPig()],
  }),
  ac12Complete: makeLevelConfig({
    id: '1-1',
    name: '通关结算',
    birdQueue: ['red', 'red'],
    entities: [
      { id: 'p1', kind: 'pig', pigType: 'small', x: 8, y: 10 },
      { id: 'b1', kind: 'block', material: 'wood', x: 10, y: 3, width: 1, height: 1, rotation: 0 },
      { id: 'b2', kind: 'block', material: 'wood', x: 10, y: 4, width: 1, height: 1, rotation: 0 },
      { id: 'b3', kind: 'block', material: 'wood', x: 10, y: 5, width: 1, height: 1, rotation: 0 },
      { id: 'b4', kind: 'block', material: 'wood', x: 10, y: 6, width: 1, height: 1, rotation: 0 },
      { id: 'b5', kind: 'block', material: 'wood', x: 10, y: 7, width: 1, height: 1, rotation: 0 },
      { id: 'b6', kind: 'block', material: 'wood', x: 10, y: 8, width: 1, height: 1, rotation: 0 },
    ],
    star2Score: 7000,
    star3Score: 10000,
  }),
} as const;

export function levelChapters(
  ...levels: readonly LevelConfig[]
): Partial<Record<ChapterLoadPhase, readonly LevelConfig[]>> {
  const grouped: Partial<Record<ChapterLoadPhase, LevelConfig[]>> = {};
  for (const level of levels) {
    const phase = chapterPhaseFor(level.chapter);
    const bucket = grouped[phase] ?? [];
    bucket.push(level);
    grouped[phase] = bucket;
  }
  return grouped;
}

export class RecordingChapterLoader implements ChapterLoader {
  readonly calls: ChapterLoadPhase[] = [];

  constructor(
    private readonly levelsByPhase: Partial<Record<ChapterLoadPhase, readonly unknown[]>> = {},
    private readonly failures: Partial<Record<ChapterLoadPhase, Error>> = {},
  ) {}

  async load(phase: ChapterLoadPhase): Promise<readonly unknown[]> {
    this.calls.push(phase);
    const failure = this.failures[phase];
    if (failure !== undefined) {
      throw failure;
    }
    const levels = this.levelsByPhase[phase];
    if (levels === undefined) {
      throw new Error(`No levels registered for phase ${phase}`);
    }
    return levels;
  }
}

export type CollectedEvent<K extends DomainEventName = DomainEventName> = {
  readonly name: K;
  readonly payload: DomainEventMap[K];
};

export class EventRecorder {
  readonly events: CollectedEvent[] = [];
  private readonly unsubscribes: (() => void)[] = [];

  constructor(dispatcher: EventDispatcher) {
    for (const name of DOMAIN_EVENT_NAMES) {
      this.unsubscribes.push(
        dispatcher.subscribe(name, (payload) => {
          this.events.push({ name, payload } as CollectedEvent);
        }),
      );
    }
  }

  of<K extends DomainEventName>(name: K): CollectedEvent<K>[] {
    return this.events.filter((event): event is CollectedEvent<K> => event.name === name);
  }

  count<K extends DomainEventName>(name: K): number {
    return this.of(name).length;
  }

  clear(): void {
    this.events.length = 0;
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribes) {
      unsubscribe();
    }
    this.unsubscribes.length = 0;
  }
}

export interface SettlementThresholds {
  readonly star2Score: number;
  readonly star3Score: number;
}

export interface SettlementCall {
  readonly levelId: LevelId;
  readonly runtime: LevelRuntime;
}

export interface CompleteSettlementResult {
  readonly levelId: LevelId;
  readonly runtime: LevelRuntime;
  readonly details: ScoreDetails;
  readonly finalScore: number;
  readonly stars: 1 | 2 | 3;
  readonly record: {
    readonly stars: number;
    readonly bestScore: number;
    readonly clearedAt: string;
  };
  readonly unlockedLevelId: LevelId;
}

export class RecordingSettlement implements LevelSettlementHandler {
  readonly completeCalls: SettlementCall[] = [];
  readonly failedCalls: SettlementCall[] = [];
  lastComplete: CompleteSettlementResult | null = null;

  constructor(
    private readonly session: GameSession,
    private readonly thresholds: Partial<Record<LevelId, SettlementThresholds>> = {},
  ) {}

  handleComplete(levelId: LevelId, runtime: LevelRuntime): void {
    this.completeCalls.push({ levelId, runtime });
    const details = buildScoreDetails({
      smallCount: runtime.roundStats.smallPigsDefeated,
      bigCount: runtime.roundStats.bigPigsDefeated,
      destroyedBlockCount: runtime.roundStats.blocksDestroyed,
      remainingBirdCount: runtime.birdQueue.length,
    });
    const finalScore = details.finalScore;
    const threshold = this.thresholds[levelId];
    const stars =
      threshold === undefined
        ? 1
        : (evaluateStars(finalScore, threshold.star2Score, threshold.star3Score) as 1 | 2 | 3);
    const old = this.session.levels[levelId];
    const { record } = updateBestRecord(old, { finalScore, stars }, APP_FIXED_CLEARED_AT);
    const unlockedLevelId = computeUnlockedAfterClear(this.session.unlockedLevelId, levelId);
    this.lastComplete = { levelId, runtime, details, finalScore, stars, record, unlockedLevelId };
    this.session.update({
      levels: { ...this.session.levels, [levelId]: record },
      unlockedLevelId,
      topState: 'level_complete',
    });
  }

  handleFailed(levelId: LevelId, runtime: LevelRuntime): void {
    this.failedCalls.push({ levelId, runtime });
    this.session.update({ topState: 'level_failed' });
  }
}

export interface ControllerHarnessOptions {
  readonly session?: GameSession;
  readonly levelsByPhase?: Partial<Record<ChapterLoadPhase, readonly unknown[]>>;
  readonly chapterFailures?: Partial<Record<ChapterLoadPhase, Error>>;
  readonly chapterLoader?: ChapterLoader;
  readonly settlement?: LevelSettlementHandler;
  readonly createPhysicsWorld?: () => PhysicsWorld;
  readonly onChapterLoadFailed?: (phase: ChapterLoadPhase, error: unknown) => void;
}

export interface ControllerHarness {
  readonly session: GameSession;
  readonly events: EventDispatcher;
  readonly logger: CollectingLogger;
  readonly recorder: EventRecorder;
  readonly loader: ChapterLoader | undefined;
  readonly settlement: LevelSettlementHandler;
  readonly controller: LevelController;
}

export function createControllerHarness(options: ControllerHarnessOptions = {}): ControllerHarness {
  const session = options.session ?? createTestSession();
  const events = new EventDispatcher();
  const logger = new CollectingLogger();
  const recorder = new EventRecorder(events);
  let loader: ChapterLoader | undefined = options.chapterLoader;
  if (loader === undefined && options.levelsByPhase !== undefined) {
    loader = new RecordingChapterLoader(options.levelsByPhase, options.chapterFailures ?? {});
  }
  const settlement = options.settlement ?? new RecordingSettlement(session);
  const controllerOptions: LevelControllerOptions = {
    session,
    events,
    logger,
    settlement,
    ...(loader !== undefined ? { chapterLoader: loader } : {}),
    ...(options.createPhysicsWorld !== undefined
      ? { createPhysicsWorld: options.createPhysicsWorld }
      : {}),
    ...(options.onChapterLoadFailed !== undefined
      ? { onChapterLoadFailed: options.onChapterLoadFailed }
      : {}),
  };
  const controller = new LevelController(controllerOptions);
  return { session, events, logger, recorder, loader, settlement, controller };
}
