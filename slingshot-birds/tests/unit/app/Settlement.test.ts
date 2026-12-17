import { describe, expect, it, vi } from 'vitest';
import { EventDispatcher, type DomainEventMap } from '../../../src/app/events';
import {
  GameSession,
  type SaveData,
  type SaveLoadMode,
  type Settings,
} from '../../../src/app/GameSession';
import type { LevelRuntime } from '../../../src/app/LevelController';
import {
  Settlement,
  type FailedSettlementResult,
  type SettlementContext,
  type SettlementResult,
} from '../../../src/app/Settlement';
import type { LevelId } from '../../../src/core/levelOrder';
import { SAVE_KEYS } from '../../../src/core/saveSchema';
import type { BirdTypeId } from '../../../src/core/types';
import { FixedClock } from '../../../src/platform/clock';
import { MemoryStorageAdapter } from '../../../src/platform/storage';
import {
  SaveService,
  type SaveWriteResult,
  type SaveWriteTrigger,
} from '../../../src/save/SaveService';
import { CollectingLogger } from '../../fixtures/fakes';
import { FIXED_NOW_ISO } from '../../fixtures/saveFixtures';

const OLD_CLEARED_AT = '2026-12-16T00:00:00.000Z';

const DEFAULT_SETTINGS: Settings = {
  masterVolume: 80,
  musicVolume: 60,
  sfxVolume: 80,
  muted: false,
  trajectoryPreview: true,
};

class FakeSaveWriter {
  readonly calls: Array<{ readonly save: SaveData; readonly trigger: SaveWriteTrigger }> = [];

  private readonly result: SaveWriteResult;
  private readonly failure: Error | null;

  constructor(options: { readonly result?: SaveWriteResult; readonly error?: Error } = {}) {
    this.result = options.result ?? { ok: true };
    this.failure = options.error ?? null;
  }

  write(save: SaveData, trigger: SaveWriteTrigger): SaveWriteResult {
    this.calls.push({ save, trigger });
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.result;
  }
}

function makeSave(overrides: Partial<SaveData> = {}): SaveData {
  return {
    schemaVersion: 1,
    unlockedLevelId: '1-1',
    levels: {},
    settings: DEFAULT_SETTINGS,
    tutorial: { introSeen: true, abilityTipsSeen: [] },
    ...overrides,
  };
}

function makeSession(
  saveOverrides: Partial<SaveData> = {},
  mode: SaveLoadMode = 'normal',
): GameSession {
  const session = new GameSession({ mode, save: makeSave(saveOverrides) });
  session.update({ topState: 'playing', currentLevelId: '1-1' });
  return session;
}

interface RuntimeOptions {
  readonly levelId?: LevelId;
  readonly score?: number;
  readonly smallPigsDefeated?: number;
  readonly bigPigsDefeated?: number;
  readonly blocksDestroyed?: number;
  readonly remainingBirds?: number;
}

function makeRuntime(options: RuntimeOptions = {}): LevelRuntime {
  const remaining = options.remainingBirds ?? 0;
  return {
    levelId: options.levelId ?? '1-1',
    phase: 'settling',
    currentBird: null,
    roundBirds: [],
    birdQueue: Array.from({ length: remaining }, () => 'red' as BirdTypeId),
    pigs: [],
    blocks: [],
    score: options.score ?? 0,
    elapsedMs: 0,
    tick: 0,
    roundStats: {
      smallPigsDefeated: options.smallPigsDefeated ?? 0,
      bigPigsDefeated: options.bigPigsDefeated ?? 0,
      blocksDestroyed: options.blocksDestroyed ?? 0,
    },
    timers: { birdQuietTicks: {}, stableTicks: 0, settleTicks: 0, nextBirdDelayTicks: null },
    aim: {
      mode: null,
      stretch: 0,
      stretchVec: { x: 0, y: 0 },
      angleDeg: null,
      power: null,
      pointerId: null,
      launchDirection: { x: 1, y: 0 },
      launchVelocity: { x: 0, y: 0 },
    },
  };
}

