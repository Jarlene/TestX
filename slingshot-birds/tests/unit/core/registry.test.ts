import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  EXPLODE_HANDLER,
  NONE_HANDLER,
  SPLIT_HANDLER,
  SPRINT_HANDLER,
} from '../../../src/core/abilities';
import { LEVEL_ORDER, type LevelId } from '../../../src/core/levelOrder';
import {
  ABILITY_HANDLERS,
  BIRD_TYPES,
  BLOCK_MATERIALS,
  getAbilityHandler,
  getAbilityTipBirdTypeIds,
  getAbilityTipKey,
  getBirdType,
  getBlockMaterial,
  getFirstAppearanceLevelId,
  getFirstAppearanceMap,
  getPigType,
  listAbilityTipBirdTypes,
  listBirdTypeIds,
  listBlockMaterialIds,
  listPigTypeIds,
  PIG_TYPES,
  type BirdTypeRegistry,
  type BirdTypeSpec,
  type BlockMaterialRegistry,
  type PigTypeRegistry,
} from '../../../src/core/registry';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const registrySource = readFileSync(resolve(projectRoot, 'src/core/registry.ts'), 'utf8');
const abilitiesSource = readFileSync(resolve(projectRoot, 'src/core/abilities.ts'), 'utf8');

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const EXPECTED_BIRD_TYPES = {
  red: {
    radius: 0.35,
    relativeMass: 1.0,
    ability: 'none',
    firstAppearanceLevelId: '1-1',
  },
  chuck: {
    radius: 0.35,
    relativeMass: 0.8,
    ability: 'sprint',
    firstAppearanceLevelId: '1-3',
  },
  blues: {
    radius: 0.3,
    relativeMass: 0.5,
    ability: 'split',
    firstAppearanceLevelId: '2-1',
  },
  bomb: {
    radius: 0.4,
    relativeMass: 1.5,
    ability: 'explode',
    firstAppearanceLevelId: '3-1',
  },
} as const;

const EXPECTED_PIG_TYPES = {
  small: {
    maxHp: 100,
    radius: 0.35,
    score: 5000,
    vTh: 1.5,
    k: 15,
    explosionFactor: 1.0,
    mass: 1.0,
  },
  big: {
    maxHp: 200,
    radius: 0.5,
    score: 10000,
    vTh: 1.5,
    k: 15,
    explosionFactor: 1.0,
    mass: 1.5,
  },
} as const;

const EXPECTED_BLOCK_MATERIALS = {
  glass: {
    maxHp: 30,
    score: 500,
    vTh: 1.5,
    k: 12,
    explosionFactor: 1.5,
    density: 0.6,
  },
  wood: {
    maxHp: 100,
    score: 500,
    vTh: 3.0,
    k: 8,
    explosionFactor: 1.0,
    density: 1.0,
  },
  stone: {
    maxHp: 250,
    score: 500,
    vTh: 4.5,
    k: 6,
    explosionFactor: 0.6,
    density: 2.0,
  },
} as const;

describe('DR-02 鸟类型注册表 BIRD_TYPES', () => {
  it('逐项精确等于 red/chuck/blues/bomb 的 DR-02 参数', () => {
    expect(BIRD_TYPES).toEqual(EXPECTED_BIRD_TYPES);
  });

  it('键集合与顺序精确为 red、chuck、blues、bomb', () => {
    expect(Object.keys(BIRD_TYPES)).toEqual(['red', 'chuck', 'blues', 'bomb']);
  });

  it('每个鸟类型的 radius、relativeMass、ability、firstAppearanceLevelId 字段逐一正确', () => {
    const ids = ['red', 'chuck', 'blues', 'bomb'] as const;
    for (const id of ids) {
      const actual = getBirdType(id);
      const expected = EXPECTED_BIRD_TYPES[id];
      expect(actual).toBeDefined();
      expect(actual).toEqual(expected);
      expect(actual!.radius).toBe(expected.radius);
      expect(actual!.relativeMass).toBe(expected.relativeMass);
      expect(actual!.ability).toBe(expected.ability);
      expect(actual!.firstAppearanceLevelId).toBe(expected.firstAppearanceLevelId);
    }
  });
});

