import { describe, expect, it } from 'vitest';
import { LEVEL_ORDER, type LevelId } from '../../../src/core/levelOrder';
import { getFirstAppearanceMap } from '../../../src/core/registry';
import {
  computeLevelScoreBounds,
  validateAllLevels,
  validateLevel,
  type LevelRule,
  type LevelScoreBounds,
  type LevelValidationIssue,
} from '../../../src/core/levelValidator';
import {
  cloneLevelFixture,
  cloneValidLevelFixtures,
  getValidLevelFixture,
  VALID_LEVEL_FIXTURES,
} from '../../fixtures/levelFixtures';

interface MutableBlock {
  id: string;
  kind: string;
  material: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

interface MutablePig {
  id: string;
  kind: string;
  pigType: string;
  x: number;
  y: number;
}

type MutableEntity = MutableBlock | MutablePig;

interface MutableLevel {
  schemaVersion: number;
  id: string;
  chapter: number;
  name: string;
  world: {
    width: number;
    height: number;
    gravity: number;
    [key: string]: unknown;
  };
  birdQueue: unknown[];
  star2Score: number;
  star3Score: number;
  entities: MutableEntity[];
  [key: string]: unknown;
}

function cloneLevel(id: LevelId): MutableLevel {
  return cloneLevelFixture(getValidLevelFixture(id)) as unknown as MutableLevel;
}

function cloneAllLevels(): MutableLevel[] {
  return cloneValidLevelFixtures() as unknown as MutableLevel[];
}

function levelIndex(id: LevelId): number {
  return LEVEL_ORDER.indexOf(id);
}

function mutateLevel(id: LevelId, mutate: (level: MutableLevel) => void): MutableLevel {
  const level = cloneLevel(id);
  mutate(level);
  return level;
}

function deleteKey(target: object, key: string): void {
  delete (target as Record<string, unknown>)[key];
}

function entityById(level: MutableLevel, id: string): MutableEntity {
  const entity = level.entities.find((item) => item.id === id);
  if (entity === undefined) {
    throw new Error(`test setup: entity ${id} not found`);
  }
  return entity;
}

function blockById(level: MutableLevel, id: string): MutableBlock {
  const entity = entityById(level, id);
  if (entity.kind !== 'block') {
    throw new Error(`test setup: ${id} is not a block`);
  }
  return entity as MutableBlock;
}

function pigById(level: MutableLevel, id: string): MutablePig {
  const entity = entityById(level, id);
  if (entity.kind !== 'pig') {
    throw new Error(`test setup: ${id} is not a pig`);
  }
  return entity as MutablePig;
}

function makeBlocks(count: number): MutableBlock[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `b${i}`,
    kind: 'block',
    material: 'wood',
    x: 2 + (i % 10) * 1.4,
    y: 2 + Math.floor(i / 10) * 1.4,
    width: 1,
    height: 1,
    rotation: 0,
  }));
}

function makePigs(count: number): MutablePig[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    kind: 'pig',
    pigType: 'small',
    x: 2 + (i % 10) * 1.5,
    y: 10 + Math.floor(i / 10) * 1.2,
  }));
}

function expectOnlyRule(issues: LevelValidationIssue[], rule: LevelRule): void {
  expect(issues.length).toBeGreaterThan(0);
  expect(issues.map((issue) => issue.rule)).toEqual(issues.map(() => rule));
}

function expectHasRule(issues: LevelValidationIssue[], rule: LevelRule): void {
  expect(issues.some((issue) => issue.rule === rule)).toBe(true);
}

function expectValid(issues: LevelValidationIssue[]): void {
  expect(issues).toEqual([]);
}

