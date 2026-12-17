import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABILITY_HANDLERS } from '../../../src/core/registry';
import type {
  AbilityEffect,
  AbilityTriggerContext,
  BirdSpawnSpec,
} from '../../../src/core/abilities';
import type { AbilityHint, PendingTriggerAbilityCommand } from '../../../src/input/types';
import type { LevelRuntime } from '../../../src/app/LevelController';
import { PhysicsWorld } from '../../../src/physics/PhysicsWorld';
import type { BirdRuntime } from '../../../src/app/LevelController';
import {
  APP_LEVEL_FIXTURES,
  RecordingChapterLoader,
  RecordingSettlement,
  createControllerHarness,
  createTestSession,
  levelChapters,
  makeLevelConfig,
  type ControllerHarnessOptions,
} from '../../fixtures/appFixtures';
import { FIXED_NOW_ISO } from '../../fixtures/saveFixtures';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const controllerSource = readFileSync(resolve(projectRoot, 'src/app/LevelController.ts'), 'utf8');

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function harnessFor(
  level: ReturnType<typeof makeLevelConfig>,
  options: Omit<ControllerHarnessOptions, 'levelsByPhase'> = {},
) {
  const session = options.session ?? createTestSession({ unlockedLevelId: level.id });
  return createControllerHarness({
    ...options,
    session,
    levelsByPhase: levelChapters(level),
  });
}

function triggerForBird(
  bird: Pick<BirdRuntime, 'id' | 'birdType'>,
  hint?: AbilityHint,
): PendingTriggerAbilityCommand {
  return {
    type: 'TriggerAbility',
    source: 'pointer',
    birdId: bird.id,
    birdType: bird.birdType,
    abilityHint: hint ?? (bird.birdType === 'red' ? 'red_noop' : 'trigger'),
  };
}

function stepUntil(
  controller: { stepFixedTick(): void },
  predicate: () => boolean,
  maxSteps = 300,
): number {
  for (let step = 1; step <= maxSteps; step += 1) {
    controller.stepFixedTick();
    if (predicate()) {
      return step;
    }
  }
  throw new Error(`condition not met within ${maxSteps} fixed ticks`);
}

function runtimeOf(harness: { controller: { getRuntime(): LevelRuntime | null } }): LevelRuntime {
  const runtime = harness.controller.getRuntime();
  if (runtime === null) {
    throw new Error('runtime is null');
  }
  return runtime;
}

function expectVecClose(
  actual: { x: number; y: number },
  expected: { x: number; y: number },
  digits = 3,
) {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LevelController 进入关卡（AC-01 / 二次解锁 / 非法配置 / 章节懒加载）', () => {
  it('AC-01 进入真实 1-1：ready、红鸟上弓、队列余 2、0 分、实体与计时器完整', async () => {
    const session = createTestSession({ unlockedLevelId: '1-1', introSeen: true });
    const harness = createControllerHarness({ session });

    const result = await harness.controller.enterLevel('1-1');

    expect(result.ok).toBe(true);
    const runtime = runtimeOf(harness);
    expect(runtime.levelId).toBe('1-1');
    expect(runtime.phase).toBe('ready');
    expect(runtime.currentBird).toMatchObject({
      birdType: 'red',
      state: 'on_sling',
      abilityUsed: false,
    });
    expect(runtime.currentBird?.position).toEqual({ x: 2.5, y: 4.5 });
    expect(runtime.birdQueue).toEqual(['red', 'red']);
    expect(runtime.score).toBe(0);
    expect(runtime.elapsedMs).toBe(0);
    expect(runtime.tick).toBe(0);
    expect(runtime.pigs).toHaveLength(1);
    expect(runtime.blocks).toHaveLength(6);
    expect(Object.keys(runtime.timers).sort()).toEqual([
      'birdQuietTicks',
      'nextBirdDelayTicks',
      'settleTicks',
      'stableTicks',
    ]);
    expect(harness.session.topState).toBe('playing');
    expect(harness.session.currentLevelId).toBe('1-1');

    const snapshot = harness.controller.getPhysicsWorld()?.getSnapshot();
    expect(snapshot?.entities).toHaveLength(8);
    expect(snapshot?.entities.filter((entity) => entity.kind === 'ground')).toHaveLength(1);
    expect(snapshot?.entities.filter((entity) => entity.kind === 'bird')).toHaveLength(0);

    const loaded = harness.recorder.of('BirdLoaded');
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.payload).toEqual({
      birdId: runtime.currentBird?.id,
      birdType: 'red',
      queueRemaining: 2,
    });
  });

  it('二次解锁校验：未解锁关卡被拦截且不触发章节加载', async () => {
    const levels = {
      chapter1: [
        APP_LEVEL_FIXTURES.woodRed,
        makeLevelConfig({
          id: '1-2',
          name: '第二关',
          birdQueue: ['red', 'red'],
          entities: [{ id: 'p1', kind: 'pig', pigType: 'small', x: 18, y: 0.5 }],
        }),
      ],
    };
    const session = createTestSession({ unlockedLevelId: '1-1' });
    const loader = new RecordingChapterLoader(levels);
    const harness = createControllerHarness({ session, chapterLoader: loader });
    const settlement = new RecordingSettlement(session);

    const result = await harness.controller.enterLevel('1-2');

    expect(result).toEqual({ ok: false, reason: 'locked' });
    expect(loader.calls).toEqual([]);
    expect(harness.controller.getRuntime()).toBeNull();
    expect(harness.session.topState).toBe('level_select');
    expect(settlement.completeCalls).toEqual([]);
  });

  it('非法配置阻止进入并提示 notice.levelConfigError，不改变会话与运行时', async () => {
    const invalid = {
      ...APP_LEVEL_FIXTURES.woodRed,
      star3Score: 999999,
    };
    const session = createTestSession({ unlockedLevelId: '1-1' });
    const harness = createControllerHarness({
      session,
      levelsByPhase: levelChapters(invalid),
    });

    const result = await harness.controller.enterLevel('1-1');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid_config');
      expect(result.issues?.length).toBeGreaterThan(0);
    }
    expect(harness.controller.getRuntime()).toBeNull();
    expect(session.topState).toBe('level_select');
    expect(session.currentLevelId).toBeNull();
    expect(harness.logger.errors).toEqual([
      expect.objectContaining({ module: 'levels', errorType: 'INVALID_LEVEL_CONFIG' }),
    ]);
    const notices = harness.recorder.of('NoticeRaised');
    expect(notices.map((event) => event.payload.key)).toEqual(['notice.levelConfigError']);
  });

  it('未知关卡 ID 直接拦截并提示 notice.levelConfigError', async () => {
    const harness = createControllerHarness({
      session: createTestSession({ unlockedLevelId: '3-4' }),
      levelsByPhase: levelChapters(APP_LEVEL_FIXTURES.woodRed),
    });

    const result = await harness.controller.enterLevel('9-9' as never);

    expect(result.ok).toBe(false);
    expect(harness.recorder.of('NoticeRaised').map((event) => event.payload.key)).toEqual([
      'notice.levelConfigError',
    ]);
    expect(harness.controller.getRuntime()).toBeNull();
  });

  it('章节按 phase 懒加载并缓存；chapter2 失败触发失败回调且不进入关卡', async () => {
    const level22 = makeLevelConfig({
      id: '2-2',
      name: '高塔',
      birdQueue: ['red', 'red'],
      entities: [{ id: 'p1', kind: 'pig', pigType: 'small', x: 18, y: 0.5 }],
    });
    const loader = new RecordingChapterLoader({
      chapter1: [APP_LEVEL_FIXTURES.woodRed],
      chapter2: [level22],
    });
    const session = createTestSession({ unlockedLevelId: '3-4', introSeen: true });
    const harness = createControllerHarness({ session, chapterLoader: loader });

    expect(loader.calls).toEqual([]);
    expect((await harness.controller.enterLevel('1-1')).ok).toBe(true);
    expect(loader.calls).toEqual(['chapter1']);
    expect((await harness.controller.enterLevel('2-2')).ok).toBe(true);
    expect(loader.calls).toEqual(['chapter1', 'chapter2']);
    expect((await harness.controller.enterLevel('2-2')).ok).toBe(true);
    expect(loader.calls).toEqual(['chapter1', 'chapter2']);

    const failure = new Error('chunk load failed');
    const failedCallback = vi.fn();
    const failingLoader = new RecordingChapterLoader(
      { chapter1: [APP_LEVEL_FIXTURES.woodRed] },
      { chapter2: failure },
    );
    const failingSession = createTestSession({ unlockedLevelId: '2-1' });
    const failingHarness = createControllerHarness({
      session: failingSession,
      chapterLoader: failingLoader,
      onChapterLoadFailed: failedCallback,
    });

    const failed = await failingHarness.controller.enterLevel('2-1');

    expect(failed).toEqual({ ok: false, reason: 'chapter_load_failed' });
    expect(failedCallback).toHaveBeenCalledWith('chapter2', failure);
    expect(failingHarness.logger.errors).toEqual([
      expect.objectContaining({ module: 'levels', errorType: 'CHAPTER_LOAD_FAILED' }),
    ]);
    expect(failingHarness.recorder.of('NoticeRaised').map((event) => event.payload.key)).toEqual([
      'chapter.loadFailed',
    ]);
    expect(failingHarness.controller.getRuntime()).toBeNull();
    expect(failingSession.topState).toBe('level_select');
  });
});

