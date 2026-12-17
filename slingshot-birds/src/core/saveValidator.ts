/**
 * DR-06 save classification and field-level repair pure functions.
 */

import { getAbilityTipBirdTypeIds } from './registry';
import {
  createDefaultSave,
  isValidLevelId,
  type SaveData,
  type SaveLevelRecord,
  type SaveLoadResult,
  type SaveSettings,
  type SaveTutorial,
} from './saveSchema';
import type { LevelId } from './levelOrder';
import type { BirdTypeId } from './types';

export type {
  SaveData,
  SaveLevelRecord,
  SaveLoadMode,
  SaveLoadResult,
  SaveSettings,
  SaveTutorial,
} from './saveSchema';

export interface RepairSaveFieldsResult {
  readonly save: SaveData;
  readonly repaired: boolean;
  readonly modifiedFields: readonly string[];
}

const ISO_UTC_PATTERN =
  /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})([.][0-9]{1,3})?(Z|\+00:00)$/;

function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isValidClearedAt(value: string): boolean {
  const match = ISO_UTC_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  const leapYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maxDay = daysInMonth[month - 1] ?? 0;
  return day >= 1 && day <= maxDay;
}

function repairVolume(
  rawSettings: Record<string, unknown> | undefined,
  key: 'masterVolume' | 'musicVolume' | 'sfxVolume',
  fallback: number,
  modifiedFields: string[],
): number {
  const present = rawSettings !== undefined && hasOwn(rawSettings, key);
  const value = present ? rawSettings?.[key] : undefined;
  const repaired =
    typeof value === 'number' && Number.isFinite(value)
      ? Math.min(100, Math.max(0, Math.round(value / 10) * 10))
      : fallback;
  if (present && value !== repaired) {
    modifiedFields.push(`settings.${key}`);
  }
  return repaired;
}

export function classifySaveFatal(parsed: unknown): boolean {
  if (!isPlainObject(parsed)) {
    return true;
  }
  if (!hasOwn(parsed, 'schemaVersion')) {
    return true;
  }
  const version = parsed.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version <= 0) {
    return true;
  }
  for (const key of ['levels', 'settings', 'tutorial'] as const) {
    if (hasOwn(parsed, key) && !isPlainObject(parsed[key])) {
      return true;
    }
  }
  return false;
}

