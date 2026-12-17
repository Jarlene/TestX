import { describe, expect, it } from 'vitest';
import { applyDamageBatch, type DamageEvent } from '../../../src/core/damage';
import {
  computeExplosion,
  explosionDirection,
  type ExplosionBreakdownEntry,
  type ExplosionEntity,
  type ExplosionInput,
  type ExplosionResult,
} from '../../../src/core/explosion';
import type { EntityId, Vec2 } from '../../../src/core/types';

const HIGH_HP = 1000;
const CENTER: Vec2 = Object.freeze({ x: 0, y: 0 });

type EntitySeed = Pick<ExplosionEntity, 'entityId' | 'category' | 'type' | 'position'> &
  Partial<Omit<ExplosionEntity, 'entityId' | 'category' | 'type' | 'position'>>;

function makeEntity(overrides: EntitySeed): ExplosionEntity {
  const isPig = overrides.category === 'pig';
  const defaultHp = isPig
    ? overrides.type === 'big'
      ? 200
      : 100
    : overrides.type === 'glass'
      ? 30
      : overrides.type === 'stone'
        ? 250
        : 100;
  const defaultScore = isPig ? (overrides.type === 'big' ? 10000 : 5000) : 500;
  return {
    state: isPig ? 'alive' : 'intact',
    hp: defaultHp,
    maxHp: defaultHp,
    score: defaultScore,
    outOfBounds: false,
    ...overrides,
  };
}

