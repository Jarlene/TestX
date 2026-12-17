import Matter from 'matter-js';
import type { BirdSpawnSpec } from '../core/abilities';
import { FIXED_DT_MS } from '../core/constants';
import { isOutOfBounds, substepCount as computeSubstepCount } from '../core/rounds';
import type { EntityId, Vec2 } from '../core/types';
import {
  createBirdBody,
  createBlockBody,
  createGroundBody,
  createPigBody,
  type BlockBodySpec,
  type PigBodySpec,
} from './bodies';
import { createContactCollector, type ContactCollector, type ContactStartEvent } from './contacts';
import { createPhysicsSnapshot, type PhysicsEntityKind, type PhysicsSnapshot } from './snapshot';
import {
  fromMatterVelocity,
  GRAVITY_SCALE,
  matterAngleToRotationRad,
  toMatterVelocity,
} from './units';

export interface StepResult {
  readonly contacts: readonly ContactStartEvent[];
  readonly outOfBounds: readonly EntityId[];
  readonly substepCount: number;
  readonly finalSpeeds: ReadonlyMap<EntityId, number>;
}

export interface ImpulseEvent {
  readonly targetId: EntityId;
  readonly deltaV: Vec2;
}

export interface PhysicsRenderBody {
  readonly entityId: EntityId | null;
  readonly kind: PhysicsEntityKind;
  readonly position: Vec2;
  readonly rotationRad: number;
  readonly radius: number | null;
  readonly width: number | null;
  readonly height: number | null;
}

export interface PhysicsRenderSnapshot {
  readonly stepIndex: number;
  readonly bodies: readonly PhysicsRenderBody[];
}

interface BodyPluginMeta {
  readonly entityId?: EntityId;
  readonly kind: PhysicsEntityKind;
}

interface TrackedMeta {
  readonly kind: PhysicsEntityKind;
  readonly width: number | null;
  readonly height: number | null;
}

const ENGINE_OPTIONS = {
  enableSleeping: false,
  positionIterations: 10,
  velocityIterations: 8,
  constraintIterations: 2,
};

function assertFiniteVector(vector: Vec2, name: string): void {
  if (!Number.isFinite(vector.x) || !Number.isFinite(vector.y)) {
    throw new Error(`${name} must contain finite numbers`);
  }
}

export class PhysicsWorld {
  readonly engine: Matter.Engine;

  private collector: ContactCollector;
  private readonly bodiesById = new Map<EntityId, Matter.Body>();
  private readonly metaById = new Map<EntityId, TrackedMeta>();
  private nextStepIndex = 0;
  private lastStepIndex = 0;
  private lastSubstepCount = 0;
  private lastContacts: readonly ContactStartEvent[] = Object.freeze([]);
  private birdSequence = 0;

  constructor() {
    this.engine = Matter.Engine.create(ENGINE_OPTIONS);
    this.engine.gravity.x = 0;
    this.engine.gravity.y = -1;
    this.engine.gravity.scale = GRAVITY_SCALE;
    this.collector = createContactCollector(this.engine);
    Matter.Composite.add(this.engine.world, createGroundBody());
  }

  stepFixed(): StepResult {
    const substeps = computeSubstepCount(this.maxDynamicSpeedMps());
    const contacts = this.collector.step(this.nextStepIndex, substeps, FIXED_DT_MS);

    this.lastStepIndex = this.nextStepIndex;
    this.nextStepIndex += 1;
    this.lastSubstepCount = substeps;
    this.lastContacts = Object.freeze([...contacts]);

    const outOfBounds: EntityId[] = [];
    const finalSpeeds = new Map<EntityId, number>();
    for (const body of this.getDynamicBodies()) {
      const entityId = this.entityIdOf(body);
      if (entityId === undefined) {
        continue;
      }
      if (isOutOfBounds({ x: body.position.x, y: body.position.y })) {
        outOfBounds.push(entityId);
      }
      finalSpeeds.set(
        entityId,
        Math.hypot(fromMatterVelocity(body.velocity.x), fromMatterVelocity(body.velocity.y)),
      );
    }

    return Object.freeze({
      contacts: this.lastContacts,
      outOfBounds: Object.freeze(outOfBounds),
      substepCount: substeps,
      finalSpeeds,
    });
  }

  getContacts(): readonly ContactStartEvent[] {
    return this.lastContacts;
  }

  setVelocity(entityId: EntityId, velocityMps: Vec2): void {
    assertFiniteVector(velocityMps, 'Velocity');
    const body = this.requireBody(entityId);
    this.setBodyVelocity(body, velocityMps);
  }

  addBird(spec: BirdSpawnSpec): EntityId {
    const entityId = this.resolveBirdId(spec.id);
    return this.addBirdWithId(spec, entityId);
  }

  addBlock(spec: BlockBodySpec): EntityId {
    if (this.bodiesById.has(spec.entityId)) {
      throw new Error(`Entity already exists: ${spec.entityId}`);
    }
    const body = createBlockBody(spec);
    this.registerEntity(spec.entityId, body, {
      kind: 'block',
      width: spec.width,
      height: spec.height,
    });
    return spec.entityId;
  }

  addPig(spec: PigBodySpec): EntityId {
    if (this.bodiesById.has(spec.entityId)) {
      throw new Error(`Entity already exists: ${spec.entityId}`);
    }
    const body = createPigBody(spec);
    this.registerEntity(spec.entityId, body, { kind: 'pig', width: null, height: null });
    return spec.entityId;
  }