describe('TC-034 / AC-21 共享夹具 levelFixtures.ts', () => {
  it('提供 12 个合法关卡，按 LEVEL_ORDER 顺序排列且 ID 与 name 唯一', () => {
    expect(VALID_LEVEL_FIXTURES).toHaveLength(12);
    expect(VALID_LEVEL_FIXTURES.map((level) => level.id)).toEqual([...LEVEL_ORDER]);
    expect(new Set(VALID_LEVEL_FIXTURES.map((level) => level.id)).size).toBe(12);
    expect(new Set(VALID_LEVEL_FIXTURES.map((level) => level.name)).size).toBe(12);

    for (const level of VALID_LEVEL_FIXTURES) {
      expect(level.schemaVersion).toBe(1);
      expect(level.name.length).toBeGreaterThanOrEqual(1);
      expect(level.name.length).toBeLessThanOrEqual(10);
      expect(level.world).toEqual({ width: 20, height: 12, gravity: 9.8 });
    }
  });

  it('夹具通过 validateLevel 与 validateAllLevels 全量校验（合法 12 关返回空问题列表）', () => {
    for (const [index, level] of VALID_LEVEL_FIXTURES.entries()) {
      expectValid(validateLevel(level, index));
    }
    expectValid(validateAllLevels(cloneValidLevelFixtures()));
  });

  it('夹具中每种鸟的首次出现关卡与 getFirstAppearanceMap() 一致', () => {
    const firstAppearance = getFirstAppearanceMap();
    expect(Object.keys(firstAppearance).sort()).toEqual(['blues', 'bomb', 'chuck', 'red']);
    for (const [birdType, expectedLevelId] of Object.entries(firstAppearance)) {
      const firstUsingLevel = VALID_LEVEL_FIXTURES.find((level) =>
        (level.birdQueue as readonly string[]).includes(birdType),
      );
      expect(firstUsingLevel?.id).toBe(expectedLevelId);
    }
  });

  it('cloneLevelFixture 与 cloneValidLevelFixtures 返回互不影响的深拷贝', () => {
    const original = getValidLevelFixture('1-1');
    const copy = cloneLevelFixture(original) as unknown as MutableLevel;
    copy.name = '改动后的名字';
    copy.entities = [];
    expect(original.name).toBe('初试弹弓');
    expect(original.entities.length).toBe(3);

    const all = cloneAllLevels();
    all[0]!.name = '另一份拷贝';
    expect(getValidLevelFixture('1-1').name).toBe('初试弹弓');
  });
});

describe('AC-21 computeLevelScoreBounds 分数上界公式', () => {
  const EXPECTED_BOUNDS: Readonly<Record<LevelId, LevelScoreBounds>> = {
    '1-1': { P: 5000, B: 1000, U_cap: 10000 },
    '1-2': { P: 10000, B: 1500, U_cap: 20000 },
    '1-3': { P: 15000, B: 1500, U_cap: 20000 },
    '1-4': { P: 10000, B: 2000, U_cap: 30000 },
    '2-1': { P: 15000, B: 2500, U_cap: 30000 },
    '2-2': { P: 20000, B: 3000, U_cap: 40000 },
    '2-3': { P: 15000, B: 2500, U_cap: 30000 },
    '2-4': { P: 30000, B: 4000, U_cap: 50000 },
    '3-1': { P: 15000, B: 3000, U_cap: 30000 },
    '3-2': { P: 30000, B: 3500, U_cap: 40000 },
    '3-3': { P: 30000, B: 5000, U_cap: 50000 },
    '3-4': { P: 40000, B: 6000, U_cap: 50000 },
  };

  it('对 12 个夹具精确返回 P、B、U_cap', () => {
    for (const level of VALID_LEVEL_FIXTURES) {
      expect(computeLevelScoreBounds(level)).toEqual(EXPECTED_BOUNDS[level.id]);
    }
  });

  it('P 按普通猪 5000、大猪 10000 计，B 按每个方块 500 计，U_cap 按 (鸟数-1)×10000 计', () => {
    const level = mutateLevel('1-1', (draft) => {
      draft.entities = [
        { id: 'p1', kind: 'pig', pigType: 'small', x: 5, y: 1 },
        { id: 'p2', kind: 'pig', pigType: 'small', x: 6, y: 1 },
        { id: 'p3', kind: 'pig', pigType: 'big', x: 7, y: 1 },
        ...makeBlocks(3),
      ];
      draft.birdQueue = ['red', 'red', 'red', 'red'];
    });

    expect(computeLevelScoreBounds(level)).toEqual({
      P: 20000,
      B: 1500,
      U_cap: 30000,
    });
  });

  it('U_cap 随 birdQueue 长度线性变化：长度 2→10000，长度 6→50000', () => {
    const twoBirds = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 'red'];
    });
    const sixBirds = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 'red', 'red', 'red', 'red', 'red'];
    });

    expect(computeLevelScoreBounds(twoBirds)).toEqual({ P: 5000, B: 1000, U_cap: 10000 });
    expect(computeLevelScoreBounds(sixBirds)).toEqual({ P: 5000, B: 1000, U_cap: 50000 });
  });

  it('没有猪或没有方块时对应项为 0', () => {
    const noPigs = mutateLevel('1-1', (draft) => {
      draft.entities = [
        { id: 'b1', kind: 'block', material: 'wood', x: 5, y: 1, width: 1, height: 1, rotation: 0 },
      ];
    });
    const noBlocks = mutateLevel('1-1', (draft) => {
      draft.entities = [{ id: 'p1', kind: 'pig', pigType: 'big', x: 5, y: 1 }];
    });

    expect(computeLevelScoreBounds(noPigs)).toEqual({ P: 0, B: 500, U_cap: 10000 });
    expect(computeLevelScoreBounds(noBlocks)).toEqual({ P: 10000, B: 0, U_cap: 10000 });
  });
});