describe('DR-02 猪类型注册表 PIG_TYPES', () => {
  it('逐项精确等于 small/big 的 DR-02 参数', () => {
    expect(PIG_TYPES).toEqual(EXPECTED_PIG_TYPES);
  });

  it('键集合与顺序精确为 small、big', () => {
    expect(Object.keys(PIG_TYPES)).toEqual(['small', 'big']);
  });

  it('每个猪类型的 maxHp、radius、score、vTh、k、explosionFactor、mass 字段逐一正确', () => {
    const ids = ['small', 'big'] as const;
    for (const id of ids) {
      const actual = getPigType(id);
      const expected = EXPECTED_PIG_TYPES[id];
      expect(actual).toBeDefined();
      expect(actual).toEqual(expected);
      expect(actual!.maxHp).toBe(expected.maxHp);
      expect(actual!.radius).toBe(expected.radius);
      expect(actual!.score).toBe(expected.score);
      expect(actual!.vTh).toBe(expected.vTh);
      expect(actual!.k).toBe(expected.k);
      expect(actual!.explosionFactor).toBe(expected.explosionFactor);
      expect(actual!.mass).toBe(expected.mass);
    }
  });
});

describe('DR-02 方块材质注册表 BLOCK_MATERIALS', () => {
  it('逐项精确等于 glass/wood/stone 的 DR-02 参数', () => {
    expect(BLOCK_MATERIALS).toEqual(EXPECTED_BLOCK_MATERIALS);
  });

  it('键集合与顺序精确为 glass、wood、stone', () => {
    expect(Object.keys(BLOCK_MATERIALS)).toEqual(['glass', 'wood', 'stone']);
  });

  it('每个材质的 maxHp、score、vTh、k、explosionFactor、density 字段逐一正确', () => {
    const ids = ['glass', 'wood', 'stone'] as const;
    for (const id of ids) {
      const actual = getBlockMaterial(id);
      const expected = EXPECTED_BLOCK_MATERIALS[id];
      expect(actual).toBeDefined();
      expect(actual).toEqual(expected);
      expect(actual!.maxHp).toBe(expected.maxHp);
      expect(actual!.score).toBe(expected.score);
      expect(actual!.vTh).toBe(expected.vTh);
      expect(actual!.k).toBe(expected.k);
      expect(actual!.explosionFactor).toBe(expected.explosionFactor);
      expect(actual!.density).toBe(expected.density);
    }
  });
});

describe('ABILITY_HANDLERS 技能处理器映射', () => {
  it('精确映射 none/sprint/split/explode 到四个处理器常量', () => {
    expect(ABILITY_HANDLERS).toEqual({
      none: NONE_HANDLER,
      sprint: SPRINT_HANDLER,
      split: SPLIT_HANDLER,
      explode: EXPLODE_HANDLER,
    });
    expect(ABILITY_HANDLERS.none).toBe(NONE_HANDLER);
    expect(ABILITY_HANDLERS.sprint).toBe(SPRINT_HANDLER);
    expect(ABILITY_HANDLERS.split).toBe(SPLIT_HANDLER);
    expect(ABILITY_HANDLERS.explode).toBe(EXPLODE_HANDLER);
  });

  it('映射键与处理器自身 id 完全一致且顺序固定', () => {
    const keys = Object.keys(ABILITY_HANDLERS);
    expect(keys).toEqual(['none', 'sprint', 'split', 'explode']);
    expect(Object.values(ABILITY_HANDLERS).map((handler) => handler.id)).toEqual(keys);
    for (const [key, handler] of Object.entries(ABILITY_HANDLERS)) {
      expect(handler.id).toBe(key);
    }
  });

  it('按技能 ID 查询返回对应处理器', () => {
    expect(getAbilityHandler('none')).toBe(NONE_HANDLER);
    expect(getAbilityHandler('sprint')).toBe(SPRINT_HANDLER);
    expect(getAbilityHandler('split')).toBe(SPLIT_HANDLER);
    expect(getAbilityHandler('explode')).toBe(EXPLODE_HANDLER);
  });

  it('BIRD_TYPES 中每个 ability 都能解析到同 id 的处理器', () => {
    for (const birdTypeId of listBirdTypeIds()) {
      const spec = getBirdType(birdTypeId);
      expect(spec).toBeDefined();
      const handler = getAbilityHandler(spec!.ability);
      expect(handler).toBeDefined();
      expect(handler!.id).toBe(spec!.ability);
    }
  });

  it('鸟类型 ID 与技能 ID 不同，不能当作技能键查询', () => {
    for (const birdTypeId of listBirdTypeIds()) {
      expect(getAbilityHandler(birdTypeId)).toBeUndefined();
    }
  });
});