describe('LevelController 瞄准、发射与暂停（AC-02 / AC-03 / AC-14）', () => {
  it('AC-02/AC-03 拉伸 0.2 松手不发射；拉伸 2.0 松手以 22 m/s 朝锚点发射并进入 flying', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.woodRed, {
      session: createTestSession({ unlockedLevelId: '1-1', introSeen: false }),
    });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    const queueBefore = [...runtime.birdQueue];
    expect(harness.controller.getIntroStep()).toBe(1);

    expect(harness.controller.pointerAimStart({ x: 2.5, y: 4.5 }, 1)).toBe(true);
    expect(runtime.phase).toBe('aiming');
    expect(runtime.currentBird?.state).toBe('aiming');
    expect(harness.controller.pointerAimMove({ x: 2.7, y: 4.5 })).toBe(true);
    expect(runtime.aim.stretch).toBeCloseTo(0.2, 9);
    expect(runtime.currentBird?.position.x).toBeCloseTo(2.7, 9);

    expect(harness.controller.pointerAimEnd({ x: 2.7, y: 4.5 })).toBe(false);
    expect(runtime.phase).toBe('ready');
    expect(runtime.currentBird?.state).toBe('on_sling');
    expect(runtime.currentBird?.position).toEqual({ x: 2.5, y: 4.5 });
    expect(runtime.birdQueue).toEqual(queueBefore);

    expect(harness.controller.pointerAimStart({ x: 2.5, y: 4.5 }, 2)).toBe(true);
    expect(harness.controller.pointerAimMove({ x: 2.5, y: 2.5 })).toBe(true);
    expect(runtime.aim.stretch).toBeCloseTo(2.0, 9);
    expect(harness.controller.pointerAimEnd({ x: 2.5, y: 2.5 })).toBe(true);

    expect(runtime.phase).toBe('flying');
    expect(runtime.currentBird?.state).toBe('flying');
    expect(runtime.currentBird?.velocity.x).toBeCloseTo(0, 6);
    expect(runtime.currentBird?.velocity.y).toBeCloseTo(22, 1);
    expect(runtime.roundBirds).toHaveLength(1);
    expect(runtime.birdQueue).toEqual(queueBefore);
    expect(harness.controller.getIntroStep()).toBe(2);

    harness.controller.stepFixedTick();
    const launched = harness.recorder.of('BirdLaunched');
    expect(launched).toHaveLength(1);
    expect(launched[0]?.payload.birdType).toBe('red');
    expect(launched[0]?.payload.speed).toBeCloseTo(22, 1);
    expect(launched[0]?.payload.direction.x).toBeCloseTo(0, 6);
    expect(launched[0]?.payload.direction.y).toBeCloseTo(1, 6);
    expect(
      harness.controller
        .getPhysicsWorld()
        ?.getSnapshot()
        .entities.some((entity) => entity.kind === 'bird'),
    ).toBe(true);
  });

  it('键盘瞄准进入 aiming，确认后按角度/力度发射', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.woodRed);
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);

    expect(harness.controller.keyboardAimStart()).toBe(true);
    expect(runtime.phase).toBe('aiming');
    expect(runtime.aim.mode).toBe('keyboard');
    expect(runtime.aim.angleDeg).toBe(45);
    expect(runtime.aim.power).toBe(70);
    expect(runtime.aim.stretch).toBeCloseTo(1.2, 9);
    expect(harness.controller.keyboardAimAdjust('angle', 1)).toBe(true);
    expect(runtime.aim.angleDeg).toBe(46);
    expect(harness.controller.keyboardAimConfirm()).toBe(true);
    expect(runtime.phase).toBe('flying');
    expect(runtime.currentBird?.state).toBe('flying');
    expect(
      Math.hypot(runtime.currentBird?.velocity.x ?? 0, runtime.currentBird?.velocity.y ?? 0),
    ).toBeGreaterThan(0);
    expect(runtime.currentBird?.velocity.x).toBeGreaterThan(0);
    expect(runtime.currentBird?.velocity.y).toBeGreaterThan(0);
  });

  it('AC-14 暂停记录 pausedSubState 与 pausedSnapshot，冻结 tick 与物理，恢复瞄准参数；退出确认不写成绩', async () => {
    const existingLevels = {
      '1-1': { stars: 3, bestScore: 18000, clearedAt: FIXED_NOW_ISO },
    };
    const session = createTestSession({
      unlockedLevelId: '1-2',
      introSeen: true,
      levels: existingLevels,
    });
    const settlement = new RecordingSettlement(session);
    const harness = harnessFor(APP_LEVEL_FIXTURES.woodRed, { session, settlement });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    const physics = harness.controller.getPhysicsWorld();
    expect(physics).not.toBeNull();

    harness.controller.pointerAimStart({ x: 2.5, y: 4.5 }, 7);
    harness.controller.pointerAimMove({ x: 4.0, y: 4.5 });
    expect(runtime.aim.stretch).toBeCloseTo(1.5, 9);
    const stepIndexBeforePause = physics?.getSnapshot().stepIndex ?? -1;

    expect(harness.controller.pauseGame('escape')).toBe(false);
    expect(harness.controller.pauseGame('button')).toBe(true);
    expect(session.topState).toBe('paused');
    expect(session.pausedSubState).toBe('aiming');
    expect(session.pausedSnapshot).toEqual({
      mode: 'pointer',
      stretch: 1.5,
      stretchVec: { x: 1.5, y: 0 },
    });

    for (let i = 0; i < 5; i += 1) {
      harness.controller.stepFixedTick();
    }
    expect(runtime.tick).toBe(0);
    expect(physics?.getSnapshot().stepIndex).toBe(stepIndexBeforePause);
    expect(harness.controller.pointerAimMove({ x: 2.5, y: 2.5 })).toBe(false);
    expect(runtime.aim.stretch).toBeCloseTo(1.5, 9);

    expect(harness.controller.resumeGame()).toBe(true);
    expect(session.topState).toBe('playing');
    expect(session.pausedSubState).toBeNull();
    expect(session.pausedSnapshot).toBeNull();
    expect(runtime.phase).toBe('aiming');
    expect(runtime.currentBird?.state).toBe('aiming');
    expect(runtime.aim.mode).toBe('pointer');
    expect(runtime.aim.stretch).toBeCloseTo(1.5, 9);
    expect(runtime.currentBird?.position.x).toBeCloseTo(4.0, 9);

    expect(harness.controller.pointerAimStart({ x: 4.0, y: 4.5 }, 8)).toBe(true);
    expect(harness.controller.pointerAimEnd({ x: 4.0, y: 4.5 })).toBe(true);
    expect(runtime.phase).toBe('flying');
    expect(runtime.currentBird?.velocity.x).toBeCloseTo(-16.5, 1);

    expect(harness.controller.pauseGame('button')).toBe(true);
    expect(session.pausedSnapshot).toBeNull();
    expect(harness.controller.requestExitLevel()).toBe(true);
    expect(session.overlays.dialog).toEqual({ kind: 'exitLevel' });
    expect(harness.controller.cancelExitLevel()).toBe(true);
    expect(session.topState).toBe('paused');
    expect(session.overlays.dialog).toBeNull();
    expect(harness.controller.confirmExitLevel()).toBe(false);

    expect(harness.controller.requestExitLevel()).toBe(true);
    expect(harness.controller.confirmExitLevel()).toBe(true);
    expect(session.topState).toBe('level_select');
    expect(session.currentLevelId).toBeNull();
    expect(harness.controller.getRuntime()).toBeNull();
    expect(session.levels).toEqual(existingLevels);
    expect(session.unlockedLevelId).toBe('1-2');
    expect(settlement.completeCalls).toEqual([]);
    expect(settlement.failedCalls).toEqual([]);
  });
});