describe('AC-21 规则 1：关卡结构、运行期复验与全局 12 关约束', () => {
  it('非对象输入返回规则 1', () => {
    for (const candidate of [null, undefined, 'level', 42, true, []]) {
      expectOnlyRule(validateLevel(candidate, 0), 1);
    }
  });

  it('levelIndex 必须为 [0, 11] 内的整数', () => {
    for (const badIndex of [-1, 12, 1.5, Number.NaN]) {
      expectOnlyRule(validateLevel(cloneLevel('1-1'), badIndex), 1);
    }
  });

  it('运行期复验 id 必须等于 LEVEL_ORDER[levelIndex]', () => {
    expectOnlyRule(validateLevel(cloneLevel('1-1'), 1), 1);
    expectOnlyRule(validateLevel(cloneLevel('1-2'), 0), 1);
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.id = '1-5';
        }),
        0,
      ),
      1,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.id = 11 as unknown as string;
        }),
        0,
      ),
      1,
    );
  });

  it('schemaVersion 必须严格等于 1', () => {
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.schemaVersion = 2;
        }),
        levelIndex('1-1'),
      ),
      1,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.schemaVersion = '1' as unknown as number;
        }),
        levelIndex('1-1'),
      ),
      1,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          deleteKey(draft, 'schemaVersion');
        }),
        levelIndex('1-1'),
      ),
      1,
    );
  });

  it('chapter 必须与 id 前缀一致且在 1–3', () => {
    for (const badChapter of [2, 0, 4, '1' as unknown as number]) {
      expectOnlyRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            draft.chapter = badChapter;
          }),
          0,
        ),
        1,
      );
    }
    expectOnlyRule(
      validateLevel(
        mutateLevel('2-1', (draft) => {
          draft.chapter = 1;
        }),
        levelIndex('2-1'),
      ),
      1,
    );
  });

  it('name 为 1–10 字符字符串，边界 1 和 10 合法', () => {
    for (const validName of ['a', 'abcdefghij']) {
      expectValid(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            draft.name = validName;
          }),
          0,
        ),
      );
    }

    for (const badName of [
      '',
      'abcdefghijk',
      123 as unknown as string,
      null as unknown as string,
    ]) {
      expectOnlyRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            draft.name = badName;
          }),
          0,
        ),
        1,
      );
    }
  });

  it('world 必须精确为 {width:20, height:12, gravity:9.8}', () => {
    const badWorlds: Array<(world: MutableLevel['world']) => void> = [
      (world) => {
        world.width = 21;
      },
      (world) => {
        world.height = 11;
      },
      (world) => {
        world.gravity = 9.81;
      },
      (world) => {
        deleteKey(world, 'gravity');
      },
      (world) => {
        world.extra = true;
      },
      (world) => {
        world.width = Number.NaN;
      },
    ];

    for (const breakWorld of badWorlds) {
      expectOnlyRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            breakWorld(draft.world);
          }),
          0,
        ),
        1,
      );
    }

    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.world = null as unknown as MutableLevel['world'];
        }),
        0,
      ),
      1,
    );
  });

  it('缺少必需顶层字段或包含多余顶层字段均为规则 1', () => {
    for (const key of ['id', 'chapter', 'name', 'world']) {
      expectOnlyRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            deleteKey(draft, key);
          }),
          0,
        ),
        1,
      );
    }

    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.unexpected = true;
        }),
        0,
      ),
      1,
    );
  });

  it('validateAllLevels：合法 12 关返回 []', () => {
    expectValid(validateAllLevels(cloneAllLevels()));
  });

  it('validateAllLevels：缺关（11 关或中间缺失）报规则 1', () => {
    const eleven = cloneAllLevels().slice(0, 11);
    expectOnlyRule(validateAllLevels(eleven), 1);

    const missingMiddle = cloneAllLevels();
    missingMiddle.splice(1, 1);
    expectHasRule(validateAllLevels(missingMiddle), 1);
  });

  it('validateAllLevels：关卡 ID 重复报规则 1', () => {
    const levels = cloneAllLevels();
    levels[1] = cloneLevel('1-1');
    expectOnlyRule(validateAllLevels(levels), 1);
  });

  it('validateAllLevels：关卡乱序报规则 1', () => {
    const levels = cloneAllLevels();
    const first = levels[0]!;
    const second = levels[1]!;
    levels[0] = second;
    levels[1] = first;
    expectOnlyRule(validateAllLevels(levels), 1);
  });

  it('validateAllLevels：关卡名称重复报规则 1（定位到重复的后一个关卡）', () => {
    const levels = cloneAllLevels();
    levels[1]!.name = levels[0]!.name;
    const issues = validateAllLevels(levels);
    expectOnlyRule(issues, 1);
    expect(issues.some((issue) => issue.rule === 1 && issue.levelId === '1-2')).toBe(true);
  });

  it('validateAllLevels：多于 12 关报规则 1', () => {
    const levels = cloneAllLevels();
    levels.push(cloneLevel('3-4'));
    expectOnlyRule(validateAllLevels(levels), 1);
  });

  it('validateAllLevels：非数组输入报规则 1', () => {
    for (const badInput of [null, undefined, 'levels', 12, {}]) {
      expectOnlyRule(validateAllLevels(badInput as unknown as unknown[]), 1);
    }
  });

  it('validateAllLevels 同时汇总单个关卡规则 2–8 的问题', () => {
    const levels = cloneAllLevels();
    levels[0]!.star3Score = 20000;
    const issues = validateAllLevels(levels);
    expectOnlyRule(issues, 5);
    expect(issues.some((issue) => issue.rule === 5 && issue.levelId === '1-1')).toBe(true);
  });
});