interface HarnessOptions {
  readonly save?: Partial<SaveData>;
  readonly mode?: SaveLoadMode;
  readonly writer?: FakeSaveWriter;
  readonly star2Score?: number;
  readonly star3Score?: number;
  readonly clockIso?: string;
}

interface Harness {
  readonly session: GameSession;
  readonly events: EventDispatcher;
  readonly writer: FakeSaveWriter;
  readonly clock: FixedClock;
  readonly ctx: SettlementContext;
  readonly completed: DomainEventMap['LevelCompleted'][];
  readonly failed: DomainEventMap['LevelFailed'][];
  readonly settlement: Settlement;
}

function createHarness(options: HarnessOptions = {}): Harness {
  const session = makeSession(options.save ?? {}, options.mode ?? 'normal');
  const events = new EventDispatcher();
  const writer = options.writer ?? new FakeSaveWriter();
  const clockIso = options.clockIso ?? FIXED_NOW_ISO;
  const clock = new FixedClock(Date.parse(clockIso), clockIso);
  const ctx: SettlementContext = {
    session,
    events,
    saveService: writer,
    clock,
    level: {
      star2Score: options.star2Score ?? 7000,
      star3Score: options.star3Score ?? 10000,
    },
  };
  const completed: DomainEventMap['LevelCompleted'][] = [];
  const failed: DomainEventMap['LevelFailed'][] = [];
  events.subscribe('LevelCompleted', (payload) => completed.push(payload));
  events.subscribe('LevelFailed', (payload) => failed.push(payload));
  return {
    session,
    events,
    writer,
    clock,
    ctx,
    completed,
    failed,
    settlement: new Settlement(),
  };
}