describe('LevelController 重玩与非法进入/退出不写成绩', () => {
  it('重玩本关完整重置运行时且不写成绩，非法进入与退出不写成绩', async () => {
    const existingLevels = {
      '1-1': { stars: 2, bestScore: 15000, clearedAt: FIXED_NOW_ISO },
    };
    const session = createTestSession({
      unlockedLevelId: '1-2',
      introSeen: true,
      levels: existingLevels,
    });
    const settlement = new RecordingSettlement(session);
    const harness = harnessFor(APP_LEVEL_FIXTURES.woodRed, { session, settlement });
    await harness.controller.enterLevel('1-1');
    const firstRuntime = runtimeOf(harness);
    harness.controller.launchBird({ position: { x: 5, y: 10 }, velocity: { x: 22, y: 0 } });
    stepUntil(harness.controller, () => firstRuntime.blocks[0]?.state === 'destroyed', 40);
    expect(firstRuntime.score).toBe(500);
    expect(firstRuntime.tick).toBeGreaterThan(0);

    expect(harness.controller.replayLevel()).toBe(false);
    expect(harness.controller.pauseGame('button')).toBe(true);
    expect(harness.controller.replayLevel()).toBe(true);

    const secondRuntime = runtimeOf(harness);
    expect(secondRuntime).not.toBe(firstRuntime);
    expect(secondRuntime.phase).toBe('ready');
    expect(secondRuntime.tick).toBe(0);
    expect(secondRuntime.elapsedMs).toBe(0);
    expect(secondRuntime.score).toBe(0);
    expect(secondRuntime.blocks[0]).toMatchObject({ hp: 100, state: 'intact' });
    expect(secondRuntime.currentBird).toMatchObject({ birdType: 'red', state: 'on_sling' });
    expect(secondRuntime.birdQueue).toHaveLength(1);
    expect(session.topState).toBe('playing');
    expect(session.pausedSubState).toBeNull();
    expect(session.pausedSnapshot).toBeNull();
    expect(
      harness.controller
        .getPhysicsWorld()
        ?.getSnapshot()
        .entities.some((entity) => entity.kind === 'bird'),
    ).toBe(false);
    expect(session.levels).toEqual(existingLevels);
    expect(session.unlockedLevelId).toBe('1-2');
    expect(settlement.completeCalls).toEqual([]);
    expect(settlement.failedCalls).toEqual([]);

    expect(harness.controller.confirmExitLevel()).toBe(false);
    expect(harness.controller.getRuntime()).not.toBeNull();

    const invalid = { ...APP_LEVEL_FIXTURES.woodRed, entities: [] };
    const other = createControllerHarness({
      session: createTestSession({ unlockedLevelId: '1-1' }),
      levelsByPhase: levelChapters(invalid),
      settlement,
    });
    expect((await other.controller.enterLevel('1-1')).ok).toBe(false);
    expect(settlement.completeCalls).toEqual([]);
    expect(settlement.failedCalls).toEqual([]);
  });
});

