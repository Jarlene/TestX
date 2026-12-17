/**
 * Ability handler contract and pure ability functions.
 */

import {
  BOMB_AUTO_DETONATION_TICKS,
  BOMB_BASE_DAMAGE,
  BOMB_IMPULSE_BASE,
  BOMB_POST_DETONATION_TICKS,
  BOMB_RADIUS,
  MAX_BIRD_PROJECTILES,
} from './constants';
import { length, rotate, scale } from './geometry';
import type {
  BirdAbility,
  BirdState,
  BirdTypeId,
  EntityCategory,
  EntityId,
  Phase,
  TopState,
  Vec2,
} from './types';

export interface BirdView {
  readonly id: EntityId;
  readonly birdType: BirdTypeId;
  readonly position: Vec2;
  readonly velocity: Vec2;
  readonly state: BirdState;
  readonly abilityUsed: boolean;
  readonly isClone: boolean;
}

export interface SessionGate {
  readonly topState: TopState;
  readonly phase: Phase;
  readonly overlayCount: number;
}

export type AbilityCheck = 'trigger' | 'red_noop' | 'ignored';

export interface AbilityVfxEvent {
  readonly kind: 'triggerVfx' | 'blastVfx';
}

export interface AbilityTriggered {
  readonly kind: 'abilityTriggered';
  readonly ability: BirdAbility;
}

export interface AbilitySoundEvent {
  readonly kind: 'sound';
  readonly soundId: string;
}

export type AbilityEvent = AbilityVfxEvent | AbilityTriggered | AbilitySoundEvent;

export interface RadialBlast {
  readonly center: Vec2;
  readonly radius: number;
  readonly baseDamage: number;
  readonly impulseBase: number;
}

export interface BirdSpawnSpec {
  readonly id?: EntityId;
  readonly birdType: BirdTypeId;
  readonly position: Vec2;
  readonly velocity: Vec2;
  readonly abilityUsed: boolean;
  readonly isClone: boolean;
  readonly state: 'flying';
}

export interface AbilityEffect {
  readonly abilityUsed?: boolean;
  readonly velocity?: Vec2;
  readonly removeBody?: boolean;
  readonly radialBlast?: RadialBlast;
  readonly scheduleSpentAfterTicks?: number;
  readonly statePatch?: Readonly<Record<string, unknown>>;
  readonly spawns?: readonly BirdSpawnSpec[];
  readonly events?: readonly AbilityEvent[];
}

export interface AbilityTriggerContext {
  readonly bird: BirdView;
  readonly tick: number;
  readonly activeBirdCount?: number;
  readonly activeBirdCap?: number;
  readonly birdQueue?: readonly EntityId[];
}

export interface ContactEntityView {
  readonly id: EntityId;
  readonly category: EntityCategory;
}

export interface AbilityContactStartContext {
  readonly bird: BirdView;
  readonly tick: number;
  readonly other: ContactEntityView;
  readonly contactTick?: number | null | undefined;
}

export interface AbilityFixedStepContext {
  readonly bird: BirdView;
  readonly tick: number;
  readonly contactTick?: number | null;
}

export interface AbilityHandler {
  readonly id: BirdAbility;
  readonly canTrigger?: (bird: BirdView, session: SessionGate) => boolean;
  readonly onTrigger: (context: AbilityTriggerContext) => AbilityEffect;
  readonly onContactStart?: (context: AbilityContactStartContext) => AbilityEffect | undefined;
  readonly onFixedStep?: (context: AbilityFixedStepContext) => AbilityEffect | undefined;
}

export interface NextBirdPatch {
  readonly abilityUsed: boolean;
  readonly velocity?: Vec2;
  readonly removeBody?: boolean;
  readonly scheduledSpentAtTick?: number;
  readonly statePatch?: Readonly<Record<string, unknown>>;
}

export interface ResolvedAbilityEffect {
  readonly nextBirdPatch: NextBirdPatch;
  readonly spawns: readonly BirdSpawnSpec[];
  readonly radialBlasts: readonly RadialBlast[];
  readonly events: readonly AbilityEvent[];
}

export interface ResolveAbilityInput extends AbilityTriggerContext {
  readonly handler: AbilityHandler;
  readonly session?: SessionGate;
}

const SPRINT_MULTIPLIER = 1.8;
const SPRINT_MAX_SPEED = 40;
const SPLIT_ANGLE_RADIANS = (12 * Math.PI) / 180;
const SPLIT_SPEED_FACTOR = 0.9;
const SPLIT_CLONE_ANGLES = [SPLIT_ANGLE_RADIANS, -SPLIT_ANGLE_RADIANS] as const;

function evaluateGate(bird: BirdView, session?: SessionGate): AbilityCheck {
  if (bird.state !== 'flying' || bird.abilityUsed || bird.isClone) {
    return 'ignored';
  }
  if (
    session !== undefined &&
    (session.topState !== 'playing' || session.phase !== 'flying' || session.overlayCount > 0)
  ) {
    return 'ignored';
  }
  return bird.birdType === 'red' ? 'red_noop' : 'trigger';
}