describe('Settlement.handleComplete 正常通关', () => {
  it('AC-12：1-1 实时 8000 + 剩余 1 鸟 → 最终 18000、3 星，写 levels["1-1"] 并解锁 1-2', () => {
    const harness = createHarness({ save: { unlockedLevelId: '1-1', levels: {} } });
    const runtime = makeRuntime({
      levelId: '1-1',
      score: 8000,
      smallPigsDefeated: 1,
      blocksDestroyed: 6,
      remainingBirds: 1,
    });

    const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

    expect(result.details).toEqual({
      pigScore: 5000,
      blockScore: 3000,
      remainingBirdScore: 10000,
      finalScore: 18000,
    });
    expect(result.finalScore).toBe(18000);
    expect(result.finalScore).toBe(runtime.score + 10000 * runtime.birdQueue.length);
    expect(result.stars).toBe(3);
    expect(result.record).toEqual({
      stars: 3,
      bestScore: 18000,
      clearedAt: FIXED_NOW_ISO,
    });
    expect(result.newRecord).toBe(true);
    expect(result.unlockedLevelId).toBe('1-2');
    expect(result.nextLevelId).toBe('1-2');

    const expectedSave: SaveData = {
      schemaVersion: 1,
      unlockedLevelId: '1-2',
      levels: { '1-1': result.record },
      settings: DEFAULT_SETTINGS,
      tutorial: { introSeen: true, abilityTipsSeen: [] },
    };
    expect(result.save).toEqual(expectedSave);

    expect(harness.writer.calls).toHaveLength(1);
    expect(harness.writer.calls[0]?.save).toBe(result.save);
    expect(harness.writer.calls[0]?.trigger).toBe('level_complete');

    const state = harness.session.getState();
    expect(state.topState).toBe('level_complete');
    expect(state.levels).toBe(result.save.levels);
    expect(state.levels['1-1']).toBe(result.record);
    expect(state.unlockedLevelId).toBe('1-2');

    expect(harness.completed).toHaveLength(1);
    expect(harness.completed[0]).toBe(result);
    expect(harness.failed).toHaveLength(0);
  });

  it('真实 SaveService：write 仅调用一次且写盘内容等于完整 nextSave', () => {
    const session = makeSession({ unlockedLevelId: '1-1', levels: {} });
    const events = new EventDispatcher();
    const storage = new MemoryStorageAdapter();
    const clock = new FixedClock(Date.parse(FIXED_NOW_ISO), FIXED_NOW_ISO);
    const saveService = new SaveService({
      storage,
      clock,
      logger: new CollectingLogger(),
      notify: () => {},
    });
    const ctx: SettlementContext = {
      session,
      events,
      saveService,
      clock,
      level: { star2Score: 7000, star3Score: 10000 },
    };
    const writeSpy = vi.spyOn(saveService, 'write');
    const runtime = makeRuntime({
      smallPigsDefeated: 1,
      blocksDestroyed: 6,
      remainingBirds: 1,
    });

    const result = new Settlement().handleComplete('1-1', runtime, ctx);

    expect(writeSpy).toHaveBeenCalledTimes(1);
    expect(writeSpy).toHaveBeenCalledWith(result.save, 'level_complete');
    const raw = storage.getItem(SAVE_KEYS.main);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw as string)).toEqual(result.save);
    expect(session.levels).toBe(result.save.levels);
    expect(session.unlockedLevelId).toBe('1-2');
  });

  it('TC-021：星级阈值边界（<star2/==star2/介于/>==star3）', () => {
    const samples = [
      { blocks: 1, star2: 600, star3: 1000, expected: 1 },
      { blocks: 1, star2: 500, star3: 1000, expected: 2 },
      { blocks: 1, star2: 400, star3: 1000, expected: 2 },
      { blocks: 1, star2: 400, star3: 500, expected: 3 },
    ] as const;

    for (const sample of samples) {
      const harness = createHarness({
        save: { unlockedLevelId: '1-1', levels: {} },
        star2Score: sample.star2,
        star3Score: sample.star3,
      });
      const runtime = makeRuntime({ blocksDestroyed: sample.blocks });

      const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

      expect(result.finalScore).toBe(sample.blocks * 500);
      expect(result.stars).toBe(sample.expected);
      expect(result.save.levels['1-1']?.stars).toBe(sample.expected);
    }
  });

  it('3-4 通关无下一关：nextLevelId 为 null 且解锁不回退', () => {
    const harness = createHarness({ save: { unlockedLevelId: '3-4', levels: {} } });
    const runtime = makeRuntime({ levelId: '3-4', blocksDestroyed: 1 });

    const result = harness.settlement.handleComplete('3-4', runtime, harness.ctx);

    expect(result.unlockedLevelId).toBe('3-4');
    expect(result.nextLevelId).toBeNull();
    expect(result.save.unlockedLevelId).toBe('3-4');
    expect(harness.session.unlockedLevelId).toBe('3-4');
  });
});