export function repairSaveFields(obj: unknown, nowIso: string): RepairSaveFieldsResult {
  if (!isPlainObject(obj)) {
    return { save: createDefaultSave(), repaired: false, modifiedFields: [] };
  }
  const modifiedFields: string[] = [];

  let unlockedLevelId: LevelId = '1-1';
  if (hasOwn(obj, 'unlockedLevelId') && isValidLevelId(obj.unlockedLevelId)) {
    unlockedLevelId = obj.unlockedLevelId;
  } else {
    modifiedFields.push('unlockedLevelId');
  }

  const levels: Partial<Record<LevelId, SaveLevelRecord>> = {};
  const rawLevelsValue = hasOwn(obj, 'levels') ? obj.levels : undefined;
  const rawLevels = isPlainObject(rawLevelsValue) ? rawLevelsValue : undefined;
  if (rawLevels === undefined) {
    modifiedFields.push('levels');
  } else {
    for (const key of Object.keys(rawLevels)) {
      if (!isValidLevelId(key)) {
        modifiedFields.push(`levels.${key}`);
        continue;
      }
      const entryValue = rawLevels[key];
      if (!isPlainObject(entryValue)) {
        modifiedFields.push(`levels.${key}`);
        continue;
      }
      const bestScore = hasOwn(entryValue, 'bestScore') ? entryValue.bestScore : undefined;
      if (typeof bestScore !== 'number' || !Number.isInteger(bestScore) || bestScore < 0) {
        modifiedFields.push(`levels.${key}`);
        continue;
      }
      const rawStars = hasOwn(entryValue, 'stars') ? entryValue.stars : undefined;
      const stars =
        typeof rawStars === 'number' && Number.isFinite(rawStars)
          ? Math.min(3, Math.max(0, Math.round(rawStars)))
          : 0;
      if (stars !== rawStars) {
        modifiedFields.push(`levels.${key}.stars`);
      }
      const rawClearedAt = hasOwn(entryValue, 'clearedAt') ? entryValue.clearedAt : undefined;
      const clearedAt =
        typeof rawClearedAt === 'string' && isValidClearedAt(rawClearedAt) ? rawClearedAt : nowIso;
      if (clearedAt !== rawClearedAt) {
        modifiedFields.push(`levels.${key}.clearedAt`);
      }
      levels[key] = { stars, bestScore, clearedAt };
    }
  }

  const rawSettingsValue = hasOwn(obj, 'settings') ? obj.settings : undefined;
  const rawSettings = isPlainObject(rawSettingsValue) ? rawSettingsValue : undefined;
  const masterVolume = repairVolume(rawSettings, 'masterVolume', 80, modifiedFields);
  const musicVolume = repairVolume(rawSettings, 'musicVolume', 60, modifiedFields);
  const sfxVolume = repairVolume(rawSettings, 'sfxVolume', 80, modifiedFields);

  const hasMuted = rawSettings !== undefined && hasOwn(rawSettings, 'muted');
  const rawMuted = hasMuted ? rawSettings?.['muted'] : undefined;
  const muted = typeof rawMuted === 'boolean' ? rawMuted : false;
  if (hasMuted && muted !== rawMuted) {
    modifiedFields.push('settings.muted');
  }

  const hasTrajectoryPreview =
    rawSettings !== undefined && hasOwn(rawSettings, 'trajectoryPreview');
  const rawTrajectoryPreview = hasTrajectoryPreview
    ? rawSettings?.['trajectoryPreview']
    : undefined;
  const trajectoryPreview = typeof rawTrajectoryPreview === 'boolean' ? rawTrajectoryPreview : true;
  if (hasTrajectoryPreview && trajectoryPreview !== rawTrajectoryPreview) {
    modifiedFields.push('settings.trajectoryPreview');
  }

  const rawTutorialValue = hasOwn(obj, 'tutorial') ? obj.tutorial : undefined;
  const rawTutorial = isPlainObject(rawTutorialValue) ? rawTutorialValue : undefined;

  const hasIntroSeen = rawTutorial !== undefined && hasOwn(rawTutorial, 'introSeen');
  const rawIntroSeen = hasIntroSeen ? rawTutorial?.['introSeen'] : undefined;
  const introSeen = typeof rawIntroSeen === 'boolean' ? rawIntroSeen : false;
  if (hasIntroSeen && introSeen !== rawIntroSeen) {
    modifiedFields.push('tutorial.introSeen');
  }

  const hasAbilityTipsSeen = rawTutorial !== undefined && hasOwn(rawTutorial, 'abilityTipsSeen');
  const rawAbilityTipsSeen = hasAbilityTipsSeen ? rawTutorial?.['abilityTipsSeen'] : undefined;
  let abilityTipsSeen: BirdTypeId[] = [];
  if (Array.isArray(rawAbilityTipsSeen)) {
    abilityTipsSeen = getAbilityTipBirdTypeIds()
      .filter((birdTypeId) => rawAbilityTipsSeen.includes(birdTypeId))
      .filter((birdTypeId, index, ids) => ids.indexOf(birdTypeId) === index) as BirdTypeId[];
  }
  const abilityTipsUnchanged =
    Array.isArray(rawAbilityTipsSeen) &&
    rawAbilityTipsSeen.length === abilityTipsSeen.length &&
    abilityTipsSeen.every((birdTypeId, index) => rawAbilityTipsSeen[index] === birdTypeId);
  if (hasAbilityTipsSeen && !abilityTipsUnchanged) {
    modifiedFields.push('tutorial.abilityTipsSeen');
  }

  const settings: SaveSettings = {
    masterVolume,
    musicVolume,
    sfxVolume,
    muted,
    trajectoryPreview,
  };
  const tutorial: SaveTutorial = { introSeen, abilityTipsSeen };
  const save: SaveData = {
    schemaVersion: 1,
    unlockedLevelId,
    levels,
    settings,
    tutorial,
  };
  return { save, repaired: modifiedFields.length > 0, modifiedFields };
}

export function classifyAndRepairSave(raw: string | null, nowIso: string): SaveLoadResult {
  if (raw === null) {
    return {
      mode: 'normal',
      save: createDefaultSave(),
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      mode: 'corrupt',
      save: createDefaultSave(),
      repaired: false,
      backedUp: true,
      raw,
    };
  }
  if (classifySaveFatal(parsed)) {
    return {
      mode: 'corrupt',
      save: createDefaultSave(),
      repaired: false,
      backedUp: true,
      raw,
    };
  }
  const version = (parsed as Record<string, unknown>).schemaVersion;
  if (typeof version === 'number' && version > 1) {
    return {
      mode: 'readonly',
      save: createDefaultSave(),
      repaired: false,
      backedUp: false,
      raw,
    };
  }
  const repaired = repairSaveFields(parsed, nowIso);
  return {
    mode: 'normal',
    save: repaired.save,
    repaired: repaired.repaired,
    backedUp: false,
    modifiedFields: repaired.modifiedFields,
  };
}
