import { describe, expect, it } from 'vitest';
import {
  applyDamageBatch,
  collectDamageEvents,
  computeContactDamage,
  type ContactStartEvent,
  type DamageContactActor,
  type DamageEntity,
  type DamageEvent,
  type DamageTargetDef,
  type EntityHpView,
} from '../../../src/core/damage';

const WOOD: DamageTargetDef = Object.freeze({ vTh: 3.0, k: 8 });
const GLASS: DamageTargetDef = Object.freeze({ vTh: 1.5, k: 12 });
const STONE: DamageTargetDef = Object.freeze({ vTh: 4.5, k: 6 });
const SMALL_PIG: DamageTargetDef = Object.freeze({ vTh: 1.5, k: 15 });

function makeView(targetDef: DamageTargetDef, overrides: Partial<EntityHpView> = {}): EntityHpView {
  return {
    state: 'intact',
    hp: 100,
    maxHp: 100,
    outOfBounds: false,
    targetDef,
    ...overrides,
  };
}

function makeContact(
  a: DamageContactActor,
  b: DamageContactActor,
  vRel: number,
): ContactStartEvent {
  return {
    stepIndex: 7,
    substepIndex: 1,
    pairKey: `${a.entityId ?? a.category}|${b.entityId ?? b.category}`,
    a,
    b,
    vRel,
    normal: { x: 1, y: 0 },
    point: { x: 10, y: 2 },
  };
}

function sortEvents(events: readonly DamageEvent[]): DamageEvent[] {
  return [...events].sort((left, right) =>
    left.targetId < right.targetId ? -1 : left.targetId > right.targetId ? 1 : 0,
  );
}

type EntityOverrides = Partial<DamageEntity> & Pick<DamageEntity, 'entityId' | 'category'>;

function makeEntity(overrides: EntityOverrides): DamageEntity {
  const isPig = overrides.category === 'pig';
  return {
    state: isPig ? 'alive' : 'intact',
    hp: 100,
    maxHp: 100,
    score: isPig ? 5000 : 500,
    outOfBounds: false,
    ...overrides,
  };
}

function makeEvent(
  targetId: string,
  amount: number,
  sourceCategory: DamageEvent['sourceCategory'] = 'bird',
  vRel = 10,
): DamageEvent {
  return { targetId, sourceCategory, vRel, amount };
}

describe('computeContactDamage 伤害公式', () => {
  it('AC-05：10 m/s 鸟撞 wood 精确等于 floor((10−3.0)×8×1.5)=84', () => {
    expect(computeContactDamage(10, WOOD, 'bird')).toBe(84);
    expect(computeContactDamage(10, Object.freeze({ vTh: 3.0, k: 8 }), 'bird')).toBe(84);
  });

  it('来源系数 m_source：鸟 1.5、方块 1.0、猪 1.0、地面 0.5', () => {
    expect(computeContactDamage(10, WOOD, 'bird')).toBe(84);
    expect(computeContactDamage(10, WOOD, 'block')).toBe(56);
    expect(computeContactDamage(10, WOOD, 'pig')).toBe(56);
    expect(computeContactDamage(10, WOOD, 'ground')).toBe(28);
  });

  it('8 m/s 撞 small 猪：鸟来源 1.5 得 146，方块/猪来源 1.0 得 floor((8−1.5)×15×1.0)=97', () => {
    expect(computeContactDamage(8, SMALL_PIG, 'bird')).toBe(146);
    expect(computeContactDamage(8, SMALL_PIG, 'block')).toBe(97);
    expect(computeContactDamage(8, SMALL_PIG, 'pig')).toBe(97);
    expect(computeContactDamage(8, SMALL_PIG, 'ground')).toBe(48);
  });

  it('结果按 floor 向下取整而非四舍五入', () => {
    expect(computeContactDamage(4.1, WOOD, 'bird')).toBe(13); // 13.2
    expect(computeContactDamage(4.1, GLASS, 'bird')).toBe(46); // 46.8
    expect(computeContactDamage(9.9, STONE, 'block')).toBe(32); // 32.4
  });

  it('低于或等于阈值、零与负相对速度伤害归零', () => {
    for (const vRel of [-10, -0.001, 0, 2, 3]) {
      expect(computeContactDamage(vRel, WOOD, 'bird')).toBe(0);
    }
    expect(computeContactDamage(1.5, GLASS, 'bird')).toBe(0);
    expect(computeContactDamage(4.5, STONE, 'bird')).toBe(0);
    expect(computeContactDamage(1.5, SMALL_PIG, 'bird')).toBe(0);
  });

  it('冻结的 targetDef 入参调用无异常且保持原值', () => {
    const def: DamageTargetDef = Object.freeze({ vTh: 3.0, k: 8 });
    expect(() => computeContactDamage(10, def, 'bird')).not.toThrow();
    expect(computeContactDamage(10, def, 'bird')).toBe(84);
    expect(def).toEqual({ vTh: 3.0, k: 8 });
  });
});