describe('Settlement.handleComplete 最佳记录与解锁边界', () => {
  it('AC-15：重玩低分不降级记录，仅更新 clearedAt，解锁不回退', () => {
    const oldRecord = { stars: 2, bestScore: 15000, clearedAt: OLD_CLEARED_AT };
    const harness = createHarness({
      save: {
        unlockedLevelId: '1-3',
        levels: { '1-2': oldRecord },
      },
      star2Score: 13000,
      star3Score: 16000,
    });
    const runtime = makeRuntime({
      levelId: '1-2',
      score: 12000,
      bigPigsDefeated: 1,
      blocksDestroyed: 4,
    });

    const result = harness.settlement.handleComplete('1-2', runtime, harness.ctx);

    expect(result.finalScore).toBe(12000);
    expect(result.stars).toBe(1);
    expect(result.newRecord).toBe(false);
    expect(result.record).toEqual({
      stars: 2,
      bestScore: 15000,
      clearedAt: FIXED_NOW_ISO,
    });
    expect(result.unlockedLevelId).toBe('1-3');
    expect(result.nextLevelId).toBe('1-3');
    expect(result.save.levels).toEqual({ '1-2': result.record });
    expect(result.save.unlockedLevelId).toBe('1-3');
    expect(harness.session.levels['1-2']).toEqual(result.record);
    expect(harness.session.unlockedLevelId).toBe('1-3');
    expect(harness.writer.calls).toHaveLength(1);
    expect(harness.writer.calls[0]?.save).toBe(result.save);
  });

  it('刷新更高分时记录与星级取较大值并标记 newRecord=true', () => {
    const harness = createHarness({
      save: {
        unlockedLevelId: '1-2',
        levels: {
          '1-1': { stars: 1, bestScore: 9000, clearedAt: OLD_CLEARED_AT },
        },
      },
    });
    const runtime = makeRuntime({
      smallPigsDefeated: 1,
      blocksDestroyed: 6,
      remainingBirds: 1,
    });

    const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

    expect(result.newRecord).toBe(true);
    expect(result.record).toEqual({
      stars: 3,
      bestScore: 18000,
      clearedAt: FIXED_NOW_ISO,
    });
    expect(result.save.levels['1-1']).toEqual(result.record);
  });

  it('已解锁更高关卡时通关 1-1：unlockedLevelId 保持 2-1 不回退', () => {
    const harness = createHarness({
      save: { unlockedLevelId: '2-1', levels: {} },
      star2Score: 500,
      star3Score: 1000,
    });
    const runtime = makeRuntime({ blocksDestroyed: 1 });

    const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

    expect(result.unlockedLevelId).toBe('2-1');
    expect(result.save.unlockedLevelId).toBe('2-1');
    expect(harness.session.unlockedLevelId).toBe('2-1');
    expect(result.nextLevelId).toBe('1-2');
  });
});

describe('Settlement.handleComplete 引导合并（AC-19）', () => {
  it('1-1 introSeen=false：同一次写入合并成绩、解锁与 tutorial.introSeen=true', () => {
    const initialTutorial = { introSeen: false, abilityTipsSeen: ['chuck'] as const };
    const harness = createHarness({
      save: { unlockedLevelId: '1-1', levels: {}, tutorial: initialTutorial },
    });
    const runtime = makeRuntime({
      smallPigsDefeated: 1,
      blocksDestroyed: 6,
      remainingBirds: 1,
    });

    const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

    expect(result.save.tutorial).toEqual({ introSeen: true, abilityTipsSeen: ['chuck'] });
    expect(result.save.tutorial).not.toBe(initialTutorial);
    expect(initialTutorial.introSeen).toBe(false);
    expect(result.save.levels['1-1']).toEqual(result.record);
    expect(result.save.unlockedLevelId).toBe('1-2');
    expect(harness.writer.calls).toHaveLength(1);
    expect(harness.writer.calls[0]?.save).toBe(result.save);
    expect(harness.writer.calls[0]?.trigger).toBe('level_complete');
    expect(harness.session.tutorial).toBe(result.save.tutorial);
    expect(harness.session.tutorial.introSeen).toBe(true);
  });

  it('非 1-1 通关即使 introSeen=false 也不修改 tutorial', () => {
    const initialTutorial = { introSeen: false, abilityTipsSeen: ['chuck'] as const };
    const harness = createHarness({
      save: { unlockedLevelId: '1-2', levels: {}, tutorial: initialTutorial },
    });
    const runtime = makeRuntime({ levelId: '1-2', blocksDestroyed: 1 });

    const result = harness.settlement.handleComplete('1-2', runtime, harness.ctx);

    expect(result.save.tutorial).toBe(initialTutorial);
    expect(result.save.tutorial.introSeen).toBe(false);
    expect(harness.session.tutorial.introSeen).toBe(false);
    expect(harness.writer.calls).toHaveLength(1);
  });

  it('1-1 introSeen=true：tutorial 原样保留且仅写入一次', () => {
    const initialTutorial = { introSeen: true, abilityTipsSeen: ['chuck'] as const };
    const harness = createHarness({
      save: { unlockedLevelId: '1-1', levels: {}, tutorial: initialTutorial },
    });
    const runtime = makeRuntime({ blocksDestroyed: 1 });

    const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

    expect(result.save.tutorial).toBe(initialTutorial);
    expect(harness.writer.calls).toHaveLength(1);
  });
});