describe('AC-21 规则 2：birdQueue 长度与元素合法性', () => {
  it('长度必须在 [2, 6] 内，1 和 7 不合法', () => {
    const tooShort = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red'];
    });
    expectHasRule(validateLevel(tooShort, 0), 2);

    const tooLong = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 'red', 'red', 'red', 'red', 'red', 'red'];
    });
    expectOnlyRule(validateLevel(tooLong, 0), 2);
  });

  it('长度边界 2 和 6 合法', () => {
    expectValid(validateLevel(cloneLevel('1-1'), 0));

    const six = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 'red', 'red', 'red', 'red', 'red'];
    });
    expectValid(validateLevel(six, 0));
  });

  it('元素必须是已注册鸟类型，未知类型或非字符串不合法', () => {
    const unknownBird = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 'eagle'];
    });
    expectHasRule(validateLevel(unknownBird, 0), 2);

    const nonString = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 42];
    });
    expectHasRule(validateLevel(nonString, 0), 2);
  });

  it('birdQueue 不是数组时为规则 2', () => {
    const notArray = mutateLevel('1-1', (draft) => {
      draft.birdQueue = 'red,red' as unknown as unknown[];
    });
    expectHasRule(validateLevel(notArray, 0), 2);
  });
});

describe('AC-21 规则 3：star2Score / star3Score 正整数且 star2 < star3', () => {
  it('非正数与非整数不合法', () => {
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 0;
        }),
        0,
      ),
      3,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = -1;
        }),
        0,
      ),
      3,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 1.5;
        }),
        0,
      ),
      3,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star3Score = 8000.5;
        }),
        0,
      ),
      3,
    );
    expectHasRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star3Score = -1;
        }),
        0,
      ),
      3,
    );
  });

  it('非数字与非有限数值不合法', () => {
    for (const badScore of [
      '3000' as unknown as number,
      null as unknown as number,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expectHasRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            draft.star2Score = badScore;
          }),
          0,
        ),
        3,
      );
    }

    for (const badScore of ['8000' as unknown as number, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectHasRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            draft.star3Score = badScore;
          }),
          0,
        ),
        3,
      );
    }
  });

  it('star2Score 必须严格小于 star3Score（相等或倒置均不合法）', () => {
    expectHasRule(
      validateLevel(
        mutateLevel('1-2', (draft) => {
          draft.star2Score = 10000;
          draft.star3Score = 10000;
        }),
        1,
      ),
      3,
    );
    expectHasRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 8000;
          draft.star3Score = 7000;
        }),
        0,
      ),
      3,
    );
  });

  it('边界值合法：star2Score=1、star2Score=6000 且 star3Score=6001', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 1;
          draft.star3Score = 6001;
        }),
        0,
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 6000;
          draft.star3Score = 6001;
        }),
        0,
      ),
    );
  });
});

