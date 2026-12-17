import { describe, expect, it } from 'vitest';
import {
  EXPLODE_HANDLER,
  SPLIT_HANDLER,
  resolveAbilityEffect,
  type BirdView,
} from '../../../src/core/abilities';
import { BOMB_POST_DETONATION_TICKS } from '../../../src/core/constants';
import { computeExplosion, explosionDirection } from '../../../src/core/explosion';
import { tickDelay } from '../../../src/core/rounds';
import { PhysicsWorld } from '../../../src/physics/PhysicsWorld';
import {
  CALIBRATION_TOLERANCE,
  DIRECTION_TOLERANCE_DEG,
  DETERMINISM_TOLERANCE,
  SPEED_POSITION_TOLERANCE,
  angleDegOf,
  buildExplosionEntities,
  createFlyingBird,
  findEntity,
  relativeError,
} from '../../fixtures/physicsFixtures';

function bluesBirdView(): BirdView {
  return {
    id: 'original',
    birdType: 'blues',
    position: { x: 5, y: 10 },
    velocity: { x: 20, y: 0 },
    state: 'flying',
    abilityUsed: false,
    isClone: false,
  };
}

function spawnSplitClones(world: PhysicsWorld): {
  readonly originalId: string;
  readonly cloneIds: readonly string[];
} {
  const bird = bluesBirdView();
  const effect = resolveAbilityEffect({
    bird,
    handler: SPLIT_HANDLER,
    tick: 0,
    activeBirdCount: 1,
    activeBirdCap: 3,
  });
  expect(effect.spawns).toHaveLength(2);
  const originalId = world.addBird(
    createFlyingBird({
      id: bird.id,
      birdType: bird.birdType,
      position: bird.position,
      velocity: bird.velocity,
    }),
  );
  const cloneIds = effect.spawns.map((spawn) => world.addBird(spawn));
  return { originalId, cloneIds };
}

