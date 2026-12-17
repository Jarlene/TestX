import { describe, expect, it } from 'vitest';
import { LEVEL_ORDER, type LevelId } from '../../../src/core/levelOrder';
import {
  applyResetProgress,
  buildScoreDetails,
  computeFinalScore,
  computeLevelMaxScore,
  computeTotalStars,
  computeUnlockedAfterClear,
  evaluateStars,
  isLevelUnlocked,
  nextLevelId,
  scoreForBlockDestroyed,
  scoreForPigDefeated,
  updateBestRecord,
  type BestRecord,
  type ProgressSave,
  type ScoreDetailsInput,
  type ScoreResult,
} from '../../../src/core/scoring';

const ISO_1 = '2026-01-01T00:00:00.000Z';
const ISO_2 = '2026-02-02T00:00:00.000Z';

function record(stars: number, bestScore: number, clearedAt = ISO_1): BestRecord {
  return { stars, bestScore, clearedAt };
}

describe('AC-01 计分公式与得分明细', () => {
  it('scoreForBlockDestroyed 固定返回 500', () => {
    expect(scoreForBlockDestroyed()).toBe(500);
  });

  it('scoreForPigDefeated：small→5000、big→10000', () => {
    expect(scoreForPigDefeated('small')).toBe(5000);
    expect(scoreForPigDefeated('big')).toBe(10000);
  });

  it('computeFinalScore 返回 realtimeScore + 10000 × remainingBirdCount', () => {
    expect(computeFinalScore(0, 0)).toBe(0);
    expect(computeFinalScore(8000, 1)).toBe(18000);
    expect(computeFinalScore(2500, 3)).toBe(32500);
    expect(computeFinalScore(18000, 0)).toBe(18000);
    expect(computeFinalScore(41500, 2)).toBe(61500);
  });

  it('buildScoreDetails 按公式计算四项分数', () => {
    expect(
      buildScoreDetails({
        smallCount: 0,
        bigCount: 0,
        destroyedBlockCount: 0,
        remainingBirdCount: 0,
      }),
    ).toEqual({ pigScore: 0, blockScore: 0, remainingBirdScore: 0, finalScore: 0 });

    expect(
      buildScoreDetails({
        smallCount: 2,
        bigCount: 1,
        destroyedBlockCount: 3,
        remainingBirdCount: 2,
      }),
    ).toEqual({
      pigScore: 20000,
      blockScore: 1500,
      remainingBirdScore: 20000,
      finalScore: 41500,
    });

    expect(
      buildScoreDetails({
        smallCount: 1,
        bigCount: 0,
        destroyedBlockCount: 6,
        remainingBirdCount: 1,
      }),
    ).toEqual({
      pigScore: 5000,
      blockScore: 3000,
      remainingBirdScore: 10000,
      finalScore: 18000,
    });
  });
});

describe('AC-06 evaluateStars 星级判定', () => {
  it('1-1 示例：8000 实时分 + 10000 剩余鸟分 = 18000 为三星', () => {
    const realtime = buildScoreDetails({
      smallCount: 1,
      bigCount: 0,
      destroyedBlockCount: 6,
      remainingBirdCount: 0,
    });
    expect(realtime.finalScore).toBe(8000);

    const finalScore = computeFinalScore(realtime.finalScore, 1);
    expect(finalScore).toBe(18000);
    expect(evaluateStars(finalScore, 12000, 18000)).toBe(3);
  });

  it('阈值边界精确：等于 star3Score 得 3 星、等于 star2Score 得 2 星、低于 star2Score 得 1 星', () => {
    expect(evaluateStars(18000, 12000, 18000)).toBe(3);
    expect(evaluateStars(18001, 12000, 18000)).toBe(3);
    expect(evaluateStars(17999, 12000, 18000)).toBe(2);
    expect(evaluateStars(12000, 12000, 18000)).toBe(2);
    expect(evaluateStars(11999, 12000, 18000)).toBe(1);
    expect(evaluateStars(0, 12000, 18000)).toBe(1);
  });

  it('失败为 0 星：即使分数达到三星阈值，未通关仍为 0 星', () => {
    expect(evaluateStars(18000, 12000, 18000, false)).toBe(0);
    expect(evaluateStars(99999, 8000, 16000, false)).toBe(0);
    expect(evaluateStars(18000, 12000, 18000, true)).toBe(3);
  });

  it('冻结入参下 evaluateStars 不抛异常', () => {
    const finalScore = Object.freeze(18000);
    const star2Score = Object.freeze(12000);
    const star3Score = Object.freeze(18000);
    const cleared = Object.freeze(true);

    expect(() => evaluateStars(finalScore, star2Score, star3Score, cleared)).not.toThrow();
    expect(evaluateStars(finalScore, star2Score, star3Score, cleared)).toBe(3);
  });
});