describe('正常派生查询', () => {
  it('listBirdTypeIds() 按注册顺序返回 ["red","chuck","blues","bomb"]', () => {
    expect(listBirdTypeIds()).toEqual(['red', 'chuck', 'blues', 'bomb']);
  });

  it('listPigTypeIds() 返回 ["small","big"]', () => {
    expect(listPigTypeIds()).toEqual(['small', 'big']);
  });

  it('listBlockMaterialIds() 返回 ["glass","wood","stone"]', () => {
    expect(listBlockMaterialIds()).toEqual(['glass', 'wood', 'stone']);
  });

  it('getFirstAppearanceMap() 精确返回 {red:"1-1", chuck:"1-3", blues:"2-1", bomb:"3-1"}', () => {
    const map = getFirstAppearanceMap();
    expect(map).toEqual({
      red: '1-1',
      chuck: '1-3',
      blues: '2-1',
      bomb: '3-1',
    });
    expect(Object.keys(map)).toEqual(['red', 'chuck', 'blues', 'bomb']);
  });

  it('getFirstAppearanceLevelId 对每个鸟类型返回其首次出现关卡', () => {
    expect(getFirstAppearanceLevelId('red')).toBe('1-1');
    expect(getFirstAppearanceLevelId('chuck')).toBe('1-3');
    expect(getFirstAppearanceLevelId('blues')).toBe('2-1');
    expect(getFirstAppearanceLevelId('bomb')).toBe('3-1');
  });

  it('listAbilityTipBirdTypes() 为 chuck、blues、bomb 三个带技能提示的鸟类型', () => {
    const tips = listAbilityTipBirdTypes();
    expect(tips).toEqual([BIRD_TYPES.chuck, BIRD_TYPES.blues, BIRD_TYPES.bomb]);
    expect(tips.map((type) => type.ability)).toEqual(['sprint', 'split', 'explode']);
    expect(tips).toHaveLength(3);
  });

  it('getAbilityTipBirdTypeIds() 返回 ["chuck","blues","bomb"]', () => {
    expect(getAbilityTipBirdTypeIds()).toEqual(['chuck', 'blues', 'bomb']);
  });

  it('getAbilityTipKey(birdType) 返回 tutorial.ability.chuck/blues/bomb', () => {
    expect(getAbilityTipKey('chuck')).toBe('tutorial.ability.chuck');
    expect(getAbilityTipKey('blues')).toBe('tutorial.ability.blues');
    expect(getAbilityTipKey('bomb')).toBe('tutorial.ability.bomb');
  });

  it('技能提示的 ID 列表、类型列表与提示键一一对应', () => {
    const tipIds = getAbilityTipBirdTypeIds();
    const tipTypes = listAbilityTipBirdTypes();
    expect(tipTypes).toHaveLength(tipIds.length);
    tipIds.forEach((birdTypeId, index) => {
      expect(tipTypes[index]).toBe(getBirdType(birdTypeId));
      expect(getAbilityTipKey(birdTypeId)).toBe(`tutorial.ability.${birdTypeId}`);
    });
  });

  it('派生列表与映射是独立副本，修改返回值不影响注册表', () => {
    const birdIds = listBirdTypeIds();
    birdIds.push('eagle');
    expect(listBirdTypeIds()).toEqual(['red', 'chuck', 'blues', 'bomb']);

    const firstAppearance = getFirstAppearanceMap();
    firstAppearance.red = '3-4';
    expect(getFirstAppearanceMap()).toEqual({
      red: '1-1',
      chuck: '1-3',
      blues: '2-1',
      bomb: '3-1',
    });
    expect(getFirstAppearanceLevelId('red')).toBe('1-1');
  });
});