describe('LevelController 接触伤害与计分（AC-05 / AC-06 / AC-07 / AC-24）', () => {
  it('AC-05 / AC-24 红鸟与黄鸟以 10 m/s 撞木块均造成 84 伤害，持续接触不重复', async () => {
    for (const level of [APP_LEVEL_FIXTURES.woodRed, APP_LEVEL_FIXTURES.woodChuck]) {
      const harness = harnessFor(level);
      await harness.controller.enterLevel(level.id);
      const runtime = runtimeOf(harness);
      const birdType = runtime.currentBird?.birdType;
      harness.controller.launchBird({ position: { x: 5, y: 10 }, velocity: { x: 10, y: 0 } });
      stepUntil(harness.controller, () => (runtime.blocks[0]?.hp ?? 100) < 100, 60);

      expect(runtime.blocks[0]).toMatchObject({ id: 'b1', hp: 16, state: 'damaged' });
      expect(runtime.score).toBe(0);
      const damagedEvents = harness.recorder
        .of('EntityDamaged')
        .filter((event) => event.payload.entityId === 'b1');
      expect(damagedEvents).toHaveLength(1);
      expect(damagedEvents[0]?.payload).toEqual({
        entityId: 'b1',
        kind: 'block',
        hp: 16,
        maxHp: 100,
        state: 'damaged',
      });
      expect(birdType).toBe(level === APP_LEVEL_FIXTURES.woodRed ? 'red' : 'chuck');

      for (let tick = 0; tick < 60; tick += 1) {
        harness.controller.stepFixedTick();
      }
      expect(runtime.blocks[0]?.hp).toBe(16);
      expect(
        harness.recorder.of('EntityDamaged').filter((event) => event.payload.entityId === 'b1'),
      ).toHaveLength(1);
      expect(harness.recorder.of('EntityDestroyed')).toEqual([]);
    }
  });

  it('AC-06 木块被摧毁后 +500 且仅一次、从物理世界移除', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.woodRed);
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    harness.controller.launchBird({ position: { x: 5, y: 10 }, velocity: { x: 22, y: 0 } });

    stepUntil(harness.controller, () => runtime.blocks[0]?.state === 'destroyed', 40);

    expect(runtime.blocks[0]).toMatchObject({ id: 'b1', hp: 0, state: 'destroyed' });
    expect(runtime.score).toBe(500);
    expect(runtime.roundStats.blocksDestroyed).toBe(1);
    expect(harness.recorder.of('EntityDestroyed')).toHaveLength(1);
    expect(harness.recorder.of('EntityDestroyed')[0]?.payload).toEqual({
      entityId: 'b1',
      material: 'wood',
    });
    expect(harness.recorder.of('ScoreChanged').slice(-1)[0]?.payload.score).toBe(500);
    expect(
      harness.controller
        .getPhysicsWorld()
        ?.getSnapshot()
        .entities.some((entity) => entity.entityId === 'b1'),
    ).toBe(false);

    for (let tick = 0; tick < 20; tick += 1) {
      harness.controller.stepFixedTick();
    }
    expect(runtime.score).toBe(500);
    expect(harness.recorder.of('EntityDestroyed')).toHaveLength(1);
  });

  it('AC-07 普通猪 +5000 与大猪 +10000，各计一次且存活数减少', async () => {
    for (const [level, expectedScore, pigType] of [
      [APP_LEVEL_FIXTURES.pigSmall, 5000, 'small'],
      [APP_LEVEL_FIXTURES.pigBig, 10000, 'big'],
    ] as const) {
      const harness = harnessFor(level);
      await harness.controller.enterLevel(level.id);
      const runtime = runtimeOf(harness);
      harness.controller.launchBird({ position: { x: 5, y: 10 }, velocity: { x: 22, y: 0 } });

      stepUntil(harness.controller, () => runtime.pigs[0]?.state === 'defeated', 40);

      expect(runtime.pigs[0]).toMatchObject({ id: 'p1', hp: 0, state: 'defeated' });
      expect(runtime.pigs.filter((pig) => pig.state === 'alive')).toHaveLength(0);
      expect(runtime.score).toBe(expectedScore);
      expect(runtime.roundStats.smallPigsDefeated + runtime.roundStats.bigPigsDefeated).toBe(1);
      expect(harness.recorder.of('EntityDefeated')).toHaveLength(1);
      expect(harness.recorder.of('EntityDefeated')[0]?.payload).toEqual({
        entityId: 'p1',
        pigType,
      });
      expect(
        harness.controller
          .getPhysicsWorld()
          ?.getSnapshot()
          .entities.some((entity) => entity.entityId === 'p1'),
      ).toBe(false);

      for (let tick = 0; tick < 20; tick += 1) {
        harness.controller.stepFixedTick();
      }
      expect(runtime.score).toBe(expectedScore);
      expect(harness.recorder.of('EntityDefeated')).toHaveLength(1);
    }
  });

  it('AC-24 两只 small 猪以法向相对速度 8 m/s 碰撞各受 97 伤害且不计分', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.pigPair);
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    const physics = harness.controller.getPhysicsWorld();
    expect(physics).not.toBeNull();
    physics?.setVelocity('p1', { x: 4, y: 0 });
    physics?.setVelocity('p2', { x: -4, y: 0 });

    stepUntil(
      harness.controller,
      () => (runtime.pigs[0]?.hp ?? 100) < 100 || (runtime.pigs[1]?.hp ?? 100) < 100,
      40,
    );

    expect(runtime.pigs.map((pig) => ({ id: pig.id, hp: pig.hp, state: pig.state }))).toEqual([
      { id: 'p1', hp: 3, state: 'alive' },
      { id: 'p2', hp: 3, state: 'alive' },
    ]);
    expect(runtime.score).toBe(0);
    expect(harness.recorder.of('EntityDefeated')).toEqual([]);
    expect(
      harness.recorder.of('EntityDamaged').filter((event) => event.payload.hp === 3),
    ).toHaveLength(2);
  });
});