describe('AC-07 updateBestRecord 最佳记录', () => {
  it('oldRecord 为 undefined 时建立新纪录且 newRecord=true', () => {
    expect(updateBestRecord(undefined, { finalScore: 18000, stars: 3 }, ISO_1)).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: ISO_1 },
      newRecord: true,
    });
  });

  it('同分同星不新纪录，但 clearedAt 每次更新为 clearedAtIso', () => {
    const oldRecord = record(3, 18000, ISO_1);
    expect(updateBestRecord(oldRecord, { finalScore: 18000, stars: 3 }, ISO_2)).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: false,
    });
  });

  it('更高分或更高星时创建新纪录', () => {
    expect(
      updateBestRecord(record(2, 15000, ISO_1), { finalScore: 18000, stars: 2 }, ISO_2),
    ).toEqual({
      record: { stars: 2, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: true,
    });

    expect(
      updateBestRecord(record(2, 15000, ISO_1), { finalScore: 15000, stars: 3 }, ISO_2),
    ).toEqual({
      record: { stars: 3, bestScore: 15000, clearedAt: ISO_2 },
      newRecord: true,
    });

    expect(
      updateBestRecord(record(2, 18000, ISO_1), { finalScore: 9000, stars: 3 }, ISO_2),
    ).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: true,
    });
  });

  it('更低分且不高星时保留旧 bestScore 与 stars、newRecord=false，clearedAt 仍更新', () => {
    expect(
      updateBestRecord(record(3, 18000, ISO_1), { finalScore: 15000, stars: 2 }, ISO_2),
    ).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: false,
    });

    expect(
      updateBestRecord(record(2, 18000, ISO_1), { finalScore: 17000, stars: 1 }, ISO_2),
    ).toEqual({
      record: { stars: 2, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: false,
    });
  });

  it('新纪录判定严格大于：同分不同星只有星更高才算新纪录', () => {
    expect(
      updateBestRecord(record(2, 18000, ISO_1), { finalScore: 18000, stars: 2 }, ISO_2),
    ).toEqual({
      record: { stars: 2, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: false,
    });

    expect(
      updateBestRecord(record(2, 18000, ISO_1), { finalScore: 18000, stars: 3 }, ISO_2),
    ).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: true,
    });
  });
});