describe('firstAppearanceLevelId 与 LEVEL_ORDER 一致性', () => {
  it('所有已注册鸟类型的 firstAppearanceLevelId 均属于 LEVEL_ORDER', () => {
    for (const birdTypeId of listBirdTypeIds()) {
      const spec = getBirdType(birdTypeId);
      expect(spec).toBeDefined();
      expect(LEVEL_ORDER).toContain(spec!.firstAppearanceLevelId);
    }
  });

  it('getFirstAppearanceMap() 的值均属于 LEVEL_ORDER', () => {
    for (const levelId of Object.values(getFirstAppearanceMap())) {
      expect(LEVEL_ORDER).toContain(levelId);
    }
  });
});

describe('边界：未知类型查询', () => {
  it('未知鸟类型、猪类型、材质与技能均返回 undefined 而不抛错', () => {
    expect(getBirdType('unknown')).toBeUndefined();
    expect(getBirdType('RED')).toBeUndefined();
    expect(getBirdType(' red')).toBeUndefined();
    expect(getBirdType('')).toBeUndefined();
    expect(getPigType('unknown')).toBeUndefined();
    expect(getPigType('Big')).toBeUndefined();
    expect(getPigType('')).toBeUndefined();
    expect(getBlockMaterial('unknown')).toBeUndefined();
    expect(getBlockMaterial('GLASS')).toBeUndefined();
    expect(getBlockMaterial('')).toBeUndefined();
    expect(getAbilityHandler('unknown')).toBeUndefined();
    expect(getAbilityHandler('SPRINT')).toBeUndefined();
    expect(getAbilityHandler('')).toBeUndefined();
    expect(getFirstAppearanceLevelId('unknown')).toBeUndefined();
    expect(getFirstAppearanceLevelId('')).toBeUndefined();
  });

  it('原型链属性名不被误识别为已注册类型', () => {
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(getBirdType(key)).toBeUndefined();
      expect(getPigType(key)).toBeUndefined();
      expect(getBlockMaterial(key)).toBeUndefined();
      expect(getAbilityHandler(key)).toBeUndefined();
    }
  });
});

