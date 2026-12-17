import { describe, expect, it } from 'vitest';
import { MAX_SUBSTEP_DISPLACEMENT } from '../../../src/core/constants';
import { applyDamageBatch, collectDamageEvents } from '../../../src/core/damage';
import { PhysicsWorld, type StepResult } from '../../../src/physics/PhysicsWorld';
import type { ContactStartEvent } from '../../../src/physics/contacts';
import {
  CALIBRATION_TOLERANCE,
  SPEED_POSITION_TOLERANCE,
  collectDamageTotals,
  createDamageEntities,
  createFlyingBird,
  createHpViews,
  findEntity,
  relativeError,
  stepUntilContacts,
} from '../../fixtures/physicsFixtures';

function contactForPair(
  contacts: readonly ContactStartEvent[],
  pairKey: string,
): ContactStartEvent {
  const contact = contacts.find((candidate) => candidate.pairKey === pairKey);
  if (contact === undefined) {
    throw new Error(`contact missing: ${pairKey}`);
  }
  return contact;
}

describe('接触伤害 PHYS-03 ~ PHYS-05', () => {
  it('PHYS-03 40 m/s 撞 0.3 厚玻璃：子步 4、每子步位移 ≤0.2、vRel 40±1、伤害 693≥30 摧毁移除', () => {
    const world = new PhysicsWorld();
    const glassId = 'glass-1';
    const birdId = 'bird-1';
    world.addBlock({
      entityId: glassId,
      material: 'glass',
      position: { x: 8, y: 10 },
      width: 0.3,
      height: 1,
      rotation: 0,
    });
    world.addBird(
      createFlyingBird({
        id: birdId,
        birdType: 'red',
        position: { x: 5, y: 10 },
        velocity: { x: 40, y: 0 },
      }),
    );

    let hitStepIndex = -1;
    let hitResult: StepResult | undefined;
    for (let step = 0; step < 20; step += 1) {
      const before = findEntity(world.getSnapshot(), birdId);
      const result = world.stepFixed();
      const after = findEntity(world.getSnapshot(), birdId);
      const stepDisplacement = Math.hypot(
        after.position.x - before.position.x,
        after.position.y - before.position.y,
      );
      const perSubstepDisplacement = stepDisplacement / result.substepCount;

      expect(result.substepCount).toBe(4);
      expect(perSubstepDisplacement).toBeLessThanOrEqual(MAX_SUBSTEP_DISPLACEMENT + 1e-9);
      if (result.contacts.length > 0) {
        hitStepIndex = step;
        hitResult = result;
        break;
      }
    }

    expect(hitStepIndex).toBeGreaterThanOrEqual(0);
    expect(hitResult).toBeDefined();
    if (hitResult === undefined) {
      throw new Error('first contact step not found');
    }
    expect(hitResult.substepCount).toBe(4);

    const contact = contactForPair(hitResult.contacts, `${birdId}|${glassId}`);
    expect(Math.abs(contact.vRel - 40)).toBeLessThanOrEqual(1);
    expect(relativeError(contact.vRel, 40)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);

    const targets = [{ entityId: glassId, category: 'block' as const, type: 'glass' as const }];
    const views = createHpViews(targets);
    const damageEvents = collectDamageEvents(contact, views);
    expect(damageEvents).toHaveLength(1);
    const totalDamage = collectDamageTotals([contact], views).get(glassId);
    expect(totalDamage).toBe(693);
    expect(totalDamage ?? 0).toBeGreaterThanOrEqual(30);

    const snapshotBeforeRemoval = world.getSnapshot();
    const birdBeforeRemoval = findEntity(snapshotBeforeRemoval, birdId);
    const glassBeforeRemoval = findEntity(snapshotBeforeRemoval, glassId);
    const centerDistance = Math.abs(birdBeforeRemoval.position.x - glassBeforeRemoval.position.x);
    expect(centerDistance).toBeLessThan(0.5 + CALIBRATION_TOLERANCE);

    const commit = applyDamageBatch(createDamageEntities(targets), damageEvents);
    const glassAfterDamage = commit.entities.find((entity) => entity.entityId === glassId);
    expect(glassAfterDamage).toMatchObject({ hp: 0, state: 'destroyed' });
    expect(commit.transitions).toEqual([
      expect.objectContaining({
        entityId: glassId,
        from: 'intact',
        to: 'destroyed',
        hp: 0,
      }),
    ]);

    world.removeEntity(glassId);
    expect(world.getSnapshot().entities.some((entity) => entity.entityId === glassId)).toBe(false);
    expect(world.getDynamicBodies()).toHaveLength(1);
  });

  it('PHYS-04 10 m/s 撞木块：vRel=10±0.1、伤害 84、持续 1 s 不重复、2 m/s 伤害 0', () => {
    const world = new PhysicsWorld();
    const woodId = 'wood-1';
    const birdId = 'bird-1';
    world.addBlock({
      entityId: woodId,
      material: 'wood',
      position: { x: 8, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    world.addBird(
      createFlyingBird({
        id: birdId,
        birdType: 'red',
        position: { x: 5, y: 10 },
        velocity: { x: 10, y: 0 },
      }),
    );

    const hit = stepUntilContacts(world, (contacts) => contacts.length > 0, 120);
    const contact = contactForPair(hit.allContacts, `${birdId}|${woodId}`);
    expect(Math.abs(contact.vRel - 10)).toBeLessThanOrEqual(0.1);

    const targets = [{ entityId: woodId, category: 'block' as const, type: 'wood' as const }];
    const views = createHpViews(targets);
    expect(collectDamageTotals([contact], views).get(woodId)).toBe(84);

    let pairEvents = hit.allContacts.filter(
      (event) => event.pairKey === `${birdId}|${woodId}`,
    ).length;
    for (let tick = 0; tick < 60; tick += 1) {
      const result = world.stepFixed();
      pairEvents += result.contacts.filter(
        (event) => event.pairKey === `${birdId}|${woodId}`,
      ).length;
    }
    expect(pairEvents).toBe(1);

    const slowWorld = new PhysicsWorld();
    slowWorld.addBlock({
      entityId: woodId,
      material: 'wood',
      position: { x: 8, y: 10 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    slowWorld.addBird(
      createFlyingBird({
        id: birdId,
        birdType: 'red',
        position: { x: 5, y: 10 },
        velocity: { x: 2, y: 0 },
      }),
    );
    const slowHit = stepUntilContacts(slowWorld, (contacts) => contacts.length > 0, 180);
    const slowContact = contactForPair(slowHit.allContacts, `${birdId}|${woodId}`);
    const slowTotals = collectDamageTotals([slowContact], createHpViews(targets));
    expect(slowTotals.get(woodId) ?? 0).toBe(0);
    expect(collectDamageEvents(slowContact, createHpViews(targets))).toEqual([]);
  });

  it('PHYS-04 持续接触 1 s 同一对刚体不重复产出接触事件', () => {
    const world = new PhysicsWorld();
    world.addBlock({
      entityId: 'wood-rest',
      material: 'wood',
      position: { x: 10, y: 0.5 },
      width: 1,
      height: 1,
      rotation: 0,
    });
    world.addBird(
      createFlyingBird({
        id: 'bird-rest',
        birdType: 'red',
        position: { x: 10, y: 1.34 },
        velocity: { x: 0, y: 0 },
      }),
    );

    const pairEvents: ContactStartEvent[] = [];
    for (let tick = 0; tick < 60; tick += 1) {
      const result = world.stepFixed();
      pairEvents.push(
        ...result.contacts.filter((contact) => contact.pairKey === 'bird-rest|wood-rest'),
      );
    }

    expect(pairEvents).toHaveLength(1);
  });

  it('PHYS-05 8 m/s 方块同时撞击两只 small 猪：每只各 97 伤害', () => {
    const world = new PhysicsWorld();
    const blockId = 'block-1';
    const pigIds = ['pig-1', 'pig-2'];
    world.addBlock({
      entityId: blockId,
      material: 'wood',
      position: { x: 5, y: 10 },
      width: 1,
      height: 2,
      rotation: 0,
    });
    world.addPig({
      entityId: 'pig-1',
      pigTypeId: 'small',
      position: { x: 8, y: 9.55 },
    });
    world.addPig({
      entityId: 'pig-2',
      pigTypeId: 'small',
      position: { x: 8, y: 10.45 },
    });
    world.setVelocity(blockId, { x: 8, y: 0 });

    const hit = stepUntilContacts(
      world,
      (contacts) => {
        const hitPigs = new Set<string>();
        for (const contact of contacts) {
          for (const actor of [contact.a, contact.b]) {
            if (actor.entityId !== undefined && pigIds.includes(actor.entityId)) {
              hitPigs.add(actor.entityId);
            }
          }
        }
        return hitPigs.size === pigIds.length;
      },
      120,
    );

    const pigContacts = hit.allContacts.filter((contact) =>
      [contact.a.entityId, contact.b.entityId].some(
        (entityId) => entityId !== undefined && pigIds.includes(entityId),
      ),
    );
    expect(pigContacts).toHaveLength(2);
    for (const contact of pigContacts) {
      expect(relativeError(contact.vRel, 8)).toBeLessThanOrEqual(SPEED_POSITION_TOLERANCE);
    }

    const targets = pigIds.map((entityId) => ({
      entityId,
      category: 'pig' as const,
      type: 'small' as const,
    }));
    const totals = collectDamageTotals(pigContacts, createHpViews(targets));
    expect(totals.get('pig-1')).toBe(97);
    expect(totals.get('pig-2')).toBe(97);
  });
});
