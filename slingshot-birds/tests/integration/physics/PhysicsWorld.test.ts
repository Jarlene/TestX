import Matter from 'matter-js';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../../src/physics/PhysicsWorld';
import { createFlyingBird, findEntity } from '../../fixtures/physicsFixtures';

const BIRD_FILTER = { group: -1, category: 0x0002, mask: 0xffffffff };
const DEFAULT_FILTER = { group: 0, category: 0x0001, mask: 0xffffffff };

type EngineWithEvents = Matter.Engine & { events?: Record<string, unknown[]> };

function listenerCount(engine: Matter.Engine, eventName: string): number {
  const events = (engine as EngineWithEvents).events;
  return events?.[eventName]?.length ?? 0;
}

function allBodies(world: PhysicsWorld): readonly Matter.Body[] {
  return Matter.Composite.allBodies(world.engine.world);
}

function bodyOf(world: PhysicsWorld, entityId: string): Matter.Body {
  const body = allBodies(world).find(
    (candidate) => (candidate.plugin as { entityId?: string }).entityId === entityId,
  );
  if (body === undefined) {
    throw new Error(`body not found: ${entityId}`);
  }
  return body;
}

describe('PhysicsWorld 世界配置与接口', () => {
  it('世界配置：重力、引擎迭代参数与静态地面符合契约', () => {
    const world = new PhysicsWorld();

    expect(world.engine.gravity.x).toBe(0);
    expect(world.engine.gravity.y).toBe(-1);
    expect(world.engine.gravity.scale).toBeCloseTo(9.8e-6, 15);
    expect(world.engine.enableSleeping).toBe(false);
    expect(world.engine.positionIterations).toBe(10);
    expect(world.engine.velocityIterations).toBe(8);
    expect(world.engine.constraintIterations).toBe(2);

    const grounds = allBodies(world).filter(
      (body) => (body.plugin as { kind?: string }).kind === 'ground',
    );
    expect(grounds).toHaveLength(1);
    const ground = grounds[0];
    expect(ground).toBeDefined();
    if (ground === undefined) {
      throw new Error('ground body missing');
    }
    expect(ground.isStatic).toBe(true);
    expect(ground.position.x).toBeCloseTo(10, 12);
    expect(ground.position.y).toBeCloseTo(-0.5, 12);
    expect(ground.bounds.max.x - ground.bounds.min.x).toBeCloseTo(24, 10);
    expect(ground.bounds.max.y - ground.bounds.min.y).toBeCloseTo(1, 10);
    expect(ground.friction).toBe(0.6);
    expect(ground.frictionStatic).toBe(1.0);
    expect(ground.restitution).toBe(0);
    expect(ground.plugin).toEqual({ kind: 'ground' });
  });

  it('stepFixed 返回 contacts、outOfBounds、substepCount、finalSpeeds，且 getContacts 与之一致', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'bird-step',
        birdType: 'red',
        position: { x: 5, y: 8 },
        velocity: { x: 10, y: 0 },
      }),
    );

    const result = world.stepFixed();

    expect(Array.isArray(result.contacts)).toBe(true);
    expect(Array.isArray(result.outOfBounds)).toBe(true);
    expect(result.substepCount).toBe(1);
    expect(result.finalSpeeds).toBeInstanceOf(Map);
    expect(result.finalSpeeds.get(birdId)).toBeCloseTo(10, 2);
    expect(world.getContacts()).toEqual(result.contacts);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.contacts)).toBe(true);
    expect(Object.isFrozen(result.outOfBounds)).toBe(true);
  });

  it('setVelocity 入参为 m/s，内部按 ÷60 写入 Matter 速度与角速度换算', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'bird-velocity',
        birdType: 'red',
        position: { x: 5, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );

    world.setVelocity(birdId, { x: 22, y: -9.8 });

    const body = bodyOf(world, birdId);
    expect(body.velocity.x).toBeCloseTo(22 / 60, 12);
    expect(body.velocity.y).toBeCloseTo(-9.8 / 60, 12);
    const snapshotBird = findEntity(world.getSnapshot(), birdId);
    expect(snapshotBird.velocity.x).toBeCloseTo(22, 10);
    expect(snapshotBird.velocity.y).toBeCloseTo(-9.8, 10);
    expect(snapshotBird.angularVelocity).toBeCloseTo(0, 12);
  });

  it('addBird 分组与映射正确：鸟 group=-1、默认组 group=0，生成 id 唯一', () => {
    const world = new PhysicsWorld();
    const firstId = world.addBird(
      createFlyingBird({
        birdType: 'blues',
        position: { x: 4, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );
    const secondId = world.addBird(
      createFlyingBird({
        birdType: 'blues',
        position: { x: 4, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );
    const explicitId = world.addBird(
      createFlyingBird({
        id: 'bird-explicit',
        birdType: 'red',
        position: { x: 6, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );
    const blockId = world.addBlock({
      entityId: 'block-1',
      material: 'wood',
      position: { x: 10, y: 8 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    const pigId = world.addPig({
      entityId: 'pig-1',
      pigTypeId: 'small',
      position: { x: 12, y: 8 },
    });

    expect(firstId).not.toBe(secondId);
    expect(explicitId).toBe('bird-explicit');
    expect(blockId).toBe('block-1');
    expect(pigId).toBe('pig-1');

    for (const birdId of [firstId, secondId, explicitId]) {
      const body = bodyOf(world, birdId);
      expect(body.collisionFilter).toEqual(BIRD_FILTER);
      expect(body.plugin).toEqual({ entityId: birdId, kind: 'bird' });
    }
    expect(bodyOf(world, blockId).collisionFilter).toEqual(DEFAULT_FILTER);
    expect(bodyOf(world, blockId).plugin).toEqual({ entityId: 'block-1', kind: 'block' });
    expect(bodyOf(world, pigId).collisionFilter).toEqual(DEFAULT_FILTER);
    expect(bodyOf(world, pigId).plugin).toEqual({ entityId: 'pig-1', kind: 'pig' });

    const dynamicIds = world
      .getDynamicBodies()
      .map((body) => (body.plugin as { entityId?: string }).entityId);
    expect(dynamicIds).toEqual(
      expect.arrayContaining([firstId, secondId, explicitId, 'block-1', 'pig-1']),
    );
    const snapshotIds = world
      .getSnapshot()
      .entities.filter((entity) => entity.kind !== 'ground')
      .map((entity) => entity.entityId);
    expect(snapshotIds).toEqual(
      expect.arrayContaining([firstId, secondId, explicitId, 'block-1', 'pig-1']),
    );
  });

  it('addBird 拒绝未知鸟类型、重复实体 id 与非有限速度', () => {
    const world = new PhysicsWorld();
    world.addBird(
      createFlyingBird({
        id: 'bird-dup',
        birdType: 'red',
        position: { x: 4, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );

    expect(() =>
      world.addBird(
        createFlyingBird({
          id: 'bird-dup',
          birdType: 'red',
          position: { x: 4, y: 8 },
          velocity: { x: 0, y: 0 },
        }),
      ),
    ).toThrow('Entity already exists: bird-dup');
    expect(() =>
      world.addBird(
        createFlyingBird({
          birdType: 'eagle' as 'red',
          position: { x: 4, y: 8 },
          velocity: { x: 0, y: 0 },
        }),
      ),
    ).toThrow('Unknown bird type: eagle');
    expect(() =>
      world.addBird(
        createFlyingBird({
          birdType: 'red',
          position: { x: 4, y: 8 },
          velocity: { x: Number.NaN, y: 0 },
        }),
      ),
    ).toThrow('Velocity must contain finite numbers');
  });

  it('removeEntity 从世界、映射与快照中移除实体，并可重复调用', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'bird-remove',
        birdType: 'red',
        position: { x: 5, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );

    world.removeEntity(birdId);
    world.removeEntity(birdId);

    expect(world.getDynamicBodies()).toHaveLength(0);
    expect(world.getSnapshot().entities.some((entity) => entity.entityId === birdId)).toBe(false);
    expect(() => world.setVelocity(birdId, { x: 1, y: 0 })).toThrow(`Unknown entity: ${birdId}`);
  });

  it('applyImpulses 在原速度上叠加 m/s 冲量并忽略已移除/不存在的实体', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'bird-impulse',
        birdType: 'red',
        position: { x: 5, y: 8 },
        velocity: { x: 10, y: 0 },
      }),
    );

    world.applyImpulses([
      { targetId: birdId, deltaV: { x: 4, y: -2 } },
      { targetId: 'missing-entity', deltaV: { x: 100, y: 100 } },
    ]);

    const snapshotBird = findEntity(world.getSnapshot(), birdId);
    expect(snapshotBird.velocity.x).toBeCloseTo(14, 10);
    expect(snapshotBird.velocity.y).toBeCloseTo(-2, 10);

    world.removeEntity(birdId);
    expect(() => world.applyImpulses([{ targetId: birdId, deltaV: { x: 5, y: 5 } }])).not.toThrow();
  });

  it('重置不重复注册 Matter 监听器，步进前后监听器数量始终为 1', () => {
    const world = new PhysicsWorld();
    expect(listenerCount(world.engine, 'collisionStart')).toBe(1);
    expect(listenerCount(world.engine, 'collisionEnd')).toBe(1);

    for (let step = 0; step < 5; step += 1) {
      world.stepFixed();
      expect(listenerCount(world.engine, 'collisionStart')).toBe(1);
      expect(listenerCount(world.engine, 'collisionEnd')).toBe(1);
    }

    for (let resetCount = 0; resetCount < 3; resetCount += 1) {
      world.reset();
      expect(listenerCount(world.engine, 'collisionStart')).toBe(1);
      expect(listenerCount(world.engine, 'collisionEnd')).toBe(1);
      expect(world.getContacts()).toEqual([]);
      expect(world.getDynamicBodies()).toHaveLength(0);
    }

    const birdId = world.addBird(
      createFlyingBird({
        id: 'bird-after-reset',
        birdType: 'red',
        position: { x: 5, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );
    world.stepFixed();
    expect(listenerCount(world.engine, 'collisionStart')).toBe(1);
    expect(findEntity(world.getSnapshot(), birdId).entityId).toBe('bird-after-reset');
  });

  it('getSnapshot 只读且与刚体状态一致，嵌套字段递归冻结', () => {
    const world = new PhysicsWorld();
    const birdId = world.addBird(
      createFlyingBird({
        id: 'bird-snapshot',
        birdType: 'red',
        position: { x: 4, y: 9 },
        velocity: { x: 8, y: 0 },
      }),
    );

    const snapshot = world.getSnapshot();
    const bird = findEntity(snapshot, birdId);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.entities)).toBe(true);
    expect(Object.isFrozen(bird)).toBe(true);
    expect(Object.isFrozen(bird.position)).toBe(true);
    expect(Object.isFrozen(bird.velocity)).toBe(true);
    expect(bird.position).toEqual({ x: 4, y: 9 });
    expect(bird.velocity.x).toBeCloseTo(8, 10);
    expect(bird.velocity.y).toBeCloseTo(0, 10);
    expect(Reflect.set(bird.position as object, 'x', 99)).toBe(false);
    expect(Reflect.set(bird.velocity as object, 'y', 99)).toBe(false);
    expect(bird.position).toEqual({ x: 4, y: 9 });

    const ground = snapshot.entities.find((entity) => entity.kind === 'ground');
    expect(ground).toBeDefined();
    expect(ground?.entityId).toBeNull();
    expect(ground?.position).toEqual({ x: 10, y: -0.5 });
  });

  it('getRenderSnapshot 输出只读几何快照：位置、旋转、半径与方块尺寸', () => {
    const world = new PhysicsWorld();
    world.addBird(
      createFlyingBird({
        id: 'bird-render',
        birdType: 'red',
        position: { x: 4, y: 8 },
        velocity: { x: 0, y: 0 },
      }),
    );
    world.addBlock({
      entityId: 'block-render',
      material: 'glass',
      position: { x: 8, y: 8 },
      width: 0.3,
      height: 2,
      rotation: 90,
    });
    world.addPig({
      entityId: 'pig-render',
      pigTypeId: 'big',
      position: { x: 12, y: 8 },
    });

    const render = world.getRenderSnapshot();

    expect(Object.isFrozen(render)).toBe(true);
    expect(Object.isFrozen(render.bodies)).toBe(true);
    const bird = render.bodies.find((body) => body.entityId === 'bird-render');
    expect(bird).toMatchObject({
      kind: 'bird',
      radius: 0.35,
      width: null,
      height: null,
      rotationRad: 0,
    });
    expect(bird?.position).toEqual({ x: 4, y: 8 });

    const block = render.bodies.find((body) => body.entityId === 'block-render');
    expect(block).toMatchObject({
      kind: 'block',
      radius: null,
      width: 0.3,
      height: 2,
    });
    expect(block?.position).toEqual({ x: 8, y: 8 });
    expect(block?.rotationRad).toBeCloseTo(Math.PI / 2, 12);

    const pig = render.bodies.find((body) => body.entityId === 'pig-render');
    expect(pig).toMatchObject({ kind: 'pig', radius: 0.5, width: null, height: null });

    const ground = render.bodies.find((body) => body.kind === 'ground');
    expect(ground).toMatchObject({ entityId: null, width: 24, height: 1 });
  });
});