describe('AC-12 关卡推进与解锁判定', () => {
  it('nextLevelId 沿 LEVEL_ORDER 前进，3-4 返回 null', () => {
    const transitions: readonly (readonly [LevelId, LevelId | null])[] = [
      ['1-1', '1-2'],
      ['1-2', '1-3'],
      ['1-3', '1-4'],
      ['1-4', '2-1'],
      ['2-1', '2-2'],
      ['2-2', '2-3'],
      ['2-3', '2-4'],
      ['2-4', '3-1'],
      ['3-1', '3-2'],
      ['3-2', '3-3'],
      ['3-3', '3-4'],
      ['3-4', null],
    ];

    expect(transitions.map(([levelId]) => levelId)).toEqual(LEVEL_ORDER);
    for (const [levelId, expected] of transitions) {
      expect(nextLevelId(levelId)).toBe(expected);
    }
  });

  it('computeUnlockedAfterClear 通关后解锁下一关并跨章节推进', () => {
    expect(computeUnlockedAfterClear('1-1', '1-1')).toBe('1-2');
    expect(computeUnlockedAfterClear('1-4', '1-4')).toBe('2-1');
    expect(computeUnlockedAfterClear('2-4', '2-4')).toBe('3-1');
    expect(computeUnlockedAfterClear('3-3', '3-3')).toBe('3-4');
    expect(computeUnlockedAfterClear('3-4', '3-4')).toBe('3-4');
  });

  it('computeUnlockedAfterClear 不回退：重玩低关卡不降低已解锁进度', () => {
    expect(computeUnlockedAfterClear('2-3', '1-1')).toBe('2-3');
    expect(computeUnlockedAfterClear('1-4', '1-2')).toBe('1-4');
    expect(computeUnlockedAfterClear('3-4', '1-2')).toBe('3-4');
  });

  it('isLevelUnlocked 按 LEVEL_ORDER 顺序判断关卡是否已解锁', () => {
    expect(isLevelUnlocked('1-1', '1-1')).toBe(true);
    expect(isLevelUnlocked('1-2', '1-1')).toBe(false);
    expect(isLevelUnlocked('1-1', '2-2')).toBe(true);
    expect(isLevelUnlocked('2-2', '2-2')).toBe(true);
    expect(isLevelUnlocked('2-3', '2-2')).toBe(false);
    expect(isLevelUnlocked('3-1', '2-4')).toBe(false);

    for (const levelId of LEVEL_ORDER) {
      expect(isLevelUnlocked(levelId, '3-4')).toBe(true);
      expect(isLevelUnlocked(levelId, '1-1')).toBe(levelId === '1-1');
    }
  });
});

describe('AC-13 computeTotalStars 总星数', () => {
  it('空记录为 0 星，12 关全三星为上限 36 星', () => {
    expect(computeTotalStars({})).toBe(0);

    const allThree: Partial<Record<LevelId, Pick<BestRecord, 'stars'>>> = {};
    for (const levelId of LEVEL_ORDER) {
      allThree[levelId] = record(3, 18000);
    }
    expect(computeTotalStars(allThree)).toBe(36);
  });

  it('累加各关 stars 且缺失关卡按 0 计', () => {
    const partial: Partial<Record<LevelId, Pick<BestRecord, 'stars'>>> = {
      '1-1': record(3, 18000),
      '1-2': record(2, 12000),
      '2-4': record(1, 8000),
      '3-4': record(3, 20000),
    };
    expect(computeTotalStars(partial)).toBe(9);

    const allOne: Partial<Record<LevelId, Pick<BestRecord, 'stars'>>> = {};
    for (const levelId of LEVEL_ORDER) {
      allOne[levelId] = record(1, 5000);
    }
    expect(computeTotalStars(allOne)).toBe(12);
  });

  it('总星下限为 0：0 星记录与空映射都返回 0', () => {
    expect(computeTotalStars({ '1-1': record(0, 0) })).toBe(0);
    expect(computeTotalStars({ '1-1': record(0, 0), '2-1': record(0, 0) })).toBe(0);
  });

  it('总星上限为 36：各关星数超过 3 时结果钳制到 36', () => {
    const overThree: Partial<Record<LevelId, Pick<BestRecord, 'stars'>>> = {};
    for (const levelId of LEVEL_ORDER) {
      overThree[levelId] = record(5, 18000);
    }
    expect(computeTotalStars(overThree)).toBe(36);
  });

  it('总星下限为 0：星数出现负值时结果钳制到 0', () => {
    expect(computeTotalStars({ '1-1': record(-2, 0) })).toBe(0);
    expect(computeTotalStars({ '1-1': record(2, 5000), '1-2': record(-5, 5000) })).toBe(0);
  });
});

