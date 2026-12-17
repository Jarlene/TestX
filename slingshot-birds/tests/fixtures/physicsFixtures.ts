import type { BirdSpawnSpec } from '../../src/core/abilities';
import { collectDamageEvents, type DamageEntity, type EntityHpView } from '../../src/core/damage';
import type { ExplosionEntity, ExplosionTargetType } from '../../src/core/explosion';
import { getBlockMaterial, getPigType } from '../../src/core/registry';
import type { BirdTypeId, BlockMaterialId, EntityId, PigTypeId, Vec2 } from '../../src/core/types';
import type { PhysicsWorld, StepResult } from '../../src/physics/PhysicsWorld';
import type { ContactStartEvent } from '../../src/physics/contacts';
import type { PhysicsBodySnapshot, PhysicsSnapshot } from '../../src/physics/snapshot';

export const SPEED_POSITION_TOLERANCE = 0.01;
export const CALIBRATION_TOLERANCE = 0.02;
export const DIRECTION_TOLERANCE_DEG = 0.5;
export const DETERMINISM_TOLERANCE = 1e-9;

export function relativeError(actual: number, expected: number): number {
  if (expected === 0) {
    return Math.abs(actual);
  }
  return Math.abs(actual - expected) / Math.abs(expected);
}

export function angleDegOf(velocity: Vec2): number {
  return (Math.atan2(velocity.y, velocity.x) * 180) / Math.PI;
}

export function createFlyingBird(
  overrides: Pick<BirdSpawnSpec, 'birdType' | 'position' | 'velocity'> & {
    readonly id?: EntityId;
    readonly abilityUsed?: boolean;
    readonly isClone?: boolean;
  },
): BirdSpawnSpec {
  return {
    birdType: overrides.birdType,
    position: overrides.position,
    velocity: overrides.velocity,
    abilityUsed: overrides.abilityUsed ?? false,
    isClone: overrides.isClone ?? false,
    state: 'flying',
    ...(overrides.id !== undefined ? { id: overrides.id } : {}),
  };
}

export function findEntity(snapshot: PhysicsSnapshot, entityId: EntityId): PhysicsBodySnapshot {
  const entity = snapshot.entities.find((candidate) => candidate.entityId === entityId);
  if (entity === undefined) {
    throw new Error(`Entity not found in snapshot: ${entityId}`);
  }
  return entity;
}

export function dynamicEntities(snapshot: PhysicsSnapshot): readonly PhysicsBodySnapshot[] {
  return snapshot.entities.filter((entity) => entity.kind !== 'ground');
}

export interface StepUntilResult {
  readonly steps: number;
  readonly allContacts: readonly ContactStartEvent[];
  readonly lastResult: StepResult;
}

export function stepUntilContacts(
  world: PhysicsWorld,
  isDone: (contacts: readonly ContactStartEvent[]) => boolean,
  maxSteps = 180,
): StepUntilResult {
  const allContacts: ContactStartEvent[] = [];
  for (let steps = 1; steps <= maxSteps; steps += 1) {
    const result = world.stepFixed();
    allContacts.push(...result.contacts);
    if (isDone(allContacts)) {
      return { steps, allContacts, lastResult: result };
    }
  }
  throw new Error(`Contact condition not met within ${maxSteps} steps`);
}

export type DamageTargetCategory = 'block' | 'pig';

export interface DamageTargetSpec {
  readonly entityId: EntityId;
  readonly category: DamageTargetCategory;
  readonly type: BlockMaterialId | PigTypeId;
}

function targetSpec(target: DamageTargetSpec): {
  readonly maxHp: number;
  readonly score: number;
  readonly vTh: number;
  readonly k: number;
} {
  if (target.category === 'block') {
    const spec = getBlockMaterial(target.type as BlockMaterialId);
    if (spec === undefined) {
      throw new Error(`Unknown block material: ${target.type}`);
    }
    return spec;
  }
  const spec = getPigType(target.type as PigTypeId);
  if (spec === undefined) {
    throw new Error(`Unknown pig type: ${target.type}`);
  }
  return spec;
}

export function createHpViews(targets: readonly DamageTargetSpec[]): Map<string, EntityHpView> {
  const views = new Map<string, EntityHpView>();
  for (const target of targets) {
    const spec = targetSpec(target);
    views.set(target.entityId, {
      state: target.category === 'block' ? 'intact' : 'alive',
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      outOfBounds: false,
      targetDef: { vTh: spec.vTh, k: spec.k },
    });
  }
  return views;
}

export function createDamageEntities(targets: readonly DamageTargetSpec[]): DamageEntity[] {
  return targets.map((target) => {
    const spec = targetSpec(target);
    return {
      entityId: target.entityId,
      category: target.category,
      state: target.category === 'block' ? 'intact' : 'alive',
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      score: spec.score,
      outOfBounds: false,
    };
  });
}

export function collectDamageTotals(
  contacts: readonly ContactStartEvent[],
  views: ReadonlyMap<string, EntityHpView>,
): Map<EntityId, number> {
  const totals = new Map<EntityId, number>();
  for (const contact of contacts) {
    for (const event of collectDamageEvents(contact, views)) {
      totals.set(event.targetId, (totals.get(event.targetId) ?? 0) + event.amount);
    }
  }
  return totals;
}

export function buildExplosionEntities(
  world: PhysicsWorld,
  targets: readonly DamageTargetSpec[],
): ExplosionEntity[] {
  const snapshot = world.getSnapshot();
  return targets.map((target) => {
    const spec = targetSpec(target);
    const entity = findEntity(snapshot, target.entityId);
    return {
      entityId: target.entityId,
      category: target.category,
      type: target.type as ExplosionTargetType,
      state: target.category === 'block' ? 'intact' : 'alive',
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      score: spec.score,
      outOfBounds: false,
      position: entity.position,
    };
  });
}

export type { BirdTypeId };
