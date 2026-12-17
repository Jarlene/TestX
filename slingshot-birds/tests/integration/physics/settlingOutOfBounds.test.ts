import { describe, expect, it } from 'vitest';
import {
  SETTLING_MAX_TICKS,
  STABLE_ANGULAR_SPEED,
  STABLE_LINEAR_SPEED,
  STABLE_TICKS,
} from '../../../src/core/constants';
import { isOutOfBounds, stepSettling, type SettlingResult } from '../../../src/core/rounds';
import { PhysicsWorld } from '../../../src/physics/PhysicsWorld';
import { createFlyingBird, dynamicEntities, findEntity } from '../../fixtures/physicsFixtures';

function allDynamicWithinLimits(world: PhysicsWorld): boolean {
  return dynamicEntities(world.getSnapshot()).every(
    (entity) =>
      entity.speed < STABLE_LINEAR_SPEED && Math.abs(entity.angularVelocity) < STABLE_ANGULAR_SPEED,
  );
}

describe('稳定判定与出界 PHYS-08 ~ PHYS-09', () => {
  it('PHYS-08 稳定 30 tick：静止鸟落地后连续 30 tick 达标判定 stable', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'resting-bird',
        birdType: 'red',
        position: { x: 10, y: 0.35 },
        velocity: { x: 0, y: 0 },
      }),
    );

    let settling: SettlingResult = {
      stableTicks: 0,
      settleTicks: 0,
      completed: false,
      reason: null,
    };

    for (let tick = 1; tick <= STABLE_TICKS + 5; tick += 1) {
      const result = world.stepFixed();
      const withinLimits = allDynamicWithinLimits(world);
      settling = stepSettling(settling.stableTicks, settling.settleTicks, withinLimits);

      if (tick < STABLE_TICKS) {
        expect(settling.completed).toBe(false);
      }
      if (tick === STABLE_TICKS) {
        expect(withinLimits).toBe(true);
        expect(settling).toEqual({
          stableTicks: STABLE_TICKS,
          settleTicks: STABLE_TICKS,
          completed: true,
          reason: 'stable',
        });
        const speed = result.finalSpeeds.get(birdId);
        expect(speed).toBeDefined();
        expect(speed ?? Number.NaN).toBeLessThan(STABLE_LINEAR_SPEED);
        break;
      }
    }

    expect(settling.reason).toBe('stable');
    expect(settling.completed).toBe(true);
    const resting = findEntity(world.getSnapshot(), birdId);
    expect(resting.speed).toBeLessThan(STABLE_LINEAR_SPEED);
  });

  it('PHYS-08 超时 180 tick：动态实体持续不达标时恰好第 180 tick 判定 timeout', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'moving-bird',
        birdType: 'red',
        position: { x: 10, y: 8 },
        velocity: { x: 5, y: 0 },
      }),
    );

    let settling: SettlingResult = {
      stableTicks: 0,
      settleTicks: 0,
      completed: false,
      reason: null,
    };
    let completedAtTick = -1;

    for (let tick = 1; tick <= SETTLING_MAX_TICKS + 5; tick += 1) {
      world.setVelocity(birdId, { x: 5, y: 10 });
      world.stepFixed();
      const withinLimits = allDynamicWithinLimits(world);
      expect(withinLimits).toBe(false);
      settling = stepSettling(settling.stableTicks, settling.settleTicks, withinLimits);
      if (settling.completed) {
        completedAtTick = tick;
        break;
      }
    }

    expect(completedAtTick).toBe(SETTLING_MAX_TICKS);
    expect(SETTLING_MAX_TICKS).toBe(180);
    expect(settling).toEqual({
      stableTicks: 0,
      settleTicks: SETTLING_MAX_TICKS,
      completed: true,
      reason: 'timeout',
    });
  });

  it('PHYS-09 边界不出界：x=-2 与 x=22 在边界内，x=-2.1 判定出界', () => {
    expect(isOutOfBounds({ x: -2, y: 5 })).toBe(false);
    expect(isOutOfBounds({ x: 22, y: 5 })).toBe(false);
    expect(isOutOfBounds({ x: 10, y: -1 })).toBe(false);
    expect(isOutOfBounds({ x: 10, y: 14 })).toBe(false);
    expect(isOutOfBounds({ x: -2.1, y: 5 })).toBe(true);

    const world = new PhysicsWorld();
    const atMinId = world.addBird(
      createFlyingBird({
        id: 'at-min-bound',
        birdType: 'red',
        position: { x: -2, y: 5 },
        velocity: { x: 0, y: 0 },
      }),
    );
    const atMaxId = world.addBird(
      createFlyingBird({
        id: 'at-max-bound',
        birdType: 'red',
        position: { x: 22, y: 5 },
        velocity: { x: 0, y: 0 },
      }),
    );

    const inBoundsResult = world.stepFixed();
    expect(inBoundsResult.outOfBounds).toEqual([]);
    expect(findEntity(world.getSnapshot(), atMinId).position.x).toBeCloseTo(-2, 10);
    expect(findEntity(world.getSnapshot(), atMaxId).position.x).toBeCloseTo(22, 10);

    const outBirdId = world.addBird(
      createFlyingBird({
        id: 'out-of-bounds-bird',
        birdType: 'red',
        position: { x: -2.1, y: 5 },
        velocity: { x: 0, y: 0 },
      }),
    );

    const outOfBoundsResult = world.stepFixed();
    expect(outOfBoundsResult.outOfBounds).toContain(outBirdId);
    expect(outOfBoundsResult.outOfBounds).not.toContain(atMinId);
    expect(outOfBoundsResult.outOfBounds).not.toContain(atMaxId);
  });
});
