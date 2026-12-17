/**
 * Shared DR-06 save fixtures (owner: TASK-025; read-only for TASK-033 and others).
 *
 * All values are fixed, deterministic test data. Expected results are written
 * out literally instead of being derived from production helpers so that the
 * tests fail when the implementation is wrong or missing.
 */

import type { SaveData } from '../../src/core/saveSchema';

export interface CorruptRawSample {
  readonly label: string;
  readonly raw: string;
}

export const FIXED_NOW_ISO = '2026-12-17T08:00:00.000Z';
export const LATER_NOW_ISO = '2026-12-18T09:30:15.250Z';

export const VALID_CLEARED_AT_Z = '2026-12-17T08:00:00.000Z';
export const VALID_CLEARED_AT_PLUS_ZERO = '2026-12-16T23:59:59+00:00';

export const DEFAULT_SAVE_FIXTURE: SaveData = {
  schemaVersion: 1,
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

export const VALID_LEVEL_1_1_RECORD = {
  stars: 3,
  bestScore: 18000,
  clearedAt: VALID_CLEARED_AT_Z,
} as const;

export const VALID_LEVEL_1_2_RECORD = {
  stars: 2,
  bestScore: 15000,
  clearedAt: VALID_CLEARED_AT_PLUS_ZERO,
} as const;

export const VALID_MULTI_LEVEL_SAVE: SaveData = {
  schemaVersion: 1,
  unlockedLevelId: '2-1',
  levels: {
    '1-1': VALID_LEVEL_1_1_RECORD,
    '1-2': VALID_LEVEL_1_2_RECORD,
    '2-1': { stars: 1, bestScore: 8000, clearedAt: '2026-12-17T10:30:00Z' },
  },
  settings: {
    masterVolume: 50,
    musicVolume: 90,
    sfxVolume: 70,
    muted: true,
    trajectoryPreview: false,
  },
  tutorial: {
    introSeen: true,
    abilityTipsSeen: ['chuck', 'bomb'],
  },
};

export const VALID_MULTI_LEVEL_SAVE_JSON = JSON.stringify(VALID_MULTI_LEVEL_SAVE);

/** AC-23 / TC-030 field-level repair sample (schemaVersion 1). */
export const FIELD_REPAIR_SAMPLE_RAW = JSON.stringify({
  schemaVersion: 1,
  unlockedLevelId: '9-9',
  levels: {
    '9-9': { stars: 3, bestScore: 18000, clearedAt: VALID_CLEARED_AT_Z },
    '1-1': { stars: 3, bestScore: 18000, clearedAt: VALID_CLEARED_AT_Z },
  },
  settings: { masterVolume: 150 },
  tutorial: { introSeen: 'yes' },
});

export const FIELD_REPAIR_EXPECTED_SAVE: SaveData = {
  schemaVersion: 1,
  unlockedLevelId: '1-1',
  levels: {
    '1-1': { stars: 3, bestScore: 18000, clearedAt: VALID_CLEARED_AT_Z },
  },
  settings: {
    masterVolume: 100,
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

export const FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS = [
  'unlockedLevelId',
  'levels.9-9',
  'settings.masterVolume',
  'tutorial.introSeen',
] as const;

export const ILLEGAL_JSON_RAW = '{not-json';

export const OUT_OF_RANGE_SAVE_JSON = JSON.stringify({
  schemaVersion: 1,
  unlockedLevelId: '1-1',
  levels: {
    '1-1': { stars: 7, bestScore: 18000, clearedAt: VALID_CLEARED_AT_Z },
  },
  settings: { masterVolume: 150, musicVolume: -5, sfxVolume: 53 },
  tutorial: { introSeen: false, abilityTipsSeen: [] },
});

export const TYPE_ERROR_SAVE_JSON = JSON.stringify({
  schemaVersion: 1,
  unlockedLevelId: '9-9',
  levels: {
    '1-1': { stars: '2', bestScore: 'bad', clearedAt: 123 },
    '1-2': 'not-an-object',
  },
  settings: { masterVolume: 'loud', muted: 'no', trajectoryPreview: 'yes' },
  tutorial: { introSeen: 'yes', abilityTipsSeen: 'chuck' },
});

export const ILLEGAL_KEY_SAVE_JSON = JSON.stringify({
  schemaVersion: 1,
  unlockedLevelId: '1-1',
  levels: {
    '9-9': { stars: 3, bestScore: 18000, clearedAt: VALID_CLEARED_AT_Z },
    '1-5': { stars: 1, bestScore: 1000, clearedAt: VALID_CLEARED_AT_Z },
    '1-1': { stars: 2, bestScore: 9000, clearedAt: VALID_CLEARED_AT_Z },
  },
  settings: {},
  tutorial: {},
});

export const HIGH_VERSION_SAVE_JSON = JSON.stringify({
  schemaVersion: 2,
  unlockedLevelId: '2-1',
  levels: {
    '1-1': { stars: 3, bestScore: 12000, clearedAt: VALID_CLEARED_AT_Z },
  },
  settings: {
    masterVolume: 50,
    musicVolume: 50,
    sfxVolume: 50,
    muted: true,
    trajectoryPreview: false,
  },
  tutorial: { introSeen: true, abilityTipsSeen: ['chuck'] },
});

export const CONFLICT_CORRUPT_RAW = '{"schemaVersion":2,"levels":"oops"}';

export const ABILITY_TIPS_INVALID_RAW = JSON.stringify({
  schemaVersion: 1,
  unlockedLevelId: '2-1',
  levels: {},
  settings: {},
  tutorial: {
    introSeen: true,
    abilityTipsSeen: ['bomb', 'red', 'chuck', 'chuck', '<script>alert(1)</script>', 42],
  },
});

export const SCRIPT_TEXT_SAVE_JSON = JSON.stringify({
  schemaVersion: 1,
  unlockedLevelId: '<script>alert(1)</script>',
  levels: {},
  settings: {},
  tutorial: {
    introSeen: false,
    abilityTipsSeen: ['<script>alert(1)</script>', 'chuck'],
  },
});

/** Raw JSON string keeps an own "__proto__" key that JSON.stringify(object) would drop. */
export const PROTO_POLLUTION_SAVE_JSON =
  '{"schemaVersion":1,"unlockedLevelId":"1-1",' +
  '"levels":{"__proto__":{"stars":3,"bestScore":100,"clearedAt":"2026-12-17T08:00:00.000Z"},' +
  '"1-1":{"stars":2,"bestScore":9000,"clearedAt":"2026-12-17T08:00:00.000Z"}},' +
  '"settings":{"masterVolume":80,"__proto__":{"polluted":true}},' +
  '"tutorial":{"introSeen":false,"abilityTipsSeen":[]},' +
  '"__proto__":{"polluted":true}}';

export const CORRUPT_RAW_SAMPLES: readonly CorruptRawSample[] = [
  { label: '非法 JSON（空串）', raw: '' },
  { label: '非法 JSON（截断）', raw: '{ "schemaVersion": 1' },
  { label: '非法 JSON（普通文本）', raw: 'not json' },
  { label: '顶层数组', raw: '[]' },
  { label: '顶层 null', raw: 'null' },
  { label: '顶层字符串', raw: '"save"' },
  { label: '顶层数字', raw: '123' },
  { label: '顶层布尔', raw: 'true' },
  { label: 'schemaVersion 缺失', raw: '{}' },
  { label: 'schemaVersion 为字符串', raw: '{"schemaVersion":"1"}' },
  { label: 'schemaVersion 为浮点', raw: '{"schemaVersion":1.5}' },
  { label: 'schemaVersion 为 0', raw: '{"schemaVersion":0}' },
  { label: 'schemaVersion 为负数', raw: '{"schemaVersion":-1}' },
  { label: 'levels 为字符串', raw: '{"schemaVersion":1,"levels":"oops"}' },
  { label: 'levels 为数组', raw: '{"schemaVersion":1,"levels":[]}' },
  { label: 'levels 为 null', raw: '{"schemaVersion":1,"levels":null}' },
  { label: 'settings 为字符串', raw: '{"schemaVersion":1,"settings":"oops"}' },
  { label: 'settings 为数组', raw: '{"schemaVersion":1,"settings":[]}' },
  { label: 'settings 为 null', raw: '{"schemaVersion":1,"settings":null}' },
  { label: 'tutorial 为字符串', raw: '{"schemaVersion":1,"tutorial":"oops"}' },
  { label: 'tutorial 为数组', raw: '{"schemaVersion":1,"tutorial":[]}' },
  { label: 'tutorial 为 null', raw: '{"schemaVersion":1,"tutorial":null}' },
  { label: '高版本且 levels 非法（致命优先）', raw: CONFLICT_CORRUPT_RAW },
];

/**
 * Builds a valid JSON document padded with trailing JSON whitespace to an
 * exact UTF-8 byte length (used for the 16384 / 16385 boundary).
 */
export function createJsonWithByteLength(targetBytes: number): string {
  const base = JSON.stringify(DEFAULT_SAVE_FIXTURE);
  const baseBytes = new TextEncoder().encode(base).length;
  if (targetBytes < baseBytes) {
    throw new Error(`targetBytes ${targetBytes} is smaller than base save (${baseBytes})`);
  }
  return base + ' '.repeat(targetBytes - baseBytes);
}

export const SAVE_JSON_16384_BYTES = createJsonWithByteLength(16384);
export const SAVE_JSON_16385_BYTES = createJsonWithByteLength(16385);
