import Matter from 'matter-js';
import { describe, expect, it } from 'vitest';
import {
  createBirdBody,
  createBlockBody,
  createGroundBody,
  createPigBody,
} from '../../../src/physics/bodies';
import { createContactCollector } from '../../../src/physics/contacts';
import type { ContactCollector, ContactStartEvent } from '../../../src/physics/contacts';
import { toMatterVelocity } from '../../../src/physics/units';

function createZeroGravityEngine(): Matter.Engine {
  const engine = Matter.Engine.create();
  engine.gravity.x = 0;
  engine.gravity.y = 0;
  engine.gravity.scale = 0;
  return engine;
}

function expectSingleEvent(events: readonly ContactStartEvent[]): ContactStartEvent {
  expect(events).toHaveLength(1);
  const event = events[0];
  if (event === undefined) {
    throw new Error('expected exactly one contact event');
  }
  return event;
}

function stepUntilFirstContact(
  collector: ContactCollector,
  substepCount: number,
  startStepIndex = 0,
  maxSteps = 12,
): { readonly hitStepIndex: number; readonly events: readonly ContactStartEvent[] } {
  for (let offset = 0; offset < maxSteps; offset += 1) {
    const stepIndex = startStepIndex + offset;
    const events = collector.step(stepIndex, substepCount);
    if (events.length > 0) {
      return { hitStepIndex: stepIndex, events };
    }
  }
  return { hitStepIndex: -1, events: [] };
}

function createBirdAndBlockEngine(order: 'bird-first' | 'block-first' = 'bird-first'): {
  readonly engine: Matter.Engine;
  readonly bird: Matter.Body;
  readonly block: Matter.Body;
} {
  const engine = createZeroGravityEngine();
  const bird = createBirdBody({
    entityId: 'bird-1',
    birdTypeId: 'red',
    position: { x: 5, y: 5 },
  });
  const block = createBlockBody({
    entityId: 'block-wood-1',
    material: 'wood',
    position: { x: 6, y: 5 },
    width: 1,
    height: 1,
    rotation: 0,
  });
  const bodies = order === 'bird-first' ? [bird, block] : [block, bird];
  Matter.Composite.add(engine.world, bodies);
  Matter.Body.setVelocity(bird, { x: toMatterVelocity(10), y: 0 });
  return { engine, bird, block };
}

type EngineWithEvents = Matter.Engine & { events?: Record<string, unknown[]> };

function listenerCount(engine: Matter.Engine, eventName: string): number {
  const events = (engine as EngineWithEvents).events;
  return events?.[eventName]?.length ?? 0;
}

