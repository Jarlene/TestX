import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHAPTERS, LEVEL_ORDER } from '../../../src/core/levelOrder';
import {
  computeLevelScoreBounds,
  validateAllLevels,
  validateLevel,
} from '../../../src/core/levelValidator';
import * as dataLevelOrder from '../../../src/data/levelOrder';
import { chapter1 } from '../../../src/data/levels/chapter1';

interface BlockEntity {
  id: string;
  kind: 'block';
  material: 'glass' | 'wood' | 'stone';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

interface PigEntity {
  id: string;
  kind: 'pig';
  pigType: 'small' | 'big';
  x: number;
  y: number;
}

type LevelEntity = BlockEntity | PigEntity;

interface LevelConfig {
  schemaVersion: number;
  id: string;
  chapter: number;
  name: string;
  world: { width: number; height: number; gravity: number };
  birdQueue: string[];
  star2Score: number;
  star3Score: number;
  entities: LevelEntity[];
}

interface ExpectedLevelRow {
  id: string;
  chapter: number;
  name: string;
  birdQueue: readonly string[];
  smallPigs: number;
  bigPigs: number;
  glass: number;
  wood: number;
  stone: number;
  blocks: number;
  star2Score: number;
  star3Score: number;
}

const EXPECTED_TABLE: readonly ExpectedLevelRow[] = [
  {
    id: '1-1',
    chapter: 1,
    name: '初次拉弓',
    birdQueue: ['red', 'red', 'red'],
    smallPigs: 1,
    bigPigs: 0,
    glass: 2,
    wood: 4,
    stone: 0,
    blocks: 6,
    star2Score: 7000,
    star3Score: 10000,
  },
  {
    id: '1-2',
    chapter: 1,
    name: '木塔初试',
    birdQueue: ['red', 'red', 'red'],
    smallPigs: 2,
    bigPigs: 0,
    glass: 2,
    wood: 6,
    stone: 0,
    blocks: 8,
    star2Score: 13000,
    star3Score: 18000,
  },
  {
    id: '1-3',
    chapter: 1,
    name: '小试冲刺',
    birdQueue: ['red', 'red', 'chuck'],
    smallPigs: 3,
    bigPigs: 0,
    glass: 3,
    wood: 5,
    stone: 0,
    blocks: 8,
    star2Score: 19000,
    star3Score: 25000,
  },
  {
    id: '1-4',
    chapter: 1,
    name: '草原首领',
    birdQueue: ['red', 'red', 'chuck', 'chuck'],
    smallPigs: 3,
    bigPigs: 1,
    glass: 4,
    wood: 6,
    stone: 0,
    blocks: 10,
    star2Score: 30000,
    star3Score: 38000,
  },
  {
    id: '2-1',
    chapter: 2,
    name: '三鸟分飞',
    birdQueue: ['red', 'red', 'blues'],
    smallPigs: 3,
    bigPigs: 0,
    glass: 4,
    wood: 4,
    stone: 0,
    blocks: 8,
    star2Score: 18000,
    star3Score: 24000,
  },
  {
    id: '2-2',
    chapter: 2,
    name: '石墙防线',
    birdQueue: ['red', 'red', 'blues', 'chuck'],
    smallPigs: 3,
    bigPigs: 1,
    glass: 2,
    wood: 4,
    stone: 3,
    blocks: 9,
    star2Score: 29000,
    star3Score: 36000,
  },
  {
    id: '2-3',
    chapter: 2,
    name: '冰晶迷宫',
    birdQueue: ['chuck', 'blues', 'blues'],
    smallPigs: 4,
    bigPigs: 1,
    glass: 8,
    wood: 3,
    stone: 2,
    blocks: 13,
    star2Score: 35000,
    star3Score: 45000,
  },
  {
    id: '2-4',
    chapter: 2,
    name: '峡谷守卫',
    birdQueue: ['red', 'red', 'chuck', 'chuck', 'blues'],
    smallPigs: 3,
    bigPigs: 2,
    glass: 4,
    wood: 6,
    stone: 4,
    blocks: 14,
    star2Score: 41000,
    star3Score: 52000,
  },
  {
    id: '3-1',
    chapter: 3,
    name: '爆破入门',
    birdQueue: ['red', 'red', 'bomb'],
    smallPigs: 3,
    bigPigs: 1,
    glass: 0,
    wood: 4,
    stone: 4,
    blocks: 8,
    star2Score: 29000,
    star3Score: 37000,
  },
  {
    id: '3-2',
    chapter: 3,
    name: '石堡攻坚',
    birdQueue: ['chuck', 'bomb', 'bomb'],
    smallPigs: 3,
    bigPigs: 2,
    glass: 0,
    wood: 4,
    stone: 6,
    blocks: 10,
    star2Score: 39000,
    star3Score: 50000,
  },
  {
    id: '3-3',
    chapter: 3,
    name: '连环爆破',
    birdQueue: ['red', 'blues', 'bomb', 'bomb'],
    smallPigs: 4,
    bigPigs: 2,
    glass: 5,
    wood: 3,
    stone: 5,
    blocks: 13,
    star2Score: 45000,
    star3Score: 56000,
  },
  {
    id: '3-4',
    chapter: 3,
    name: '终局堡垒',
    birdQueue: ['red', 'red', 'chuck', 'blues', 'bomb', 'bomb'],
    smallPigs: 4,
    bigPigs: 3,
    glass: 4,
    wood: 4,
    stone: 8,
    blocks: 16,
    star2Score: 57000,
    star3Score: 68000,
  },
];

const HERE = dirname(fileURLToPath(import.meta.url));
const LEVELS_DIR = resolve(HERE, '../../../src/data/levels');

let allLevels: LevelConfig[] = [];
let chapter2Ids: string[] = [];
let chapter3Ids: string[] = [];

function cloneAll(): LevelConfig[] {
  return structuredClone(allLevels);
}

function countMaterial(level: LevelConfig, material: BlockEntity['material']): number {
  return level.entities.filter((entity) => entity.kind === 'block' && entity.material === material)
    .length;
}

function countPigs(level: LevelConfig, pigType: PigEntity['pigType']): number {
  return level.entities.filter((entity) => entity.kind === 'pig' && entity.pigType === pigType)
    .length;
}

beforeAll(async () => {
  const chapter2 = await import('../../../src/data/levels/chapter2');
  const chapter3 = await import('../../../src/data/levels/chapter3');
  const chapter2Levels = chapter2.chapter2 as unknown as readonly LevelConfig[];
  const chapter3Levels = chapter3.chapter3 as unknown as readonly LevelConfig[];
  chapter2Ids = chapter2Levels.map((level) => level.id);
  chapter3Ids = chapter3Levels.map((level) => level.id);
  allLevels = [
    ...(chapter1 as unknown as readonly LevelConfig[]),
    ...chapter2Levels,
    ...chapter3Levels,
  ];
});

describe('data 层关卡顺序重导出', () => {
  it('LEVEL_ORDER 与 CHAPTERS 保持 v1.0 约定', () => {
    expect(LEVEL_ORDER).toEqual([
      '1-1',
      '1-2',
      '1-3',
      '1-4',
      '2-1',
      '2-2',
      '2-3',
      '2-4',
      '3-1',
      '3-2',
      '3-3',
      '3-4',
    ]);
    expect(CHAPTERS).toEqual({
      1: ['1-1', '1-2', '1-3', '1-4'],
      2: ['2-1', '2-2', '2-3', '2-4'],
      3: ['3-1', '3-2', '3-3', '3-4'],
    });
  });

  it('data/levelOrder 仅重导出 core/levelOrder 的同一常量引用', () => {
    expect(dataLevelOrder.LEVEL_ORDER).toBe(LEVEL_ORDER);
    expect(dataLevelOrder.CHAPTERS).toBe(CHAPTERS);
    const source = readFileSync(resolve(HERE, '../../../src/data/levelOrder.ts'), 'utf8');
    expect(source).toContain("from '../core/levelOrder'");
    expect(source).not.toMatch(/const\s+LEVEL_ORDER/);
    expect(source).not.toMatch(/const\s+CHAPTERS/);
  });
});

describe('章节聚合模块', () => {
  it('chapter1 静态导入 1-1～1-4 且顺序正确', () => {
    const source = readFileSync(resolve(LEVELS_DIR, 'chapter1.ts'), 'utf8');
    expect(source).not.toMatch(/\bimport\s*\(/);
    const positions = ['1-1', '1-2', '1-3', '1-4'].map((id) => source.indexOf(`'./${id}.json'`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect((chapter1 as unknown as readonly LevelConfig[]).map((level) => level.id)).toEqual(
      CHAPTERS[1],
    );
  });

  it('chapter2 与 chapter3 动态加载并各自聚合本章 4 关', () => {
    expect(chapter2Ids).toEqual(CHAPTERS[2]);
    expect(chapter3Ids).toEqual(CHAPTERS[3]);
    for (const [file, ids] of [
      ['chapter2.ts', ['2-1', '2-2', '2-3', '2-4']],
      ['chapter3.ts', ['3-1', '3-2', '3-3', '3-4']],
    ] as const) {
      const source = readFileSync(resolve(LEVELS_DIR, file), 'utf8');
      expect(source).not.toMatch(/\bimport\s*\(/);
      const positions = ids.map((id) => source.indexOf(`'./${id}.json'`));
      expect(positions.every((position) => position >= 0)).toBe(true);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    }
  });

  it('三章按序展开后与 LEVEL_ORDER 完全一致', () => {
    const flattened = [...CHAPTERS[1], ...CHAPTERS[2], ...CHAPTERS[3]];
    expect(flattened).toEqual(LEVEL_ORDER);
    expect(allLevels.map((level) => level.id)).toEqual(LEVEL_ORDER);
  });
});

describe('DR-04 12 关配置总表', () => {
  it('12 关逐项等于约定表（含鸟队列、猪数、材质块数、方块总数与阈值基线）', () => {
    expect(allLevels).toHaveLength(EXPECTED_TABLE.length);
    EXPECTED_TABLE.forEach((expected, index) => {
      const level = allLevels[index]!;
      expect(level.id).toBe(expected.id);
      expect(level.chapter).toBe(expected.chapter);
      expect(level.name).toBe(expected.name);
      expect(level.birdQueue).toEqual(expected.birdQueue);
      expect(countPigs(level, 'small')).toBe(expected.smallPigs);
      expect(countPigs(level, 'big')).toBe(expected.bigPigs);
      expect(countMaterial(level, 'glass')).toBe(expected.glass);
      expect(countMaterial(level, 'wood')).toBe(expected.wood);
      expect(countMaterial(level, 'stone')).toBe(expected.stone);
      expect(level.entities.filter((entity) => entity.kind === 'block').length).toBe(
        expected.blocks,
      );
      expect(level.star2Score).toBe(expected.star2Score);
      expect(level.star3Score).toBe(expected.star3Score);
    });
  });

  it('12 关名称全局唯一', () => {
    const names = allLevels.map((level) => level.name);
    expect(new Set(names).size).toBe(12);
  });

  it('规则 3–5 阈值范围：任意关卡均满足 P+B 与 P+B+U_cap 约束', () => {
    EXPECTED_TABLE.forEach((expected, index) => {
      const level = allLevels[index]!;
      const bounds = computeLevelScoreBounds(level);
      const base = bounds.P + bounds.B;
      expect(Number.isInteger(level.star2Score) && level.star2Score > 0).toBe(true);
      expect(Number.isInteger(level.star3Score) && level.star3Score > 0).toBe(true);
      expect(level.star2Score).toBeLessThan(level.star3Score);
      expect(level.star2Score).toBeLessThanOrEqual(base);
      expect(level.star3Score).toBeGreaterThan(base);
      expect(level.star3Score).toBeLessThanOrEqual(base + bounds.U_cap);
      expect(level.id).toBe(expected.id);
    });
  });

  it('规则 3–5 边界值：恰好落在边界内通过，越界被拒绝', () => {
    const base = allLevels[0]!;
    const bounds = computeLevelScoreBounds(base);
    const maxStar3 = bounds.P + bounds.B + bounds.U_cap;

    const validLow = cloneAll();
    validLow[0]!.star2Score = bounds.P + bounds.B;
    validLow[0]!.star3Score = bounds.P + bounds.B + 1;
    expect(validateLevel(validLow[0], 0)).toEqual([]);

    const validHigh = cloneAll();
    validHigh[0]!.star3Score = maxStar3;
    expect(validateLevel(validHigh[0], 0)).toEqual([]);

    const overStar2 = cloneAll();
    overStar2[0]!.star2Score = bounds.P + bounds.B + 1;
    expect(validateLevel(overStar2[0], 0)).toContainEqual(
      expect.objectContaining({ levelId: '1-1', rule: 4, path: 'star2Score' }),
    );

    const atBaseStar3 = cloneAll();
    atBaseStar3[0]!.star2Score = bounds.P + bounds.B - 1000;
    atBaseStar3[0]!.star3Score = bounds.P + bounds.B;
    expect(validateLevel(atBaseStar3[0], 0)).toContainEqual(
      expect.objectContaining({ levelId: '1-1', rule: 5, path: 'star3Score' }),
    );

    const overStar3 = cloneAll();
    overStar3[0]!.star3Score = maxStar3 + 1;
    expect(validateLevel(overStar3[0], 0)).toContainEqual(
      expect.objectContaining({ levelId: '1-1', rule: 5, path: 'star3Score' }),
    );

    const equalStars = cloneAll();
    equalStars[0]!.star2Score = 8000;
    equalStars[0]!.star3Score = 8000;
    expect(validateLevel(equalStars[0], 0)).toContainEqual(
      expect.objectContaining({ levelId: '1-1', rule: 3 }),
    );
  });
});

describe('12 关内容校验与异常场景', () => {
  it('真实 12 关通过 validateAllLevels 且返回空数组', () => {
    expect(validateAllLevels(allLevels)).toEqual([]);
  });

  it('缺关：关卡数量不足触发规则 1', () => {
    const missing = cloneAll().slice(0, 11);
    const issues = validateAllLevels(missing);
    expect(issues.some((issue) => issue.rule === 1 && issue.path === 'levels')).toBe(true);
  });

  it('重名：关卡名称重复触发规则 1', () => {
    const duplicated = cloneAll();
    duplicated[1]!.name = duplicated[0]!.name;
    const issues = validateAllLevels(duplicated);
    expect(issues).toContainEqual(
      expect.objectContaining({ levelId: '1-2', rule: 1, path: 'levels[1].name' }),
    );
  });

  it('乱序：章节/关卡顺序偏离 LEVEL_ORDER 触发规则 1', () => {
    const swapped = cloneAll();
    const first = swapped[0]!;
    swapped[0] = swapped[1]!;
    swapped[1] = first;
    const issues = validateAllLevels(swapped);
    expect(issues.some((issue) => issue.rule === 1)).toBe(true);
  });

  it('布局越界：方块包围盒越界与猪坐标越界触发规则 7', () => {
    const blockOut = cloneAll();
    const blockIndex = blockOut[0]!.entities.findIndex((entity) => entity.kind === 'block');
    const blockEntity = blockOut[0]!.entities[blockIndex]!;
    if (blockEntity.kind === 'block') {
      blockEntity.x = 19.8;
    }
    expect(validateLevel(blockOut[0], 0)).toContainEqual(
      expect.objectContaining({
        levelId: '1-1',
        rule: 7,
        path: `entities[${blockIndex}].bounds`,
      }),
    );

    const pigOut = cloneAll();
    const pigIndex = pigOut[0]!.entities.findIndex((entity) => entity.kind === 'pig');
    const pigEntity = pigOut[0]!.entities[pigIndex]!;
    if (pigEntity.kind === 'pig') {
      pigEntity.x = 20.5;
    }
    expect(validateLevel(pigOut[0], 0)).toContainEqual(
      expect.objectContaining({
        levelId: '1-1',
        rule: 7,
        path: `entities[${pigIndex}].x`,
      }),
    );
  });
});