function highHpEntity(
  entityId: EntityId,
  category: 'block' | 'pig',
  type: ExplosionEntity['type'],
  position: Vec2,
): ExplosionEntity {
  return makeEntity({
    entityId,
    category,
    type,
    position,
    hp: HIGH_HP,
    maxHp: HIGH_HP,
  });
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function expectVecClose(actual: Vec2 | undefined, expected: Vec2): void {
  expect(actual).toBeDefined();
  expect(actual?.x).toBeCloseTo(expected.x, 9);
  expect(actual?.y).toBeCloseTo(expected.y, 9);
}

function breakdownFor(result: ExplosionResult, targetId: EntityId): ExplosionBreakdownEntry {
  const entry = result.breakdown.find((candidate) => candidate.targetId === targetId);
  expect(entry).toBeDefined();
  return entry as ExplosionBreakdownEntry;
}

function impulseFor(result: ExplosionResult, targetId: EntityId) {
  return result.impulses.find((impulse) => impulse.targetId === targetId);
}

describe('explosionDirection 方向向量', () => {
  it('按 (p−c)/d 返回单位方向向量', () => {
    expectVecClose(explosionDirection({ x: 1, y: 2 }, { x: 4, y: 6 }), { x: 0.6, y: 0.8 });
    expectVecClose(explosionDirection({ x: 0, y: 0 }, { x: 3, y: 0 }), { x: 1, y: 0 });
    expectVecClose(explosionDirection({ x: 0, y: 0 }, { x: 0, y: 2 }), { x: 0, y: 1 });
  });

  it('d<0.05 时方向固定为 (0,1)，不产生 NaN', () => {
    expectVecClose(explosionDirection({ x: 2, y: 2 }, { x: 2, y: 2 }), { x: 0, y: 1 });
    expectVecClose(explosionDirection({ x: 2, y: 2 }, { x: 2.04, y: 2 }), { x: 0, y: 1 });
    expectVecClose(explosionDirection({ x: 2, y: 2 }, { x: 2.03, y: 2.02 }), { x: 0, y: 1 });
  });

  it('d=0.05 时按正常方向归一化而非取 (0,1)', () => {
    expectVecClose(explosionDirection({ x: 0, y: 0 }, { x: 0.03, y: 0.04 }), { x: 0.6, y: 0.8 });
  });
});

describe('computeExplosion 伤害公式与冲量', () => {
  it('d=1.1 时各类型伤害按 floor(baseDamage×explosionFactor)，Δv=4 且 breakdown 记录公式明细', () => {
    const entities = [
      highHpEntity('block_g', 'block', 'glass', { x: 1.1, y: 0 }),
      highHpEntity('block_w', 'block', 'wood', { x: 1.1, y: 0 }),
      highHpEntity('block_s', 'block', 'stone', { x: 1.1, y: 0 }),
      highHpEntity('pig_s', 'pig', 'small', { x: 1.1, y: 0 }),
      highHpEntity('pig_b', 'pig', 'big', { x: 1.1, y: 0 }),
    ];
    const result = computeExplosion({ center: CENTER, entities });

    expect(result.damages).toEqual([
      { targetId: 'block_g', sourceCategory: 'bird', vRel: 0, amount: 112 },
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 0, amount: 75 },
      { targetId: 'block_s', sourceCategory: 'bird', vRel: 0, amount: 45 },
      { targetId: 'pig_s', sourceCategory: 'bird', vRel: 0, amount: 75 },
      { targetId: 'pig_b', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual([
      'block_g',
      'block_w',
      'block_s',
      'pig_s',
      'pig_b',
    ]);
    for (const targetId of ['block_g', 'block_w', 'block_s', 'pig_s', 'pig_b']) {
      expectVecClose(impulseFor(result, targetId)?.deltaV, { x: 4, y: 0 });
    }
    expect(result.removedIds).toEqual([]);
    expect(result.scoreDelta).toBe(0);

    expect(
      result.breakdown.map((entry) => [
        entry.targetId,
        entry.type,
        entry.explosionFactor,
        entry.damage,
      ]),
    ).toEqual([
      ['block_g', 'glass', 1.5, 112],
      ['block_w', 'wood', 1.0, 75],
      ['block_s', 'stone', 0.6, 45],
      ['pig_s', 'small', 1.0, 75],
      ['pig_b', 'big', 1.0, 75],
    ]);
    for (const entry of result.breakdown) {
      expect(entry.distance).toBeCloseTo(1.1, 9);
      expect(entry.baseDamage).toBeCloseTo(75, 9);
      expect(entry.deltaVMagnitude).toBeCloseTo(4, 9);
    }
  });

  it('d=0 时伤害为 glass 225、wood 150、stone 90、small 150、big 150，冲量方向 (0,1) 且 Δv=8', () => {
    const entities = [
      highHpEntity('block_g', 'block', 'glass', { x: 0, y: 0 }),
      highHpEntity('block_w', 'block', 'wood', { x: 0, y: 0 }),
      highHpEntity('block_s', 'block', 'stone', { x: 0, y: 0 }),
      highHpEntity('pig_s', 'pig', 'small', { x: 0, y: 0 }),
      highHpEntity('pig_b', 'pig', 'big', { x: 0, y: 0 }),
    ];
    const result = computeExplosion({ center: CENTER, entities });

    expect(result.damages).toEqual([
      { targetId: 'block_g', sourceCategory: 'bird', vRel: 0, amount: 225 },
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 0, amount: 150 },
      { targetId: 'block_s', sourceCategory: 'bird', vRel: 0, amount: 90 },
      { targetId: 'pig_s', sourceCategory: 'bird', vRel: 0, amount: 150 },
      { targetId: 'pig_b', sourceCategory: 'bird', vRel: 0, amount: 150 },
    ]);
    for (const targetId of ['block_g', 'block_w', 'block_s', 'pig_s', 'pig_b']) {
      expectVecClose(impulseFor(result, targetId)?.deltaV, { x: 0, y: 8 });
      const entry = breakdownFor(result, targetId);
      expect(entry.distance).toBe(0);
      expect(entry.baseDamage).toBeCloseTo(150, 9);
      expect(entry.deltaVMagnitude).toBeCloseTo(8, 9);
    }
    expect(result.removedIds).toEqual([]);
    expect(result.scoreDelta).toBe(0);
  });

  it('d=0.5 时按 floor 向下取整而非四舍五入', () => {
    const entities = [
      highHpEntity('block_g', 'block', 'glass', { x: 0.5, y: 0 }),
      highHpEntity('block_w', 'block', 'wood', { x: 0.5, y: 0 }),
      highHpEntity('block_s', 'block', 'stone', { x: 0.5, y: 0 }),
      highHpEntity('pig_s', 'pig', 'small', { x: 0.5, y: 0 }),
      highHpEntity('pig_b', 'pig', 'big', { x: 0.5, y: 0 }),
    ];
    const result = computeExplosion({ center: CENTER, entities });
    const baseDamage = 150 * (1 - 0.5 / 2.2);

    expect(result.damages.map((event) => [event.targetId, event.amount])).toEqual([
      ['block_g', 173],
      ['block_w', 115],
      ['block_s', 69],
      ['pig_s', 115],
      ['pig_b', 115],
    ]);
    for (const entry of result.breakdown) {
      expect(entry.distance).toBeCloseTo(0.5, 9);
      expect(entry.baseDamage).toBeCloseTo(baseDamage, 9);
      expect(entry.deltaVMagnitude).toBeCloseTo(8 * (1 - 0.5 / 2.2), 9);
    }
  });

  it('斜向目标按单位方向施加冲量：d=1.1 时 Δv=(2.4,3.2)', () => {
    const entities = [highHpEntity('block_w', 'block', 'wood', { x: 0.66, y: 0.88 })];
    const result = computeExplosion({ center: CENTER, entities });

    expect(result.damages).toEqual([
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['block_w']);
    expectVecClose(result.impulses[0]?.deltaV, { x: 2.4, y: 3.2 });
    expect(breakdownFor(result, 'block_w').deltaVMagnitude).toBeCloseTo(4, 9);
  });

  it('d<0.05 时冲量方向为 (0,1)：右侧 0.04 处目标仍获得竖直冲量', () => {
    const entities = [highHpEntity('block_w', 'block', 'wood', { x: 0.04, y: 0 })];
    const result = computeExplosion({ center: CENTER, entities });
    const deltaV = 8 * (1 - 0.04 / 2.2);

    expect(result.damages.map((event) => [event.targetId, event.amount])).toEqual([
      ['block_w', 147],
    ]);
    expectVecClose(result.impulses[0]?.deltaV, { x: 0, y: deltaV });
    const entry = breakdownFor(result, 'block_w');
    expect(entry.distance).toBeCloseTo(0.04, 9);
    expect(entry.deltaVMagnitude).toBeCloseTo(deltaV, 9);
  });

  it('d=0.05 时按 (p−c)/d 归一化方向并施加冲量', () => {
    const entities = [highHpEntity('block_w', 'block', 'wood', { x: 0.03, y: 0.04 })];
    const result = computeExplosion({ center: CENTER, entities });
    const deltaV = 8 * (1 - 0.05 / 2.2);

    expect(result.damages.map((event) => [event.targetId, event.amount])).toEqual([
      ['block_w', 146],
    ]);
    expectVecClose(result.impulses[0]?.deltaV, { x: 0.6 * deltaV, y: 0.8 * deltaV });
    expect(breakdownFor(result, 'block_w').deltaVMagnitude).toBeCloseTo(deltaV, 9);
  });

  it('d=2.2 边界伤害与冲量为 0，d>2.2 不结算，d=2.1 仍正常结算', () => {
    const atBoundary = computeExplosion({
      center: CENTER,
      entities: [highHpEntity('block_w', 'block', 'wood', { x: 2.2, y: 0 })],
    });
    expect(atBoundary.damages).toEqual([]);
    expect(atBoundary.impulses).toEqual([]);
    expect(atBoundary.removedIds).toEqual([]);
    expect(atBoundary.scoreDelta).toBe(0);
    const boundaryEntry = breakdownFor(atBoundary, 'block_w');
    expect(boundaryEntry.distance).toBeCloseTo(2.2, 9);
    expect(boundaryEntry.baseDamage).toBeCloseTo(0, 9);
    expect(boundaryEntry.damage).toBe(0);
    expect(boundaryEntry.deltaVMagnitude).toBeCloseTo(0, 9);

    const outside = computeExplosion({
      center: CENTER,
      entities: [highHpEntity('block_w', 'block', 'wood', { x: 2.2001, y: 0 })],
    });
    expect(outside.damages).toEqual([]);
    expect(outside.impulses).toEqual([]);
    expect(outside.breakdown).toEqual([]);
    expect(outside.removedIds).toEqual([]);
    expect(outside.scoreDelta).toBe(0);

    const nearBoundary = computeExplosion({
      center: CENTER,
      entities: [highHpEntity('block_g', 'block', 'glass', { x: 2.1, y: 0 })],
    });
    expect(nearBoundary.damages.map((event) => [event.targetId, event.amount])).toEqual([
      ['block_g', 10],
    ]);
    expectVecClose(nearBoundary.impulses[0]?.deltaV, { x: 8 * (1 - 2.1 / 2.2), y: 0 });
  });
});

describe('computeExplosion 终态、计分、移除与冲量过滤', () => {
  it('已毁方块与已败猪不参与伤害、计分与冲量结算，其他实体正常结算', () => {
    const entities = [
      makeEntity({
        entityId: 'block_dead',
        category: 'block',
        type: 'wood',
        position: { x: 1.1, y: 0 },
        state: 'destroyed',
        hp: 0,
        maxHp: 100,
      }),
      makeEntity({
        entityId: 'pig_dead',
        category: 'pig',
        type: 'small',
        position: { x: 1.1, y: 0 },
        state: 'defeated',
        hp: 0,
        maxHp: 100,
      }),
      highHpEntity('block_live', 'block', 'wood', { x: 1.1, y: 0 }),
    ];
    const result = computeExplosion({ center: CENTER, entities });

    expect(result.damages).toEqual([
      { targetId: 'block_live', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['block_live']);
    expectVecClose(result.impulses[0]?.deltaV, { x: 4, y: 0 });
    expect(result.breakdown.map((entry) => entry.targetId)).toEqual(['block_live']);
    expect(result.removedIds).toEqual([]);
    expect(result.scoreDelta).toBe(0);
  });

  it('先结算伤害再判定终态/计分/移除，仅对存活方块与猪施加冲量', () => {
    const entities = [
      makeEntity({
        entityId: 'block_fragile',
        category: 'block',
        type: 'glass',
        position: { x: 1.1, y: 0 },
        hp: 30,
        maxHp: 30,
      }),
      makeEntity({
        entityId: 'pig_fragile',
        category: 'pig',
        type: 'small',
        position: { x: 1.1, y: 0 },
        hp: 75,
        maxHp: 100,
      }),
      makeEntity({
        entityId: 'block_sturdy',
        category: 'block',
        type: 'wood',
        position: { x: 1.1, y: 0 },
        hp: 100,
        maxHp: 100,
      }),
      makeEntity({
        entityId: 'pig_sturdy',
        category: 'pig',
        type: 'big',
        position: { x: 1.1, y: 0 },
        hp: 200,
        maxHp: 200,
      }),
    ];
    const result = computeExplosion({ center: CENTER, entities });

    expect(result.damages).toEqual([
      { targetId: 'block_fragile', sourceCategory: 'bird', vRel: 0, amount: 112 },
      { targetId: 'pig_fragile', sourceCategory: 'bird', vRel: 0, amount: 75 },
      { targetId: 'block_sturdy', sourceCategory: 'bird', vRel: 0, amount: 75 },
      { targetId: 'pig_sturdy', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.removedIds).toEqual(['block_fragile', 'pig_fragile']);
    expect(result.scoreDelta).toBe(5500);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual([
      'block_sturdy',
      'pig_sturdy',
    ]);
    expectVecClose(impulseFor(result, 'block_sturdy')?.deltaV, { x: 4, y: 0 });
    expectVecClose(impulseFor(result, 'pig_sturdy')?.deltaV, { x: 4, y: 0 });
    expect(result.breakdown.map((entry) => entry.targetId)).toEqual([
      'block_fragile',
      'pig_fragile',
      'block_sturdy',
      'pig_sturdy',
    ]);
  });

  it('同一步碰撞伤害一并进入 pendingDamage，与爆炸伤害合并后经 applyDamageBatch 步末提交', () => {
    const entities = [
      makeEntity({
        entityId: 'block_w1',
        category: 'block',
        type: 'wood',
        position: { x: 1.1, y: 0 },
        hp: 80,
        maxHp: 100,
      }),
      makeEntity({
        entityId: 'block_w2',
        category: 'block',
        type: 'wood',
        position: { x: 1.1, y: 0 },
        hp: 200,
        maxHp: 200,
      }),
    ];
    const pendingDamage: readonly DamageEvent[] = [
      { targetId: 'block_w1', sourceCategory: 'block', vRel: 10, amount: 30 },
      { targetId: 'block_w2', sourceCategory: 'block', vRel: 10, amount: 30 },
    ];

    const result = computeExplosion({ center: CENTER, entities, pendingDamage });

    expect(result.damages).toEqual([
      { targetId: 'block_w1', sourceCategory: 'bird', vRel: 0, amount: 75 },
      { targetId: 'block_w2', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.removedIds).toEqual(['block_w1']);
    expect(result.scoreDelta).toBe(500);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['block_w2']);
    expectVecClose(impulseFor(result, 'block_w2')?.deltaV, { x: 4, y: 0 });

    const commit = applyDamageBatch(entities, [...pendingDamage, ...result.damages]);
    expect(commit.scoreDelta).toBe(result.scoreDelta);
    expect(commit.transitions).toEqual([
      {
        entityId: 'block_w1',
        from: 'intact',
        to: 'destroyed',
        hp: 0,
        maxHp: 100,
        scoreDelta: 500,
      },
      {
        entityId: 'block_w2',
        from: 'intact',
        to: 'damaged',
        hp: 95,
        maxHp: 200,
        scoreDelta: 0,
      },
    ]);
    expect(pendingDamage).toEqual([
      { targetId: 'block_w1', sourceCategory: 'block', vRel: 10, amount: 30 },
      { targetId: 'block_w2', sourceCategory: 'block', vRel: 10, amount: 30 },
    ]);
  });
});

describe('computeExplosion 去重与冻结入参', () => {
  it('同一实体在 entities 中重复出现时只结算一次伤害、冲量、移除与计分', () => {
    const fragileWood = makeEntity({
      entityId: 'block_w',
      category: 'block',
      type: 'wood',
      position: { x: 1.1, y: 0 },
      hp: 75,
      maxHp: 100,
    });
    const sturdyPig = makeEntity({
      entityId: 'pig_s',
      category: 'pig',
      type: 'small',
      position: { x: 1.1, y: 0 },
      hp: HIGH_HP,
      maxHp: HIGH_HP,
    });
    const result = computeExplosion({
      center: CENTER,
      entities: [fragileWood, { ...fragileWood }, sturdyPig, { ...sturdyPig }],
    });

    expect(result.damages).toEqual([
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 0, amount: 75 },
      { targetId: 'pig_s', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['pig_s']);
    expectVecClose(result.impulses[0]?.deltaV, { x: 4, y: 0 });
    expect(result.removedIds).toEqual(['block_w']);
    expect(result.scoreDelta).toBe(500);
    expect(result.breakdown.map((entry) => entry.targetId)).toEqual(['block_w', 'pig_s']);
  });

  it('settledEntityIds 中的实体不再被本次爆炸结算', () => {
    const settled = highHpEntity('block_settled', 'block', 'wood', { x: 1.1, y: 0 });
    const fresh = highHpEntity('block_fresh', 'block', 'wood', { x: 1.1, y: 0 });
    const result = computeExplosion({
      center: CENTER,
      entities: [settled, fresh],
      settledEntityIds: ['block_settled'],
    });

    expect(result.damages).toEqual([
      { targetId: 'block_fresh', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['block_fresh']);
    expectVecClose(result.impulses[0]?.deltaV, { x: 4, y: 0 });
    expect(result.breakdown.map((entry) => entry.targetId)).toEqual(['block_fresh']);
  });

  it('深冻结的入参调用无异常且不改动原值', () => {
    const input: ExplosionInput = deepFreeze({
      center: { x: 0, y: 0 },
      entities: [
        makeEntity({
          entityId: 'block_g',
          category: 'block',
          type: 'glass',
          position: { x: 1.1, y: 0 },
          hp: 30,
          maxHp: 30,
        }),
        highHpEntity('block_w', 'block', 'wood', { x: 1.1, y: 0 }),
      ],
      settledEntityIds: ['block_already'],
      pendingDamage: [{ targetId: 'block_w', sourceCategory: 'block', vRel: 10, amount: 20 }],
    });
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown;

    expect(() => computeExplosion(input)).not.toThrow();
    const result = computeExplosion(input);
    expect(result.damages).toEqual([
      { targetId: 'block_g', sourceCategory: 'bird', vRel: 0, amount: 112 },
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 0, amount: 75 },
    ]);
    expect(result.removedIds).toEqual(['block_g']);
    expect(result.scoreDelta).toBe(500);
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['block_w']);
    expectVecClose(result.impulses[0]?.deltaV, { x: 4, y: 0 });

    const frozenCenter: Vec2 = Object.freeze({ x: 0, y: 0 });
    const frozenTarget: Vec2 = Object.freeze({ x: 0.03, y: 0.04 });
    expect(() => explosionDirection(frozenCenter, frozenTarget)).not.toThrow();
    expectVecClose(explosionDirection(frozenCenter, frozenTarget), { x: 0.6, y: 0.8 });
    expect(input).toEqual(snapshot);
  });
});