describe('物理接触事件采集 contacts', () => {
  it.each([1, 4])(
    'substepCount=%i 下 10 m/s 鸟-木块接触产出事件且 v_rel≈10.0±0.1',
    (substepCount) => {
      const { engine } = createBirdAndBlockEngine();
      const collector = createContactCollector(engine);

      const { hitStepIndex, events } = stepUntilFirstContact(collector, substepCount);

      expect(hitStepIndex).toBeGreaterThanOrEqual(0);
      const event = expectSingleEvent(events);
      expect(Math.abs(event.vRel - 10)).toBeLessThanOrEqual(0.1);
      expect(event.stepIndex).toBe(hitStepIndex);
      expect(event.substepIndex).toBeGreaterThanOrEqual(0);
      expect(event.substepIndex).toBeLessThan(substepCount);
      expect(event.a).toEqual({ entityId: 'bird-1', category: 'bird' });
      expect(event.b).toEqual({ entityId: 'block-wood-1', category: 'block' });
      expect(event.pairKey).toBe('bird-1|block-wood-1');
      expect(event.normal.x).toBeCloseTo(1, 6);
      expect(event.normal.y).toBeCloseTo(0, 6);
      expect(Math.hypot(event.normal.x, event.normal.y)).toBeCloseTo(1, 6);
      expect(Number.isFinite(event.point.x)).toBe(true);
      expect(Number.isFinite(event.point.y)).toBe(true);
    },
  );

  it('ContactStartEvent 字段完整：a/b 排序稳定、pairKey 排序、法线由 a 指向 b、接触点与 vRel 正确', () => {
    const engine = createZeroGravityEngine();
    const bird = createBirdBody({
      entityId: 'z-bird',
      birdTypeId: 'red',
      position: { x: 5, y: 5 },
    });
    const block = createBlockBody({
      entityId: 'a-block',
      material: 'wood',
      position: { x: 6, y: 5 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    Matter.Composite.add(engine.world, [bird, block]);
    Matter.Body.setVelocity(bird, { x: toMatterVelocity(10), y: 0 });
    const collector = createContactCollector(engine);

    const { hitStepIndex, events } = stepUntilFirstContact(collector, 1);

    expect(hitStepIndex).toBeGreaterThanOrEqual(0);
    const event = expectSingleEvent(events);
    expect(event.a).toEqual({ entityId: 'a-block', category: 'block' });
    expect(event.b).toEqual({ entityId: 'z-bird', category: 'bird' });
    expect(event.pairKey).toBe('a-block|z-bird');
    expect(event.vRel).toBeCloseTo(10, 1);
    expect(event.normal.x).toBeCloseTo(-1, 6);
    expect(event.normal.y).toBeCloseTo(0, 6);
    expect(Math.hypot(event.normal.x, event.normal.y)).toBeCloseTo(1, 6);
    expect(Number.isFinite(event.point.x)).toBe(true);
    expect(Number.isFinite(event.point.y)).toBe(true);
    expect(event.point.x).toBeGreaterThan(5.2);
    expect(event.point.x).toBeLessThan(6.2);
    expect(event.point.y).toBeGreaterThan(4.4);
    expect(event.point.y).toBeLessThan(5.6);
  });

  it('鸟-地面等非受击对仍产出事件，地面使用 category=ground 且无 entityId', () => {
    const engine = createZeroGravityEngine();
    const bird = createBirdBody({
      entityId: 'bird-ground-1',
      birdTypeId: 'red',
      position: { x: 10, y: 0.5 },
    });
    const ground = createGroundBody();
    Matter.Composite.add(engine.world, [bird, ground]);
    Matter.Body.setVelocity(bird, { x: 0, y: toMatterVelocity(-10) });
    const collector = createContactCollector(engine);

    const { hitStepIndex, events } = stepUntilFirstContact(collector, 1);

    expect(hitStepIndex).toBeGreaterThanOrEqual(0);
    const event = expectSingleEvent(events);
    expect(event.a).toEqual({ entityId: 'bird-ground-1', category: 'bird' });
    expect(event.b).toEqual({ category: 'ground' });
    expect(event.b.entityId).toBeUndefined();
    expect(event.pairKey).toBe('bird-ground-1|ground');
    expect(Math.abs(event.vRel - 10)).toBeLessThanOrEqual(0.1);
    expect(event.normal.x).toBeCloseTo(0, 6);
    expect(event.normal.y).toBeCloseTo(-1, 6);
    expect(Number.isFinite(event.point.x)).toBe(true);
    expect(Number.isFinite(event.point.y)).toBe(true);
    expect(event.point.x).toBeCloseTo(10, 1);
    expect(event.point.y).toBeGreaterThan(-0.5);
    expect(event.point.y).toBeLessThan(0.5);
  });

  it('猪-猪等非受击对仍产出事件且 pairKey 按实体排序', () => {
    const engine = createZeroGravityEngine();
    const pigA = createPigBody({
      entityId: 'pig-a',
      pigTypeId: 'small',
      position: { x: 8, y: 5 },
    });
    const pigB = createPigBody({
      entityId: 'pig-b',
      pigTypeId: 'small',
      position: { x: 8.85, y: 5 },
    });
    Matter.Composite.add(engine.world, [pigA, pigB]);
    Matter.Body.setVelocity(pigA, { x: toMatterVelocity(10), y: 0 });
    const collector = createContactCollector(engine);

    const { hitStepIndex, events } = stepUntilFirstContact(collector, 1);

    expect(hitStepIndex).toBeGreaterThanOrEqual(0);
    const event = expectSingleEvent(events);
    expect(event.a).toEqual({ entityId: 'pig-a', category: 'pig' });
    expect(event.b).toEqual({ entityId: 'pig-b', category: 'pig' });
    expect(event.pairKey).toBe('pig-a|pig-b');
    expect(Math.abs(event.vRel - 10)).toBeLessThanOrEqual(0.1);
    expect(event.normal.x).toBeCloseTo(1, 6);
    expect(event.normal.y).toBeCloseTo(0, 6);
  });

  it('同一 pairKey 持续接触不重复产出事件', () => {
    const { engine } = createBirdAndBlockEngine();
    const collector = createContactCollector(engine);

    const first = stepUntilFirstContact(collector, 1);
    expect(first.events).toHaveLength(1);
    const total: ContactStartEvent[] = [...first.events];

    for (let offset = 1; offset <= 6; offset += 1) {
      total.push(...collector.step(first.hitStepIndex + offset, 1));
    }

    expect(total).toHaveLength(1);
    expect(total.filter((event) => event.pairKey === 'bird-1|block-wood-1')).toHaveLength(1);
  });

  it('分离后再次接触产生新的接触事件', () => {
    const { engine, bird, block } = createBirdAndBlockEngine();
    const collector = createContactCollector(engine);

    const first = stepUntilFirstContact(collector, 1);
    const firstEvent = expectSingleEvent(first.events);

    Matter.Body.setPosition(bird, { x: -20, y: 5 });
    Matter.Body.setVelocity(bird, { x: 0, y: 0 });
    Matter.Body.setPosition(block, { x: 20, y: 5 });
    Matter.Body.setVelocity(block, { x: 0, y: 0 });
    const separated = collector.step(first.hitStepIndex + 1, 1);
    expect(separated).toEqual([]);

    Matter.Body.setPosition(bird, { x: 5, y: 5 });
    Matter.Body.setPosition(block, { x: 6, y: 5 });
    Matter.Body.setVelocity(bird, { x: toMatterVelocity(10), y: 0 });
    Matter.Body.setVelocity(block, { x: 0, y: 0 });
    const second = stepUntilFirstContact(collector, 1, first.hitStepIndex + 2);

    expect(second.hitStepIndex).toBeGreaterThan(first.hitStepIndex);
    const secondEvent = expectSingleEvent(second.events);
    expect(secondEvent.pairKey).toBe(firstEvent.pairKey);
    expect(secondEvent.pairKey).toBe('bird-1|block-wood-1');
    expect(secondEvent.stepIndex).toBe(second.hitStepIndex);
    expect(Math.abs(secondEvent.vRel - 10)).toBeLessThanOrEqual(0.1);
  });

  it('反复 step 不重复注册 Matter 事件监听', () => {
    const { engine } = createBirdAndBlockEngine();
    expect(listenerCount(engine, 'collisionStart')).toBe(0);
    expect(listenerCount(engine, 'collisionEnd')).toBe(0);

    const collector = createContactCollector(engine);
    expect(listenerCount(engine, 'collisionStart')).toBe(1);
    expect(listenerCount(engine, 'collisionEnd')).toBe(1);

    const seen: ContactStartEvent[] = [];
    for (let stepIndex = 0; stepIndex < 10; stepIndex += 1) {
      seen.push(...collector.step(stepIndex, 1));
      expect(listenerCount(engine, 'collisionStart')).toBe(1);
      expect(listenerCount(engine, 'collisionEnd')).toBe(1);
    }

    expect(seen).toHaveLength(1);
  });
});