export function canTriggerAbility(bird: BirdView, session: SessionGate): AbilityCheck {
  return evaluateGate(bird, session);
}

function sprintOnTrigger(context: AbilityTriggerContext): AbilityEffect {
  const { velocity } = context.bird;
  const speed = length(velocity);
  const nextVelocity =
    speed === 0
      ? { x: 0, y: 0 }
      : scale(velocity, Math.min(speed * SPRINT_MULTIPLIER, SPRINT_MAX_SPEED) / speed);
  return { abilityUsed: true, velocity: nextVelocity };
}

function splitOnTrigger(context: AbilityTriggerContext): AbilityEffect {
  const { bird } = context;
  const cap = context.activeBirdCap ?? MAX_BIRD_PROJECTILES;
  const activeCount = context.activeBirdCount ?? 0;
  const cloneCount = Math.max(0, Math.min(SPLIT_CLONE_ANGLES.length, cap - activeCount));
  const baseVelocity = scale(bird.velocity, SPLIT_SPEED_FACTOR);
  const spawns: BirdSpawnSpec[] = SPLIT_CLONE_ANGLES.slice(0, cloneCount).map((angle) => ({
    birdType: bird.birdType,
    position: { x: bird.position.x, y: bird.position.y },
    velocity: rotate(baseVelocity, angle),
    abilityUsed: true,
    isClone: true,
    state: 'flying',
  }));
  return {
    abilityUsed: true,
    velocity: { x: bird.velocity.x, y: bird.velocity.y },
    spawns,
  };
}

function explodeEffect(position: Vec2, tick: number): AbilityEffect {
  return {
    abilityUsed: true,
    removeBody: true,
    radialBlast: {
      center: { x: position.x, y: position.y },
      radius: BOMB_RADIUS,
      baseDamage: BOMB_BASE_DAMAGE,
      impulseBase: BOMB_IMPULSE_BASE,
    },
    scheduleSpentAfterTicks: BOMB_POST_DETONATION_TICKS,
    statePatch: { detonatedAtTick: tick },
    events: [{ kind: 'triggerVfx' }, { kind: 'blastVfx' }],
  };
}

function explodeOnContactStart(context: AbilityContactStartContext): AbilityEffect | undefined {
  if (context.bird.abilityUsed) {
    return undefined;
  }
  if (context.contactTick !== null && context.contactTick !== undefined) {
    return undefined;
  }
  return { statePatch: { contactTick: context.tick } };
}

function explodeOnFixedStep(context: AbilityFixedStepContext): AbilityEffect | undefined {
  const { bird, tick, contactTick } = context;
  if (bird.abilityUsed || contactTick === null || contactTick === undefined) {
    return undefined;
  }
  if (tick - contactTick < BOMB_AUTO_DETONATION_TICKS) {
    return undefined;
  }
  return explodeEffect(bird.position, tick);
}

export const NONE_HANDLER: AbilityHandler = {
  id: 'none',
  onTrigger: () => ({}),
};

export const SPRINT_HANDLER: AbilityHandler = {
  id: 'sprint',
  onTrigger: sprintOnTrigger,
};

export const SPLIT_HANDLER: AbilityHandler = {
  id: 'split',
  onTrigger: splitOnTrigger,
};

export const EXPLODE_HANDLER: AbilityHandler = {
  id: 'explode',
  onTrigger: (context) => explodeEffect(context.bird.position, context.tick),
  onContactStart: explodeOnContactStart,
  onFixedStep: explodeOnFixedStep,
};

function emptyResult(bird: BirdView): ResolvedAbilityEffect {
  return {
    nextBirdPatch: { abilityUsed: bird.abilityUsed },
    spawns: [],
    radialBlasts: [],
    events: [],
  };
}

export function resolveAbilityEffect(input: ResolveAbilityInput): ResolvedAbilityEffect {
  const { bird, handler, session, tick } = input;
  if (evaluateGate(bird, session) !== 'trigger') {
    return emptyResult(bird);
  }
  const effect = handler.onTrigger(input);
  const nextBirdPatch: NextBirdPatch = {
    abilityUsed: effect.abilityUsed ?? bird.abilityUsed,
    ...(effect.velocity !== undefined ? { velocity: effect.velocity } : {}),
    ...(effect.removeBody !== undefined ? { removeBody: effect.removeBody } : {}),
    ...(effect.scheduleSpentAfterTicks !== undefined
      ? { scheduledSpentAtTick: tick + effect.scheduleSpentAfterTicks }
      : {}),
    ...(effect.statePatch !== undefined ? { statePatch: effect.statePatch } : {}),
  };
  return {
    nextBirdPatch,
    spawns: effect.spawns ?? [],
    radialBlasts: effect.radialBlast !== undefined ? [effect.radialBlast] : [],
    events: effect.events ?? [],
  };
}