describe('技能与爆炸物理 PHYS-06 ~ PHYS-07 / PHYS-12', () => {
  it('PHYS-06 三只鸟同位置 10 tick：鸟-鸟接触 0、原鸟不漂移、克隆体 0.9v 与 ±12°±0.5°', () => {
    const world = new PhysicsWorld();
    const { originalId, cloneIds } = spawnSplitClones(world);
    expect(cloneIds).toHaveLength(2);

    const initialSnapshot = world.getSnapshot();
    const original = findEntity(initialSnapshot, originalId);
    expect(relativeError(original.speed, 20)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
    expect(relativeError(original.velocity.x, 20)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
    expect(relativeError(original.velocity.y, 0)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);

    const cloneAngles = cloneIds.map((cloneId) => {
      const clone = findEntity(initialSnapshot, cloneId);
      expect(relativeError(clone.speed, 18)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
      return angleDegOf(clone.velocity);
    });
    const sortedAngles = [...cloneAngles].sort((a, b) => a - b);
    expect(Math.abs((sortedAngles[0] ?? 0) - -12)).toBeLessThanOrEqual(DIRECTION_TOLERANCE_DEG);
    expect(Math.abs((sortedAngles[1] ?? 0) - 12)).toBeLessThanOrEqual(DIRECTION_TOLERANCE_DEG);
    for (const angle of cloneAngles) {
      expect(Math.abs(Math.abs(angle) - 12)).toBeLessThanOrEqual(DIRECTION_TOLERANCE_DEG);
    }

    for (const birdId of [originalId, ...cloneIds]) {
      const body = world
        .getDynamicBodies()
        .find((candidate) => (candidate.plugin as { entityId?: string }).entityId === birdId);
      expect(body?.collisionFilter).toEqual({
        group: -1,
        category: 0x0002,
        mask: 0xffffffff,
      });
    }

    const controlWorld = new PhysicsWorld();
    const controlBird = bluesBirdView();
    const controlId = controlWorld.addBird(
      createFlyingBird({
        id: controlBird.id,
        birdType: controlBird.birdType,
        position: controlBird.position,
        velocity: controlBird.velocity,
      }),
    );

    let birdBirdContacts = 0;
    for (let tick = 0; tick < 10; tick += 1) {
      const result = world.stepFixed();
      controlWorld.stepFixed();
      birdBirdContacts += result.contacts.filter(
        (contact) => contact.a.category === 'bird' && contact.b.category === 'bird',
      ).length;
    }

    expect(birdBirdContacts).toBe(0);

    const after = findEntity(world.getSnapshot(), originalId);
    const controlAfter = findEntity(controlWorld.getSnapshot(), controlId);
    expect(Math.abs(after.position.x - controlAfter.position.x)).toBeLessThanOrEqual(
      DETERMINISM_TOLERANCE,
    );
    expect(Math.abs(after.position.y - controlAfter.position.y)).toBeLessThanOrEqual(
      DETERMINISM_TOLERANCE,
    );
    expect(Math.abs(after.velocity.x - controlAfter.velocity.x)).toBeLessThanOrEqual(
      DETERMINISM_TOLERANCE,
    );
    expect(Math.abs(after.velocity.y - controlAfter.velocity.y)).toBeLessThanOrEqual(
      DETERMINISM_TOLERANCE,
    );
  });

  it('PHYS-12 原鸟 (20,0)±1%、克隆体 18 m/s @ ±12°±1%/±0.5°，且与默认组仍接触', () => {
    const world = new PhysicsWorld();
    const { originalId, cloneIds } = spawnSplitClones(world);
    const defaultGroupId = 'default-block';
    world.addBlock({
      entityId: defaultGroupId,
      material: 'wood',
      position: { x: 5.65, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });

    const initialSnapshot = world.getSnapshot();
    const original = findEntity(initialSnapshot, originalId);
    expect(relativeError(original.velocity.x, 20)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
    expect(relativeError(original.velocity.y, 0)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
    for (const cloneId of cloneIds) {
      const clone = findEntity(initialSnapshot, cloneId);
      expect(relativeError(clone.speed, 18)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
      expect(Math.abs(Math.abs(angleDegOf(clone.velocity)) - 12)).toBeLessThanOrEqual(
        DIRECTION_TOLERANCE_DEG,
      );
    }

    const result = world.stepFixed();
    const defaultContacts = result.contacts.filter(
      (contact) =>
        (contact.a.entityId === defaultGroupId && contact.b.category === 'bird') ||
        (contact.b.entityId === defaultGroupId && contact.a.category === 'bird'),
    );
    expect(defaultContacts).toHaveLength(3);
    const contactingBirds = new Set<string>();
    for (const contact of defaultContacts) {
      const birdActor = contact.a.category === 'bird' ? contact.a : contact.b;
      if (birdActor.entityId !== undefined) {
        contactingBirds.add(birdActor.entityId);
      }
    }
    expect([...contactingBirds].sort()).toEqual([originalId, ...cloneIds].sort());
    expect(
      result.contacts.filter(
        (contact) => contact.a.category === 'bird' && contact.b.category === 'bird',
      ),
    ).toHaveLength(0);
  });

  it('PHYS-07 d=0 爆炸伤害：glass 225 / wood 150 / stone 90 / small 150 / big 150', () => {
    const world = new PhysicsWorld();
    world.addBlock({
      entityId: 'glass-1',
      material: 'glass',
      position: { x: 10, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    world.addBlock({
      entityId: 'wood-1',
      material: 'wood',
      position: { x: 10, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    world.addBlock({
      entityId: 'stone-1',
      material: 'stone',
      position: { x: 10, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    world.addPig({
      entityId: 'pig-small-1',
      pigTypeId: 'small',
      position: { x: 10, y: 10 },
    });
    world.addPig({
      entityId: 'pig-big-1',
      pigTypeId: 'big',
      position: { x: 10, y: 10 },
    });

    const targets = [
      { entityId: 'glass-1', category: 'block' as const, type: 'glass' as const },
      { entityId: 'wood-1', category: 'block' as const, type: 'wood' as const },
      { entityId: 'stone-1', category: 'block' as const, type: 'stone' as const },
      { entityId: 'pig-small-1', category: 'pig' as const, type: 'small' as const },
      { entityId: 'pig-big-1', category: 'pig' as const, type: 'big' as const },
    ];
    const entities = buildExplosionEntities(world, targets);
    const result = computeExplosion({ center: { x: 10, y: 10 }, entities });
    const damageByTarget = new Map(
      result.damages.map((damage) => [damage.targetId, damage.amount]),
    );

    expect(damageByTarget.get('glass-1')).toBe(225);
    expect(damageByTarget.get('wood-1')).toBe(150);
    expect(damageByTarget.get('stone-1')).toBe(90);
    expect(damageByTarget.get('pig-small-1')).toBe(150);
    expect(damageByTarget.get('pig-big-1')).toBe(150);
    expect(result.removedIds).toEqual(expect.arrayContaining(['glass-1', 'wood-1', 'pig-small-1']));
  });

  it('PHYS-07 d=1.1 Δv=4 m/s ±2%，已毁目标不获冲量', () => {
    const world = new PhysicsWorld();
    world.addBlock({
      entityId: 'stone-1',
      material: 'stone',
      position: { x: 11.1, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    world.addBlock({
      entityId: 'glass-1',
      material: 'glass',
      position: { x: 10.5, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    const targets = [
      { entityId: 'stone-1', category: 'block' as const, type: 'stone' as const },
      { entityId: 'glass-1', category: 'block' as const, type: 'glass' as const },
    ];
    const result = computeExplosion({
      center: { x: 10, y: 10 },
      entities: buildExplosionEntities(world, targets),
    });

    expect(result.removedIds).toContain('glass-1');
    expect(result.impulses.map((impulse) => impulse.targetId)).toEqual(['stone-1']);
    const stoneImpulse = result.impulses[0];
    expect(stoneImpulse).toBeDefined();
    if (stoneImpulse === undefined) {
      throw new Error('stone impulse missing');
    }
    const impulseMagnitude = Math.hypot(stoneImpulse.deltaV.x, stoneImpulse.deltaV.y);
    expect(relativeError(impulseMagnitude, 4)).toBeLessThanOrEqual(CALIBRATION_TOLERANCE);
    expect(stoneImpulse.deltaV.x).toBeGreaterThan(0);
    expect(Math.abs(stoneImpulse.deltaV.y)).toBeLessThanOrEqual(1e-9);

    world.applyImpulses(result.impulses);
    const afterApply = world.getSnapshot();
    const stone = findEntity(afterApply, 'stone-1');
    expect(relativeError(stone.velocity.x, 4)).toBeLessThanOrEqual(CALIBRATION_TOLERANCE);
    expect(Math.abs(stone.velocity.y)).toBeLessThanOrEqual(1e-9);
    const glass = findEntity(afterApply, 'glass-1');
    expect(glass.velocity.x).toBeCloseTo(0, 12);
    expect(glass.velocity.y).toBeCloseTo(0, 12);

    world.removeEntity('glass-1');
    expect(() =>
      world.applyImpulses([{ targetId: 'glass-1', deltaV: { x: 4, y: 4 } }]),
    ).not.toThrow();
    expect(world.getSnapshot().entities.some((entity) => entity.entityId === 'glass-1')).toBe(
      false,
    );
  });

  it('PHYS-07 d<0.05 时爆炸冲量方向为 (0,1)', () => {
    const world = new PhysicsWorld();
    world.addBlock({
      entityId: 'stone-near',
      material: 'stone',
      position: { x: 10.03, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    const targets = [
      { entityId: 'stone-near', category: 'block' as const, type: 'stone' as const },
    ];
    const result = computeExplosion({
      center: { x: 10, y: 10 },
      entities: buildExplosionEntities(world, targets),
    });
    const direction = explosionDirection({ x: 10, y: 10 }, { x: 10.03, y: 10 });
    expect(direction).toEqual({ x: 0, y: 1 });

    const impulse = result.impulses[0];
    expect(impulse).toBeDefined();
    if (impulse === undefined) {
      throw new Error('near impulse missing');
    }
    expect(impulse.deltaV.x).toBeCloseTo(0, 12);
    expect(impulse.deltaV.y).toBeGreaterThan(0);
    const magnitude = Math.hypot(impulse.deltaV.x, impulse.deltaV.y);
    expect(angleDegOf(impulse.deltaV)).toBeCloseTo(90, 6);
    expect(magnitude).toBeGreaterThan(0);

    world.applyImpulses(result.impulses);
    const stone = findEntity(world.getSnapshot(), 'stone-near');
    expect(stone.velocity.x).toBeCloseTo(0, 12);
    expect(stone.velocity.y).toBeGreaterThan(0);
  });

  it('PHYS-07 炸弹引爆后 12 tick 置为 spent', () => {
    const bomb: BirdView = {
      id: 'bomb-1',
      birdType: 'bomb',
      position: { x: 8, y: 8 },
      velocity: { x: 10, y: 0 },
      state: 'flying',
      abilityUsed: false,
      isClone: false,
    };
    const detonationTick = 20;
    const effect = resolveAbilityEffect({
      bird: bomb,
      handler: EXPLODE_HANDLER,
      tick: detonationTick,
      activeBirdCount: 1,
      activeBirdCap: 3,
    });

    expect(effect.nextBirdPatch.removeBody).toBe(true);
    expect(effect.nextBirdPatch.scheduledSpentAtTick).toBe(
      detonationTick + BOMB_POST_DETONATION_TICKS,
    );
    expect(BOMB_POST_DETONATION_TICKS).toBe(12);
    const spentAtTick = effect.nextBirdPatch.scheduledSpentAtTick ?? 0;
    expect(tickDelay(detonationTick + 11, spentAtTick)).toBe(false);
    expect(tickDelay(detonationTick + 12, spentAtTick)).toBe(true);

    const world = new PhysicsWorld();
    const bombId = world.addBird(
      createFlyingBird({
        id: bomb.id,
        birdType: bomb.birdType,
        position: bomb.position,
        velocity: bomb.velocity,
      }),
    );
    expect(world.getDynamicBodies()).toHaveLength(1);
    if (effect.nextBirdPatch.removeBody === true) {
      world.removeEntity(bombId);
    }
    expect(world.getDynamicBodies()).toHaveLength(0);
  });
});
