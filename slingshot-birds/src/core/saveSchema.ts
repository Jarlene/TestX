/**
 * DR-06 local save schema: constants, types and pure serialization helpers.
 */

import { LEVEL_ORDER, type LevelId } from './levelOrder';
import type { BirdTypeId } from './types';

export const SAVE_KEYS = {
  main: 'slingshot-birds-save',
  corrupt: 'slingshot-birds-save-corrupt',
} as const;

export const SAVE_SCHEMA_VERSION = 1;
export const SAVE_MAX_BYTES = 16384;

export interface SaveSettings {
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly muted: boolean;
  readonly trajectoryPreview: boolean;
}

export interface SaveTutorial {
  readonly introSeen: boolean;
  readonly abilityTipsSeen: readonly BirdTypeId[];
}

export interface SaveLevelRecord {
  readonly stars: number;
  readonly bestScore: number;
  readonly clearedAt: string;
}

export interface SaveData {
  readonly schemaVersion: number;
  readonly unlockedLevelId: LevelId;
  readonly levels: Partial<Record<LevelId, SaveLevelRecord>>;
  readonly settings: SaveSettings;
  readonly tutorial: SaveTutorial;
}

export type SaveLoadMode = 'normal' | 'corrupt' | 'readonly';

export interface SaveLoadResult {
  readonly mode: SaveLoadMode;
  readonly save: SaveData;
  readonly repaired?: boolean;
  readonly backedUp?: boolean;
  readonly raw?: string;
  readonly modifiedFields?: readonly string[];
}

export function createDefaultSave(): SaveData {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    unlockedLevelId: '1-1',
    levels: {},
    settings: {
      masterVolume: 80,
      musicVolume: 60,
      sfxVolume: 80,
      muted: false,
      trajectoryPreview: true,
    },
    tutorial: {
      introSeen: false,
      abilityTipsSeen: [],
    },
  };
}

export function serializeSave(save: SaveData): string {
  return JSON.stringify(save);
}

export function getSaveByteLength(json: string): number {
  return new TextEncoder().encode(json).length;
}

export function isValidLevelId(id: unknown): id is LevelId {
  return typeof id === 'string' && (LEVEL_ORDER as readonly string[]).includes(id);
}
