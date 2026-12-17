import { describe, expect, it } from 'vitest';
import { FIXED_DT_MS, MAX_STRETCH, TRAJECTORY_DT } from '../../../src/core/constants';
import { computeKeyboardAim } from '../../../src/core/keyboardAim';
import { predictTrajectory } from '../../../src/core/trajectory';
import { PhysicsWorld } from '../../../src/physics/PhysicsWorld';
import type { ContactStartEvent } from '../../../src/physics/contacts';
import {
  DETERMINISM_TOLERANCE,
  SPEED_POSITION_TOLERANCE,
  createFlyingBird,
  findEntity,
  relativeError,
} from '../../fixtures/physicsFixtures';

const TICKS_PER_SECOND = 60;

describe('物理标定 PHYS-01 ~ PHYS-02 / PHYS-10 ~ PHYS-11', () => {
  it.each([
    { substeps: 1, expectedDisplacement: 4.9817, driverSpeed: null },
    { substeps: 2, expectedDisplacement: 4.9408, driverSpeed: 13 },
    { substeps: 4, expectedDisplacement: 4.9204, driverSpeed: 40 },
  ])(
    'PHYS-01 自由落体 1.0 s：n=$substeps 时末速度 9.8 m/s ±1%、位移 $expectedDisplacement ±1%',
    ({ substeps, expectedDisplacement, driverSpeed }) => {
      const world = new PhysicsWorld();
      const fallerId = world.addBird(
        createFlyingBird({
          id: 'faller',
          birdType: 'red',
          position: { x: 5, y: 10 },
          velocity: { x: 0, y: 0 },
        }),
      );
      if (driverSpeed !== null) {
        world.addBird(
          createFlyingBird({
            id: `substep-driver-${substeps}`,
            birdType: 'red',
            position: { x: driverSpeed === 40 ? -8 : -3, y: 13 },
            velocity: { x: driverSpeed, y: 0 },
          }),
        );
      }

      const substepCounts: number[] = [];
      let lastResult = world.stepFixed();
      substepCounts.push(lastResult.substepCount);
      for (let tick = 1; tick < TICKS_PER_SECOND; tick += 1) {
        lastResult = world.stepFixed();
        substepCounts.push(lastResult.substepCount);
      }

      expect(substepCounts.every((count) => count === substeps)).toBe(true);
      expect(lastResult.substepCount).toBe(substeps);

      const faller = findEntity(world.getSnapshot(), fallerId);
      const finalSpeed = faller.speed;
      const displacement = 10 - faller.position.y;

      expect(relativeError(finalSpeed, 9.8)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
      expect(relativeError(Math.abs(faller.velocity.y), 9.8)).toBeLessThanOrEqual(
        SPEED_POSITION_TOLERANCE,
      );
      expect(relativeError(displacement, expectedDisplacement)).toBeLessThanOrEqual(
        SPEED_POSITION_TOLERANCE,
      );
      const reportedSpeed = lastResult.finalSpeeds.get(fallerId);
      expect(reportedSpeed).toBeDefined();
      expect(relativeError(reportedSpeed ?? Number.NaN, 9.8)).toBeLessThanOrEqual(
        SPEED_POSITION_TOLERANCE,
      );
    },
  );

  it('PHYS-02 初速 (22,0) m/s：水平位移 22.000 m ±1%、末速度 (22,-9.8) ±1%', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'projectile',
        birdType: 'red',
        position: { x: 0, y: 10 },
        velocity: { x: 22, y: 0 },
      }),
    );

    let lastResult = world.stepFixed();
    for (let tick = 1; tick < TICKS_PER_SECOND; tick += 1) {
      lastResult = world.stepFixed();
    }

    const bird = findEntity(world.getSnapshot(), birdId);
    const horizontalDisplacement = bird.position.x - 0;

    expect(lastResult.substepCount).toBeGreaterThanOrEqual(2);
    expect(lastResult.substepCount).toBeLessThanOrEqual(4);
    expect(relativeError(horizontalDisplacement, 22.0)).toBeLessThanOrEqual(
      SPEED_POSITION_TOLERANCE,
    );
    expect(relativeError(bird.velocity.x, 22)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
    expect(relativeError(bird.velocity.y, -9.8)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
  });

  it('PHYS-10 拉伸 2.0 的轨迹预测：24 点逐点误差 ≤1e-6 且 t0=p0', () => {
    const aim = computeKeyboardAim({ angleDeg: 45, power: 100 });

    expect(aim.stretch).toBeCloseTo(MAX_STRETCH, 12);
    expect(aim.stretch).toBeCloseTo(2.0, 12);

    const points = predictTrajectory(aim.position, aim.velocity, aim.stretch);

    expect(points).toHaveLength(24);
    expect(points[0]).toEqual(aim.position);
    for (let index = 0; index < points.length; index += 1) {
      const t = index * TRAJECTORY_DT;
      const expectedX = aim.position.x + aim.velocity.x * t;
      const expectedY = aim.position.y + aim.velocity.y * t + 0.5 * -9.8 * t * t;
      const point = points[index];
      if (point === undefined) {
        throw new Error(`trajectory point missing: ${index}`);
      }
      expect(Math.abs(point.x - expectedX)).toBeLessThanOrEqual(1e-6);
      expect(Math.abs(point.y - expectedY)).toBeLessThanOrEqual(1e-6);
    }
  });

  it('PHYS-11 两次运行结果一致：位置、速度与接触事件浮点差异 ≤1e-9', () => {
    interface TickRecord {
      readonly positions: Readonly<Record<string, { x: number; y: number }>>;
      readonly velocities: Readonly<Record<string, { x: number; y: number }>>;
      readonly contacts: readonly Pick<
        ContactStartEvent,
        'stepIndex' | 'substepIndex' | 'pairKey' | 'vRel'
      >[];
    }

    function run(): TickRecord[] {
      const world = new PhysicsWorld();
      world.addBird(
        createFlyingBird({
          id: 'determinism-bird',
          birdType: 'red',
          position: { x: 5, y: 10 },
          velocity: { x: 22, y: 0 },
        }),
      );
      world.addBlock({
        entityId: 'determinism-glass',
        material: 'glass',
        position: { x: 8, y: 10 },
        width: 0.3,
        height: 1,
        rotation: 0,
      });

      const records: TickRecord[] = [];
      for (let tick = 0; tick < 40; tick += 1) {
        const result = world.stepFixed();
        const snapshot = world.getSnapshot();
        const positions: Record<string, { x: number; y: number }> = {};
        const velocities: Record<string, { x: number; y: number }> = {};
        for (const entity of snapshot.entities) {
          if (entity.entityId === null) {
            continue;
          }
          positions[entity.entityId] = {
            x: entity.position.x,
            y: entity.position.y,
          };
          velocities[entity.entityId] = {
            x: entity.velocity.x,
            y: entity.velocity.y,
          };
        }
        records.push({
          positions,
          velocities,
          contacts: result.contacts.map((contact) => ({
            stepIndex: contact.stepIndex,
            substepIndex: contact.substepIndex,
            pairKey: contact.pairKey,
            vRel: contact.vRel,
          })),
        });
      }
      return records;
    }

    const firstRun = run();
    const secondRun = run();

    expect(firstRun).toHaveLength(secondRun.length);
    expect(firstRun.some((record) => record.contacts.length > 0)).toBe(true);

    for (let tick = 0; tick < firstRun.length; tick += 1) {
      const first = firstRun[tick];
      const second = secondRun[tick];
      if (first === undefined || second === undefined) {
        throw new Error(`run record missing at tick ${tick}`);
      }
      expect(Object.keys(first.positions).sort()).toEqual(Object.keys(second.positions).sort());
      for (const entityId of Object.keys(first.positions)) {
        const firstPosition = first.positions[entityId];
        const secondPosition = second.positions[entityId];
        const firstVelocity = first.velocities[entityId];
        const secondVelocity = second.velocities[entityId];
        if (
          firstPosition === undefined ||
          secondPosition === undefined ||
          firstVelocity === undefined ||
          secondVelocity === undefined
        ) {
          throw new Error(`entity record missing: ${entityId}`);
        }
        expect(Math.abs(firstPosition.x - secondPosition.x)).toBeLessThanOrEqual(
          DETERMINISM_TOLERANCE,
        );
        expect(Math.abs(firstPosition.y - secondPosition.y)).toBeLessThanOrEqual(
          DETERMINISM_TOLERANCE,
        );
        expect(Math.abs(firstVelocity.x - secondVelocity.x)).toBeLessThanOrEqual(
          DETERMINISM_TOLERANCE,
        );
        expect(Math.abs(firstVelocity.y - secondVelocity.y)).toBeLessThanOrEqual(
          DETERMINISM_TOLERANCE,
        );
      }
      expect(first.contacts).toHaveLength(second.contacts.length);
      for (let index = 0; index < first.contacts.length; index += 1) {
        const firstContact = first.contacts[index];
        const secondContact = second.contacts[index];
        if (firstContact === undefined || secondContact === undefined) {
          throw new Error(`contact missing at tick ${tick} index ${index}`);
        }
        expect(firstContact.stepIndex).toBe(secondContact.stepIndex);
        expect(firstContact.substepIndex).toBe(secondContact.substepIndex);
        expect(firstContact.pairKey).toBe(secondContact.pairKey);
        expect(Math.abs(firstContact.vRel - secondContact.vRel)).toBeLessThanOrEqual(
          DETERMINISM_TOLERANCE,
        );
      }
    }

    expect(FIXED_DT_MS).toBeCloseTo(16.6667, 6);
  });
});