describe('collectDamageEvents 接触矩阵', () => {
  it('鸟-鸟不结算', () => {
    const contact = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'bird_2', category: 'bird' },
      20,
    );
    expect(collectDamageEvents(contact, new Map())).toEqual([]);
  });

  it('鸟-地面不结算（双向顺序一致）', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['ground', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const birdFirst = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { category: 'ground' },
      20,
    );
    const groundFirst = makeContact(
      { category: 'ground' },
      { entityId: 'bird_1', category: 'bird' },
      20,
    );
    expect(collectDamageEvents(birdFirst, snapshot)).toEqual([]);
    expect(collectDamageEvents(groundFirst, snapshot)).toEqual([]);
  });

  it('地面永不受伤：方块-地面仅方块按来源 0.5 受伤，地面自身无事件', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
      ['ground', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const blockFirst = makeContact(
      { entityId: 'block_w', category: 'block' },
      { entityId: 'ground', category: 'ground' },
      10,
    );
    const expected: DamageEvent[] = [
      { targetId: 'block_w', sourceCategory: 'ground', vRel: 10, amount: 28 },
    ];
    expect(collectDamageEvents(blockFirst, snapshot)).toEqual(expected);
    const groundFirst = makeContact(
      { entityId: 'ground', category: 'ground' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    expect(collectDamageEvents(groundFirst, snapshot)).toEqual(expected);
  });

  it('猪-地面仅猪按来源 0.5 受伤，地面自身无事件', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['pig_p', makeView(SMALL_PIG, { state: 'alive', hp: 100, maxHp: 100 })],
    ]);
    const contact = makeContact({ entityId: 'pig_p', category: 'pig' }, { category: 'ground' }, 8);
    expect(collectDamageEvents(contact, snapshot)).toEqual([
      { targetId: 'pig_p', sourceCategory: 'ground', vRel: 8, amount: 48 },
    ]);
  });

  it('鸟-方块仅方块受伤，来源系数 1.5（含克隆鸟弹体），双向顺序一致', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const expected: DamageEvent[] = [
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 },
    ];
    const birdFirst = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    const blockFirst = makeContact(
      { entityId: 'block_w', category: 'block' },
      { entityId: 'bird_clone_1', category: 'bird' },
      10,
    );
    expect(collectDamageEvents(birdFirst, snapshot)).toEqual(expected);
    expect(collectDamageEvents(blockFirst, snapshot)).toEqual(expected);
  });

  it('AC-24：红鸟与黄鸟以相同速度撞击同材质木块伤害一致（相对质量不改变 m_source）', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const redContact = makeContact(
      { entityId: 'bird_red', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    const yellowContact = makeContact(
      { entityId: 'bird_chuck', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    const expected: DamageEvent[] = [
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 },
    ];
    expect(collectDamageEvents(redContact, snapshot)).toEqual(expected);
    expect(collectDamageEvents(yellowContact, snapshot)).toEqual(expected);
  });

  it('鸟-猪仅猪受伤，8 m/s 按来源 1.5 得 146', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['pig_p', makeView(SMALL_PIG, { state: 'alive', hp: 100, maxHp: 100 })],
    ]);
    const contact = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'pig_p', category: 'pig' },
      8,
    );
    expect(collectDamageEvents(contact, snapshot)).toEqual([
      { targetId: 'pig_p', sourceCategory: 'bird', vRel: 8, amount: 146 },
    ]);
  });

  it('方块-方块双向各按来源 1.0 各结算一次（wood 56、stone 33）', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
      ['block_s', makeView(STONE, { state: 'intact', hp: 250, maxHp: 250 })],
    ]);
    const contact = makeContact(
      { entityId: 'block_w', category: 'block' },
      { entityId: 'block_s', category: 'block' },
      10,
    );
    const events = sortEvents(collectDamageEvents(contact, snapshot));
    expect(events).toEqual([
      { targetId: 'block_s', sourceCategory: 'block', vRel: 10, amount: 33 },
      { targetId: 'block_w', sourceCategory: 'block', vRel: 10, amount: 56 },
    ]);
    const reversed = sortEvents(
      collectDamageEvents(
        makeContact(
          { entityId: 'block_s', category: 'block' },
          { entityId: 'block_w', category: 'block' },
          10,
        ),
        snapshot,
      ),
    );
    expect(reversed).toEqual(events);
  });

  it('猪-猪双向各按来源 1.0 各结算一次：8 m/s 两个 small 猪各得 97', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['pig_a', makeView(SMALL_PIG, { state: 'alive', hp: 100, maxHp: 100 })],
      ['pig_b', makeView(SMALL_PIG, { state: 'alive', hp: 100, maxHp: 100 })],
    ]);
    const contact = makeContact(
      { entityId: 'pig_a', category: 'pig' },
      { entityId: 'pig_b', category: 'pig' },
      8,
    );
    const events = sortEvents(collectDamageEvents(contact, snapshot));
    expect(events).toEqual([
      { targetId: 'pig_a', sourceCategory: 'pig', vRel: 8, amount: 97 },
      { targetId: 'pig_b', sourceCategory: 'pig', vRel: 8, amount: 97 },
    ]);
  });

  it('方块-猪双向各按来源 1.0 各结算一次（wood 40、small 猪 97）', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
      ['pig_p', makeView(SMALL_PIG, { state: 'alive', hp: 100, maxHp: 100 })],
    ]);
    const contact = makeContact(
      { entityId: 'block_w', category: 'block' },
      { entityId: 'pig_p', category: 'pig' },
      8,
    );
    const expected: DamageEvent[] = [
      { targetId: 'block_w', sourceCategory: 'pig', vRel: 8, amount: 40 },
      { targetId: 'pig_p', sourceCategory: 'block', vRel: 8, amount: 97 },
    ];
    expect(sortEvents(collectDamageEvents(contact, snapshot))).toEqual(expected);
    const reversed = makeContact(
      { entityId: 'pig_p', category: 'pig' },
      { entityId: 'block_w', category: 'block' },
      8,
    );
    expect(sortEvents(collectDamageEvents(reversed, snapshot))).toEqual(expected);
  });

  it('2 m/s 或 3 m/s 撞木块伤害为 0 且不产生事件', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    for (const vRel of [2, 3, 0, -5]) {
      const contact = makeContact(
        { entityId: 'bird_1', category: 'bird' },
        { entityId: 'block_w', category: 'block' },
        vRel,
      );
      expect(collectDamageEvents(contact, snapshot)).toEqual([]);
    }
    const pair = new Map<string, EntityHpView>([
      ['block_w1', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
      ['block_w2', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const blockPair = makeContact(
      { entityId: 'block_w1', category: 'block' },
      { entityId: 'block_w2', category: 'block' },
      2,
    );
    expect(collectDamageEvents(blockPair, pair)).toEqual([]);
  });

  it('已终态实体（destroyed 方块、defeated 猪）不参与新伤害', () => {
    const destroyed = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'destroyed', hp: 0, maxHp: 100 })],
    ]);
    const deadBlockContact = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    expect(collectDamageEvents(deadBlockContact, destroyed)).toEqual([]);

    const defeated = new Map<string, EntityHpView>([
      ['pig_p', makeView(SMALL_PIG, { state: 'defeated', hp: 0, maxHp: 100 })],
    ]);
    const deadPigContact = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'pig_p', category: 'pig' },
      8,
    );
    expect(collectDamageEvents(deadPigContact, defeated)).toEqual([]);
  });

  it('出界待移除实体不参与新伤害（方块与猪）', () => {
    const outOfBoundsBlock = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 50, maxHp: 100, outOfBounds: true })],
    ]);
    expect(
      collectDamageEvents(
        makeContact(
          { entityId: 'bird_1', category: 'bird' },
          { entityId: 'block_w', category: 'block' },
          10,
        ),
        outOfBoundsBlock,
      ),
    ).toEqual([]);

    const outOfBoundsPig = new Map<string, EntityHpView>([
      ['pig_p', makeView(SMALL_PIG, { state: 'alive', hp: 100, maxHp: 100, outOfBounds: true })],
    ]);
    expect(
      collectDamageEvents(
        makeContact(
          { entityId: 'bird_1', category: 'bird' },
          { entityId: 'pig_p', category: 'pig' },
          8,
        ),
        outOfBoundsPig,
      ),
    ).toEqual([]);
  });

  it('damaged 方块仍参与新伤害', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'damaged', hp: 50, maxHp: 100 })],
    ]);
    expect(
      collectDamageEvents(
        makeContact(
          { entityId: 'bird_1', category: 'bird' },
          { entityId: 'block_w', category: 'block' },
          10,
        ),
        snapshot,
      ),
    ).toEqual([{ targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 }]);
  });

  it('双向接触中仅终态或出界一侧被跳过，另一侧正常结算', () => {
    const snapshot = new Map<string, EntityHpView>([
      ['block_dead', makeView(WOOD, { state: 'destroyed', hp: 0, maxHp: 100 })],
      ['block_live', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const expected: DamageEvent[] = [
      { targetId: 'block_live', sourceCategory: 'block', vRel: 10, amount: 56 },
    ];
    const deadFirst = makeContact(
      { entityId: 'block_dead', category: 'block' },
      { entityId: 'block_live', category: 'block' },
      10,
    );
    const liveFirst = makeContact(
      { entityId: 'block_live', category: 'block' },
      { entityId: 'block_dead', category: 'block' },
      10,
    );
    expect(collectDamageEvents(deadFirst, snapshot)).toEqual(expected);
    expect(collectDamageEvents(liveFirst, snapshot)).toEqual(expected);
  });

  it('冻结的 contact、hpSnapshot 与视图入参无异常且不改动原值', () => {
    const targetDef: DamageTargetDef = Object.freeze({ vTh: 3.0, k: 8 });
    const view: EntityHpView = Object.freeze({
      state: 'intact',
      hp: 100,
      maxHp: 100,
      outOfBounds: false,
      targetDef,
    });
    const snapshot: ReadonlyMap<string, EntityHpView> = new Map([['block_w', view]]);
    const contact: ContactStartEvent = Object.freeze({
      stepIndex: 1,
      substepIndex: 0,
      pairKey: 'bird_1|block_w',
      a: Object.freeze({ entityId: 'bird_1', category: 'bird' as const }),
      b: Object.freeze({ entityId: 'block_w', category: 'block' as const }),
      vRel: 10,
      normal: Object.freeze({ x: 1, y: 0 }),
      point: Object.freeze({ x: 10, y: 2 }),
    });
    expect(() => collectDamageEvents(contact, snapshot)).not.toThrow();
    expect(collectDamageEvents(contact, snapshot)).toEqual([
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 },
    ]);
    expect(view).toEqual({
      state: 'intact',
      hp: 100,
      maxHp: 100,
      outOfBounds: false,
      targetDef: { vTh: 3.0, k: 8 },
    });
  });
});

