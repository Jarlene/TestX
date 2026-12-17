/**
 * DR-02 entity type registry and derived queries.
 *
 * Import direction is fixed: registry -> abilities. The abilities module must
 * never import this module.
 */

import {
  EXPLODE_HANDLER,
  NONE_HANDLER,
  SPLIT_HANDLER,
  SPRINT_HANDLER,
  type AbilityHandler,
} from './abilities';
import type { LevelId } from './levelOrder';
import type { BirdAbility, BirdTypeId, BlockMaterialId, PigTypeId } from './types';

export interface BirdTypeSpec {
  readonly radius: number;
  readonly relativeMass: number;
  readonly ability: BirdAbility;
  readonly firstAppearanceLevelId: LevelId;
}

export interface PigTypeSpec {
  readonly maxHp: number;
  readonly radius: number;
  readonly score: number;
  readonly vTh: number;
  readonly k: number;
  readonly explosionFactor: number;
  readonly mass: number;
}

export interface BlockMaterialSpec {
  readonly maxHp: number;
  readonly score: number;
  readonly vTh: number;
  readonly k: number;
  readonly explosionFactor: number;
  readonly density: number;
}

export type BirdTypeRegistry = Readonly<Record<string, BirdTypeSpec>>;
export type PigTypeRegistry = Readonly<Record<string, PigTypeSpec>>;
export type BlockMaterialRegistry = Readonly<Record<string, BlockMaterialSpec>>;

export const BIRD_TYPES: BirdTypeRegistry & Readonly<Record<BirdTypeId, BirdTypeSpec>> = {
  red: {
    radius: 0.35,
    relativeMass: 1.0,
    ability: 'none',
    firstAppearanceLevelId: '1-1',
  },
  chuck: {
    radius: 0.35,
    relativeMass: 0.8,
    ability: 'sprint',
    firstAppearanceLevelId: '1-3',
  },
  blues: {
    radius: 0.3,
    relativeMass: 0.5,
    ability: 'split',
    firstAppearanceLevelId: '2-1',
  },
  bomb: {
    radius: 0.4,
    relativeMass: 1.5,
    ability: 'explode',
    firstAppearanceLevelId: '3-1',
  },
};

export const PIG_TYPES: PigTypeRegistry & Readonly<Record<PigTypeId, PigTypeSpec>> = {
  small: {
    maxHp: 100,
    radius: 0.35,
    score: 5000,
    vTh: 1.5,
    k: 15,
    explosionFactor: 1.0,
    mass: 1.0,
  },
  big: {
    maxHp: 200,
    radius: 0.5,
    score: 10000,
    vTh: 1.5,
    k: 15,
    explosionFactor: 1.0,
    mass: 1.5,
  },
};

export const BLOCK_MATERIALS: BlockMaterialRegistry &
  Readonly<Record<BlockMaterialId, BlockMaterialSpec>> = {
  glass: {
    maxHp: 30,
    score: 500,
    vTh: 1.5,
    k: 12,
    explosionFactor: 1.5,
    density: 0.6,
  },
  wood: {
    maxHp: 100,
    score: 500,
    vTh: 3.0,
    k: 8,
    explosionFactor: 1.0,
    density: 1.0,
  },
  stone: {
    maxHp: 250,
    score: 500,
    vTh: 4.5,
    k: 6,
    explosionFactor: 0.6,
    density: 2.0,
  },
};

export const ABILITY_HANDLERS: Readonly<Record<BirdAbility, AbilityHandler>> = {
  none: NONE_HANDLER,
  sprint: SPRINT_HANDLER,
  split: SPLIT_HANDLER,
  explode: EXPLODE_HANDLER,
};

function ownValue<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

export function getBirdType(
  birdTypeId: string,
  types: BirdTypeRegistry = BIRD_TYPES,
): BirdTypeSpec | undefined {
  return ownValue(types, birdTypeId);
}

export function getPigType(
  pigTypeId: string,
  types: PigTypeRegistry = PIG_TYPES,
): PigTypeSpec | undefined {
  return ownValue(types, pigTypeId);
}

export function getBlockMaterial(
  materialId: string,
  materials: BlockMaterialRegistry = BLOCK_MATERIALS,
): BlockMaterialSpec | undefined {
  return ownValue(materials, materialId);
}

export function getAbilityHandler(ability: string): AbilityHandler | undefined {
  return ownValue(ABILITY_HANDLERS, ability);
}

export function getFirstAppearanceLevelId(
  birdTypeId: string,
  types: BirdTypeRegistry = BIRD_TYPES,
): LevelId | undefined {
  return getBirdType(birdTypeId, types)?.firstAppearanceLevelId;
}

export function listBirdTypeIds(types: BirdTypeRegistry = BIRD_TYPES): string[] {
  return Object.keys(types);
}

export function listPigTypeIds(types: PigTypeRegistry = PIG_TYPES): string[] {
  return Object.keys(types);
}

export function listBlockMaterialIds(materials: BlockMaterialRegistry = BLOCK_MATERIALS): string[] {
  return Object.keys(materials);
}

export function getFirstAppearanceMap(
  types: BirdTypeRegistry = BIRD_TYPES,
): Record<string, LevelId> {
  return Object.fromEntries(
    Object.entries(types).map(([birdTypeId, spec]) => [birdTypeId, spec.firstAppearanceLevelId]),
  );
}

function abilityTipEntries(types: BirdTypeRegistry): [string, BirdTypeSpec][] {
  return Object.entries(types).filter(([, spec]) => spec.ability !== 'none');
}

export function listAbilityTipBirdTypes(types: BirdTypeRegistry = BIRD_TYPES): BirdTypeSpec[] {
  return abilityTipEntries(types).map(([, spec]) => spec);
}

export function getAbilityTipBirdTypeIds(types: BirdTypeRegistry = BIRD_TYPES): string[] {
  return abilityTipEntries(types).map(([birdTypeId]) => birdTypeId);
}

export function getAbilityTipKey(birdType: string): string {
  return `tutorial.ability.${birdType}`;
}