describe('AC-15 applyResetProgress 重置进度', () => {
  const settings = Object.freeze({
    masterVolume: 80,
    musicVolume: 60,
    sfxVolume: 80,
    muted: true,
    trajectoryPreview: false,
  });
  const tutorial = Object.freeze({
    introSeen: true,
    abilityTipsSeen: Object.freeze(['chuck'] as const),
  });
  const makeSave = () =>
    Object.freeze({
      schemaVersion: 1,
      unlockedLevelId: '2-3' as LevelId,
      levels: Object.freeze({
        '1-1': record(3, 18000, ISO_1),
        '2-2': record(2, 12000, ISO_1),
      }) as Partial<Record<LevelId, BestRecord>>,
      settings,
      tutorial,
    }) satisfies ProgressSave<typeof settings, typeof tutorial>;

  it('清空 levels 为 {} 且 unlockedLevelId 重置为 1-1', () => {
    const save = makeSave();
    const reset = applyResetProgress(save);

    expect(reset.levels).toEqual({});
    expect(reset.unlockedLevelId).toBe('1-1');
  });

  it('保留 settings 与 tutorial，且不修改原 save', () => {
    const save = makeSave();
    const reset = applyResetProgress(save);

    expect(reset.settings).toEqual(settings);
    expect(reset.tutorial).toEqual(tutorial);
    expect(reset.settings).toEqual({
      masterVolume: 80,
      musicVolume: 60,
      sfxVolume: 80,
      muted: true,
      trajectoryPreview: false,
    });
    expect(reset.tutorial).toEqual({ introSeen: true, abilityTipsSeen: ['chuck'] });

    expect(reset).not.toBe(save);
    expect(save.unlockedLevelId).toBe('2-3');
    expect(save.levels).toEqual({
      '1-1': record(3, 18000, ISO_1),
      '2-2': record(2, 12000, ISO_1),
    });
  });

  it('冻结 save 入参下 applyResetProgress 不抛异常', () => {
    const save = makeSave();

    expect(() => applyResetProgress(save)).not.toThrow();
    expect(applyResetProgress(save).levels).toEqual({});
    expect(applyResetProgress(save).unlockedLevelId).toBe('1-1');
  });
});

describe('AC-18 computeLevelMaxScore 关卡满分', () => {
  it('1-1 关卡按 P=5000×普通猪数+10000×大猪数、B=500×方块数、U_cap=10000×(birdQueue 长度−1) 求和', () => {
    const level = { smallPigCount: 1, bigPigCount: 0, blockCount: 6, birdQueueLength: 3 };
    const P = 5000 * level.smallPigCount + 10000 * level.bigPigCount;
    const B = 500 * level.blockCount;
    const U_cap = 10000 * (level.birdQueueLength - 1);

    expect(P).toBe(5000);
    expect(B).toBe(3000);
    expect(U_cap).toBe(20000);
    expect(computeLevelMaxScore(P, B, U_cap)).toBe(28000);
  });

  it('不同猪数、方块数与鸟队列长度组合均满足线性求和', () => {
    const cases: readonly {
      readonly small: number;
      readonly big: number;
      readonly blocks: number;
      readonly queueLength: number;
      readonly expected: number;
    }[] = [
      { small: 0, big: 0, blocks: 0, queueLength: 1, expected: 0 },
      { small: 1, big: 0, blocks: 0, queueLength: 1, expected: 5000 },
      { small: 2, big: 1, blocks: 10, queueLength: 4, expected: 55000 },
      { small: 0, big: 2, blocks: 4, queueLength: 2, expected: 32000 },
      { small: 10, big: 10, blocks: 30, queueLength: 4, expected: 195000 },
    ];

    for (const testCase of cases) {
      const P = 5000 * testCase.small + 10000 * testCase.big;
      const B = 500 * testCase.blocks;
      const U_cap = 10000 * (testCase.queueLength - 1);
      expect(computeLevelMaxScore(P, B, U_cap)).toBe(testCase.expected);
    }
  });

  it('U_cap 边界：birdQueue 长度 1 时为 0，长度 2 时为 10000', () => {
    expect(computeLevelMaxScore(5000, 3000, 0)).toBe(8000);
    expect(computeLevelMaxScore(5000, 3000, 10000)).toBe(18000);
  });

  it('冻结入参下 computeLevelMaxScore 不抛异常', () => {
    const P = Object.freeze(20000);
    const B = Object.freeze(5000);
    const U_cap = Object.freeze(30000);

    expect(() => computeLevelMaxScore(P, B, U_cap)).not.toThrow();
    expect(computeLevelMaxScore(P, B, U_cap)).toBe(55000);
  });
});