describe('AC-21 规则 4：star2Score ≤ P + B', () => {
  it('1-1 的 P+B=6000：star2Score=6000 合法，6001 触发规则 4', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 6000;
          draft.star3Score = 8000;
        }),
        0,
      ),
    );

    const issues = validateLevel(
      mutateLevel('1-1', (draft) => {
        draft.star2Score = 6001;
        draft.star3Score = 8000;
      }),
      0,
    );
    expectOnlyRule(issues, 4);
  });

  it('P 计入大猪 10000 分：1-3 的 P+B=16500，star2Score=15000 合法、16501 触发规则 4', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-3', (draft) => {
          draft.star2Score = 15000;
          draft.star3Score = 20000;
        }),
        levelIndex('1-3'),
      ),
    );

    expectOnlyRule(
      validateLevel(
        mutateLevel('1-3', (draft) => {
          draft.star2Score = 16501;
          draft.star3Score = 20000;
        }),
        levelIndex('1-3'),
      ),
      4,
    );
  });

  it('B 计入全部方块：1-4 的 P+B=12000，star2Score=12001 触发规则 4', () => {
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-4', (draft) => {
          draft.star2Score = 12001;
          draft.star3Score = 18000;
        }),
        levelIndex('1-4'),
      ),
      4,
    );
  });
});

describe('AC-21 规则 5：P + B < star3Score ≤ P + B + U_cap', () => {
  it('1-1 的 P+B=6000、U_cap=10000：star3Score 上越界 16001 与下越界 6000 均触发规则 5', () => {
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star3Score = 16001;
        }),
        0,
      ),
      5,
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star3Score = 6000;
        }),
        0,
      ),
      5,
    );
  });

  it('star3Score 边界合法：6001（下界）与 16000（上界）', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 3000;
          draft.star3Score = 6001;
        }),
        0,
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.star2Score = 3000;
          draft.star3Score = 16000;
        }),
        0,
      ),
    );
  });

  it('U_cap 随 birdQueue 长度变化：6 只鸟时 U_cap=50000，star3Score=56000 合法、56001 触发规则 5', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.birdQueue = ['red', 'red', 'red', 'red', 'red', 'red'];
          draft.star2Score = 3000;
          draft.star3Score = 56000;
        }),
        0,
      ),
    );

    expectOnlyRule(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          draft.birdQueue = ['red', 'red', 'red', 'red', 'red', 'red'];
          draft.star2Score = 3000;
          draft.star3Score = 56001;
        }),
        0,
      ),
      5,
    );
  });

  it('1-3 的 P+B=16500、U_cap=20000：star3Score=16501 与 36500 合法，36501 触发规则 5', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-3', (draft) => {
          draft.star2Score = 10000;
          draft.star3Score = 16501;
        }),
        levelIndex('1-3'),
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('1-3', (draft) => {
          draft.star2Score = 10000;
          draft.star3Score = 36500;
        }),
        levelIndex('1-3'),
      ),
    );
    expectOnlyRule(
      validateLevel(
        mutateLevel('1-3', (draft) => {
          draft.star2Score = 10000;
          draft.star3Score = 36501;
        }),
        levelIndex('1-3'),
      ),
      5,
    );
  });
});

