/**
 * Pure contact damage rules: damage formula, contact matrix collection and
 * batch commit with accumulated state transition and single scoring.
 */

import type { EntityCategory, EntityId, Vec2 } from './types';

export type DamageableCategory = 'pig' | 'block';

export type DamageEntityState = 'alive' | 'defeated' | 'intact' | 'damaged' | 'destroyed';

export interface DamageTargetDef {
  readonly vTh: number;
  readonly k: number;
}

export interface DamageContactActor {
  readonly entityId?: EntityId;
  readonly category: EntityCategory;
}

export interface ContactStartEvent {
  readonly stepIndex: number;
  readonly substepIndex: number;
  readonly pairKey: string;
  readonly a: DamageContactActor;
  readonly b: DamageContactActor;
  readonly vRel: number;
  readonly normal: Vec2;
  readonly point: Vec2;
}

export interface EntityHpView {
  readonly state: DamageEntityState;
  readonly hp: number;
  readonly maxHp: number;
  readonly outOfBounds: boolean;
  readonly targetDef: DamageTargetDef;
}

export interface DamageEvent {
  readonly targetId: EntityId;
  readonly sourceCategory: EntityCategory;
  readonly vRel: number;
  readonly amount: number;
}

export interface DamageEntity {
  readonly entityId: EntityId;
  readonly category: DamageableCategory;
  readonly state: DamageEntityState;
  readonly hp: number;
  readonly maxHp: number;
  readonly score: number;
  readonly outOfBounds: boolean;
}

export interface EntityTransition {
  readonly entityId: EntityId;
  readonly from: DamageEntityState;
  readonly to: DamageEntityState;
  readonly hp: number;
  readonly maxHp: number;
  readonly scoreDelta: number;
}

export interface DamageCommitResult {
  readonly entities: readonly DamageEntity[];
  readonly transitions: readonly EntityTransition[];
  readonly scoreDelta: number;
}

const SOURCE_MULTIPLIER: Readonly<Record<EntityCategory, number>> = {
  bird: 1.5,
  block: 1.0,
  pig: 1.0,
  ground: 0.5,
};

function isDamageableCategory(category: EntityCategory): category is DamageableCategory {
  return category === 'pig' || category === 'block';
}

function isTerminalState(state: DamageEntityState): boolean {
  return state === 'destroyed' || state === 'defeated';
}

interface ResolvedTarget {
  readonly entityId: EntityId;
  readonly view: EntityHpView;
}

function resolveTarget(
  actor: DamageContactActor,
  hpSnapshot: ReadonlyMap<string, EntityHpView>,
): ResolvedTarget | undefined {
  if (!isDamageableCategory(actor.category) || actor.entityId === undefined) {
    return undefined;
  }
  const view = hpSnapshot.get(actor.entityId);
  if (view === undefined || view.outOfBounds || isTerminalState(view.state)) {
    return undefined;
  }
  return { entityId: actor.entityId, view };
}

export function computeContactDamage(
  vRel: number,
  targetDef: DamageTargetDef,
  sourceCategory: EntityCategory,
): number {
  return Math.floor(
    Math.max(0, vRel - targetDef.vTh) * targetDef.k * SOURCE_MULTIPLIER[sourceCategory],
  );
}

export function collectDamageEvents(
  contact: ContactStartEvent,
  hpSnapshot: ReadonlyMap<string, EntityHpView>,
): DamageEvent[] {
  const events: DamageEvent[] = [];
  const pairs: readonly { actor: DamageContactActor; source: DamageContactActor }[] = [
    { actor: contact.a, source: contact.b },
    { actor: contact.b, source: contact.a },
  ];
  for (const { actor, source } of pairs) {
    const target = resolveTarget(actor, hpSnapshot);
    if (target === undefined) {
      continue;
    }
    const amount = computeContactDamage(contact.vRel, target.view.targetDef, source.category);
    if (amount <= 0) {
      continue;
    }
    events.push({
      targetId: target.entityId,
      sourceCategory: source.category,
      vRel: contact.vRel,
      amount,
    });
  }
  return events;
}

export function applyDamageBatch(
  entities: readonly DamageEntity[],
  events: readonly DamageEvent[],
): DamageCommitResult {
  const damageByTarget = new Map<EntityId, number>();
  for (const event of events) {
    if (!(event.amount > 0)) {
      continue;
    }
    damageByTarget.set(event.targetId, (damageByTarget.get(event.targetId) ?? 0) + event.amount);
  }

  const nextEntities: DamageEntity[] = [];
  const transitions: EntityTransition[] = [];
  let scoreDelta = 0;

  for (const entity of entities) {
    const damage = damageByTarget.get(entity.entityId) ?? 0;
    if (damage <= 0 || entity.outOfBounds || isTerminalState(entity.state)) {
      nextEntities.push(entity);
      continue;
    }
    const hp = Math.max(0, entity.hp - damage);
    const to: DamageEntityState =
      hp <= 0
        ? entity.category === 'pig'
          ? 'defeated'
          : 'destroyed'
        : entity.category === 'pig'
          ? 'alive'
          : 'damaged';
    if (to === entity.state) {
      nextEntities.push({ ...entity, hp });
      continue;
    }
    const score = to === 'destroyed' || to === 'defeated' ? entity.score : 0;
    nextEntities.push({ ...entity, hp, state: to });
    transitions.push({
      entityId: entity.entityId,
      from: entity.state,
      to,
      hp,
      maxHp: entity.maxHp,
      scoreDelta: score,
    });
    scoreDelta += score;
  }

  return { entities: nextEntities, transitions, scoreDelta };
}
