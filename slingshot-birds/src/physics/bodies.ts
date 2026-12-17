/**
 * Matter.js rigid body factories for the physics adapter layer.
 */

import Matter from 'matter-js';
import { GROUND_X_MAX, GROUND_X_MIN, GROUND_Y } from '../core/constants';
import { getBirdType, getBlockMaterial, getPigType } from '../core/registry';
import type { BirdTypeId, BlockMaterialId, EntityId, PigTypeId, Vec2 } from '../core/types';
import { rotationDegreesToMatterAngle } from './units';

export interface BirdBodySpec {
  readonly entityId: EntityId;
  readonly birdTypeId: BirdTypeId;
  readonly position: Vec2;
}

export interface BlockBodySpec {
  readonly entityId: EntityId;
  readonly material: BlockMaterialId;
  readonly position: Vec2;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

export interface PigBodySpec {
  readonly entityId: EntityId;
  readonly pigTypeId: PigTypeId;
  readonly position: Vec2;
}

const GROUND_HEIGHT = 1;
const GROUND_CENTER_X = (GROUND_X_MIN + GROUND_X_MAX) / 2;
const GROUND_CENTER_Y = GROUND_Y - GROUND_HEIGHT / 2;

const BIRD_FILTER = { group: -1, category: 0x0002, mask: 0xffffffff };
const DEFAULT_FILTER = { group: 0, category: 0x0001, mask: 0xffffffff };

const BLOCK_PHYSICS = {
  friction: 0.5,
  frictionStatic: 0.9,
  frictionAir: 0,
  restitution: 0,
};

const PIG_PHYSICS = {
  friction: 0.5,
  frictionStatic: 0.9,
  frictionAir: 0,
  restitution: 0,
};

function assertFinitePosition(position: Vec2): void {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    throw new Error('Position coordinates must be finite numbers');
  }
}

export function createGroundBody(): Matter.Body {
  const body = Matter.Bodies.rectangle(
    GROUND_CENTER_X,
    GROUND_CENTER_Y,
    GROUND_X_MAX - GROUND_X_MIN,
    GROUND_HEIGHT,
    {
      collisionFilter: { ...DEFAULT_FILTER },
      plugin: { kind: 'ground' },
    },
  );
  Matter.Body.set(body, {
    isStatic: true,
    friction: 0.6,
    frictionStatic: 1.0,
    frictionAir: 0,
    restitution: 0,
  });
  return body;
}

export function createBirdBody(spec: BirdBodySpec): Matter.Body {
  assertFinitePosition(spec.position);
  const type = getBirdType(spec.birdTypeId);
  if (!type) throw new Error(`Unknown bird type: ${spec.birdTypeId}`);

  const body = Matter.Bodies.circle(spec.position.x, spec.position.y, type.radius, {
    friction: 0.4,
    frictionStatic: 0.6,
    frictionAir: 0,
    restitution: 0.1,
    collisionFilter: { ...BIRD_FILTER },
    plugin: { entityId: spec.entityId, kind: 'bird' },
  });
  Matter.Body.setMass(body, type.relativeMass);
  return body;
}

export function createBlockBody(spec: BlockBodySpec): Matter.Body {
  assertFinitePosition(spec.position);
  const material = getBlockMaterial(spec.material);
  if (!material) throw new Error(`Unknown block material: ${spec.material}`);
  if (
    !Number.isFinite(spec.width) ||
    !Number.isFinite(spec.height) ||
    spec.width <= 0 ||
    spec.height <= 0
  ) {
    throw new Error('Block width and height must be positive finite numbers');
  }
  if (!Number.isFinite(spec.rotation)) {
    throw new Error('Block rotation must be a finite number');
  }

  const body = Matter.Bodies.rectangle(spec.position.x, spec.position.y, spec.width, spec.height, {
    angle: rotationDegreesToMatterAngle(spec.rotation),
    ...BLOCK_PHYSICS,
    collisionFilter: { ...DEFAULT_FILTER },
    plugin: { entityId: spec.entityId, kind: 'block' },
  });
  Matter.Body.setMass(body, spec.width * spec.height * material.density);
  return body;
}

export function createPigBody(spec: PigBodySpec): Matter.Body {
  assertFinitePosition(spec.position);
  const type = getPigType(spec.pigTypeId);
  if (!type) throw new Error(`Unknown pig type: ${spec.pigTypeId}`);

  const body = Matter.Bodies.circle(spec.position.x, spec.position.y, type.radius, {
    ...PIG_PHYSICS,
    collisionFilter: { ...DEFAULT_FILTER },
    plugin: { entityId: spec.entityId, kind: 'pig' },
  });
  Matter.Body.setMass(body, type.mass);
  return body;
}
