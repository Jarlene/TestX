import Matter from 'matter-js';
import { describe, expect, it } from 'vitest';
import {
  createBirdBody,
  createBlockBody,
  createGroundBody,
  createPigBody,
} from '../../../src/physics/bodies';
import { createPhysicsSnapshot } from '../../../src/physics/snapshot';
import { toMatterAngularVelocity, toMatterVelocity } from '../../../src/physics/units';

describe('物理只读快照 createPhysicsSnapshot', () => {
  it('输出世界单位的位置、速度 m/s、角速度 rad/s 与旋转角 rad', () => {
    const bird = createBirdBody({
      entityId: 'bird-1',
      birdTypeId: 'red',
      position: { x: 5, y: 5 },
    });
    Matter.Body.setVelocity(bird, {
      x: toMatterVelocity(12),
      y: toMatterVelocity(-6),
    });
    Matter.Body.setAngularVelocity(bird, toMatterAngularVelocity(30));

    const block = createBlockBody({
      entityId: 'block-1',
      material: 'wood',
      position: { x: 10, y: 2 },
      width: 2,
      height: 1,
      rotation: 90,
    });

    const pig = createPigBody({
      entityId: 'pig-1',
      pigTypeId: 'small',
      position: { x: 14, y: 0.35 },
    });

    const ground = createGroundBody();

    const snapshot = createPhysicsSnapshot([bird, block, pig, ground], {
      stepIndex: 7,
      substepCount: 4,
    });

    expect(snapshot.stepIndex).toBe(7);
    expect(snapshot.substepCount).toBe(4);
    expect(snapshot.entities).toHaveLength(4);

    const snapBird = snapshot.entities.find((entity) => entity.entityId === 'bird-1');
    expect(snapBird).toBeDefined();
    expect(snapBird?.kind).toBe('bird');
    expect(snapBird?.position).toEqual({ x: 5, y: 5 });
    expect(snapBird?.velocity.x).toBeCloseTo(12, 10);
    expect(snapBird?.velocity.y).toBeCloseTo(-6, 10);
    expect(snapBird?.speed).toBeCloseTo(Math.hypot(12, -6), 10);
    expect(snapBird?.angularVelocity).toBeCloseTo(30, 10);

    const snapBlock = snapshot.entities.find((entity) => entity.entityId === 'block-1');
    expect(snapBlock).toBeDefined();
    expect(snapBlock?.kind).toBe('block');
    expect(snapBlock?.position).toEqual({ x: 10, y: 2 });
    expect(snapBlock?.rotationRad).toBeCloseTo(Math.PI / 2, 12);
    expect(snapBlock?.velocity).toEqual({ x: 0, y: 0 });
    expect(snapBlock?.angularVelocity).toBe(0);

    const snapPig = snapshot.entities.find((entity) => entity.entityId === 'pig-1');
    expect(snapPig).toBeDefined();
    expect(snapPig?.kind).toBe('pig');
    expect(snapPig?.position).toEqual({ x: 14, y: 0.35 });
    expect(snapPig?.velocity).toEqual({ x: 0, y: 0 });

    const snapGround = snapshot.entities.find((entity) => entity.kind === 'ground');
    expect(snapGround).toBeDefined();
    expect(snapGround?.entityId).toBeNull();
    expect(snapGround?.position).toEqual({ x: 10, y: -0.5 });
  });

  it('拒绝缺少物理元数据的刚体并抛出明确错误', () => {
    const rawBody = Matter.Bodies.circle(2, 2, 0.5);

    expect(() => createPhysicsSnapshot([rawBody])).toThrow('Unknown physics body kind: undefined');
  });

  it('默认元数据为 stepIndex=0、substepCount=0，空刚体列表返回空实体数组', () => {
    const snapshot = createPhysicsSnapshot([]);

    expect(snapshot.stepIndex).toBe(0);
    expect(snapshot.substepCount).toBe(0);
    expect(snapshot.entities).toEqual([]);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.entities)).toBe(true);
  });

  it('快照及嵌套字段递归冻结，尝试修改快照不产生效果', () => {
    const bird = createBirdBody({
      entityId: 'bird-frozen',
      birdTypeId: 'blues',
      position: { x: 3, y: 6 },
    });
    Matter.Body.setVelocity(bird, {
      x: toMatterVelocity(10),
      y: toMatterVelocity(0),
    });

    const snapshot = createPhysicsSnapshot([bird], { stepIndex: 1, substepCount: 1 });
    const snapBird = snapshot.entities[0];

    expect(snapBird).toBeDefined();
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.entities)).toBe(true);
    expect(Object.isFrozen(snapBird)).toBe(true);
    expect(Object.isFrozen(snapBird?.position)).toBe(true);
    expect(Object.isFrozen(snapBird?.velocity)).toBe(true);

    const positionWritten = Reflect.set(snapBird?.position as object, 'x', 99);
    const velocityWritten = Reflect.set(snapBird?.velocity as object, 'y', 99);

    expect(positionWritten).toBe(false);
    expect(velocityWritten).toBe(false);
    expect(snapBird?.position).toEqual({ x: 3, y: 6 });
    expect(snapBird?.velocity.x).toBeCloseTo(10, 10);
    expect(snapBird?.velocity.y).toBeCloseTo(0, 10);
    expect(bird.position.x).toBeCloseTo(3, 12);
    expect(bird.position.y).toBeCloseTo(6, 12);
    expect(bird.velocity.x).toBeCloseTo(toMatterVelocity(10), 12);
    expect(bird.velocity.y).toBeCloseTo(0, 12);
  });

  it('快照与刚体不共享引用，后续修改刚体不影响已生成的快照', () => {
    const bird = createBirdBody({
      entityId: 'bird-copy',
      birdTypeId: 'red',
      position: { x: 4, y: 4 },
    });
    Matter.Body.setVelocity(bird, {
      x: toMatterVelocity(20),
      y: toMatterVelocity(-10),
    });

    const snapshot = createPhysicsSnapshot([bird], { stepIndex: 2, substepCount: 2 });
    const snapBird = snapshot.entities[0];

    expect(snapBird).toBeDefined();
    expect(snapBird?.position).not.toBe(bird.position);
    expect(snapBird?.velocity).not.toBe(bird.velocity);

    Matter.Body.setPosition(bird, { x: 9, y: 8 });
    Matter.Body.setVelocity(bird, { x: toMatterVelocity(0), y: toMatterVelocity(0) });

    expect(snapBird?.position).toEqual({ x: 4, y: 4 });
    expect(snapBird?.velocity.x).toBeCloseTo(20, 10);
    expect(snapBird?.velocity.y).toBeCloseTo(-10, 10);
    expect(snapBird?.speed).toBeCloseTo(Math.hypot(20, -10), 10);
  });

  it('生成快照不修改任何刚体的物理状态', () => {
    const block = createBlockBody({
      entityId: 'block-state',
      material: 'stone',
      position: { x: 7, y: 1.5 },
      width: 1,
      height: 2,
      rotation: 30,
    });
    Matter.Body.setVelocity(block, {
      x: toMatterVelocity(4),
      y: toMatterVelocity(-2),
    });
    Matter.Body.setAngularVelocity(block, toMatterAngularVelocity(12));

    const before = {
      x: block.position.x,
      y: block.position.y,
      vx: block.velocity.x,
      vy: block.velocity.y,
      angle: block.angle,
      angularVelocity: block.angularVelocity,
    };

    createPhysicsSnapshot([block], { stepIndex: 5, substepCount: 3 });

    expect(block.position.x).toBe(before.x);
    expect(block.position.y).toBe(before.y);
    expect(block.velocity.x).toBe(before.vx);
    expect(block.velocity.y).toBe(before.vy);
    expect(block.angle).toBe(before.angle);
    expect(block.angularVelocity).toBe(before.angularVelocity);
  });
});