describe('AC-21 规则 6：实体数量限制', () => {
  it('至少 1 只猪：无猪关卡触发规则 6', () => {
    const noPigs = mutateLevel('1-1', (draft) => {
      draft.entities = draft.entities.filter((entity) => entity.kind === 'block');
      draft.star2Score = 500;
      draft.star3Score = 2000;
    });
    expectOnlyRule(validateLevel(noPigs, 0), 6);
  });

  it('方块最多 30 个：31 个方块触发规则 6', () => {
    const level = mutateLevel('1-1', (draft) => {
      draft.entities = [
        { id: 'p1', kind: 'pig', pigType: 'small', x: 18, y: 10 },
        ...makeBlocks(31),
      ];
      draft.star2Score = 10000;
      draft.star3Score = 25000;
    });
    expectOnlyRule(validateLevel(level, 0), 6);
  });

  it('猪最多 10 只：11 只猪触发规则 6', () => {
    const level = mutateLevel('1-1', (draft) => {
      draft.entities = makePigs(11);
      draft.star2Score = 20000;
      draft.star3Score = 60000;
    });
    expectOnlyRule(validateLevel(level, 0), 6);
  });

  it('实体总数最多 40：10 猪 + 31 方块 = 41 触发规则 6', () => {
    const level = mutateLevel('1-1', (draft) => {
      draft.entities = [...makePigs(10), ...makeBlocks(31)];
      draft.star2Score = 30000;
      draft.star3Score = 70000;
    });
    expectHasRule(validateLevel(level, 0), 6);
  });

  it('空实体列表触发规则 6', () => {
    const level = mutateLevel('1-1', (draft) => {
      draft.entities = [];
    });
    expectHasRule(validateLevel(level, 0), 6);
  });

  it('边界 10 猪 + 30 方块 = 40 合法', () => {
    const level = mutateLevel('1-1', (draft) => {
      draft.entities = [...makePigs(10), ...makeBlocks(30)];
      draft.star2Score = 30000;
      draft.star3Score = 70000;
    });
    expectValid(validateLevel(level, 0));
  });
});

