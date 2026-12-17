import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, expectTypeOf, it } from 'vitest';
import * as abilitiesModule from '../../../src/core/abilities';
import {
  canTriggerAbility,
  EXPLODE_HANDLER,
  NONE_HANDLER,
  resolveAbilityEffect,
  SPLIT_HANDLER,
  SPRINT_HANDLER,
} from '../../../src/core/abilities';
import type {
  AbilityContactStartContext,
  AbilityFixedStepContext,
  AbilityHandler,
  AbilityTriggerContext,
  BirdSpawnSpec,
  BirdView,
  ContactEntityView,
  ResolveAbilityInput,
  SessionGate,
} from '../../../src/core/abilities';
import type { BirdTypeId, EntityId, Phase, TopState, Vec2 } from '../../../src/core/types';

function makeBird(overrides: Partial<BirdView> = {}): BirdView {
  return {
    id: 'bird-1',
    birdType: 'chuck',
    position: { x: 2, y: 3 },
    velocity: { x: 10, y: 0 },
    state: 'flying',
    abilityUsed: false,
    isClone: false,
    ...overrides,
  };
}

function makeSession(overrides: Partial<SessionGate> = {}): SessionGate {
  return {
    topState: 'playing',
    phase: 'flying',
    overlayCount: 0,
    ...overrides,
  };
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

function expectVecClose(actual: Vec2, expected: Vec2, digits = 9): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

function expectedExplodeEffect(position: Vec2, tick: number) {
  return {
    abilityUsed: true,
    removeBody: true,
    radialBlast: {
      center: position,
      radius: 2.2,
      baseDamage: 150,
      impulseBase: 8,
    },
    scheduleSpentAfterTicks: 12,
    statePatch: { detonatedAtTick: tick },
    events: [{ kind: 'triggerVfx' }, { kind: 'blastVfx' }],
  };
}

const EMPTY_RESULT = {
  nextBirdPatch: { abilityUsed: false },
  spawns: [],
  radialBlasts: [],
  events: [],
};

const ALLOWED_HANDLER_KEYS = ['id', 'canTrigger', 'onTrigger', 'onContactStart', 'onFixedStep'];
const ALLOWED_SPAWN_KEYS = [
  'id',
  'birdType',
  'position',
  'velocity',
  'abilityUsed',
  'isClone',
  'state',
];
const REQUIRED_SPAWN_KEYS = ['birdType', 'position', 'velocity', 'abilityUsed', 'isClone', 'state'];

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const abilitiesSource = readFileSync(resolve(projectRoot, 'src/core/abilities.ts'), 'utf8');

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('通用技能触发门禁 canTriggerAbility', () => {
  it('满足 playing / flying / 未使用 / 非克隆 / 无覆盖层时，红鸟返回 red_noop，其余技能鸟返回 trigger', () => {
    const session = makeSession();
    expect(canTriggerAbility(makeBird({ birdType: 'red' }), session)).toBe('red_noop');
    expect(canTriggerAbility(makeBird({ birdType: 'chuck' }), session)).toBe('trigger');
    expect(canTriggerAbility(makeBird({ birdType: 'blues' }), session)).toBe('trigger');
    expect(canTriggerAbility(makeBird({ birdType: 'bomb' }), session)).toBe('trigger');
  });

  it('仅 topState === playing 时进入判定，其余顶层状态一律 ignored', () => {
    const nonPlayingStates: readonly TopState[] = [
      'loading',
      'main_menu',
      'level_select',
      'paused',
      'level_complete',
      'level_failed',
      'settings',
      'help',
    ];
    for (const topState of nonPlayingStates) {
      expect(canTriggerAbility(makeBird(), makeSession({ topState }))).toBe('ignored');
      expect(canTriggerAbility(makeBird({ birdType: 'red' }), makeSession({ topState }))).toBe(
        'ignored',
      );
    }
  });

  it('仅 phase === flying 时进入判定，其余阶段一律 ignored', () => {
    const nonFlyingPhases: readonly Phase[] = ['ready', 'aiming', 'settling'];
    for (const phase of nonFlyingPhases) {
      expect(canTriggerAbility(makeBird(), makeSession({ phase }))).toBe('ignored');
      expect(canTriggerAbility(makeBird({ birdType: 'red' }), makeSession({ phase }))).toBe(
        'ignored',
      );
    }
  });

  it('仅 bird.state === flying 时进入判定，其余鸟状态一律 ignored', () => {
    const nonFlyingBirdStates = ['queued', 'on_sling', 'aiming', 'spent'] as const;
    for (const state of nonFlyingBirdStates) {
      expect(canTriggerAbility(makeBird({ state }), makeSession())).toBe('ignored');
    }
  });

  it('abilityUsed === true 时视为已使用，技能鸟与红鸟均返回 ignored', () => {
    expect(canTriggerAbility(makeBird({ abilityUsed: true }), makeSession())).toBe('ignored');
    expect(
      canTriggerAbility(makeBird({ birdType: 'blues', abilityUsed: true }), makeSession()),
    ).toBe('ignored');
    expect(
      canTriggerAbility(makeBird({ birdType: 'bomb', abilityUsed: true }), makeSession()),
    ).toBe('ignored');
    expect(canTriggerAbility(makeBird({ birdType: 'red', abilityUsed: true }), makeSession())).toBe(
      'ignored',
    );
  });

  it('isClone === true 的克隆体不可再次触发技能', () => {
    const clone = makeBird({ birdType: 'blues', isClone: true, abilityUsed: false });
    expect(canTriggerAbility(clone, makeSession())).toBe('ignored');
    expect(canTriggerAbility(makeBird({ birdType: 'chuck', isClone: true }), makeSession())).toBe(
      'ignored',
    );
    expect(canTriggerAbility(makeBird({ birdType: 'bomb', isClone: true }), makeSession())).toBe(
      'ignored',
    );
  });

  it('存在覆盖层（overlayCount > 0）时不进入判定，所有鸟均返回 ignored', () => {
    for (const overlayCount of [1, 2, 3]) {
      const session = makeSession({ overlayCount });
      expect(canTriggerAbility(makeBird({ birdType: 'chuck' }), session)).toBe('ignored');
      expect(canTriggerAbility(makeBird({ birdType: 'red' }), session)).toBe('ignored');
    }
  });

  it('none 处理器仅作占位：红鸟永不返回 trigger，其它鸟类型均可进入触发判定', () => {
    expect(NONE_HANDLER.id).toBe('none');
    expect(canTriggerAbility(makeBird({ birdType: 'red' }), makeSession())).toBe('red_noop');
    const triggerableTypes: readonly BirdTypeId[] = ['chuck', 'blues', 'bomb'];
    for (const birdType of triggerableTypes) {
      expect(canTriggerAbility(makeBird({ birdType }), makeSession())).toBe('trigger');
    }
  });
});

describe('AbilityHandler 契约与模块导出', () => {
  it('src/core/abilities.ts 具名导出四个处理器常量与 resolveAbilityEffect', () => {
    expect(abilitiesModule.NONE_HANDLER).toBeDefined();
    expect(abilitiesModule.SPRINT_HANDLER).toBeDefined();
    expect(abilitiesModule.SPLIT_HANDLER).toBeDefined();
    expect(abilitiesModule.EXPLODE_HANDLER).toBeDefined();
    expect(typeof abilitiesModule.resolveAbilityEffect).toBe('function');
    expect(typeof abilitiesModule.canTriggerAbility).toBe('function');
    expect(Object.keys(abilitiesModule)).toEqual(
      expect.arrayContaining([
        'NONE_HANDLER',
        'SPRINT_HANDLER',
        'SPLIT_HANDLER',
        'EXPLODE_HANDLER',
        'resolveAbilityEffect',
      ]),
    );
  });

  it('四个处理器仅含 id、canTrigger?、onTrigger、onContactStart?、onFixedStep? 成员', () => {
    const handlers: readonly AbilityHandler[] = [
      NONE_HANDLER,
      SPRINT_HANDLER,
      SPLIT_HANDLER,
      EXPLODE_HANDLER,
    ];
    expect(handlers.map((handler) => handler.id)).toEqual(['none', 'sprint', 'split', 'explode']);
    for (const handler of handlers) {
      expect(typeof handler.onTrigger).toBe('function');
      for (const key of Object.keys(handler)) {
        expect(ALLOWED_HANDLER_KEYS).toContain(key);
      }
      if (handler.canTrigger !== undefined) {
        expect(typeof handler.canTrigger).toBe('function');
      }
      if (handler.onContactStart !== undefined) {
        expect(typeof handler.onContactStart).toBe('function');
      }
      if (handler.onFixedStep !== undefined) {
        expect(typeof handler.onFixedStep).toBe('function');
      }
    }
    expect(typeof EXPLODE_HANDLER.onContactStart).toBe('function');
    expect(typeof EXPLODE_HANDLER.onFixedStep).toBe('function');
  });

  it('AbilityHandler 类型成员精确为 id、canTrigger?、onTrigger、onContactStart?、onFixedStep?', () => {
    expectTypeOf<keyof AbilityHandler>().toEqualTypeOf<
      'id' | 'canTrigger' | 'onTrigger' | 'onContactStart' | 'onFixedStep'
    >();
  });

  it('源码不存在 switch(birdType) 或任意技能专用 switch 分支', () => {
    const code = stripComments(abilitiesSource);
    expect(code).not.toMatch(/\bswitch\s*\(\s*(?:bird\.)?birdType\b/);
    expect(code).not.toMatch(/\bswitch\s*\(/);
  });

  it('abilities 模块不导入注册表（导入方向固定为 registry → abilities）', () => {
    const code = stripComments(abilitiesSource);
    expect(code).not.toMatch(/from\s+['"][^'"]*registry[^'"]*['"]/i);
    expect(code).not.toMatch(/import\s*\(\s*['"][^'"]*registry[^'"]*['"]/i);
  });
});

describe('SPRINT 冲刺技能', () => {
  it('s=10 时速度变为 18 且方向不变，abilityUsed 置为 true', () => {
    const bird = makeBird({ birdType: 'chuck', velocity: { x: 10, y: 0 } });
    const result = resolveAbilityEffect({
      handler: SPRINT_HANDLER,
      bird,
      session: makeSession(),
      tick: 20,
    });

    expect(Object.keys(result).sort()).toEqual([
      'events',
      'nextBirdPatch',
      'radialBlasts',
      'spawns',
    ]);
    expect(result.nextBirdPatch.abilityUsed).toBe(true);
    expect(result.nextBirdPatch.velocity).toBeDefined();
    expectVecClose(result.nextBirdPatch.velocity!, { x: 18, y: 0 });
    expect(result.spawns).toEqual([]);
    expect(result.radialBlasts).toEqual([]);
    expect(bird.velocity).toEqual({ x: 10, y: 0 });
    expect(bird.abilityUsed).toBe(false);
  });

  it('速度上限边界：30→40、50→40，超过上限不再增长', () => {
    const thirty = resolveAbilityEffect({
      handler: SPRINT_HANDLER,
      bird: makeBird({ birdType: 'chuck', velocity: { x: 30, y: 0 } }),
      session: makeSession(),
      tick: 21,
    });
    expectVecClose(thirty.nextBirdPatch.velocity!, { x: 40, y: 0 });

    const fifty = resolveAbilityEffect({
      handler: SPRINT_HANDLER,
      bird: makeBird({ birdType: 'chuck', velocity: { x: 50, y: 0 } }),
      session: makeSession(),
      tick: 22,
    });
    expectVecClose(fifty.nextBirdPatch.velocity!, { x: 40, y: 0 });
  });

  it('s=0 保持 (0,0) 且不产生 NaN', () => {
    const result = resolveAbilityEffect({
      handler: SPRINT_HANDLER,
      bird: makeBird({ birdType: 'chuck', velocity: { x: 0, y: 0 } }),
      session: makeSession(),
      tick: 23,
    });
    expect(result.nextBirdPatch.velocity).toBeDefined();
    expect(result.nextBirdPatch.velocity).toEqual({ x: 0, y: 0 });
    expect(Number.isNaN(result.nextBirdPatch.velocity!.x)).toBe(false);
    expect(Number.isNaN(result.nextBirdPatch.velocity!.y)).toBe(false);
    expect(result.nextBirdPatch.abilityUsed).toBe(true);
  });

  it("斜向速度按 s' = min(1.8 × s, 40) 缩放并保持方向比例", () => {
    const result = resolveAbilityEffect({
      handler: SPRINT_HANDLER,
      bird: makeBird({ birdType: 'chuck', velocity: { x: 6, y: 8 } }),
      session: makeSession(),
      tick: 24,
    });
    expectVecClose(result.nextBirdPatch.velocity!, { x: 10.8, y: 14.4 });
    const speed = Math.hypot(result.nextBirdPatch.velocity!.x, result.nextBirdPatch.velocity!.y);
    expect(speed).toBeCloseTo(18, 9);
  });

  it('斜向超速时触及 40 上限且保持原方向（30,40 → 24,32）', () => {
    const result = resolveAbilityEffect({
      handler: SPRINT_HANDLER,
      bird: makeBird({ birdType: 'chuck', velocity: { x: 30, y: 40 } }),
      session: makeSession(),
      tick: 25,
    });
    expectVecClose(result.nextBirdPatch.velocity!, { x: 24, y: 32 });
    expect(result.nextBirdPatch.abilityUsed).toBe(true);
  });
});

describe('SPLIT 分裂技能', () => {
  const baseAngleRadians = (12 * Math.PI) / 180;

  it('生成 2 个 θ±12°、0.9×s 的克隆体，原地同位置且原鸟速度不变、abilityUsed=true', () => {
    const bird = makeBird({
      birdType: 'blues',
      position: { x: 4, y: 5 },
      velocity: { x: 10, y: 0 },
    });
    const result = resolveAbilityEffect({
      handler: SPLIT_HANDLER,
      bird,
      session: makeSession(),
      tick: 40,
      activeBirdCount: 1,
      activeBirdCap: 3,
    });

    expect(result.nextBirdPatch.abilityUsed).toBe(true);
    expect(result.nextBirdPatch.velocity).toBeDefined();
    expectVecClose(result.nextBirdPatch.velocity!, { x: 10, y: 0 });
    expect(result.spawns).toHaveLength(2);
    expect(result.radialBlasts).toEqual([]);

    const speed = 0.9 * 10;
    const plus = result.spawns.find((spawn) => spawn.velocity.y > 0);
    const minus = result.spawns.find((spawn) => spawn.velocity.y < 0);
    expect(plus).toBeDefined();
    expect(minus).toBeDefined();
    expectVecClose(plus!.velocity, {
      x: speed * Math.cos(baseAngleRadians),
      y: speed * Math.sin(baseAngleRadians),
    });
    expectVecClose(minus!.velocity, {
      x: speed * Math.cos(baseAngleRadians),
      y: -speed * Math.sin(baseAngleRadians),
    });

    for (const spawn of result.spawns) {
      expect(spawn.birdType).toBe('blues');
      expect(spawn.position).toEqual({ x: 4, y: 5 });
      expect(spawn.abilityUsed).toBe(true);
      expect(spawn.isClone).toBe(true);
      expect(spawn.state).toBe('flying');
      expect(Math.hypot(spawn.velocity.x, spawn.velocity.y)).toBeCloseTo(speed, 9);
      for (const requiredKey of REQUIRED_SPAWN_KEYS) {
        expect(spawn).toHaveProperty(requiredKey);
      }
      for (const key of Object.keys(spawn)) {
        expect(ALLOWED_SPAWN_KEYS).toContain(key);
      }
      if (spawn.id !== undefined) {
        expect(typeof spawn.id).toBe('string');
        expect(spawn.id.length).toBeGreaterThan(0);
      }
    }

    const ids = result.spawns
      .map((spawn) => spawn.id)
      .filter((id): id is EntityId => id !== undefined);
    expect(new Set(ids).size).toBe(ids.length);
    expect(bird.velocity).toEqual({ x: 10, y: 0 });
    expect(bird.abilityUsed).toBe(false);
  });

  it('birdQueue 保持不变且不被修改', () => {
    const queue = Object.freeze(['bird-2', 'bird-3'] as EntityId[]);
    const snapshot = [...queue];
    const result = resolveAbilityEffect({
      handler: SPLIT_HANDLER,
      bird: makeBird({ birdType: 'blues' }),
      session: makeSession(),
      tick: 41,
      activeBirdCount: 1,
      activeBirdCap: 3,
      birdQueue: queue,
    });
    expect(result.spawns).toHaveLength(2);
    expect(queue).toEqual(snapshot);
    expect(queue).toHaveLength(2);
  });

  it('activeBirdCap=3 截断克隆体数量（当前 1→2、2→1、3→0、4→0）', () => {
    const spawnCountFor = (activeBirdCount: number): number => {
      const result = resolveAbilityEffect({
        handler: SPLIT_HANDLER,
        bird: makeBird({ birdType: 'blues' }),
        session: makeSession(),
        tick: 42,
        activeBirdCount,
        activeBirdCap: 3,
      });
      return result.spawns.length;
    };
    expect(spawnCountFor(1)).toBe(2);
    expect(spawnCountFor(2)).toBe(1);
    expect(spawnCountFor(3)).toBe(0);
    expect(spawnCountFor(4)).toBe(0);
  });

  it('克隆体不可再次触发技能', () => {
    const clone = makeBird({
      id: 'bird-1-clone-1',
      birdType: 'blues',
      isClone: true,
      abilityUsed: false,
    });
    expect(canTriggerAbility(clone, makeSession())).toBe('ignored');
    const result = resolveAbilityEffect({
      handler: SPLIT_HANDLER,
      bird: clone,
      session: makeSession(),
      tick: 43,
    });
    expect(result).toEqual(EMPTY_RESULT);
  });
});

describe('EXPLODE 爆炸技能', () => {
  it('onTrigger 返回完整的爆炸效果对象（触发点、半径、伤害、冲量、spent 延迟与事件）', () => {
    const bird = makeBird({ birdType: 'bomb', position: { x: 6.5, y: 2.25 } });
    const effect = EXPLODE_HANDLER.onTrigger({ bird, tick: 130 });
    expect(effect).toEqual(expectedExplodeEffect({ x: 6.5, y: 2.25 }, 130));
  });

  it('onTrigger 返回对象字段逐项精确：abilityUsed、removeBody、radialBlast、scheduleSpentAfterTicks、statePatch、events', () => {
    const bird = makeBird({ birdType: 'bomb', position: { x: 3, y: 4 } });
    const effect = EXPLODE_HANDLER.onTrigger({ bird, tick: 77 });
    expect(effect.abilityUsed).toBe(true);
    expect(effect.removeBody).toBe(true);
    expect(effect.radialBlast).toEqual({
      center: { x: 3, y: 4 },
      radius: 2.2,
      baseDamage: 150,
      impulseBase: 8,
    });
    expect(effect.scheduleSpentAfterTicks).toBe(12);
    expect(effect.statePatch).toEqual({ detonatedAtTick: 77 });
    expect(effect.events).toEqual([{ kind: 'triggerVfx' }, { kind: 'blastVfx' }]);
  });

  it('onContactStart 首次接触任意实体（含地面）时记录 statePatch.contactTick', () => {
    const bird = makeBird({ birdType: 'bomb' });
    const contacts: readonly ContactEntityView[] = [
      { id: 'ground', category: 'ground' },
      { id: 'pig-1', category: 'pig' },
      { id: 'block-1', category: 'block' },
      { id: 'bird-2', category: 'bird' },
    ];
    for (const other of contacts) {
      const context: AbilityContactStartContext = {
        bird,
        tick: 100,
        other,
        contactTick: null,
      };
      expect(EXPLODE_HANDLER.onContactStart?.(context)).toEqual({
        statePatch: { contactTick: 100 },
      });
    }
    const undefinedContact: AbilityContactStartContext = {
      bird,
      tick: 101,
      other: { id: 'ground', category: 'ground' },
      contactTick: undefined,
    };
    expect(EXPLODE_HANDLER.onContactStart?.(undefinedContact)).toEqual({
      statePatch: { contactTick: 101 },
    });
  });

  it('onContactStart 仅在首次接触记录，已有 contactTick 时不再覆盖', () => {
    const context: AbilityContactStartContext = {
      bird: makeBird({ birdType: 'bomb' }),
      tick: 150,
      other: { id: 'pig-1', category: 'pig' },
      contactTick: 100,
    };
    expect(EXPLODE_HANDLER.onContactStart?.(context)).toBeUndefined();
    const zeroContact: AbilityContactStartContext = {
      bird: makeBird({ birdType: 'bomb' }),
      tick: 150,
      other: { id: 'ground', category: 'ground' },
      contactTick: 0,
    };
    expect(EXPLODE_HANDLER.onContactStart?.(zeroContact)).toBeUndefined();
  });

  it('onContactStart 在 abilityUsed=true 时不再记录接触时间', () => {
    const context: AbilityContactStartContext = {
      bird: makeBird({ birdType: 'bomb', abilityUsed: true }),
      tick: 150,
      other: { id: 'ground', category: 'ground' },
      contactTick: null,
    };
    expect(EXPLODE_HANDLER.onContactStart?.(context)).toBeUndefined();
  });

  it('onFixedStep 接触 60 tick 边界：59 不触发、60 触发、超过 60 触发', () => {
    const bird = makeBird({ birdType: 'bomb', position: { x: 5, y: 1 } });
    const at59: AbilityFixedStepContext = { bird, tick: 159, contactTick: 100 };
    const at60: AbilityFixedStepContext = { bird, tick: 160, contactTick: 100 };
    const at80: AbilityFixedStepContext = { bird, tick: 180, contactTick: 100 };
    expect(EXPLODE_HANDLER.onFixedStep?.(at59)).toBeUndefined();
    expect(EXPLODE_HANDLER.onFixedStep?.(at60)).toEqual(expectedExplodeEffect({ x: 5, y: 1 }, 160));
    expect(EXPLODE_HANDLER.onFixedStep?.(at80)).toEqual(expectedExplodeEffect({ x: 5, y: 1 }, 180));
  });

  it('onFixedStep 接触起点 contactTick=0 也按非空判断，tick=60 时自动爆炸', () => {
    const bird = makeBird({ birdType: 'bomb', position: { x: 1, y: 1 } });
    const context: AbilityFixedStepContext = { bird, tick: 60, contactTick: 0 };
    expect(EXPLODE_HANDLER.onFixedStep?.(context)).toEqual(
      expectedExplodeEffect({ x: 1, y: 1 }, 60),
    );
  });

  it('onFixedStep 在 abilityUsed=true 时不再自动爆炸', () => {
    const usedBird = makeBird({ birdType: 'bomb', abilityUsed: true, position: { x: 5, y: 1 } });
    const context: AbilityFixedStepContext = { bird: usedBird, tick: 200, contactTick: 100 };
    expect(EXPLODE_HANDLER.onFixedStep?.(context)).toBeUndefined();
  });

  it('未接触即出界不爆炸（contactTick 为 null/undefined 时永不触发）', () => {
    const outOfBoundsBird = makeBird({
      birdType: 'bomb',
      position: { x: 100, y: -5 },
      velocity: { x: 20, y: -10 },
    });
    const nullContext: AbilityFixedStepContext = {
      bird: outOfBoundsBird,
      tick: 5000,
      contactTick: null,
    };
    const missingContext: AbilityFixedStepContext = { bird: outOfBoundsBird, tick: 5000 };
    expect(EXPLODE_HANDLER.onFixedStep?.(nullContext)).toBeUndefined();
    expect(EXPLODE_HANDLER.onFixedStep?.(missingContext)).toBeUndefined();
  });

  it('同 tick 手动优先于自动：手动触发后同一 tick 的 onFixedStep 不再重复爆炸', () => {
    const bird = makeBird({ birdType: 'bomb', position: { x: 5, y: 1 } });
    const tick = 160;
    const contactTick = 100;

    const autoBeforeManual: AbilityFixedStepContext = { bird, tick, contactTick };
    expect(EXPLODE_HANDLER.onFixedStep?.(autoBeforeManual)).toEqual(
      expectedExplodeEffect({ x: 5, y: 1 }, tick),
    );

    const manual = EXPLODE_HANDLER.onTrigger({ bird, tick } satisfies AbilityTriggerContext);
    expect(manual.abilityUsed).toBe(true);
    expect(manual.removeBody).toBe(true);
    expect(manual.statePatch).toEqual({ detonatedAtTick: tick });

    const afterManual = makeBird({ ...bird, abilityUsed: true });
    const autoAfterManual: AbilityFixedStepContext = {
      bird: afterManual,
      tick,
      contactTick,
    };
    expect(EXPLODE_HANDLER.onFixedStep?.(autoAfterManual)).toBeUndefined();
  });

  it('resolveAbilityEffect 汇总爆炸效果，scheduledSpentAtTick = tick + 12', () => {
    const bird = makeBird({ birdType: 'bomb', position: { x: 4, y: 2 } });
    const result = resolveAbilityEffect({
      handler: EXPLODE_HANDLER,
      bird,
      session: makeSession(),
      tick: 120,
    });
    expect(Object.keys(result).sort()).toEqual([
      'events',
      'nextBirdPatch',
      'radialBlasts',
      'spawns',
    ]);
    expect(result.nextBirdPatch).toEqual({
      abilityUsed: true,
      removeBody: true,
      scheduledSpentAtTick: 132,
      statePatch: { detonatedAtTick: 120 },
    });
    expect(result.spawns).toEqual([]);
    expect(result.radialBlasts).toEqual([
      {
        center: { x: 4, y: 2 },
        radius: 2.2,
        baseDamage: 150,
        impulseBase: 8,
      },
    ]);
    expect(result.events).toEqual([{ kind: 'triggerVfx' }, { kind: 'blastVfx' }]);

    const otherTick = resolveAbilityEffect({
      handler: EXPLODE_HANDLER,
      bird,
      session: makeSession(),
      tick: 7,
    });
    expect(otherTick.nextBirdPatch.scheduledSpentAtTick).toBe(19);
  });
});

describe('resolveAbilityEffect 红鸟 no-op、门禁失败与冻结入参', () => {
  it('红鸟返回 red_noop 时不调用处理器、不产生效果/事件，abilityUsed 保持 false', () => {
    let calls = 0;
    const spyHandler: AbilityHandler = {
      id: 'none',
      onTrigger: () => {
        calls += 1;
        return { abilityUsed: true, events: [{ kind: 'triggerVfx' }] };
      },
    };
    const redBird = Object.freeze(makeBird({ birdType: 'red', abilityUsed: false }));
    const session = Object.freeze(makeSession());

    expect(canTriggerAbility(redBird, session)).toBe('red_noop');
    const result = resolveAbilityEffect({ handler: spyHandler, bird: redBird, session, tick: 50 });

    expect(calls).toBe(0);
    expect(result).toEqual(EMPTY_RESULT);
    expect(result.events).toEqual([]);
    expect(result.spawns).toEqual([]);
    expect(result.radialBlasts).toEqual([]);
    expect(redBird.abilityUsed).toBe(false);
  });

  it('门禁条件不满足时返回空结果且不调用处理器（暂停、覆盖层、克隆体）', () => {
    let calls = 0;
    const spyHandler: AbilityHandler = {
      id: 'sprint',
      onTrigger: () => {
        calls += 1;
        return { abilityUsed: true };
      },
    };
    const failingSessions: readonly SessionGate[] = [
      makeSession({ topState: 'paused' }),
      makeSession({ phase: 'aiming' }),
      makeSession({ overlayCount: 1 }),
    ];
    for (const session of failingSessions) {
      const result = resolveAbilityEffect({
        handler: spyHandler,
        bird: makeBird({ birdType: 'chuck' }),
        session,
        tick: 10,
      });
      expect(result).toEqual(EMPTY_RESULT);
    }
    const cloneResult = resolveAbilityEffect({
      handler: spyHandler,
      bird: makeBird({ birdType: 'chuck', isClone: true }),
      session: makeSession(),
      tick: 10,
    });
    expect(cloneResult).toEqual(EMPTY_RESULT);
    expect(calls).toBe(0);
  });

  it('所有入参深冻结时 canTriggerAbility、四个处理器与 resolveAbilityEffect 均无异常、无副作用', () => {
    const frozenSession = deepFreeze(makeSession());
    const frozenQueue = deepFreeze(['bird-2', 'bird-3'] as EntityId[]);

    const splitBird = deepFreeze(
      makeBird({ birdType: 'blues', position: { x: 1, y: 2 }, velocity: { x: 10, y: 0 } }),
    );
    const splitInput: ResolveAbilityInput = deepFreeze({
      handler: SPLIT_HANDLER,
      bird: splitBird,
      session: frozenSession,
      tick: 30,
      activeBirdCount: 1,
      activeBirdCap: 3,
      birdQueue: frozenQueue,
    });

    expect(() => canTriggerAbility(splitBird, frozenSession)).not.toThrow();
    expect(canTriggerAbility(splitBird, frozenSession)).toBe('trigger');
    expect(() => resolveAbilityEffect(splitInput)).not.toThrow();
    expect(splitBird.abilityUsed).toBe(false);
    expect(frozenQueue).toEqual(['bird-2', 'bird-3']);

    const sprintBird = deepFreeze(
      makeBird({ birdType: 'chuck', position: { x: 2, y: 3 }, velocity: { x: 10, y: 0 } }),
    );
    const sprintInput: ResolveAbilityInput = deepFreeze({
      handler: SPRINT_HANDLER,
      bird: sprintBird,
      session: frozenSession,
      tick: 11,
    });
    expect(() => resolveAbilityEffect(sprintInput)).not.toThrow();
    expect(sprintBird.abilityUsed).toBe(false);

    const explodeBird = deepFreeze(
      makeBird({ birdType: 'bomb', position: { x: 5, y: 1 }, velocity: { x: 0, y: 0 } }),
    );
    const contactContext: AbilityContactStartContext = deepFreeze({
      bird: explodeBird,
      tick: 121,
      other: { id: 'ground', category: 'ground' },
      contactTick: null,
    });
    const fixedContext: AbilityFixedStepContext = deepFreeze({
      bird: explodeBird,
      tick: 181,
      contactTick: 121,
    });
    const explodeInput: ResolveAbilityInput = deepFreeze({
      handler: EXPLODE_HANDLER,
      bird: explodeBird,
      session: frozenSession,
      tick: 120,
    });

    expect(() =>
      EXPLODE_HANDLER.onTrigger(deepFreeze({ bird: explodeBird, tick: 120 })),
    ).not.toThrow();
    expect(() => EXPLODE_HANDLER.onContactStart?.(contactContext)).not.toThrow();
    expect(() => EXPLODE_HANDLER.onFixedStep?.(fixedContext)).not.toThrow();
    expect(() => resolveAbilityEffect(explodeInput)).not.toThrow();
    expect(explodeBird.abilityUsed).toBe(false);
  });

  it('NONE_HANDLER 作为占位在红鸟上返回空结果，且非红鸟经其解析也不产生副作用', () => {
    const redBird = makeBird({ birdType: 'red', abilityUsed: false });
    const redResult = resolveAbilityEffect({
      handler: NONE_HANDLER,
      bird: redBird,
      session: makeSession(),
      tick: 10,
    });
    expect(redResult).toEqual(EMPTY_RESULT);
    expect(redBird.abilityUsed).toBe(false);

    const otherBird = makeBird({ birdType: 'chuck', abilityUsed: false });
    const otherResult = resolveAbilityEffect({
      handler: NONE_HANDLER,
      bird: otherBird,
      session: makeSession(),
      tick: 10,
    });
    expect(otherResult).toEqual(EMPTY_RESULT);
    expect(otherBird.abilityUsed).toBe(false);
  });

  it('resolveAbilityEffect 的 spawn 字段与 BirdSpawnSpec 契约一致且不暴露多余字段', () => {
    const result = resolveAbilityEffect({
      handler: SPLIT_HANDLER,
      bird: makeBird({ birdType: 'blues' }),
      session: makeSession(),
      tick: 60,
      activeBirdCount: 1,
      activeBirdCap: 3,
    });
    const spawns: readonly BirdSpawnSpec[] = result.spawns;
    expect(spawns).toHaveLength(2);
    for (const spawn of spawns) {
      const keys = Object.keys(spawn).sort();
      const allowed = [...ALLOWED_SPAWN_KEYS].sort();
      expect(allowed).toEqual(expect.arrayContaining(keys));
      expect(spawn.state).toBe('flying');
      expect(spawn.isClone).toBe(true);
      expect(spawn.abilityUsed).toBe(true);
    }
  });
});