describe('applyDamageBatch 批量提交', () => {
  it('AC-05 / TC-018 端到端：鸟 10 m/s 接触木块采集并提交后剩 16 HP 且 damaged', () => {
    const wood = makeEntity({ entityId: 'block_w', category: 'block' });
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const contact = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    const events = collectDamageEvents(contact, snapshot);
    expect(events).toEqual([{ targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 }]);
    const result = applyDamageBatch([wood], events);

    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'damaged',
        hp: 16,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'intact',
        to: 'damaged',
        hp: 16,
        maxHp: 100,
        scoreDelta: 0,
      },
    ]);
    expect(result.scoreDelta).toBe(0);
  });

  it('TC-018：分离后重新接触产生的新事件在同一物理步累加，实体仅迁移与计分一次', () => {
    const wood = makeEntity({ entityId: 'block_w', category: 'block' });
    const snapshot = new Map<string, EntityHpView>([
      ['block_w', makeView(WOOD, { state: 'intact', hp: 100, maxHp: 100 })],
    ]);
    const first = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    const second = makeContact(
      { entityId: 'bird_1', category: 'bird' },
      { entityId: 'block_w', category: 'block' },
      10,
    );
    const events = [
      ...collectDamageEvents({ ...first, substepIndex: 0 }, snapshot),
      ...collectDamageEvents({ ...second, substepIndex: 1 }, snapshot),
    ];
    expect(events).toEqual([
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 },
      { targetId: 'block_w', sourceCategory: 'bird', vRel: 10, amount: 84 },
    ]);
    const result = applyDamageBatch([wood], events);

    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'destroyed',
        hp: 0,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'intact',
        to: 'destroyed',
        hp: 0,
        maxHp: 100,
        scoreDelta: 500,
      },
    ]);
    expect(result.scoreDelta).toBe(500);
  });

  it('单次 84 伤害使 wood 100 HP 剩 16 HP 且编号 damaged，不修改原实体', () => {
    const wood = makeEntity({ entityId: 'block_w', category: 'block' });
    const result = applyDamageBatch([wood], [makeEvent('block_w', 84, 'bird', 10)]);

    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'damaged',
        hp: 16,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'intact',
        to: 'damaged',
        hp: 16,
        maxHp: 100,
        scoreDelta: 0,
      },
    ]);
    expect(result.scoreDelta).toBe(0);
    expect(wood).toEqual({
      entityId: 'block_w',
      category: 'block',
      state: 'intact',
      hp: 100,
      maxHp: 100,
      score: 500,
      outOfBounds: false,
    });
  });

  it('8 m/s 下两个 small 猪各受 97 伤害后各剩 3 HP 且仍 alive，无状态迁移与计分', () => {
    const pigA = makeEntity({ entityId: 'pig_a', category: 'pig' });
    const pigB = makeEntity({ entityId: 'pig_b', category: 'pig' });
    const events = [makeEvent('pig_a', 97, 'pig', 8), makeEvent('pig_b', 97, 'pig', 8)];
    const result = applyDamageBatch([pigA, pigB], events);

    expect(result.entities).toEqual([
      {
        entityId: 'pig_a',
        category: 'pig',
        state: 'alive',
        hp: 3,
        maxHp: 100,
        score: 5000,
        outOfBounds: false,
      },
      {
        entityId: 'pig_b',
        category: 'pig',
        state: 'alive',
        hp: 3,
        maxHp: 100,
        score: 5000,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([]);
    expect(result.scoreDelta).toBe(0);
  });

  it('同一步多来源累加（40+60）后仅一次状态迁移与一次计分，与事件顺序无关', () => {
    const wood = makeEntity({ entityId: 'block_w', category: 'block' });
    const events = [makeEvent('block_w', 40, 'pig', 10), makeEvent('block_w', 60, 'block', 10)];
    const expectedEntities = [
      {
        entityId: 'block_w',
        category: 'block',
        state: 'destroyed',
        hp: 0,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ];
    const expectedTransitions = [
      {
        entityId: 'block_w',
        from: 'intact',
        to: 'destroyed',
        hp: 0,
        maxHp: 100,
        scoreDelta: 500,
      },
    ];

    const forward = applyDamageBatch([wood], events);
    expect(forward.entities).toEqual(expectedEntities);
    expect(forward.transitions).toEqual(expectedTransitions);
    expect(forward.scoreDelta).toBe(500);

    const reversed = applyDamageBatch([wood], [...events].reverse());
    expect(reversed.entities).toEqual(expectedEntities);
    expect(reversed.transitions).toEqual(expectedTransitions);
    expect(reversed.scoreDelta).toBe(500);
  });

  it('恰好 HP 边界：damaged wood 剩 16 HP 受 16 伤害转为 destroyed', () => {
    const wood = makeEntity({
      entityId: 'block_w',
      category: 'block',
      state: 'damaged',
      hp: 16,
    });
    const result = applyDamageBatch([wood], [makeEvent('block_w', 16, 'bird', 10)]);

    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'destroyed',
        hp: 0,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'damaged',
        to: 'destroyed',
        hp: 0,
        maxHp: 100,
        scoreDelta: 500,
      },
    ]);
    expect(result.scoreDelta).toBe(500);
  });

  it('恰好 HP 边界：小猪剩 97 HP 受 97 伤害转为 defeated 并计分 5000', () => {
    const pig = makeEntity({ entityId: 'pig_p', category: 'pig', hp: 97 });
    const result = applyDamageBatch([pig], [makeEvent('pig_p', 97, 'block', 8)]);

    expect(result.entities).toEqual([
      {
        entityId: 'pig_p',
        category: 'pig',
        state: 'defeated',
        hp: 0,
        maxHp: 100,
        score: 5000,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'pig_p',
        from: 'alive',
        to: 'defeated',
        hp: 0,
        maxHp: 100,
        scoreDelta: 5000,
      },
    ]);
    expect(result.scoreDelta).toBe(5000);
  });

  it('过量伤害 HP 归零不为负且只计分一次', () => {
    const wood = makeEntity({
      entityId: 'block_w',
      category: 'block',
      state: 'damaged',
      hp: 16,
    });
    const result = applyDamageBatch([wood], [makeEvent('block_w', 84, 'bird', 10)]);

    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'destroyed',
        hp: 0,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'damaged',
        to: 'destroyed',
        hp: 0,
        maxHp: 100,
        scoreDelta: 500,
      },
    ]);
    expect(result.scoreDelta).toBe(500);
  });

  it('同一步多实体各迁移一次并汇总计分（wood 500 + small 猪 5000）', () => {
    const wood = makeEntity({ entityId: 'block_w', category: 'block' });
    const glass = makeEntity({ entityId: 'block_g', category: 'block', maxHp: 30, hp: 30 });
    const pig = makeEntity({ entityId: 'pig_p', category: 'pig' });
    const events = [
      makeEvent('block_w', 40, 'bird', 10),
      makeEvent('block_g', 10, 'block', 10),
      makeEvent('pig_p', 60, 'bird', 8),
      makeEvent('block_w', 60, 'pig', 10),
      makeEvent('pig_p', 40, 'pig', 8),
    ];
    const result = applyDamageBatch([wood, glass, pig], events);

    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'destroyed',
        hp: 0,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
      {
        entityId: 'block_g',
        category: 'block',
        state: 'damaged',
        hp: 20,
        maxHp: 30,
        score: 500,
        outOfBounds: false,
      },
      {
        entityId: 'pig_p',
        category: 'pig',
        state: 'defeated',
        hp: 0,
        maxHp: 100,
        score: 5000,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'intact',
        to: 'destroyed',
        hp: 0,
        maxHp: 100,
        scoreDelta: 500,
      },
      {
        entityId: 'block_g',
        from: 'intact',
        to: 'damaged',
        hp: 20,
        maxHp: 30,
        scoreDelta: 0,
      },
      {
        entityId: 'pig_p',
        from: 'alive',
        to: 'defeated',
        hp: 0,
        maxHp: 100,
        scoreDelta: 5000,
      },
    ]);
    expect(result.scoreDelta).toBe(5500);
  });

  it('已终态或出界实体不参与新伤害，保持原状且不计分，其他实体仍正常结算', () => {
    const destroyed = makeEntity({
      entityId: 'block_dead',
      category: 'block',
      state: 'destroyed',
      hp: 0,
    });
    const defeated = makeEntity({
      entityId: 'pig_dead',
      category: 'pig',
      state: 'defeated',
      hp: 0,
    });
    const outOfBounds = makeEntity({
      entityId: 'block_oob',
      category: 'block',
      state: 'intact',
      hp: 50,
      outOfBounds: true,
    });
    const active = makeEntity({ entityId: 'block_live', category: 'block' });
    const events = [
      makeEvent('block_dead', 100, 'bird', 10),
      makeEvent('pig_dead', 100, 'bird', 8),
      makeEvent('block_oob', 100, 'bird', 10),
      makeEvent('block_live', 84, 'bird', 10),
    ];
    const result = applyDamageBatch([destroyed, defeated, outOfBounds, active], events);

    expect(result.entities).toEqual([
      destroyed,
      defeated,
      outOfBounds,
      {
        entityId: 'block_live',
        category: 'block',
        state: 'damaged',
        hp: 16,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_live',
        from: 'intact',
        to: 'damaged',
        hp: 16,
        maxHp: 100,
        scoreDelta: 0,
      },
    ]);
    expect(result.scoreDelta).toBe(0);
  });

  it('事件仅命中终态或出界实体时无迁移、无计分且实体保持原状', () => {
    const destroyed = makeEntity({
      entityId: 'block_dead',
      category: 'block',
      state: 'destroyed',
      hp: 0,
    });
    const outOfBounds = makeEntity({
      entityId: 'pig_oob',
      category: 'pig',
      state: 'alive',
      hp: 40,
      outOfBounds: true,
    });
    const result = applyDamageBatch(
      [destroyed, outOfBounds],
      [makeEvent('block_dead', 100, 'bird', 10), makeEvent('pig_oob', 100, 'bird', 8)],
    );

    expect(result.entities).toEqual([destroyed, outOfBounds]);
    expect(result.transitions).toEqual([]);
    expect(result.scoreDelta).toBe(0);
  });

  it('空事件列表返回实体副本且无迁移与计分', () => {
    const wood = makeEntity({
      entityId: 'block_w',
      category: 'block',
      state: 'damaged',
      hp: 16,
    });
    const result = applyDamageBatch([wood], []);

    expect(result.entities).toEqual([wood]);
    expect(result.transitions).toEqual([]);
    expect(result.scoreDelta).toBe(0);
  });

  it('冻结的实体与事件入参无异常且不修改原值', () => {
    const entity: DamageEntity = Object.freeze({
      entityId: 'block_w',
      category: 'block' as const,
      state: 'intact' as const,
      hp: 100,
      maxHp: 100,
      score: 500,
      outOfBounds: false,
    });
    const entities: readonly DamageEntity[] = Object.freeze([entity]);
    const event: DamageEvent = Object.freeze({
      targetId: 'block_w',
      sourceCategory: 'bird' as const,
      vRel: 10,
      amount: 84,
    });
    const events: readonly DamageEvent[] = Object.freeze([event]);

    expect(() => applyDamageBatch(entities, events)).not.toThrow();
    const result = applyDamageBatch(entities, events);
    expect(result.entities).toEqual([
      {
        entityId: 'block_w',
        category: 'block',
        state: 'damaged',
        hp: 16,
        maxHp: 100,
        score: 500,
        outOfBounds: false,
      },
    ]);
    expect(result.transitions).toEqual([
      {
        entityId: 'block_w',
        from: 'intact',
        to: 'damaged',
        hp: 16,
        maxHp: 100,
        scoreDelta: 0,
      },
    ]);
    expect(result.scoreDelta).toBe(0);
    expect(entity).toEqual({
      entityId: 'block_w',
      category: 'block',
      state: 'intact',
      hp: 100,
      maxHp: 100,
      score: 500,
      outOfBounds: false,
    });
    expect(event).toEqual({
      targetId: 'block_w',
      sourceCategory: 'bird',
      vRel: 10,
      amount: 84,
    });
  });
});
