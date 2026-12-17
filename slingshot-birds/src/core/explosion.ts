/**
 * Black bird explosion damage and impulse resolution (AC-10 / TC-013).
 */

import { BOMB_BASE_DAMAGE, BOMB_CENTER_EPSILON, BOMB_IMPULSE_BASE, BOMB_RADIUS } from './constants';
import { applyDamageBatch, type DamageEntity, type DamageEvent } from './damage';
import { BLOCK_MATERIALS, PIG_TYPES } from './registry';
import type { BlockMaterialId, EntityId, PigTypeId, Vec2 } from './types';

export type ExplosionTargetType = BlockMaterialId | PigTypeId;

export interface ExplosionEntity extends DamageEntity {
  readonly type: ExplosionTargetType;
  readonly position: Vec2;
}

export interface ExplosionInput {
  readonly center: Vec2;
  readonly entities: readonly ExplosionEntity[];
  readonly settledEntityIds?: readonly EntityId[];
  readonly pendingDamage?: readonly DamageEvent[];
}

export interface ExplosionImpulse {
  readonly targetId: EntityId;
  readonly deltaV: Vec2;
}

export interface ExplosionBreakdownEntry {
  readonly targetId: EntityId;
  readonly type: ExplosionTargetType;
  readonly distance: number;
  readonly baseDamage: number;
  readonly explosionFactor: number;
  readonly damage: number;
  readonly deltaVMagnitude: number;
}

export interface ExplosionResult {
  readonly damages: readonly DamageEvent[];
  readonly impulses: readonly ExplosionImpulse[];
  readonly removedIds: readonly EntityId[];
  readonly scoreDelta: number;
  readonly breakdown: readonly ExplosionBreakdownEntry[];
}

function explosionFactorFor(entity: ExplosionEntity): number {
  if (entity.category === 'block') {
    return BLOCK_MATERIALS[entity.type as BlockMaterialId].explosionFactor;
  }
  return PIG_TYPES[entity.type as PigTypeId].explosionFactor;
}

function isTerminal(state: DamageEntity['state']): boolean {
  return state === 'destroyed' || state === 'defeated';
}

export function explosionDirection(center: Vec2, target: Vec2): Vec2 {
  const dx = target.x - center.x;
  const dy = target.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d < BOMB_CENTER_EPSILON) {
    return { x: 0, y: 1 };
  }
  return { x: dx / d, y: dy / d };
}

export function computeExplosion(base: ExplosionInput): ExplosionResult {
  const settled = new Set(base.settledEntityIds ?? []);
  const seen = new Set<EntityId>();
  const uniqueEntities: ExplosionEntity[] = [];
  const damages: DamageEvent[] = [];
  const breakdown: ExplosionBreakdownEntry[] = [];
  const imparted: { targetId: EntityId; direction: Vec2; magnitude: number }[] = [];

  for (const entity of base.entities) {
    if (seen.has(entity.entityId)) {
      continue;
    }
    seen.add(entity.entityId);
    uniqueEntities.push(entity);
    if (settled.has(entity.entityId) || isTerminal(entity.state)) {
      continue;
    }

    const d = Math.hypot(entity.position.x - base.center.x, entity.position.y - base.center.y);
    if (d > BOMB_RADIUS) {
      continue;
    }

    const direction = explosionDirection(base.center, entity.position);
    const baseDamage = BOMB_BASE_DAMAGE * (1 - d / BOMB_RADIUS);
    const explosionFactor = explosionFactorFor(entity);
    const damage = Math.floor(baseDamage * explosionFactor);
    const deltaVMagnitude = BOMB_IMPULSE_BASE * (1 - d / BOMB_RADIUS);

    breakdown.push({
      targetId: entity.entityId,
      type: entity.type,
      distance: d,
      baseDamage,
      explosionFactor,
      damage,
      deltaVMagnitude,
    });
    if (damage > 0) {
      damages.push({
        targetId: entity.entityId,
        sourceCategory: 'bird',
        vRel: 0,
        amount: damage,
      });
    }
    if (deltaVMagnitude > 0) {
      imparted.push({ targetId: entity.entityId, direction, magnitude: deltaVMagnitude });
    }
  }

  const commit = applyDamageBatch(uniqueEntities, [...(base.pendingDamage ?? []), ...damages]);
  const removedIds: EntityId[] = [];
  for (const transition of commit.transitions) {
    if (isTerminal(transition.to)) {
      removedIds.push(transition.entityId);
    }
  }
  const removed = new Set(removedIds);

  const impulses: ExplosionImpulse[] = imparted
    .filter((entry) => !removed.has(entry.targetId))
    .map((entry) => ({
      targetId: entry.targetId,
      deltaV: {
        x: entry.direction.x * entry.magnitude,
        y: entry.direction.y * entry.magnitude,
      },
    }));

  return {
    damages,
    impulses,
    removedIds,
    scoreDelta: commit.scoreDelta,
    breakdown,
  };
}