describe('Settlement.handleComplete 写入异常与只读/降级（AC-12/AC-15 异常）', () => {
  it('写入返回 write_failed 不阻塞结算：内存更新与事件照常', () => {
    const writer = new FakeSaveWriter({ result: { ok: false, reason: 'write_failed' } });
    const harness = createHarness({
      writer,
      save: { unlockedLevelId: '1-1', levels: {} },
    });
    const runtime = makeRuntime({
      smallPigsDefeated: 1,
      blocksDestroyed: 6,
      remainingBirds: 1,
    });

    const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

    expect(result.finalScore).toBe(18000);
    expect(result.stars).toBe(3);
    expect(writer.calls).toHaveLength(1);
    expect(writer.calls[0]?.trigger).toBe('level_complete');
    expect(harness.session.levels['1-1']).toEqual(result.record);
    expect(harness.session.unlockedLevelId).toBe('1-2');
    expect(harness.session.topState).toBe('level_complete');
    expect(harness.completed).toHaveLength(1);
    expect(harness.completed[0]).toBe(result);
  });

  it('写入抛出异常不阻塞结算：handleComplete 不抛错且照常更新与派发', () => {
    const writer = new FakeSaveWriter({ error: new Error('disk full') });
    const harness = createHarness({ writer });
    const runtime = makeRuntime({ smallPigsDefeated: 1, blocksDestroyed: 6, remainingBirds: 1 });

    let result: SettlementResult | undefined;
    expect(() => {
      result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);
    }).not.toThrow();

    expect(writer.calls).toHaveLength(1);
    expect(harness.session.levels['1-1']).toEqual(result?.record);
    expect(harness.session.unlockedLevelId).toBe('1-2');
    expect(harness.session.topState).toBe('level_complete');
    expect(harness.completed).toHaveLength(1);
    expect(harness.completed[0]).toBe(result);
  });

  it('只读与降级模式：仍调用一次 write 并完整更新内存与派发事件', () => {
    for (const mode of ['readonly', 'degraded'] as const) {
      const writer = new FakeSaveWriter({ result: { skipped: true, reason: mode } });
      const harness = createHarness({
        mode,
        writer,
        save: { unlockedLevelId: '1-1', levels: {} },
      });
      const runtime = makeRuntime({
        smallPigsDefeated: 1,
        blocksDestroyed: 6,
        remainingBirds: 1,
      });

      const result = harness.settlement.handleComplete('1-1', runtime, harness.ctx);

      expect(harness.session.saveMode).toBe(mode);
      expect(writer.calls).toHaveLength(1);
      expect(writer.calls[0]?.save).toBe(result.save);
      expect(writer.calls[0]?.trigger).toBe('level_complete');
      expect(harness.session.levels['1-1']).toEqual(result.record);
      expect(harness.session.unlockedLevelId).toBe('1-2');
      expect(harness.session.topState).toBe('level_complete');
      expect(harness.completed).toHaveLength(1);
      expect(harness.completed[0]).toBe(result);
    }
  });
});