describe('AC-21 规则 7：实体字段、ID 唯一、旋转包围盒与有限数值', () => {
  it('实体 ID 必须匹配 ^[a-z][a-z0-9_]{0,15}$', () => {
    const invalidIds = ['1pig', 'Pig', 'a-b', 'a b', 'a'.repeat(17), `${'a'.repeat(15)}A`, ''];
    for (const invalidId of invalidIds) {
      const level = mutateLevel('1-1', (draft) => {
        pigById(draft, 'p1').id = invalidId;
      });
      expectOnlyRule(validateLevel(level, 0), 7);
    }
  });

  it('实体 ID 长度边界：1 字符与 16 字符合法', () => {
    for (const validId of ['a', `a${'1'.repeat(15)}`]) {
      const level = mutateLevel('1-1', (draft) => {
        pigById(draft, 'p1').id = validId;
      });
      expectValid(validateLevel(level, 0));
    }
  });

  it('关内实体 ID 必须唯一：重复 ID 触发规则 7', () => {
    const duplicateId = mutateLevel('1-1', (draft) => {
      pigById(draft, 'p1').id = 'b1';
    });
    expectOnlyRule(validateLevel(duplicateId, 0), 7);
  });

  it('实体 kind 只能是 block 或 pig', () => {
    for (const badKind of ['bird', 'ground', 'PIG']) {
      const level = mutateLevel('1-1', (draft) => {
        blockById(draft, 'b1').kind = badKind;
      });
      expectHasRule(validateLevel(level, 0), 7);
    }
  });

  it('方块材质与猪类型只能为注册表合法值', () => {
    const badMaterial = mutateLevel('1-1', (draft) => {
      blockById(draft, 'b1').material = 'ice';
    });
    expectHasRule(validateLevel(badMaterial, 0), 7);

    const badPigType = mutateLevel('1-1', (draft) => {
      pigById(draft, 'p1').pigType = 'giant';
    });
    expectHasRule(validateLevel(badPigType, 0), 7);
  });

  it('方块 width/height 必须在 [0.3, 4.0] 内，边界 0.3 与 4.0 合法', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          const target = blockById(draft, 'b1');
          target.width = 0.3;
          target.height = 0.3;
        }),
        0,
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          const target = blockById(draft, 'b1');
          target.x = 10;
          target.y = 2;
          target.width = 4;
          target.height = 4;
        }),
        0,
      ),
    );

    for (const [field, value] of [
      ['width', 0.29],
      ['width', 4.01],
      ['width', 0],
      ['width', -1],
      ['height', 0.29],
      ['height', 4.01],
    ] as const) {
      const level = mutateLevel('1-1', (draft) => {
        const target = blockById(draft, 'b1');
        target[field] = value;
      });
      expectHasRule(validateLevel(level, 0), 7);
    }
  });

  it('方块 rotation 必须在 [-180, 180] 内，边界 -180 与 180 合法', () => {
    for (const rotation of [-180, 180]) {
      expectValid(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            blockById(draft, 'b1').rotation = rotation;
          }),
          0,
        ),
      );
    }

    for (const rotation of [-180.01, 180.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      const level = mutateLevel('1-1', (draft) => {
        blockById(draft, 'b1').rotation = rotation;
      });
      expectHasRule(validateLevel(level, 0), 7);
    }
  });

  it('方块旋转包围盒必须位于 [0,20]×[0,12]，允许 1e-9 容差', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          const target = blockById(draft, 'b1');
          target.x = 0.5;
          target.y = 1;
          target.width = 1;
          target.height = 1;
          target.rotation = 0;
        }),
        0,
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          const target = blockById(draft, 'b1');
          target.x = 19.5;
          target.y = 11.5;
          target.width = 1;
          target.height = 1;
          target.rotation = 0;
        }),
        0,
      ),
    );

    const outsideCases: Array<Partial<MutableBlock>> = [
      { x: 0.49, y: 1, width: 1, height: 1, rotation: 0 },
      { x: 19.51, y: 11.5, width: 1, height: 1, rotation: 0 },
      { x: 10, y: 0.49, width: 1, height: 1, rotation: 0 },
      { x: 10, y: 11.51, width: 1, height: 1, rotation: 0 },
      { x: 2, y: 0.5, width: 4, height: 1, rotation: 90 },
      { x: 19.8, y: 11.8, width: 1, height: 1, rotation: 45 },
    ];
    for (const overrides of outsideCases) {
      const level = mutateLevel('1-1', (draft) => {
        Object.assign(blockById(draft, 'b1'), overrides);
      });
      expectOnlyRule(validateLevel(level, 0), 7);
    }

    // 1e-9 tolerance: 5e-10 outside is accepted, 2e-9 outside is rejected.
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          const target = blockById(draft, 'b1');
          target.x = 0.5 - 5e-10;
          target.y = 1;
          target.width = 1;
          target.height = 1;
          target.rotation = 0;
        }),
        0,
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('1-1', (draft) => {
          const target = blockById(draft, 'b1');
          target.x = 19.5 + 5e-10;
          target.y = 11.5;
          target.width = 1;
          target.height = 1;
          target.rotation = 0;
        }),
        0,
      ),
    );
    for (const x of [0.5 - 2e-9, 19.5 + 2e-9]) {
      const level = mutateLevel('1-1', (draft) => {
        const target = blockById(draft, 'b1');
        target.x = x;
        target.y = 1;
        target.width = 1;
        target.height = 1;
        target.rotation = 0;
      });
      expectOnlyRule(validateLevel(level, 0), 7);
    }
  });

  it('旋转方块包围盒贴边合法（90°/-180° 旋转，含浮点容差）', () => {
    const placedCases: Array<Partial<MutableBlock>> = [
      { x: 0.5, y: 2, width: 4, height: 1, rotation: 90 },
      { x: 19.5, y: 10, width: 4, height: 1, rotation: 90 },
      { x: 0.5, y: 0.5, width: 1, height: 1, rotation: 180 },
      { x: 19.5, y: 11.5, width: 1, height: 1, rotation: -180 },
    ];
    for (const overrides of placedCases) {
      expectValid(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            Object.assign(blockById(draft, 'b1'), overrides);
          }),
          0,
        ),
      );
    }
  });

  it('猪中心 x∈[0.5,19.5]、y∈[0.5,11.5]，边界合法', () => {
    for (const position of [
      { x: 0.5, y: 0.5 },
      { x: 19.5, y: 11.5 },
    ]) {
      expectValid(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            const target = pigById(draft, 'p1');
            target.x = position.x;
            target.y = position.y;
          }),
          0,
        ),
      );
    }

    for (const position of [
      { x: 0.49, y: 1 },
      { x: 19.51, y: 1 },
      { x: 12, y: 0.49 },
      { x: 12, y: 11.51 },
    ]) {
      expectOnlyRule(
        validateLevel(
          mutateLevel('1-1', (draft) => {
            const target = pigById(draft, 'p1');
            target.x = position.x;
            target.y = position.y;
          }),
          0,
        ),
        7,
      );
    }
  });

  it('所有数值必须有限：NaN/Infinity 触发规则 7', () => {
    const mutations: Array<(level: MutableLevel) => void> = [
      (level) => {
        blockById(level, 'b1').x = Number.NaN;
      },
      (level) => {
        blockById(level, 'b1').y = Number.POSITIVE_INFINITY;
      },
      (level) => {
        blockById(level, 'b1').width = Number.POSITIVE_INFINITY;
      },
      (level) => {
        blockById(level, 'b1').height = Number.NaN;
      },
      (level) => {
        pigById(level, 'p1').x = Number.NaN;
      },
      (level) => {
        pigById(level, 'p1').y = Number.NEGATIVE_INFINITY;
      },
    ];

    for (const mutate of mutations) {
      expectOnlyRule(validateLevel(mutateLevel('1-1', mutate), 0), 7);
    }
  });

  it('实体缺少必需字段触发规则 7', () => {
    const missingFields: Array<(level: MutableLevel) => void> = [
      (level) => {
        deleteKey(blockById(level, 'b1'), 'width');
      },
      (level) => {
        deleteKey(blockById(level, 'b1'), 'rotation');
      },
      (level) => {
        deleteKey(pigById(level, 'p1'), 'y');
      },
      (level) => {
        deleteKey(pigById(level, 'p1'), 'id');
      },
    ];

    for (const mutate of missingFields) {
      expectHasRule(validateLevel(mutateLevel('1-1', mutate), 0), 7);
    }
  });
});

