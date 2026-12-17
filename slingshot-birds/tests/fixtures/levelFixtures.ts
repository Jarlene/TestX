/**
 * Shared AC-21 / TC-034 level fixtures (owner: TASK-031; read-only for TASK-041
 * and other consumers).
 *
 * All 12 fixtures satisfy rules 1-8 and the v1.0 level schema. Values are fixed
 * and deterministic; expected values in tests are written out literally so
 * tests fail when validation or scoring bounds are wrong or missing.
 */

import type { ChapterNumber, LevelId } from '../../src/core/levelOrder';
import type { BirdTypeId, BlockMaterialId, PigTypeId } from '../../src/core/types';

export interface LevelFixtureBlock {
  readonly id: string;
  readonly kind: 'block';
  readonly material: BlockMaterialId;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

export interface LevelFixturePig {
  readonly id: string;
  readonly kind: 'pig';
  readonly pigType: PigTypeId;
  readonly x: number;
  readonly y: number;
}

export type LevelFixtureEntity = LevelFixtureBlock | LevelFixturePig;

export interface LevelFixture {
  readonly schemaVersion: 1;
  readonly id: LevelId;
  readonly chapter: ChapterNumber;
  readonly name: string;
  readonly world: {
    readonly width: 20;
    readonly height: 12;
    readonly gravity: 9.8;
  };
  readonly birdQueue: BirdTypeId[];
  readonly star2Score: number;
  readonly star3Score: number;
  readonly entities: LevelFixtureEntity[];
}

function block(
  id: string,
  material: BlockMaterialId,
  x: number,
  y: number,
  width = 1,
  height = 1,
  rotation = 0,
): LevelFixtureBlock {
  return { id, kind: 'block', material, x, y, width, height, rotation };
}

function pig(id: string, pigType: PigTypeId, x: number, y: number): LevelFixturePig {
  return { id, kind: 'pig', pigType, x, y };
}

/**
 * Twelve valid levels in canonical LEVEL_ORDER. Each level satisfies:
 * - P + B = 5000 * smallPigs + 10000 * bigPigs + 500 * blocks
 * - U_cap = 10000 * (birdQueue.length - 1)
 * - star2Score <= P + B < star3Score <= P + B + U_cap
 * - birdQueue respects first-appearance order red(1-1) < chuck(1-3) < blues(2-1) < bomb(3-1)
 */
export const VALID_LEVEL_FIXTURES: readonly LevelFixture[] = [
  {
    schemaVersion: 1,
    id: '1-1',
    chapter: 1,
    name: '初试弹弓',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'red'],
    star2Score: 3000,
    star3Score: 8000,
    entities: [pig('p1', 'small', 12, 1), block('b1', 'wood', 10, 1), block('b2', 'glass', 11, 1)],
  },
  {
    schemaVersion: 1,
    id: '1-2',
    chapter: 1,
    name: '木箱之后',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'red', 'red'],
    star2Score: 6000,
    star3Score: 15000,
    entities: [
      pig('p1', 'small', 12, 1),
      pig('p2', 'small', 13, 1),
      block('b1', 'wood', 10, 1),
      block('b2', 'wood', 11, 1),
      block('b3', 'glass', 12, 2),
    ],
  },
  {
    schemaVersion: 1,
    id: '1-3',
    chapter: 1,
    name: '天降飞鸟',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'chuck', 'red'],
    star2Score: 8000,
    star3Score: 20000,
    entities: [
      pig('p1', 'small', 12, 1),
      pig('p2', 'big', 14, 1.5),
      block('b1', 'glass', 10, 1),
      block('b2', 'wood', 11, 1),
      block('b3', 'stone', 12, 2),
    ],
  },
  {
    schemaVersion: 1,
    id: '1-4',
    chapter: 1,
    name: '玻璃庭院',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'chuck', 'red', 'chuck'],
    star2Score: 7000,
    star3Score: 18000,
    entities: [
      pig('p1', 'small', 12, 1),
      pig('p2', 'small', 14, 1),
      block('b1', 'glass', 10, 1),
      block('b2', 'glass', 11, 1),
      block('b3', 'wood', 12, 2),
      block('b4', 'stone', 13, 1),
    ],
  },
  {
    schemaVersion: 1,
    id: '2-1',
    chapter: 2,
    name: '分叉之路',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'blues', 'red', 'blues'],
    star2Score: 9000,
    star3Score: 25000,
    entities: [
      pig('p1', 'small', 12, 1),
      pig('p2', 'big', 14, 1.5),
      block('b1', 'wood', 10, 1),
      block('b2', 'wood', 11, 1),
      block('b3', 'glass', 12, 2),
      block('b4', 'glass', 13, 1),
      block('b5', 'stone', 14, 3),
    ],
  },
  {
    schemaVersion: 1,
    id: '2-2',
    chapter: 2,
    name: '高塔',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'chuck', 'blues', 'red', 'blues'],
    star2Score: 11000,
    star3Score: 30000,
    entities: [
      pig('p1', 'big', 12, 1.5),
      pig('p2', 'big', 14, 1.5),
      block('b1', 'wood', 10, 1),
      block('b2', 'wood', 11, 1),
      block('b3', 'stone', 12, 3),
      block('b4', 'stone', 13, 1),
      block('b5', 'glass', 14, 3),
      block('b6', 'glass', 15, 1),
    ],
  },
  {
    schemaVersion: 1,
    id: '2-3',
    chapter: 2,
    name: '石墙',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'red', 'chuck', 'blues'],
    star2Score: 9000,
    star3Score: 24000,
    entities: [
      pig('p1', 'small', 11, 1),
      pig('p2', 'small', 12, 1),
      pig('p3', 'small', 14, 1),
      block('b1', 'stone', 10, 1),
      block('b2', 'stone', 11, 2),
      block('b3', 'stone', 12, 2),
      block('b4', 'stone', 13, 1),
      block('b5', 'wood', 14, 2),
    ],
  },
  {
    schemaVersion: 1,
    id: '2-4',
    chapter: 2,
    name: '双猪守卫',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'chuck', 'blues', 'blues', 'red', 'chuck'],
    star2Score: 15000,
    star3Score: 42000,
    entities: [
      pig('p1', 'small', 11, 1),
      pig('p2', 'small', 13, 1),
      pig('p3', 'big', 12, 1.5),
      pig('p4', 'big', 15, 1.5),
      block('b1', 'wood', 10, 1),
      block('b2', 'wood', 11, 2),
      block('b3', 'wood', 12, 3),
      block('b4', 'wood', 13, 2),
      block('b5', 'glass', 14, 1),
      block('b6', 'glass', 15, 3),
      block('b7', 'stone', 16, 1),
      block('b8', 'stone', 14, 2),
    ],
  },
  {
    schemaVersion: 1,
    id: '3-1',
    chapter: 3,
    name: '爆破前夜',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'bomb', 'chuck', 'blues'],
    star2Score: 10000,
    star3Score: 26000,
    entities: [
      pig('p1', 'small', 11, 1),
      pig('p2', 'big', 14, 1.5),
      block('b1', 'stone', 10, 1),
      block('b2', 'stone', 11, 2),
      block('b3', 'wood', 12, 1),
      block('b4', 'wood', 13, 1),
      block('b5', 'glass', 14, 3),
      block('b6', 'glass', 15, 1),
    ],
  },
  {
    schemaVersion: 1,
    id: '3-2',
    chapter: 3,
    name: '悬空栈道',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'chuck', 'blues', 'bomb', 'red'],
    star2Score: 15000,
    star3Score: 40000,
    entities: [
      pig('p1', 'big', 11, 1.5),
      pig('p2', 'big', 13, 1.5),
      pig('p3', 'big', 15, 1.5),
      block('b1', 'stone', 10, 1),
      block('b2', 'stone', 11, 3),
      block('b3', 'wood', 12, 1),
      block('b4', 'wood', 13, 3),
      block('b5', 'glass', 14, 1),
      block('b6', 'glass', 15, 3),
      block('b7', 'wood', 16, 1),
    ],
  },
  {
    schemaVersion: 1,
    id: '3-3',
    chapter: 3,
    name: '三重防线',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'blues', 'chuck', 'bomb', 'red', 'bomb'],
    star2Score: 16000,
    star3Score: 43000,
    entities: [
      pig('p1', 'small', 11, 1),
      pig('p2', 'small', 15, 1),
      pig('p3', 'big', 13, 1.5),
      pig('p4', 'big', 17, 1.5),
      block('b1', 'wood', 10, 1),
      block('b2', 'wood', 11, 2),
      block('b3', 'wood', 12, 1),
      block('b4', 'stone', 13, 3),
      block('b5', 'stone', 14, 1),
      block('b6', 'wood', 15, 2),
      block('b7', 'glass', 16, 1),
      block('b8', 'glass', 17, 3),
      block('b9', 'stone', 18, 1),
      block('b10', 'wood', 12, 5, 2, 1),
    ],
  },
  {
    schemaVersion: 1,
    id: '3-4',
    chapter: 3,
    name: '终局城堡',
    world: { width: 20, height: 12, gravity: 9.8 },
    birdQueue: ['red', 'chuck', 'blues', 'bomb', 'blues', 'bomb'],
    star2Score: 20000,
    star3Score: 55000,
    entities: [
      pig('p1', 'small', 11, 1),
      pig('p2', 'small', 13, 1),
      pig('p3', 'small', 15, 1),
      pig('p4', 'small', 17, 1),
      pig('p5', 'big', 12, 1.5),
      pig('p6', 'big', 16, 1.5),
      block('b1', 'wood', 10, 1),
      block('b2', 'wood', 11, 2),
      block('b3', 'wood', 12, 3),
      block('b4', 'wood', 13, 2),
      block('b5', 'wood', 14, 1),
      block('b6', 'stone', 15, 2),
      block('b7', 'stone', 16, 3),
      block('b8', 'stone', 17, 2),
      block('b9', 'glass', 18, 1),
      block('b10', 'glass', 10, 3),
      block('b11', 'glass', 14, 3),
      block('b12', 'stone', 12, 5),
    ],
  },
];

export const VALID_LEVELS_BY_ID: Readonly<Record<LevelId, LevelFixture>> = Object.fromEntries(
  VALID_LEVEL_FIXTURES.map((level) => [level.id, level]),
) as Record<LevelId, LevelFixture>;

export function getValidLevelFixture(levelId: LevelId): LevelFixture {
  return VALID_LEVELS_BY_ID[levelId];
}

/** Deep-copies a single fixture so callers can mutate their own copy safely. */
export function cloneLevelFixture(level: LevelFixture): LevelFixture {
  return structuredClone(level);
}

/** Deep-copies all 12 fixtures in canonical order. */
export function cloneValidLevelFixtures(): LevelFixture[] {
  return VALID_LEVEL_FIXTURES.map(cloneLevelFixture);
}