describe('Settlement.handleFailed 失败流程（AC-13/TC-022）', () => {
  it('AC-13：失败进入 level_failed、0 星、不写成绩、不改 levels/unlockedLevelId、不写存档', () => {
    const existingLevels = {
      '1-1': { stars: 2, bestScore: 15000, clearedAt: OLD_CLEARED_AT },
    };
    const harness = createHarness({
      save: { unlockedLevelId: '1-2', levels: existingLevels },
    });

    const result: FailedSettlementResult = harness.settlement.handleFailed('1-1', harness.ctx);

    expect(result.levelId).toBe('1-1');
    expect(result.stars).toBe(0);
    expect(result.details).toBeNull();
    expect(result.finalScore).toBe(0);
    expect(result.record).toBeNull();
    expect(result.newRecord).toBe(false);
    expect(result.unlockedLevelId).toBe('1-2');
    expect(result.nextLevelId).toBeNull();
    expect(result.save).toBeNull();

    expect(harness.writer.calls).toHaveLength(0);
    expect(harness.session.topState).toBe('level_failed');
    expect(harness.session.levels).toBe(existingLevels);
    expect(harness.session.unlockedLevelId).toBe('1-2');
    expect(harness.completed).toHaveLength(0);
    expect(harness.failed).toHaveLength(1);
    expect(harness.failed[0]).toBe(result);
  });

  it('AC-19：1-1 失败且 introSeen=false 仅写一次更新 tutorial 的完整存档，不改成绩', () => {
    const initialTutorial = { introSeen: false, abilityTipsSeen: ['bomb'] as const };
    const existingLevels = {
      '1-2': { stars: 2, bestScore: 15000, clearedAt: OLD_CLEARED_AT },
    };
    const harness = createHarness({
      save: {
        unlockedLevelId: '1-3',
        levels: existingLevels,
        tutorial: initialTutorial,
      },
    });

    const result = harness.settlement.handleFailed('1-1', harness.ctx);

    const expectedSave: SaveData = {
      schemaVersion: 1,
      unlockedLevelId: '1-3',
      levels: existingLevels,
      settings: DEFAULT_SETTINGS,
      tutorial: { introSeen: true, abilityTipsSeen: ['bomb'] },
    };
    expect(harness.writer.calls).toHaveLength(1);
    expect(harness.writer.calls[0]?.save).toEqual(expectedSave);
    expect(harness.writer.calls[0]?.save).toBe(result.save);
    expect(harness.writer.calls[0]?.trigger).toBe('level_failed');
    expect(initialTutorial.introSeen).toBe(false);

    expect(harness.session.topState).toBe('level_failed');
    expect(harness.session.tutorial).toEqual({ introSeen: true, abilityTipsSeen: ['bomb'] });
    expect(harness.session.tutorial).toBe(result.save?.tutorial);
    expect(harness.session.levels).toBe(existingLevels);
    expect(harness.session.unlockedLevelId).toBe('1-3');
    expect(harness.completed).toHaveLength(0);
    expect(harness.failed).toHaveLength(1);
    expect(harness.failed[0]).toBe(result);
  });

  it('1-1 失败且 introSeen=true 不写存档', () => {
    const initialTutorial = { introSeen: true, abilityTipsSeen: [] as const };
    const harness = createHarness({
      save: { unlockedLevelId: '1-1', levels: {}, tutorial: initialTutorial },
    });

    const result = harness.settlement.handleFailed('1-1', harness.ctx);

    expect(harness.writer.calls).toHaveLength(0);
    expect(result.save).toBeNull();
    expect(harness.session.tutorial).toBe(initialTutorial);
    expect(harness.session.topState).toBe('level_failed');
    expect(harness.failed).toHaveLength(1);
  });

  it('非 1-1 失败且 introSeen=false 不写存档且不翻转 tutorial', () => {
    const initialTutorial = { introSeen: false, abilityTipsSeen: [] as const };
    const harness = createHarness({
      save: { unlockedLevelId: '1-1', levels: {}, tutorial: initialTutorial },
    });

    const result = harness.settlement.handleFailed('1-2', harness.ctx);

    expect(harness.writer.calls).toHaveLength(0);
    expect(result.save).toBeNull();
    expect(harness.session.tutorial).toBe(initialTutorial);
    expect(harness.session.tutorial.introSeen).toBe(false);
    expect(harness.session.topState).toBe('level_failed');
    expect(harness.failed).toHaveLength(1);
  });

  it('失败写入抛异常不阻塞：仍更新 tutorial、置 level_failed 并派发 LevelFailed', () => {
    const writer = new FakeSaveWriter({ error: new Error('disk full') });
    const harness = createHarness({
      writer,
      save: {
        unlockedLevelId: '1-1',
        levels: {},
        tutorial: { introSeen: false, abilityTipsSeen: [] },
      },
    });

    let result: FailedSettlementResult | undefined;
    expect(() => {
      result = harness.settlement.handleFailed('1-1', harness.ctx);
    }).not.toThrow();

    expect(writer.calls).toHaveLength(1);
    expect(writer.calls[0]?.trigger).toBe('level_failed');
    expect(harness.session.tutorial.introSeen).toBe(true);
    expect(harness.session.topState).toBe('level_failed');
    expect(harness.failed).toHaveLength(1);
    expect(harness.failed[0]).toBe(result);
  });

  it('只读与降级模式下失败仍仅调用一次 write 并更新内存 tutorial', () => {
    for (const mode of ['readonly', 'degraded'] as const) {
      const writer = new FakeSaveWriter({ result: { skipped: true, reason: mode } });
      const harness = createHarness({
        mode,
        writer,
        save: {
          unlockedLevelId: '1-1',
          levels: {},
          tutorial: { introSeen: false, abilityTipsSeen: [] },
        },
      });

      const result = harness.settlement.handleFailed('1-1', harness.ctx);

      expect(writer.calls).toHaveLength(1);
      expect(writer.calls[0]?.save).toBe(result.save);
      expect(writer.calls[0]?.trigger).toBe('level_failed');
      expect(harness.session.tutorial.introSeen).toBe(true);
      expect(harness.session.topState).toBe('level_failed');
      expect(harness.failed).toHaveLength(1);
      expect(harness.failed[0]).toBe(result);
    }
  });
});

