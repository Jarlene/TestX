/**
 * Contact event collection and pre-substep velocity snapshots for the physics
 * adapter layer.
 *
 * Contract:
 * - `createContactCollector` registers exactly one `collisionStart` listener and
 *   exactly one `collisionEnd` listener on the given Matter engine. `step` never
 *   registers additional listeners; `dispose` removes the listeners again.
 * - `step(stepIndex, substepCount, deltaMs)` splits the step into `substepCount`
 *   substeps and calls `Matter.Engine.update` once per substep with
 *   `deltaMs / substepCount`. Before every `Engine.update` it snapshots all body
 *   velocities (converted to m/s via `fromMatterVelocity`).
 * - Every `collisionStart` pair produces a `ContactStartEvent`, except when the
 *   same pair is already continuously in contact; `collisionEnd` clears that state
 *   so a later re-contact produces a new event.
 * - Pair actors are canonical: `a` is the actor with the smaller identity key
 *   (`entityId ?? category`), ties broken by category. `pairKey` is
 *   `${key(a)}|${key(b)}` in ascending key order. Ground bodies have no
 *   `entityId` and use `category: 'ground'`.
 * - `vRel = abs(dot(prevVelocity[a] - prevVelocity[b], normal))` in m/s using the
 *   pre-substep velocity snapshot. `normal` is a unit vector pointing from `a`
 *   toward `b`. `point` is the contact support point.
 */

import Matter from 'matter-js';
import { FIXED_DT_MS } from '../core/constants';
import type { EntityCategory, EntityId, Vec2 } from '../core/types';
import { fromMatterVelocity } from './units';

export interface ContactActor {
  readonly entityId?: EntityId;
  readonly category: EntityCategory;
}

export interface ContactStartEvent {
  readonly stepIndex: number;
  readonly substepIndex: number;
  readonly pairKey: string;
  readonly a: ContactActor;
  readonly b: ContactActor;
  readonly vRel: number;
  readonly normal: Vec2;
  readonly point: Vec2;
}

export interface ContactCollector {
  step(stepIndex: number, substepCount: number, deltaMs?: number): readonly ContactStartEvent[];
  dispose(): void;
}

interface BodyPluginMeta {
  readonly entityId?: EntityId;
  readonly kind: EntityCategory;
}

interface CollisionWithSupportCount extends Matter.Collision {
  readonly supportCount?: number;
}

interface OrderedActors {
  readonly a: ContactActor;
  readonly b: ContactActor;
  readonly swapped: boolean;
}

function identityKey(actor: ContactActor): string {
  return actor.entityId ?? actor.category;
}

function compareActors(x: ContactActor, y: ContactActor): number {
  const keyX = identityKey(x);
  const keyY = identityKey(y);
  if (keyX < keyY) return -1;
  if (keyX > keyY) return 1;
  if (x.category < y.category) return -1;
  if (x.category > y.category) return 1;
  return 0;
}

function orderActors(actorA: ContactActor, actorB: ContactActor): OrderedActors {
  if (compareActors(actorA, actorB) <= 0) {
    return { a: actorA, b: actorB, swapped: false };
  }
  return { a: actorB, b: actorA, swapped: true };
}

function normalize(vector: Vec2): Vec2 {
  const length = Math.hypot(vector.x, vector.y);
  if (length === 0) {
    return { x: 0, y: 0 };
  }
  return { x: vector.x / length, y: vector.y / length };
}

function contactPoint(collision: Matter.Collision): Vec2 {
  const supports = collision.supports;
  const supportCount = (collision as CollisionWithSupportCount).supportCount ?? supports.length;
  const valid = supports.slice(0, supportCount).filter((support) => support != null);
  if (valid.length === 0) {
    return { x: 0, y: 0 };
  }
  let x = 0;
  let y = 0;
  for (const support of valid) {
    x += support.x;
    y += support.y;
  }
  return { x: x / valid.length, y: y / valid.length };
}

function snapshotVelocities(engine: Matter.Engine): Map<number, Vec2> {
  const velocities = new Map<number, Vec2>();
  for (const body of Matter.Composite.allBodies(engine.world)) {
    velocities.set(body.id, {
      x: fromMatterVelocity(body.velocity.x),
      y: fromMatterVelocity(body.velocity.y),
    });
  }
  return velocities;
}

export function toContactActor(body: Matter.Body): ContactActor {
  const plugin = body.plugin as BodyPluginMeta;
  if (plugin.entityId === undefined) {
    return { category: plugin.kind };
  }
  return { entityId: plugin.entityId, category: plugin.kind };
}

export function pairKeyOf(a: ContactActor, b: ContactActor): string {
  const { a: first, b: second } = orderActors(a, b);
  return `${identityKey(first)}|${identityKey(second)}`;
}

export function createContactCollector(engine: Matter.Engine): ContactCollector {
  const activePairs = new Set<string>();
  let currentStepIndex = 0;
  let currentSubstepIndex = 0;
  let stepEvents: ContactStartEvent[] = [];
  let prevVelocities = new Map<number, Vec2>();

  function velocityOf(body: Matter.Body): Vec2 {
    return prevVelocities.get(body.id) ?? { x: 0, y: 0 };
  }

  function onCollisionStart(event: Matter.IEventCollision<Matter.Engine>): void {
    for (const pair of event.pairs) {
      const actorA = toContactActor(pair.bodyA);
      const actorB = toContactActor(pair.bodyB);
      const { a, b, swapped } = orderActors(actorA, actorB);
      const pairKey = `${identityKey(a)}|${identityKey(b)}`;
      if (activePairs.has(pairKey)) {
        continue;
      }
      activePairs.add(pairKey);

      const aBody = swapped ? pair.bodyB : pair.bodyA;
      const bBody = swapped ? pair.bodyA : pair.bodyB;
      const rawNormal = pair.collision.normal;
      // Matter's collision normal points from bodyB toward bodyA.
      const orientation = swapped ? 1 : -1;
      const normal = normalize({
        x: rawNormal.x * orientation,
        y: rawNormal.y * orientation,
      });
      const velocityA = velocityOf(aBody);
      const velocityB = velocityOf(bBody);
      const vRel = Math.abs(
        (velocityA.x - velocityB.x) * normal.x + (velocityA.y - velocityB.y) * normal.y,
      );

      stepEvents.push({
        stepIndex: currentStepIndex,
        substepIndex: currentSubstepIndex,
        pairKey,
        a,
        b,
        vRel,
        normal,
        point: contactPoint(pair.collision),
      });
    }
  }

  function onCollisionEnd(event: Matter.IEventCollision<Matter.Engine>): void {
    for (const pair of event.pairs) {
      activePairs.delete(pairKeyOf(toContactActor(pair.bodyA), toContactActor(pair.bodyB)));
    }
  }

  Matter.Events.on(engine, 'collisionStart', onCollisionStart);
  Matter.Events.on(engine, 'collisionEnd', onCollisionEnd);

  return {
    step(stepIndex, substepCount, deltaMs = FIXED_DT_MS) {
      stepEvents = [];
      const substepDelta = deltaMs / substepCount;
      for (let substepIndex = 0; substepIndex < substepCount; substepIndex += 1) {
        currentStepIndex = stepIndex;
        currentSubstepIndex = substepIndex;
        prevVelocities = snapshotVelocities(engine);
        Matter.Engine.update(engine, substepDelta);
      }
      return stepEvents;
    },
    dispose() {
      Matter.Events.off(engine, 'collisionStart', onCollisionStart);
      Matter.Events.off(engine, 'collisionEnd', onCollisionEnd);
    },
  };
}