describe('AC-21 规则 8：鸟类型首次出现关卡约束', () => {
  it('chuck 首次出现于 1-3：1-1/1-2 使用 chuck 触发规则 8', () => {
    const in11 = mutateLevel('1-1', (draft) => {
      draft.birdQueue = ['red', 'chuck'];
    });
    expectOnlyRule(validateLevel(in11, 0), 8);

    const in12 = mutateLevel('1-2', (draft) => {
      draft.birdQueue = ['red', 'chuck'];
    });
    expectOnlyRule(validateLevel(in12, levelIndex('1-2')), 8);
  });

  it('blues 首次出现于 2-1：1-4 使用 blues 触发规则 8', () => {
    const level = mutateLevel('1-4', (draft) => {
      draft.birdQueue = ['red', 'blues', 'red', 'chuck'];
    });
    expectOnlyRule(validateLevel(level, levelIndex('1-4')), 8);
  });

  it('bomb 首次出现于 3-1：2-4 使用 bomb 触发规则 8', () => {
    const level = mutateLevel('2-4', (draft) => {
      draft.birdQueue = ['red', 'chuck', 'blues', 'bomb', 'red', 'red'];
    });
    expectOnlyRule(validateLevel(level, levelIndex('2-4')), 8);
  });

  it('首次出现关卡本身及之后允许使用对应鸟类型', () => {
    expectValid(
      validateLevel(
        mutateLevel('1-3', (draft) => {
          draft.birdQueue = ['red', 'chuck'];
        }),
        levelIndex('1-3'),
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('2-1', (draft) => {
          draft.birdQueue = ['blues', 'red'];
        }),
        levelIndex('2-1'),
      ),
    );
    expectValid(
      validateLevel(
        mutateLevel('3-1', (draft) => {
          draft.birdQueue = ['bomb', 'red'];
        }),
        levelIndex('3-1'),
      ),
    );
  });
});

describe('AC-21 LevelValidationIssue 结构契约', () => {
  it('问题对象包含 levelId、1–8 的 rule、非空 message 与可选 path', () => {
    const issues = validateLevel(
      mutateLevel('1-1', (draft) => {
        draft.star3Score = 20000;
      }),
      0,
    );
    expect(issues).toHaveLength(1);
    const issue = issues[0]!;
    expect(issue.levelId).toBe('1-1');
    expect(issue.rule).toBe(5);
    expect(typeof issue.message).toBe('string');
    expect(issue.message.length).toBeGreaterThan(0);
    expect(issue.path === undefined || typeof issue.path === 'string').toBe(true);
  });
});
