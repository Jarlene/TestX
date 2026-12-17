import { describe, expect, expectTypeOf, it } from 'vitest';
import { CHAPTERS, LEVEL_ORDER, type LevelId } from '../../../src/core/levelOrder';

const EXPECTED_LEVEL_ORDER = [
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
] as const;

const EXPECTED_CHAPTERS = {
  1: ['1-1', '1-2', '1-3', '1-4'],
  2: ['2-1', '2-2', '2-3', '2-4'],
  3: ['3-1', '3-2', '3-3', '3-4'],
} as const;

describe('规范关卡顺序 LEVEL_ORDER', () => {
  it('精确等于 12 关规范顺序且无重复', () => {
    expect(LEVEL_ORDER).toEqual(EXPECTED_LEVEL_ORDER);
    expect(LEVEL_ORDER).toHaveLength(12);
    expect(new Set(LEVEL_ORDER).size).toBe(12);
  });

  it('不包含非法关卡 ID', () => {
    const order = LEVEL_ORDER as readonly string[];
    expect(order).not.toContain('');
    expect(order).not.toContain('0-1');
    expect(order).not.toContain('1-5');
    expect(order).not.toContain('3-5');
    expect(order).not.toContain('4-1');
  });
});

describe('章节映射 CHAPTERS', () => {
  it('精确映射 3 章各 4 关', () => {
    expect(CHAPTERS).toEqual(EXPECTED_CHAPTERS);
  });

  it('章节展开顺序与 LEVEL_ORDER 完全一致且章节前缀匹配', () => {
    const flattened = [...CHAPTERS[1], ...CHAPTERS[2], ...CHAPTERS[3]];
    expect(flattened).toEqual(LEVEL_ORDER);
    expect(flattened).toHaveLength(12);

    expect(CHAPTERS[1].every((id) => id.startsWith('1-'))).toBe(true);
    expect(CHAPTERS[2].every((id) => id.startsWith('2-'))).toBe(true);
    expect(CHAPTERS[3].every((id) => id.startsWith('3-'))).toBe(true);
  });

  it('只包含 1–3 章，不含非法章节', () => {
    expect(Object.keys(CHAPTERS).sort()).toEqual(['1', '2', '3']);
    expect(Object.prototype.hasOwnProperty.call(CHAPTERS, 0)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(CHAPTERS, 4)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(CHAPTERS, '4')).toBe(false);
  });
});

describe('LevelId 类型', () => {
  it('LevelId 覆盖 12 关且 LEVEL_ORDER 元素类型一致', () => {
    expectTypeOf<LevelId>().toEqualTypeOf<(typeof EXPECTED_LEVEL_ORDER)[number]>();
    expectTypeOf<(typeof LEVEL_ORDER)[number]>().toEqualTypeOf<LevelId>();

    const expectedAsLevelIds: readonly LevelId[] = EXPECTED_LEVEL_ORDER;
    expect(expectedAsLevelIds).toHaveLength(12);

    const orderAsExpected: readonly (typeof EXPECTED_LEVEL_ORDER)[number][] = LEVEL_ORDER;
    expect(orderAsExpected).toHaveLength(12);
  });
});