describe('DR-03 纯函数：冻结入参不抛异常且不修改入参', () => {
  it('buildScoreDetails 冻结输入不抛异常且不被修改', () => {
    const input: ScoreDetailsInput = Object.freeze({
      smallCount: 2,
      bigCount: 1,
      destroyedBlockCount: 3,
      remainingBirdCount: 2,
    });

    expect(() => buildScoreDetails(input)).not.toThrow();
    expect(buildScoreDetails(input)).toEqual({
      pigScore: 20000,
      blockScore: 1500,
      remainingBirdScore: 20000,
      finalScore: 41500,
    });
    expect(input).toEqual({
      smallCount: 2,
      bigCount: 1,
      destroyedBlockCount: 3,
      remainingBirdCount: 2,
    });
  });

  it('updateBestRecord 冻结旧记录与结果对象不抛异常且不被修改', () => {
    const oldRecord: BestRecord = Object.freeze({
      stars: 2,
      bestScore: 15000,
      clearedAt: ISO_1,
    });
    const result: ScoreResult = Object.freeze({ finalScore: 18000, stars: 3 });

    expect(() => updateBestRecord(oldRecord, result, ISO_2)).not.toThrow();
    expect(updateBestRecord(oldRecord, result, ISO_2)).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: ISO_2 },
      newRecord: true,
    });
    expect(oldRecord).toEqual({ stars: 2, bestScore: 15000, clearedAt: ISO_1 });
    expect(result).toEqual({ finalScore: 18000, stars: 3 });
  });

  it('computeTotalStars 冻结 levels 映射不抛异常且不被修改', () => {
    const levels = Object.freeze({
      '1-1': Object.freeze(record(3, 18000, ISO_1)),
      '1-2': Object.freeze(record(2, 12000, ISO_1)),
    });

    expect(() => computeTotalStars(levels)).not.toThrow();
    expect(computeTotalStars(levels)).toBe(5);
    expect(levels).toEqual({
      '1-1': { stars: 3, bestScore: 18000, clearedAt: ISO_1 },
      '1-2': { stars: 2, bestScore: 12000, clearedAt: ISO_1 },
    });
  });

  it('标量与字符串入参冻结调用各纯函数不抛异常', () => {
    const realtimeScore = Object.freeze(8000);
    const remainingBirdCount = Object.freeze(1);
    const finalScore = Object.freeze(18000);
    const star2Score = Object.freeze(12000);
    const star3Score = Object.freeze(18000);
    const clearedAtIso = Object.freeze(ISO_1);

    expect(() => scoreForBlockDestroyed()).not.toThrow();
    expect(() => computeFinalScore(realtimeScore, remainingBirdCount)).not.toThrow();
    expect(computeFinalScore(realtimeScore, remainingBirdCount)).toBe(18000);
    expect(() => evaluateStars(finalScore, star2Score, star3Score)).not.toThrow();
    expect(evaluateStars(finalScore, star2Score, star3Score)).toBe(3);
    expect(() => updateBestRecord(undefined, { finalScore, stars: 3 }, clearedAtIso)).not.toThrow();
    expect(updateBestRecord(undefined, { finalScore, stars: 3 }, clearedAtIso)).toEqual({
      record: { stars: 3, bestScore: 18000, clearedAt: clearedAtIso },
      newRecord: true,
    });
  });
});