describe('LevelController 技能调度（AC-08 / AC-09 / AC-10 / AC-11 / TC-012 / TC-015）', () => {
  it('AC-08 黄鸟冲刺 10→18、30→40、50→40 且再次触发无效，技能经通用 handler 调用', async () => {
    const sprintSpy = vi.spyOn(
      ABILITY_HANDLERS.sprint as { onTrigger: (context: AbilityTriggerContext) => AbilityEffect },
      'onTrigger',
    );
    for (const [initialSpeed, expectedSpeed] of [
      [10, 18],
      [30, 40],
      [50, 40],
    ] as const) {
      const world = new PhysicsWorld();
      const setVelocity = vi.spyOn(world, 'setVelocity');
      const harness = harnessFor(APP_LEVEL_FIXTURES.sprint, {
        createPhysicsWorld: () => world,
      });
      await harness.controller.enterLevel('1-3');
      const runtime = runtimeOf(harness);
      harness.controller.launchBird({
        position: { x: 5, y: 8 },
        velocity: { x: initialSpeed, y: 0 },
      });
      const bird = runtime.currentBird;
      if (bird === null) throw new Error('missing current bird');
      harness.controller.enqueueCommand(triggerForBird(bird));
      harness.controller.stepFixedTick();

      expect(runtime.currentBird?.abilityUsed).toBe(true);
      expect(setVelocity).toHaveBeenCalledWith(bird.id, {
        x: expectedSpeed,
        y: 0,
      });
      expect(harness.recorder.of('AbilityTriggered')).toHaveLength(1);
      expect(harness.recorder.of('AbilityTriggered')[0]?.payload).toEqual({
        birdId: bird.id,
        birdType: 'chuck',
        ability: 'sprint',
      });

      if (initialSpeed === 10) {
        const callsBefore = sprintSpy.mock.calls.length;
        harness.controller.enqueueCommand(triggerForBird(bird));
        harness.controller.stepFixedTick();
        expect(sprintSpy.mock.calls.length).toBe(callsBefore);
        expect(runtime.currentBird?.abilityUsed).toBe(true);
      }
    }
    expect(sprintSpy).toHaveBeenCalledTimes(3);
  });

  it('红鸟 red_noop 不调用 none 处理器、不改变 abilityUsed 且推进 1-1 引导步骤②', async () => {
    const noneSpy = vi.spyOn(
      ABILITY_HANDLERS.none as { onTrigger: (context: AbilityTriggerContext) => AbilityEffect },
      'onTrigger',
    );
    const world = new PhysicsWorld();
    const setVelocity = vi.spyOn(world, 'setVelocity');
    const harness = harnessFor(APP_LEVEL_FIXTURES.woodRed, {
      session: createTestSession({ unlockedLevelId: '1-1', introSeen: false }),
      createPhysicsWorld: () => world,
    });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    expect(harness.controller.getIntroStep()).toBe(1);
    harness.controller.launchBird({ position: { x: 5, y: 8 }, velocity: { x: 10, y: 0 } });
    expect(harness.controller.getIntroStep()).toBe(2);
    const bird = runtime.currentBird;
    if (bird === null) throw new Error('missing current bird');

    harness.controller.enqueueCommand(triggerForBird(bird, 'red_noop'));
    harness.controller.stepFixedTick();

    expect(noneSpy).not.toHaveBeenCalled();
    expect(runtime.currentBird?.abilityUsed).toBe(false);
    expect(setVelocity).not.toHaveBeenCalled();
    expect(harness.recorder.of('AbilityTriggered')).toEqual([]);
    expect(harness.controller.getIntroStep()).toBe(3);
  });

  it('AC-09 / TC-012 蓝鸟分裂产出完整 BirdSpawnSpec 克隆体、克隆体不可触发、原鸟先 spent 回合不结束', async () => {
    const world = new PhysicsWorld();
    const addBird = vi.spyOn(world, 'addBird');
    const setVelocity = vi.spyOn(world, 'setVelocity');
    const harness = harnessFor(APP_LEVEL_FIXTURES.split, {
      createPhysicsWorld: () => world,
    });
    await harness.controller.enterLevel('2-1');
    const runtime = runtimeOf(harness);
    const queueBefore = [...runtime.birdQueue];
    harness.controller.launchBird({ position: { x: 5, y: 8 }, velocity: { x: 10, y: 0 } });
    const original = runtime.currentBird;
    if (original === null) throw new Error('missing original bird');
    harness.controller.enqueueCommand(triggerForBird(original));
    harness.controller.stepFixedTick();

    expect(runtime.roundBirds).toHaveLength(3);
    expect(queueBefore).toEqual(['red']);
    expect(runtime.birdQueue).toEqual(['red']);
    expect(original.abilityUsed).toBe(true);
    expect(addBird).toHaveBeenCalledTimes(3);
    const cloneSpecs = addBird.mock.calls.slice(1).map((call) => call[0] as BirdSpawnSpec);
    for (const spec of cloneSpecs) {
      expect(spec).toMatchObject({
        birdType: 'blues',
        abilityUsed: true,
        isClone: true,
        state: 'flying',
      });
      expect(spec.position).toEqual({ x: 5, y: 8 });
      expect(Object.keys(spec).sort()).toEqual([
        'abilityUsed',
        'birdType',
        'isClone',
        'position',
        'state',
        'velocity',
      ]);
    }
    const speed = Math.hypot(cloneSpecs[0]!.velocity.x, cloneSpecs[0]!.velocity.y);
    expect(speed).toBeCloseTo(9, 6);
    expect(cloneSpecs[0]!.velocity.x).toBeCloseTo(9 * Math.cos((12 * Math.PI) / 180), 6);
    expect(cloneSpecs[1]!.velocity.x).toBeCloseTo(9 * Math.cos((12 * Math.PI) / 180), 6);
    expect(cloneSpecs[0]!.velocity.y).toBeCloseTo(9 * Math.sin((12 * Math.PI) / 180), 6);
    expect(cloneSpecs[1]!.velocity.y).toBeCloseTo(-9 * Math.sin((12 * Math.PI) / 180), 6);
    expect(setVelocity).toHaveBeenCalledWith(original.id, { x: 10, y: 0 });

    const clones = runtime.roundBirds.filter((bird) => bird.id !== original.id);
    expect(clones).toHaveLength(2);
    for (const clone of clones) {
      expect(clone).toMatchObject({
        birdType: 'blues',
        isClone: true,
        abilityUsed: true,
        state: 'flying',
      });
    }

    const setVelocityCallsBefore = setVelocity.mock.calls.length;
    harness.controller.enqueueCommand(triggerForBird(clones[0]!));
    harness.controller.stepFixedTick();
    expect(setVelocity.mock.calls.length).toBe(setVelocityCallsBefore);
    expect(runtime.roundBirds).toHaveLength(3);
    expect(addBird).toHaveBeenCalledTimes(3);

    world.setVelocity(original.id, { x: 60, y: 0 });
    stepUntil(harness.controller, () => original.state === 'spent', 60);
    expect(runtime.phase).toBe('flying');
    expect(runtime.roundBirds.filter((bird) => bird.state === 'flying')).toHaveLength(2);
    expect(harness.recorder.of('RoundSettlingStarted')).toEqual([]);

    for (const clone of clones) {
      if (clone.state === 'flying') {
        world.setVelocity(clone.id, { x: 60, y: 0 });
      }
    }
    stepUntil(harness.controller, () => runtime.phase === 'settling', 40);
    expect(runtime.roundBirds).toHaveLength(0);
    expect(runtime.currentBird).toBeNull();
    expect(harness.recorder.of('RoundSettlingStarted')).toHaveLength(1);
  });

  it('AC-10 黑鸟爆炸伤害、冲量与 12 tick 后 spent', async () => {
    const world = new PhysicsWorld();
    const applyImpulses = vi.spyOn(world, 'applyImpulses');
    const harness = harnessFor(APP_LEVEL_FIXTURES.bombExplosion, {
      createPhysicsWorld: () => world,
    });
    await harness.controller.enterLevel('3-1');
    const runtime = runtimeOf(harness);
    harness.controller.launchBird({ position: { x: 10, y: 8 }, velocity: { x: 0, y: 0 } });
    const bomb = runtime.currentBird;
    if (bomb === null) throw new Error('missing bomb');
    harness.controller.enqueueCommand(triggerForBird(bomb));
    harness.controller.stepFixedTick();

    expect(runtime.currentBird?.abilityUsed).toBe(true);
    expect(runtime.currentBird?.scheduledSpentAtTick).toBe(13);
    expect(runtime.blocks.find((block) => block.id === 'b1')).toMatchObject({
      hp: 160,
      state: 'damaged',
    });
    expect(runtime.blocks.find((block) => block.id === 'b2')).toMatchObject({
      hp: 0,
      state: 'destroyed',
    });
    expect(runtime.blocks.find((block) => block.id === 'b3')).toMatchObject({
      hp: 205,
      state: 'damaged',
    });
    expect(runtime.pigs.find((pig) => pig.id === 'p1')).toMatchObject({ hp: 0, state: 'defeated' });
    expect(runtime.pigs.find((pig) => pig.id === 'p2')).toMatchObject({ hp: 50, state: 'alive' });
    expect(runtime.score).toBe(5500);
    expect(runtime.roundStats).toEqual({
      smallPigsDefeated: 1,
      bigPigsDefeated: 0,
      blocksDestroyed: 1,
    });

    expect(applyImpulses).toHaveBeenCalledTimes(1);
    const impulses = [...(applyImpulses.mock.calls[0]?.[0] ?? [])].sort((a, b) =>
      a.targetId.localeCompare(b.targetId),
    );
    expect(impulses.map((impulse) => impulse.targetId)).toEqual(['b1', 'b3', 'p2']);
    expectVecClose(impulses[0]!.deltaV, { x: 0, y: 8 });
    expectVecClose(impulses[1]!.deltaV, { x: 4, y: 0 });
    expectVecClose(impulses[2]!.deltaV, { x: 0, y: 8 });
    expect(harness.recorder.of('AbilityTriggered')).toHaveLength(1);
    expect(harness.recorder.of('AbilityTriggered')[0]?.payload).toEqual({
      birdId: bomb.id,
      birdType: 'bomb',
      ability: 'explode',
    });

    for (let tick = 0; tick < 12; tick += 1) {
      harness.controller.stepFixedTick();
    }
    expect(harness.recorder.of('BirdSpent').map((event) => event.payload)).toEqual([
      { birdId: bomb.id, reason: 'exploded' },
    ]);
    expect(runtime.phase).toBe('settling');
    expect(runtime.score).toBe(5500);
  });

  it('AC-11 黑鸟首次接触地面后 60 tick 自动引爆、12 tick 后 spent；手动优先不重复', async () => {
    const autoWorld = new PhysicsWorld();
    const autoHarness = harnessFor(APP_LEVEL_FIXTURES.bombAuto, {
      session: createTestSession({ unlockedLevelId: '3-1', introSeen: true }),
      createPhysicsWorld: () => autoWorld,
    });
    await autoHarness.controller.enterLevel('3-1');
    const autoRuntime = runtimeOf(autoHarness);
    autoHarness.controller.launchBird({ position: { x: 4, y: 3 }, velocity: { x: 8, y: 0 } });
    const autoBird = autoRuntime.currentBird;
    if (autoBird === null) throw new Error('missing bomb');

    let contactTick: number | null = null;
    stepUntil(
      autoHarness.controller,
      () => {
        if (contactTick === null && typeof autoBird.abilityState.contactTick === 'number') {
          contactTick = autoBird.abilityState.contactTick;
        }
        return autoBird.abilityUsed;
      },
      180,
    );
    expect(contactTick).not.toBeNull();
    expect(autoBird.abilityUsed).toBe(true);
    const autoTick = autoRuntime.tick;
    expect(autoTick - (contactTick ?? 0)).toBe(60);
    const scheduled = autoBird.scheduledSpentAtTick;
    expect(scheduled).toBe(autoTick + 12);
    expect(autoHarness.recorder.of('AbilityTriggered')).toHaveLength(1);

    let spentTick = -1;
    for (let tick = 0; tick < 20; tick += 1) {
      autoHarness.controller.stepFixedTick();
      if (autoHarness.recorder.of('BirdSpent').length > 0) {
        spentTick = autoRuntime.tick;
        break;
      }
    }
    expect(spentTick).toBe(autoTick + 12);
    expect(autoHarness.recorder.of('BirdSpent')[0]?.payload.reason).toBe('exploded');

    const manualWorld = new PhysicsWorld();
    const manualHarness = harnessFor(APP_LEVEL_FIXTURES.bombAuto, {
      session: createTestSession({ unlockedLevelId: '3-1', introSeen: true }),
      createPhysicsWorld: () => manualWorld,
    });
    await manualHarness.controller.enterLevel('3-1');
    const manualRuntime = runtimeOf(manualHarness);
    manualHarness.controller.launchBird({ position: { x: 4, y: 3 }, velocity: { x: 8, y: 0 } });
    const manualBird = manualRuntime.currentBird;
    if (manualBird === null) throw new Error('missing bomb');
    let manualContact = -1;
    stepUntil(
      manualHarness.controller,
      () => {
        if (manualContact < 0 && typeof manualBird.abilityState.contactTick === 'number') {
          manualContact = manualBird.abilityState.contactTick;
        }
        return manualContact >= 0;
      },
      180,
    );
    while (manualRuntime.tick < manualContact + 59) {
      manualHarness.controller.stepFixedTick();
    }
    expect(manualBird.abilityUsed).toBe(false);
    manualHarness.controller.enqueueCommand(triggerForBird(manualBird));
    manualHarness.controller.stepFixedTick();
    expect(manualRuntime.tick).toBe(manualContact + 60);
    expect(manualBird.abilityUsed).toBe(true);
    expect(manualBird.abilityState.detonatedAtTick).toBe(manualContact + 60);
    for (let tick = 0; tick < 20; tick += 1) {
      manualHarness.controller.stepFixedTick();
    }
    expect(manualHarness.recorder.of('AbilityTriggered')).toHaveLength(1);
    expect(manualHarness.recorder.of('BirdSpent')).toHaveLength(1);
  });

  it('未接触实体的黑鸟出界直接 spent，不爆炸不触发技能', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.bombAuto, {
      session: createTestSession({ unlockedLevelId: '3-1', introSeen: true }),
    });
    await harness.controller.enterLevel('3-1');
    const runtime = runtimeOf(harness);
    harness.controller.launchBird({ position: { x: 23, y: 5 }, velocity: { x: 5, y: 0 } });
    const bomb = runtime.currentBird;
    if (bomb === null) throw new Error('missing bomb');
    harness.controller.stepFixedTick();

    expect(bomb.abilityUsed).toBe(false);
    expect(bomb.state).toBe('spent');
    expect(harness.recorder.of('BirdSpent').map((event) => event.payload)).toEqual([
      { birdId: bomb.id, reason: 'out_of_bounds' },
    ]);
    expect(harness.recorder.of('AbilityTriggered')).toEqual([]);
    expect(runtime.phase).toBe('settling');
    expect(runtime.score).toBe(0);
  });

  it('TC-015 非 flying、暂停/覆盖层、已使用、克隆体与 spent 的技能输入均被忽略', async () => {
    const sprintSpy = vi.spyOn(
      ABILITY_HANDLERS.sprint as { onTrigger: (context: AbilityTriggerContext) => AbilityEffect },
      'onTrigger',
    );

    const readyHarness = harnessFor(APP_LEVEL_FIXTURES.sprint);
    await readyHarness.controller.enterLevel('1-3');
    const readyRuntime = runtimeOf(readyHarness);
    const readyBird = readyRuntime.currentBird!;
    readyHarness.controller.enqueueCommand(triggerForBird(readyBird));
    readyHarness.controller.stepFixedTick();
    expect(readyBird.abilityUsed).toBe(false);
    expect(sprintSpy).not.toHaveBeenCalled();

    const aimingHarness = harnessFor(APP_LEVEL_FIXTURES.sprint);
    await aimingHarness.controller.enterLevel('1-3');
    const aimingRuntime = runtimeOf(aimingHarness);
    const aimingBird = aimingRuntime.currentBird!;
    aimingHarness.controller.pointerAimStart({ x: 2.5, y: 4.5 }, 1);
    aimingHarness.controller.pointerAimMove({ x: 2.5, y: 3.5 });
    aimingHarness.controller.enqueueCommand(triggerForBird(aimingBird));
    aimingHarness.controller.stepFixedTick();
    expect(aimingBird.abilityUsed).toBe(false);
    expect(sprintSpy).not.toHaveBeenCalled();

    const overlayHarness = harnessFor(APP_LEVEL_FIXTURES.sprint);
    await overlayHarness.controller.enterLevel('1-3');
    const overlayRuntime = runtimeOf(overlayHarness);
    overlayHarness.controller.launchBird({ position: { x: 5, y: 8 }, velocity: { x: 10, y: 0 } });
    const overlayBird = overlayRuntime.currentBird!;
    overlayHarness.session.update({
      overlays: {
        ...overlayHarness.session.overlays,
        dialog: { kind: 'exitLevel' },
      },
    });
    overlayHarness.controller.enqueueCommand(triggerForBird(overlayBird));
    overlayHarness.controller.stepFixedTick();
    expect(overlayBird.abilityUsed).toBe(false);
    expect(sprintSpy).not.toHaveBeenCalled();

    const pausedHarness = harnessFor(APP_LEVEL_FIXTURES.sprint);
    await pausedHarness.controller.enterLevel('1-3');
    const pausedRuntime = runtimeOf(pausedHarness);
    pausedHarness.controller.launchBird({ position: { x: 5, y: 8 }, velocity: { x: 10, y: 0 } });
    const pausedBird = pausedRuntime.currentBird!;
    pausedHarness.controller.pauseGame('button');
    pausedHarness.controller.enqueueCommand(triggerForBird(pausedBird));
    pausedHarness.controller.stepFixedTick();
    expect(pausedBird.abilityUsed).toBe(false);
    expect(pausedRuntime.tick).toBe(0);
    expect(sprintSpy).not.toHaveBeenCalled();

    const spentHarness = harnessFor(APP_LEVEL_FIXTURES.sprint);
    await spentHarness.controller.enterLevel('1-3');
    const spentRuntime = runtimeOf(spentHarness);
    spentHarness.controller.launchBird({ position: { x: 23, y: 5 }, velocity: { x: 5, y: 0 } });
    const spentBird = spentRuntime.currentBird!;
    spentHarness.controller.stepFixedTick();
    spentHarness.controller.enqueueCommand(triggerForBird(spentBird));
    spentHarness.controller.stepFixedTick();
    expect(spentBird.abilityUsed).toBe(false);
    expect(sprintSpy).not.toHaveBeenCalled();
  });

  it('源码无 switch(birdType)，技能仅经 getAbilityHandler 与通用 handler 调用', () => {
    const code = stripComments(controllerSource);
    expect(code).not.toMatch(/switch\s*\(/);
    expect(code).not.toMatch(/birdType\s*===/);
    expect(code).not.toMatch(/\b(?:SPRINT|SPLIT|EXPLODE|NONE)_HANDLER\b/);
    expect(code).toMatch(/getAbilityHandler\s*\(/);
    expect(code).toMatch(/handler\.onTrigger|resolveAbilityEffect/);
    expect(code).toMatch(/handler\.onFixedStep/);
    expect(code).toMatch(/handler\.onContactStart/);
    expect(code).toMatch(/import\s*\(\s*['"]\.\.\/data\/levels\/chapter2['"]\s*\)/);
    expect(code).toMatch(/import\s*\(\s*['"]\.\.\/data\/levels\/chapter3['"]\s*\)/);
    expect(code).toMatch(/birdQuietTicks/);
    expect(code).toMatch(/stableTicks/);
    expect(code).toMatch(/settleTicks/);
    expect(code).toMatch(/nextBirdDelayTicks/);
  });
});

describe('LevelController 回合编排、结算与出界（AC-12 / AC-13 / TC-009 / TC-020）', () => {
  it('TC-009 稳定 30 tick、下一只延迟 30 tick 独立计时、队列空失败进入 level_failed', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.nextBird, {
      session: createTestSession({ unlockedLevelId: '1-1', introSeen: true }),
    });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    for (let tick = 0; tick < 90; tick += 1) {
      harness.controller.stepFixedTick();
    }

    harness.controller.launchBird({ position: { x: 23, y: 5 }, velocity: { x: 5, y: 0 } });
    harness.controller.stepFixedTick();
    expect(runtime.phase).toBe('settling');
    expect(runtime.currentBird).toBeNull();
    expect(runtime.roundBirds).toEqual([]);
    expect(runtime.timers.stableTicks).toBe(0);
    expect(runtime.timers.settleTicks).toBe(0);
    expect(harness.recorder.of('BirdSpent').map((event) => event.payload.reason)).toEqual([
      'out_of_bounds',
    ]);
    expect(harness.recorder.of('RoundSettlingStarted')).toHaveLength(1);

    for (let offset = 1; offset < 30; offset += 1) {
      harness.controller.stepFixedTick();
      expect(runtime.timers.stableTicks).toBe(offset);
      expect(runtime.timers.nextBirdDelayTicks).toBeNull();
      expect(runtime.phase).toBe('settling');
    }
    harness.controller.stepFixedTick();
    expect(runtime.timers.stableTicks).toBe(30);
    expect(runtime.timers.settleTicks).toBe(30);
    expect(runtime.timers.nextBirdDelayTicks).toBe(30);
    expect(runtime.phase).toBe('settling');

    for (let offset = 1; offset < 30; offset += 1) {
      harness.controller.stepFixedTick();
      expect(runtime.timers.nextBirdDelayTicks).toBe(30 - offset);
      expect(runtime.phase).toBe('settling');
      expect(runtime.currentBird).toBeNull();
    }
    harness.controller.stepFixedTick();
    expect(runtime.phase).toBe('ready');
    expect(runtime.currentBird).toMatchObject({ birdType: 'red', state: 'on_sling' });
    expect(runtime.birdQueue).toEqual([]);
    expect(runtime.timers.nextBirdDelayTicks).toBeNull();
    expect(harness.recorder.of('BirdLoaded')).toHaveLength(2);

    harness.controller.launchBird({ position: { x: 23, y: 5 }, velocity: { x: 5, y: 0 } });
    harness.controller.stepFixedTick();
    expect(runtime.phase).toBe('settling');
    for (let offset = 1; offset < 30; offset += 1) {
      harness.controller.stepFixedTick();
      expect(harness.session.topState).toBe('playing');
      expect(runtime.timers.stableTicks).toBe(offset);
    }
    harness.controller.stepFixedTick();

    expect(harness.session.topState).toBe('level_failed');
    expect(harness.session.levels).toEqual({});
    expect(harness.session.unlockedLevelId).toBe('1-1');
    expect(runtime.score).toBe(0);
    const settlement = harness.settlement as RecordingSettlement;
    expect(settlement.failedCalls).toHaveLength(1);
    expect(settlement.failedCalls[0]?.levelId).toBe('1-1');
    expect(settlement.failedCalls[0]?.runtime.birdQueue).toEqual([]);
    expect(settlement.completeCalls).toEqual([]);
  });

  it('TC-009 场景持续运动时 settling 恰好第 180 tick 超时，随后独立延迟 30 tick 装填下一只', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.nextBird, {
      session: createTestSession({ unlockedLevelId: '1-1', introSeen: true }),
    });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    const physics = harness.controller.getPhysicsWorld();
    expect(physics).not.toBeNull();
    for (let tick = 0; tick < 90; tick += 1) {
      harness.controller.stepFixedTick();
    }
    harness.controller.launchBird({ position: { x: 23, y: 5 }, velocity: { x: 5, y: 0 } });
    harness.controller.stepFixedTick();
    expect(runtime.phase).toBe('settling');

    for (let offset = 1; offset <= 180; offset += 1) {
      physics?.setVelocity('p1', { x: offset % 2 === 0 ? 1 : -1, y: 0 });
      harness.controller.stepFixedTick();
      if (offset < 180) {
        expect(runtime.timers.nextBirdDelayTicks).toBeNull();
        expect(runtime.phase).toBe('settling');
        expect(runtime.timers.settleTicks).toBe(offset);
      }
    }
    expect(runtime.timers.settleTicks).toBe(180);
    expect(runtime.timers.stableTicks).toBe(0);
    expect(runtime.timers.nextBirdDelayTicks).toBe(30);
    expect(runtime.phase).toBe('settling');

    for (let offset = 1; offset < 30; offset += 1) {
      harness.controller.stepFixedTick();
      expect(runtime.timers.nextBirdDelayTicks).toBe(30 - offset);
      expect(runtime.phase).toBe('settling');
    }
    harness.controller.stepFixedTick();
    expect(runtime.phase).toBe('ready');
    expect(runtime.currentBird).toMatchObject({ birdType: 'red', state: 'on_sling' });
  });

  it('AC-12 通关调用结算：出界方块 6×500 与普通猪 5000 → 18000 分 3 星并解锁 1-2', async () => {
    const session = createTestSession({ unlockedLevelId: '1-1', introSeen: true });
    const settlement = new RecordingSettlement(session, {
      '1-1': { star2Score: 7000, star3Score: 10000 },
    });
    const harness = harnessFor(APP_LEVEL_FIXTURES.ac12Complete, {
      session,
      settlement,
    });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    const physics = harness.controller.getPhysicsWorld();
    expect(physics).not.toBeNull();
    for (const block of runtime.blocks) {
      physics?.setVelocity(block.id, { x: 200, y: 0 });
    }
    harness.controller.launchBird({ position: { x: 5, y: 10 }, velocity: { x: 22, y: 0 } });

    let forced = false;
    let completed = false;
    for (let tick = 0; tick < 220; tick += 1) {
      harness.controller.stepFixedTick();
      if (!forced && runtime.pigs.every((pig) => pig.state === 'defeated')) {
        forced = true;
        const bird = runtime.currentBird;
        if (bird !== null && bird.state === 'flying') {
          physics?.setVelocity(bird.id, { x: 60, y: 0 });
        }
      }
      if (session.topState === 'level_complete') {
        completed = true;
        break;
      }
    }

    expect(completed).toBe(true);
    expect(runtime.score).toBe(8000);
    expect(runtime.roundStats).toEqual({
      smallPigsDefeated: 1,
      bigPigsDefeated: 0,
      blocksDestroyed: 6,
    });
    expect(runtime.birdQueue).toEqual(['red']);
    expect(settlement.completeCalls).toHaveLength(1);
    expect(settlement.failedCalls).toEqual([]);
    expect(settlement.lastComplete).not.toBeNull();
    expect(settlement.lastComplete?.details).toEqual({
      pigScore: 5000,
      blockScore: 3000,
      remainingBirdScore: 10000,
      finalScore: 18000,
    });
    expect(settlement.lastComplete?.finalScore).toBe(18000);
    expect(settlement.lastComplete?.stars).toBe(3);
    expect(settlement.lastComplete?.record).toEqual({
      stars: 3,
      bestScore: 18000,
      clearedAt: FIXED_NOW_ISO,
    });
    expect(settlement.lastComplete?.unlockedLevelId).toBe('1-2');
    expect(session.topState).toBe('level_complete');
    expect(session.levels['1-1']).toEqual({
      stars: 3,
      bestScore: 18000,
      clearedAt: FIXED_NOW_ISO,
    });
    expect(session.unlockedLevelId).toBe('1-2');
    expect(harness.recorder.of('EntityDestroyed')).toHaveLength(6);
    expect(harness.recorder.of('EntityDefeated')).toHaveLength(1);
    expect(
      harness.recorder.of('BirdSpent').some((event) => event.payload.reason === 'out_of_bounds'),
    ).toBe(true);
    expect(
      physics
        ?.getSnapshot()
        .entities.filter((entity) => entity.kind === 'block' || entity.kind === 'pig'),
    ).toHaveLength(0);
  });

  it('TC-020 边界上不判出界，越过边界后机器人 spent、刚体移除；猪与方块出界按终态计分一次', async () => {
    const harness = harnessFor(APP_LEVEL_FIXTURES.ac12Complete, {
      session: createTestSession({ unlockedLevelId: '1-1', introSeen: true }),
    });
    await harness.controller.enterLevel('1-1');
    const runtime = runtimeOf(harness);
    const physics = harness.controller.getPhysicsWorld();
    expect(physics).not.toBeNull();
    for (const block of runtime.blocks) {
      physics?.setVelocity(block.id, { x: 200, y: 0 });
    }

    const boundaryWorld = new PhysicsWorld();
    const boundaryHarness = harnessFor(APP_LEVEL_FIXTURES.nextBird, {
      session: createTestSession({ unlockedLevelId: '1-1', introSeen: true }),
      createPhysicsWorld: () => boundaryWorld,
    });
    await boundaryHarness.controller.enterLevel('1-1');
    const boundaryRuntime = runtimeOf(boundaryHarness);
    boundaryHarness.controller.launchBird({ position: { x: 22, y: 5 }, velocity: { x: 0, y: 0 } });
    const boundaryBird = boundaryRuntime.currentBird!;
    boundaryHarness.controller.stepFixedTick();
    expect(boundaryBird.state).toBe('flying');
    expect(boundaryHarness.recorder.of('BirdSpent')).toEqual([]);
    boundaryWorld.setVelocity(boundaryBird.id, { x: 5, y: 0 });
    boundaryHarness.controller.stepFixedTick();
    expect(boundaryBird.state).toBe('spent');
    expect(boundaryHarness.recorder.of('BirdSpent').map((event) => event.payload)).toEqual([
      { birdId: boundaryBird.id, reason: 'out_of_bounds' },
    ]);
    expect(
      boundaryWorld.getSnapshot().entities.some((entity) => entity.entityId === boundaryBird.id),
    ).toBe(false);

    harness.controller.launchBird({ position: { x: 5, y: 5 }, velocity: { x: 22, y: 0 } });
    for (let tick = 0; tick < 10; tick += 1) {
      harness.controller.stepFixedTick();
    }
    expect(runtime.blocks.every((block) => block.state === 'destroyed')).toBe(true);
    expect(runtime.score).toBe(3000);
    expect(runtime.roundStats.blocksDestroyed).toBe(6);
    expect(harness.recorder.of('EntityDestroyed')).toHaveLength(6);
    expect(harness.recorder.of('ScoreChanged').slice(-1)[0]?.payload.score).toBe(3000);
    expect(
      harness.recorder.of('EntityDestroyed').filter((event) => event.payload.material === 'wood'),
    ).toHaveLength(6);
  });
});