describe('Settlement 处理器接入与上下文解析', () => {
  it('注入 contextProvider 后可按两参 LevelSettlementHandler 方式调用通关与失败', () => {
    const session = makeSession({ unlockedLevelId: '1-1', levels: {} });
    const events = new EventDispatcher();
    const writer = new FakeSaveWriter();
    const clock = new FixedClock(Date.parse(FIXED_NOW_ISO), FIXED_NOW_ISO);
    const levels: Record<LevelId, { star2Score: number; star3Score: number }> = {
      '1-1': { star2Score: 7000, star3Score: 10000 },
      '1-2': { star2Score: 7000, star3Score: 10000 },
      '1-3': { star2Score: 7000, star3Score: 10000 },
      '1-4': { star2Score: 7000, star3Score: 10000 },
      '2-1': { star2Score: 7000, star3Score: 10000 },
      '2-2': { star2Score: 7000, star3Score: 10000 },
      '2-3': { star2Score: 7000, star3Score: 10000 },
      '2-4': { star2Score: 7000, star3Score: 10000 },
      '3-1': { star2Score: 7000, star3Score: 10000 },
      '3-2': { star2Score: 7000, star3Score: 10000 },
      '3-3': { star2Score: 7000, star3Score: 10000 },
      '3-4': { star2Score: 7000, star3Score: 10000 },
    };
    const settlement = new Settlement((levelId) => ({
      session,
      events,
      saveService: writer,
      clock,
      level: levels[levelId] ?? { star2Score: 7000, star3Score: 10000 },
    }));
    const runtime = makeRuntime({
      smallPigsDefeated: 1,
      blocksDestroyed: 6,
      remainingBirds: 1,
    });

    const completed = settlement.handleComplete('1-1', runtime);

    expect(completed.finalScore).toBe(18000);
    expect(completed.stars).toBe(3);
    expect(writer.calls).toHaveLength(1);
    expect(session.topState).toBe('level_complete');

    const failed = settlement.handleFailed('1-1', runtime);

    expect(failed.levelId).toBe('1-1');
    expect(failed.stars).toBe(0);
    expect(session.topState).toBe('level_failed');
    expect(writer.calls).toHaveLength(1);
  });

  it('未提供 ctx 且未注入 provider 时抛出错误', () => {
    const settlement = new Settlement();
    const runtime = makeRuntime();

    expect(() => settlement.handleComplete('1-1', runtime)).toThrow();
    expect(() => settlement.handleFailed('1-1')).toThrow();
  });
});