describe('边界：假想新增类型可被查询与派生顺序', () => {
  const EAGLE_SPEC: BirdTypeSpec = {
    radius: 0.5,
    relativeMass: 2.2,
    ability: 'sprint',
    firstAppearanceLevelId: '3-2',
  };
  const DODO_SPEC: BirdTypeSpec = {
    radius: 0.45,
    relativeMass: 1.2,
    ability: 'none',
    firstAppearanceLevelId: '1-2',
  };
  const hypotheticalBirdTypes: BirdTypeRegistry = {
    ...BIRD_TYPES,
    eagle: EAGLE_SPEC,
    dodo: DODO_SPEC,
  };

  it('新增鸟类型可被 getBirdType 与 getFirstAppearanceLevelId 查询', () => {
    expect(getBirdType('eagle', hypotheticalBirdTypes)).toEqual(EAGLE_SPEC);
    expect(getBirdType('dodo', hypotheticalBirdTypes)).toEqual(DODO_SPEC);
    expect(getFirstAppearanceLevelId('eagle', hypotheticalBirdTypes)).toBe('3-2');
  });

  it('新增鸟类型按插入顺序出现在派生列表中', () => {
    expect(listBirdTypeIds(hypotheticalBirdTypes)).toEqual([
      'red',
      'chuck',
      'blues',
      'bomb',
      'eagle',
      'dodo',
    ]);
    const map = getFirstAppearanceMap(hypotheticalBirdTypes);
    expect(map).toEqual({
      red: '1-1',
      chuck: '1-3',
      blues: '2-1',
      bomb: '3-1',
      eagle: '3-2',
      dodo: '1-2',
    });
    expect(Object.keys(map)).toEqual(['red', 'chuck', 'blues', 'bomb', 'eagle', 'dodo']);
  });

  it('新增带技能类型进入技能提示派生，ability 为 none 的类型不进入', () => {
    expect(listAbilityTipBirdTypes(hypotheticalBirdTypes)).toEqual([
      BIRD_TYPES.chuck,
      BIRD_TYPES.blues,
      BIRD_TYPES.bomb,
      EAGLE_SPEC,
    ]);
    expect(getAbilityTipBirdTypeIds(hypotheticalBirdTypes)).toEqual([
      'chuck',
      'blues',
      'bomb',
      'eagle',
    ]);
    expect(getAbilityTipKey('eagle')).toBe('tutorial.ability.eagle');
  });

  it('派生顺序遵循注册表插入顺序而非字母序', () => {
    const orderedTypes: BirdTypeRegistry = {
      zeta: { ...EAGLE_SPEC, firstAppearanceLevelId: '3-3' },
      alpha: { ...DODO_SPEC, firstAppearanceLevelId: '1-4' },
    };
    expect(listBirdTypeIds(orderedTypes)).toEqual(['zeta', 'alpha']);
    expect(Object.keys(getFirstAppearanceMap(orderedTypes))).toEqual(['zeta', 'alpha']);
    expect(getAbilityTipBirdTypeIds(orderedTypes)).toEqual(['zeta']);
  });

  it('新增猪类型与方块材质同样可被查询并按插入顺序派生', () => {
    const giantPig = {
      maxHp: 400,
      radius: 0.75,
      score: 20000,
      vTh: 1.5,
      k: 15,
      explosionFactor: 1.0,
      mass: 2.5,
    } as const;
    const hypotheticalPigs: PigTypeRegistry = { ...PIG_TYPES, giant: giantPig };
    expect(getPigType('giant', hypotheticalPigs)).toEqual(giantPig);
    expect(listPigTypeIds(hypotheticalPigs)).toEqual(['small', 'big', 'giant']);

    const iceSpec = {
      maxHp: 15,
      score: 500,
      vTh: 1.2,
      k: 16,
      explosionFactor: 2.0,
      density: 0.4,
    } as const;
    const hypotheticalMaterials: BlockMaterialRegistry = { ...BLOCK_MATERIALS, ice: iceSpec };
    expect(getBlockMaterial('ice', hypotheticalMaterials)).toEqual(iceSpec);
    expect(listBlockMaterialIds(hypotheticalMaterials)).toEqual(['glass', 'wood', 'stone', 'ice']);
  });
});

describe('导入方向约束（registry → abilities）', () => {
  it('registry.ts 以运行时导入方式引用 abilities 模块的处理器', () => {
    const code = stripComments(registrySource);
    expect(code).toMatch(
      /(?:^|\n)\s*import\s+(?!type\s)[\s\S]*?from\s+['"]\.\/abilities(?:\.ts)?['"]/,
    );
  });

  it('abilities.ts 不得导入 registry（含静态导入与动态 import）', () => {
    const code = stripComments(abilitiesSource);
    expect(code).not.toMatch(/from\s+['"][^'"]*registry[^'"]*['"]/i);
    expect(code).not.toMatch(/import\s*\(\s*['"][^'"]*registry[^'"]*['"]/i);
    expect(code).not.toMatch(/require\s*\(\s*['"][^'"]*registry[^'"]*['"]/i);
  });
});

describe('类型契约', () => {
  it('派生查询的关卡 ID 均为 LevelId 类型', () => {
    const firstAppearance: Record<string, LevelId> = getFirstAppearanceMap();
    for (const levelId of Object.values(firstAppearance)) {
      expect(LEVEL_ORDER).toContain(levelId);
    }
  });
});
