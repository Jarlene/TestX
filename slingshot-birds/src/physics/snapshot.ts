/**
 * Read-only physics snapshot builder for the physics adapter layer.
 */

import type Matter from 'matter-js';
import type { EntityId, Vec2 } from '../core/types';
import { fromMatterAngularVelocity, fromMatterVelocity, matterAngleToRotationRad } from './units';

export type PhysicsEntityKind = 'bird' | 'pig' | 'block' | 'ground';

export interface PhysicsBodySnapshot {
  readonly entityId: EntityId | null;
  readonly kind: PhysicsEntityKind;
  readonly position: Vec2;
  readonly velocity: Vec2;
  readonly speed: number;
  readonly angularVelocity: number;
  readonly rotationRad: number;
}

export interface PhysicsSnapshotMeta {
  readonly stepIndex?: number;
  readonly substepCount?: number;
}

export interface PhysicsSnapshot {
  readonly stepIndex: number;
  readonly substepCount: number;
  readonly entities: readonly PhysicsBodySnapshot[];
}

interface BodyPluginMeta {
  readonly entityId?: EntityId;
  readonly kind: PhysicsEntityKind;
}

const BODY_KINDS: readonly PhysicsEntityKind[] = ['bird', 'pig', 'block', 'ground'];

function toBodySnapshot(body: Matter.Body): PhysicsBodySnapshot {
  const plugin = (body.plugin ?? {}) as BodyPluginMeta;
  if (!BODY_KINDS.includes(plugin.kind)) {
    throw new Error(`Unknown physics body kind: ${String(plugin.kind)}`);
  }
  const velocity: Vec2 = Object.freeze({
    x: fromMatterVelocity(body.velocity.x),
    y: fromMatterVelocity(body.velocity.y),
  });
  return Object.freeze({
    entityId: plugin.kind === 'ground' ? null : (plugin.entityId ?? null),
    kind: plugin.kind,
    position: Object.freeze({ x: body.position.x, y: body.position.y }),
    velocity,
    speed: Math.hypot(velocity.x, velocity.y),
    angularVelocity: fromMatterAngularVelocity(body.angularVelocity),
    rotationRad: matterAngleToRotationRad(body.angle),
  });
}

export function createPhysicsSnapshot(
  bodies: readonly Matter.Body[],
  meta: PhysicsSnapshotMeta = {},
): PhysicsSnapshot {
  const entities = Object.freeze(bodies.map(toBodySnapshot));
  return Object.freeze({
    stepIndex: meta.stepIndex ?? 0,
    substepCount: meta.substepCount ?? 0,
    entities,
  });
}