  removeEntity(entityId: EntityId): void {
    const body = this.bodiesById.get(entityId);
    if (body === undefined) {
      return;
    }
    Matter.Composite.remove(this.engine.world, body);
    this.bodiesById.delete(entityId);
    this.metaById.delete(entityId);
  }

  applyImpulses(impulses: readonly ImpulseEvent[]): void {
    for (const impulse of impulses) {
      const body = this.bodiesById.get(impulse.targetId);
      if (body === undefined) {
        continue;
      }
      assertFiniteVector(impulse.deltaV, 'Impulse deltaV');
      this.setBodyVelocity(body, {
        x: fromMatterVelocity(body.velocity.x) + impulse.deltaV.x,
        y: fromMatterVelocity(body.velocity.y) + impulse.deltaV.y,
      });
    }
  }

  getSnapshot(): PhysicsSnapshot {
    return createPhysicsSnapshot(Matter.Composite.allBodies(this.engine.world), {
      stepIndex: this.lastStepIndex,
      substepCount: this.lastSubstepCount,
    });
  }

  getDynamicBodies(): readonly Matter.Body[] {
    return Object.freeze(
      Matter.Composite.allBodies(this.engine.world).filter((body) => !body.isStatic),
    );
  }

  getRenderSnapshot(): PhysicsRenderSnapshot {
    const bodies = Matter.Composite.allBodies(this.engine.world).map((body) => {
      const plugin = body.plugin as BodyPluginMeta;
      const meta = plugin.entityId === undefined ? undefined : this.metaById.get(plugin.entityId);
      const isCircle = plugin.kind === 'bird' || plugin.kind === 'pig';
      const radius = isCircle ? (body.circleRadius ?? null) : null;
      return Object.freeze({
        entityId: plugin.kind === 'ground' ? null : (plugin.entityId ?? null),
        kind: plugin.kind,
        position: Object.freeze({ x: body.position.x, y: body.position.y }),
        rotationRad: matterAngleToRotationRad(body.angle),
        radius,
        width: isCircle ? null : (meta?.width ?? body.bounds.max.x - body.bounds.min.x),
        height: isCircle ? null : (meta?.height ?? body.bounds.max.y - body.bounds.min.y),
      });
    });
    return Object.freeze({
      stepIndex: this.lastStepIndex,
      bodies: Object.freeze(bodies),
    });
  }

  reset(): void {
    this.collector.dispose();
    Matter.Engine.clear(this.engine);
    Matter.Composite.clear(this.engine.world, false, true);
    this.bodiesById.clear();
    this.metaById.clear();
    this.nextStepIndex = 0;
    this.lastStepIndex = 0;
    this.lastSubstepCount = 0;
    this.lastContacts = Object.freeze([]);
    this.birdSequence = 0;
    Matter.Composite.add(this.engine.world, createGroundBody());
    this.collector = createContactCollector(this.engine);
  }

  private addBirdWithId(spec: BirdSpawnSpec, entityId: EntityId): EntityId {
    assertFiniteVector(spec.velocity, 'Velocity');
    const body = createBirdBody({
      entityId,
      birdTypeId: spec.birdType,
      position: spec.position,
    });
    Matter.Body.setVelocity(body, {
      x: toMatterVelocity(spec.velocity.x),
      y: toMatterVelocity(spec.velocity.y),
    });
    this.registerEntity(entityId, body, { kind: 'bird', width: null, height: null });
    return entityId;
  }

  private resolveBirdId(preferredId: EntityId | undefined): EntityId {
    if (preferredId !== undefined) {
      if (this.bodiesById.has(preferredId)) {
        throw new Error(`Entity already exists: ${preferredId}`);
      }
      return preferredId;
    }
    let entityId: EntityId;
    do {
      this.birdSequence += 1;
      entityId = `bird-${this.birdSequence}`;
    } while (this.bodiesById.has(entityId));
    return entityId;
  }

  private registerEntity(entityId: EntityId, body: Matter.Body, meta: TrackedMeta): void {
    this.bodiesById.set(entityId, body);
    this.metaById.set(entityId, meta);
    Matter.Composite.add(this.engine.world, body);
  }

  private requireBody(entityId: EntityId): Matter.Body {
    const body = this.bodiesById.get(entityId);
    if (body === undefined) {
      throw new Error(`Unknown entity: ${entityId}`);
    }
    return body;
  }

  private setBodyVelocity(body: Matter.Body, velocityMps: Vec2): void {
    Matter.Body.setVelocity(body, {
      x: toMatterVelocity(velocityMps.x),
      y: toMatterVelocity(velocityMps.y),
    });
  }

  private entityIdOf(body: Matter.Body): EntityId | undefined {
    const plugin = body.plugin as BodyPluginMeta | undefined;
    return plugin?.entityId;
  }

  private maxDynamicSpeedMps(): number {
    let maxSpeed = 0;
    for (const body of this.getDynamicBodies()) {
      const speed = Math.hypot(
        fromMatterVelocity(body.velocity.x),
        fromMatterVelocity(body.velocity.y),
      );
      if (speed > maxSpeed) {
        maxSpeed = speed;
      }
    }
    return maxSpeed;
  }
}
