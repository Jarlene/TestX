import { describe, expect, it } from 'vitest';
import { LEVEL_ORDER } from '../../../src/core/levelOrder';
import { getAbilityTipBirdTypeIds } from '../../../src/core/registry';
import {
  createDefaultSave,
  getSaveByteLength,
  isValidLevelId,
  SAVE_KEYS,
  SAVE_MAX_BYTES,
  SAVE_SCHEMA_VERSION,
  serializeSave,
  type SaveData,
} from '../../../src/core/saveSchema';
import {
  classifyAndRepairSave,
  repairSaveFields,
  type RepairSaveFieldsResult,
} from '../../../src/core/saveValidator';
import {
  ABILITY_TIPS_INVALID_RAW,
  CONFLICT_CORRUPT_RAW,
  DEFAULT_SAVE_FIXTURE,
  FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS,
  FIELD_REPAIR_EXPECTED_SAVE,
  FIELD_REPAIR_SAMPLE_RAW,
  FIXED_NOW_ISO,
  HIGH_VERSION_SAVE_JSON,
  PROTO_POLLUTION_SAVE_JSON,
  SAVE_JSON_16384_BYTES,
  SAVE_JSON_16385_BYTES,
  SCRIPT_TEXT_SAVE_JSON,
  VALID_CLEARED_AT_PLUS_ZERO,
  VALID_CLEARED_AT_Z,
  VALID_LEVEL_1_1_RECORD,
  VALID_MULTI_LEVEL_SAVE,
  VALID_MULTI_LEVEL_SAVE_JSON,
} from '../../fixtures/saveFixtures';

function repairWith(overrides: Record<string, unknown>): RepairSaveFieldsResult {
  return repairSaveFields({ schemaVersion: 1, ...overrides }, FIXED_NOW_ISO);
}

describe('AC-16 / AC-23 saveSchema 常量、默认存档与字节边界', () => {
  it('SAVE_KEYS 精确为主键与备份键', () => {
    expect(SAVE_KEYS).toEqual({
      main: 'slingshot-birds-save',
      corrupt: 'slingshot-birds-save-corrupt',
    });
    expect(SAVE_KEYS.main).toBe('slingshot-birds-save');
    expect(SAVE_KEYS.corrupt).toBe('slingshot-birds-save-corrupt');
  });

  it('schemaVersion=1 且存档上限为 16384 字节', () => {
    expect(SAVE_SCHEMA_VERSION).toBe(1);
    expect(SAVE_MAX_BYTES).toBe(16384);
  });

  it('createDefaultSave 精确返回 DR-06 默认存档', () => {
    const expected: SaveData = {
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

    expect(createDefaultSave()).toEqual(expected);
    expect(createDefaultSave()).toEqual(DEFAULT_SAVE_FIXTURE);
    expect(createDefaultSave().schemaVersion).toBe(SAVE_SCHEMA_VERSION);
  });

  it('serializeSave 输出完整 JSON 且可被 JSON.parse 还原', () => {
    const save: SaveData = VALID_MULTI_LEVEL_SAVE;
    const json = serializeSave(save);

    expect(json).toBe(JSON.stringify(save));
    expect(JSON.parse(json)).toEqual(save);
    expect(getSaveByteLength(json)).toBe(new TextEncoder().encode(json).length);
  });

  it('getSaveByteLength 按 UTF-8 字节计数，而非字符数', () => {
    expect(getSaveByteLength('')).toBe(0);
    expect(getSaveByteLength('abc')).toBe(3);
    expect(getSaveByteLength('中')).toBe(new TextEncoder().encode('中').length);
    expect(getSaveByteLength('中文')).toBe(6);
    expect(getSaveByteLength('😀')).toBe(4);
    const sample = '{"a":"弹弓","b":"<script>"}';
    expect(getSaveByteLength(sample)).toBe(new TextEncoder().encode(sample).length);
  });

  it('16384 字节边界合法、16385 字节不合法（UTF-8 字节数）', () => {
    expect(new TextEncoder().encode(SAVE_JSON_16384_BYTES).length).toBe(16384);
    expect(new TextEncoder().encode(SAVE_JSON_16385_BYTES).length).toBe(16385);
    expect(getSaveByteLength(SAVE_JSON_16384_BYTES)).toBe(16384);
    expect(getSaveByteLength(SAVE_JSON_16385_BYTES)).toBe(16385);
    expect(getSaveByteLength(SAVE_JSON_16384_BYTES) <= SAVE_MAX_BYTES).toBe(true);
    expect(getSaveByteLength(SAVE_JSON_16385_BYTES) <= SAVE_MAX_BYTES).toBe(false);
    expect(() => JSON.parse(SAVE_JSON_16384_BYTES)).not.toThrow();
  });

  it('isValidLevelId 对 12 个规范关卡 ID 返回 true，其余返回 false', () => {
    for (const levelId of LEVEL_ORDER) {
      expect(isValidLevelId(levelId)).toBe(true);
    }

    const invalidIds: readonly unknown[] = [
      '',
      '0-1',
      '1-5',
      '3-5',
      '4-1',
      '9-9',
      '1-1 ',
      1,
      null,
      undefined,
      {},
      [],
      'constructor',
      'toString',
      '__proto__',
      'hasOwnProperty',
    ];
    for (const id of invalidIds) {
      expect(isValidLevelId(id)).toBe(false);
    }
  });
});

describe('AC-16 / AC-23 classifyAndRepairSave 三级判定', () => {
  describe('无存档与正常存档', () => {
    it('raw===null 判为 normal、返回默认存档且不备份', () => {
      const result = classifyAndRepairSave(null, FIXED_NOW_ISO);

      expect(result.mode).toBe('normal');
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
      expect(result.repaired).toBe(false);
      expect(result.backedUp).toBe(false);
      expect(result.raw).toBeUndefined();
      expect(result.modifiedFields ?? []).toEqual([]);
    });

    it('完整合法的 schemaVersion=1 存档判为 normal，repairSaveFields 不改动且 modifiedFields 为空', () => {
      const result = classifyAndRepairSave(VALID_MULTI_LEVEL_SAVE_JSON, FIXED_NOW_ISO);

      expect(result.mode).toBe('normal');
      expect(result.save).toEqual(VALID_MULTI_LEVEL_SAVE);
      expect(result.repaired).toBe(false);
      expect(result.modifiedFields).toEqual([]);
      expect(result.backedUp ?? false).toBe(false);
    });

    it('仅含 schemaVersion=1 的存档补齐全部默认字段并判为 normal', () => {
      const result = classifyAndRepairSave('{"schemaVersion":1}', FIXED_NOW_ISO);

      expect(result.mode).toBe('normal');
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
      expect(result.repaired).toBe(true);
      expect(result.backedUp ?? false).toBe(false);
      expect(Array.isArray(result.modifiedFields)).toBe(true);
    });
  });

  describe('致命损坏（corrupt）与判定顺序', () => {
    const FATAL_CASES: readonly { readonly label: string; readonly raw: string }[] = [
      { label: '空字符串', raw: '' },
      { label: '截断 JSON', raw: '{ "schemaVersion": 1' },
      { label: '普通文本', raw: 'not json' },
      { label: '顶层数组', raw: '[]' },
      { label: '顶层 null', raw: 'null' },
      { label: '顶层字符串', raw: '"save"' },
      { label: '顶层数字', raw: '123' },
      { label: '顶层布尔', raw: 'true' },
      { label: 'schemaVersion 缺失', raw: '{}' },
      { label: 'schemaVersion 为字符串', raw: '{"schemaVersion":"1"}' },
      { label: 'schemaVersion 为浮点', raw: '{"schemaVersion":1.5}' },
      { label: 'schemaVersion 为 null', raw: '{"schemaVersion":null}' },
      { label: 'schemaVersion 为 0', raw: '{"schemaVersion":0}' },
      { label: 'schemaVersion 为负数', raw: '{"schemaVersion":-1}' },
      { label: 'levels 为字符串', raw: '{"schemaVersion":1,"levels":"oops"}' },
      { label: 'levels 为数组', raw: '{"schemaVersion":1,"levels":[]}' },
      { label: 'levels 为 null', raw: '{"schemaVersion":1,"levels":null}' },
      { label: 'levels 为数字', raw: '{"schemaVersion":1,"levels":1}' },
      { label: 'settings 为字符串', raw: '{"schemaVersion":1,"settings":"oops"}' },
      { label: 'settings 为数组', raw: '{"schemaVersion":1,"settings":[]}' },
      { label: 'settings 为 null', raw: '{"schemaVersion":1,"settings":null}' },
      { label: 'settings 为布尔', raw: '{"schemaVersion":1,"settings":false}' },
      { label: 'tutorial 为字符串', raw: '{"schemaVersion":1,"tutorial":"oops"}' },
      { label: 'tutorial 为数组', raw: '{"schemaVersion":1,"tutorial":[]}' },
      { label: 'tutorial 为 null', raw: '{"schemaVersion":1,"tutorial":null}' },
      { label: 'tutorial 为数字', raw: '{"schemaVersion":1,"tutorial":42}' },
      { label: '高版本且 levels 非法（致命优先于只读）', raw: CONFLICT_CORRUPT_RAW },
      {
        label: '高版本且 settings 非法（致命优先于只读）',
        raw: '{"schemaVersion":9,"settings":[]}',
      },
    ];

    it.each(FATAL_CASES)('$label → corrupt，返回默认存档、backedUp=true 与原始 raw', ({ raw }) => {
      const result = classifyAndRepairSave(raw, FIXED_NOW_ISO);

      expect(result.mode).toBe('corrupt');
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
      expect(result.backedUp).toBe(true);
      expect(result.raw).toBe(raw);
    });

    it('冲突样例 {"schemaVersion":2,"levels":"oops"} 命中致命损坏而非只读', () => {
      const result = classifyAndRepairSave(CONFLICT_CORRUPT_RAW, FIXED_NOW_ISO);

      expect(result.mode).toBe('corrupt');
      expect(result.backedUp).toBe(true);
      expect(result.raw).toBe(CONFLICT_CORRUPT_RAW);
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
    });
  });

  describe('高版本只读（readonly）', () => {
    it('schemaVersion 为大于 1 的整数判 readonly，返回默认存档与 raw 且不备份', () => {
      const result = classifyAndRepairSave(HIGH_VERSION_SAVE_JSON, FIXED_NOW_ISO);

      expect(result.mode).toBe('readonly');
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
      expect(result.raw).toBe(HIGH_VERSION_SAVE_JSON);
      expect(result.backedUp ?? false).toBe(false);
      expect(result.repaired ?? false).toBe(false);
    });

    it('高版本仅含 schemaVersion 时也判 readonly，且不返回原内容作为存档', () => {
      const raw = '{"schemaVersion":2}';
      const result = classifyAndRepairSave(raw, FIXED_NOW_ISO);

      expect(result.mode).toBe('readonly');
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
      expect(result.raw).toBe(raw);
      expect(result.backedUp ?? false).toBe(false);
    });

    it('schemaVersion=99 判 readonly', () => {
      const raw =
        '{"schemaVersion":99,"unlockedLevelId":"3-4","levels":{},"settings":{},"tutorial":{}}';
      const result = classifyAndRepairSave(raw, FIXED_NOW_ISO);

      expect(result.mode).toBe('readonly');
      expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
      expect(result.raw).toBe(raw);
    });
  });
});

describe('AC-23 / DR-06 repairSaveFields 字段级修复', () => {
  it('AC-23 / TC-030 完整字段修复样例：回退非法字段并保留合法记录', () => {
    const parsed = JSON.parse(FIELD_REPAIR_SAMPLE_RAW) as unknown;
    const repaired = repairSaveFields(parsed, FIXED_NOW_ISO);

    expect(repaired.save).toEqual(FIELD_REPAIR_EXPECTED_SAVE);
    expect(repaired.repaired).toBe(true);
    expect(repaired.modifiedFields).toEqual(
      expect.arrayContaining([...FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS]),
    );
  });

  it('AC-23 通过 classifyAndRepairSave 修复后判 normal、不备份，且二次校验幂等', () => {
    const result = classifyAndRepairSave(FIELD_REPAIR_SAMPLE_RAW, FIXED_NOW_ISO);

    expect(result.mode).toBe('normal');
    expect(result.save).toEqual(FIELD_REPAIR_EXPECTED_SAVE);
    expect(result.repaired).toBe(true);
    expect(result.backedUp ?? false).toBe(false);
    expect(result.modifiedFields).toEqual(
      expect.arrayContaining([...FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS]),
    );

    const second = classifyAndRepairSave(serializeSave(result.save), FIXED_NOW_ISO);
    expect(second.mode).toBe('normal');
    expect(second.save).toEqual(FIELD_REPAIR_EXPECTED_SAVE);
    expect(second.repaired).toBe(false);
    expect(second.modifiedFields).toEqual([]);
  });

  it('repairSaveFields 对完整合法存档返回 repaired=false 且 modifiedFields=[]', () => {
    const result = repairSaveFields(VALID_MULTI_LEVEL_SAVE, FIXED_NOW_ISO);

    expect(result.save).toEqual(VALID_MULTI_LEVEL_SAVE);
    expect(result.repaired).toBe(false);
    expect(result.modifiedFields).toEqual([]);
  });

  describe('unlockedLevelId', () => {
    it('12 个规范关卡 ID 原样保留', () => {
      for (const levelId of LEVEL_ORDER) {
        const result = repairWith({ unlockedLevelId: levelId });
        expect(result.save.unlockedLevelId).toBe(levelId);
      }
    });

    it('缺失或非法 unlockedLevelId 回退为 "1-1" 并记录 modifiedFields', () => {
      const missing = repairWith({});
      expect(missing.save.unlockedLevelId).toBe('1-1');
      expect(missing.repaired).toBe(true);

      const invalidIds: readonly unknown[] = [
        '9-9',
        '1-5',
        '0-1',
        '',
        '01-1',
        1,
        null,
        undefined,
        ['1-1'],
        {},
        'constructor',
        'toString',
        '__proto__',
      ];
      for (const unlockedLevelId of invalidIds) {
        const result = repairWith({ unlockedLevelId });
        expect(result.save.unlockedLevelId).toBe('1-1');
        expect(result.repaired).toBe(true);
        expect(result.modifiedFields).toContain('unlockedLevelId');
      }
    });
  });

  describe('levels', () => {
    it('levels 缺失回退为 {}', () => {
      expect(repairWith({}).save.levels).toEqual({});
      expect(repairWith({ levels: {} }).save.levels).toEqual({});
    });

    it('仅保留规范关卡键，忽略非法键与原型链键名并记录 levels.9-9', () => {
      const record = {
        stars: 2,
        bestScore: 9000,
        clearedAt: VALID_CLEARED_AT_Z,
      };
      const result = repairWith({
        levels: {
          '1-1': record,
          '9-9': record,
          '1-5': record,
          '0-1': record,
          '4-1': record,
          constructor: record,
          toString: record,
        },
      });

      expect(result.save.levels).toEqual({ '1-1': record });
      const levels = result.save.levels as Record<string, unknown>;
      expect(levels['9-9']).toBeUndefined();
      expect(levels['1-5']).toBeUndefined();
      expect(levels['0-1']).toBeUndefined();
      expect(result.modifiedFields).toContain('levels.9-9');
      expect(result.repaired).toBe(true);
    });

    it('关卡条目不是普通对象时忽略该条目', () => {
      const result = repairWith({
        levels: {
          '1-1': null,
          '1-2': [],
          '1-3': 'bad',
          '1-4': 7,
          '2-1': true,
        },
      });

      expect(result.save.levels).toEqual({});
      expect(result.repaired).toBe(true);
    });

    it('bestScore 须为有限整数且 ≥0，否则丢弃整个条目并保留其他关卡', () => {
      const base = { stars: 2, clearedAt: VALID_CLEARED_AT_Z };
      const result = repairWith({
        levels: {
          '1-1': { ...base, bestScore: -1 },
          '1-2': { ...base, bestScore: 1.5 },
          '1-3': { ...base, bestScore: Number.NaN },
          '1-4': { ...base, bestScore: Number.POSITIVE_INFINITY },
          '2-1': { ...base, bestScore: '5000' },
          '2-2': { ...base },
          '2-3': { ...base, bestScore: 0 },
          '2-4': { ...base, bestScore: 12000 },
        },
      });

      expect(result.save.levels).toEqual({
        '2-3': { stars: 2, bestScore: 0, clearedAt: VALID_CLEARED_AT_Z },
        '2-4': { stars: 2, bestScore: 12000, clearedAt: VALID_CLEARED_AT_Z },
      });
    });

    it('stars 非有限数字或缺失置 0，否则 Math.round 后钳制到 [0,3]', () => {
      const cases: readonly (readonly [unknown, number])[] = [
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 3],
        [2.4, 2],
        [2.5, 3],
        [3.4, 3],
        [3.7, 3],
        [7, 3],
        [-1, 0],
        [-2, 0],
        [Number.NaN, 0],
        [Number.POSITIVE_INFINITY, 0],
        [Number.NEGATIVE_INFINITY, 0],
        ['2', 0],
        [null, 0],
        [undefined, 0],
      ];

      for (const [stars, expected] of cases) {
        const result = repairWith({
          levels: {
            '1-1': { stars, bestScore: 1000, clearedAt: VALID_CLEARED_AT_Z },
          },
        });
        expect(result.save.levels['1-1']?.stars).toBe(expected);
      }

      const missingStars = repairWith({
        levels: {
          '1-1': { bestScore: 1000, clearedAt: VALID_CLEARED_AT_Z },
        },
      });
      expect(missingStars.save.levels['1-1']).toEqual({
        stars: 0,
        bestScore: 1000,
        clearedAt: VALID_CLEARED_AT_Z,
      });
    });

    it('clearedAt 合法 ISO 8601 UTC（Z 或 +00:00，含 1–3 位小数）原样保留', () => {
      const validDates = [
        '2026-12-17T08:00:00Z',
        '2026-12-17T08:00:00.5Z',
        '2026-12-17T08:00:00.12Z',
        '2026-12-17T08:00:00.123Z',
        '2026-12-17T08:00:00+00:00',
        '2026-12-17T08:00:00.123+00:00',
        VALID_CLEARED_AT_PLUS_ZERO,
      ];

      for (const clearedAt of validDates) {
        const result = repairWith({
          levels: {
            '1-1': { stars: 3, bestScore: 18000, clearedAt },
          },
        });
        expect(result.save.levels['1-1']).toEqual({
          stars: 3,
          bestScore: 18000,
          clearedAt,
        });
      }
    });

    it('clearedAt 缺失或非法时以 nowIso 兜底，并保留 stars 与 bestScore', () => {
      const invalidDates: readonly unknown[] = [
        null,
        123,
        {},
        'not-a-date',
        '2026-12-17T08:00:00',
        '2026-12-17 08:00:00Z',
        '2026-12-17T08:00:00+08:00',
        '2026-12-17T08:00:00-05:00',
        '2026-12-17T08:00:00.1234Z',
        '2026-13-01T00:00:00Z',
        '<script>alert(1)</script>',
      ];

      for (const clearedAt of invalidDates) {
        const result = repairWith({
          levels: {
            '1-1': { stars: 2, bestScore: 9000, clearedAt },
          },
        });
        expect(result.save.levels['1-1']).toEqual({
          stars: 2,
          bestScore: 9000,
          clearedAt: FIXED_NOW_ISO,
        });
        expect(result.repaired).toBe(true);
      }

      const missing = repairWith({
        levels: {
          '1-1': { stars: 2, bestScore: 9000 },
        },
      });
      expect(missing.save.levels['1-1']).toEqual({
        stars: 2,
        bestScore: 9000,
        clearedAt: FIXED_NOW_ISO,
      });
    });
  });

  describe('settings', () => {
    it('settings 缺失或空对象时补齐默认值 80/60/80/false/true', () => {
      const expectedSettings = DEFAULT_SAVE_FIXTURE.settings;

      expect(repairWith({}).save.settings).toEqual(expectedSettings);
      expect(repairWith({ settings: {} }).save.settings).toEqual(expectedSettings);
    });

    it('音量先 Math.round(v/10)*10 后钳制到 [0,100]', () => {
      const cases: readonly (readonly [number, number])[] = [
        [150, 100],
        [104, 100],
        [105, 100],
        [100, 100],
        [53, 50],
        [49, 50],
        [35, 40],
        [44, 40],
        [45, 50],
        [5, 10],
        [4, 0],
        [0, 0],
        [-5, 0],
        [-999, 0],
      ];

      for (const [value, expected] of cases) {
        const result = repairWith({
          settings: { masterVolume: value, musicVolume: value, sfxVolume: value },
        });
        expect(result.save.settings).toEqual({
          masterVolume: expected,
          musicVolume: expected,
          sfxVolume: expected,
          muted: false,
          trajectoryPreview: true,
        });
      }
    });

    it('音量非有限数字或非数字时按字段默认值 80/60/80', () => {
      const result = repairWith({
        settings: {
          masterVolume: Number.NaN,
          musicVolume: Number.POSITIVE_INFINITY,
          sfxVolume: '50',
        },
      });
      expect(result.save.settings).toEqual({
        masterVolume: 80,
        musicVolume: 60,
        sfxVolume: 80,
        muted: false,
        trajectoryPreview: true,
      });

      const invalidNumbers = repairWith({
        settings: {
          masterVolume: null,
          musicVolume: undefined,
          sfxVolume: Number.NEGATIVE_INFINITY,
        },
      });
      expect(invalidNumbers.save.settings).toEqual(DEFAULT_SAVE_FIXTURE.settings);
    });

    it('muted 非布尔置 false，布尔值保留', () => {
      expect(repairWith({ settings: { muted: true } }).save.settings.muted).toBe(true);
      expect(repairWith({ settings: { muted: false } }).save.settings.muted).toBe(false);

      for (const muted of ['true', 'false', 1, 0, null, {}, []]) {
        expect(repairWith({ settings: { muted } }).save.settings.muted).toBe(false);
      }
    });

    it('trajectoryPreview 非布尔置 true，布尔值保留', () => {
      expect(
        repairWith({ settings: { trajectoryPreview: false } }).save.settings.trajectoryPreview,
      ).toBe(false);
      expect(
        repairWith({ settings: { trajectoryPreview: true } }).save.settings.trajectoryPreview,
      ).toBe(true);

      for (const trajectoryPreview of ['true', 'false', 1, 0, null, {}, []]) {
        expect(
          repairWith({ settings: { trajectoryPreview } }).save.settings.trajectoryPreview,
        ).toBe(true);
      }
    });
  });

  describe('tutorial', () => {
    it('tutorial 缺失或空对象时补齐默认值', () => {
      const expectedTutorial = { introSeen: false, abilityTipsSeen: [] };

      expect(repairWith({}).save.tutorial).toEqual(expectedTutorial);
      expect(repairWith({ tutorial: {} }).save.tutorial).toEqual(expectedTutorial);
    });

    it('introSeen 非布尔置 false，布尔值保留', () => {
      expect(repairWith({ tutorial: { introSeen: true } }).save.tutorial.introSeen).toBe(true);
      expect(repairWith({ tutorial: { introSeen: false } }).save.tutorial.introSeen).toBe(false);

      for (const introSeen of ['yes', 'true', 1, 0, null, {}, []]) {
        const result = repairWith({ tutorial: { introSeen } });
        expect(result.save.tutorial.introSeen).toBe(false);
        expect(result.repaired).toBe(true);
      }
    });

    it('abilityTipsSeen 非数组置 []', () => {
      for (const abilityTipsSeen of ['chuck', 123, null, {}, true]) {
        expect(repairWith({ tutorial: { abilityTipsSeen } }).save.tutorial.abilityTipsSeen).toEqual(
          [],
        );
      }
      expect(repairWith({ tutorial: {} }).save.tutorial.abilityTipsSeen).toEqual([]);
    });

    it('abilityTipsSeen 过滤为 getAbilityTipBirdTypeIds() 子集、去重并按派生顺序输出', () => {
      expect(getAbilityTipBirdTypeIds()).toEqual(['chuck', 'blues', 'bomb']);

      const result = repairWith({
        tutorial: {
          abilityTipsSeen: [
            'bomb',
            'red',
            'chuck',
            'blues',
            'chuck',
            'bomb',
            'unknown',
            42,
            null,
            '<script>alert(1)</script>',
          ],
        },
      });
      expect(result.save.tutorial.abilityTipsSeen).toEqual(['chuck', 'blues', 'bomb']);
      expect(result.repaired).toBe(true);
    });

    it('abilityTipsSeen 输入顺序打乱仍按派生顺序输出', () => {
      const reversed = repairWith({
        tutorial: { abilityTipsSeen: ['bomb', 'blues'] },
      });
      expect(reversed.save.tutorial.abilityTipsSeen).toEqual(['blues', 'bomb']);

      const duplicated = repairWith({
        tutorial: { abilityTipsSeen: ['chuck', 'chuck'] },
      });
      expect(duplicated.save.tutorial.abilityTipsSeen).toEqual(['chuck']);
    });

    it('abilityTipsSeen 非法数组样例仅保留合法子集', () => {
      const result = classifyAndRepairSave(ABILITY_TIPS_INVALID_RAW, FIXED_NOW_ISO);

      expect(result.mode).toBe('normal');
      expect(result.repaired).toBe(true);
      expect(result.save.tutorial.abilityTipsSeen).toEqual(['chuck', 'bomb']);
    });
  });

  it('AC-23 边界组合样例成立：非法键忽略、音量钳制、introSeen 回退、合法记录保留', () => {
    const result = classifyAndRepairSave(FIELD_REPAIR_SAMPLE_RAW, FIXED_NOW_ISO);

    expect(result.mode).toBe('normal');
    expect(result.save.unlockedLevelId).toBe('1-1');
    expect((result.save.levels as Record<string, unknown>)['9-9']).toBeUndefined();
    expect(result.save.levels['1-1']).toEqual(VALID_LEVEL_1_1_RECORD);
    expect(result.save.settings.masterVolume).toBe(100);
    expect(result.save.tutorial.introSeen).toBe(false);
    expect(result.backedUp ?? false).toBe(false);
  });
});

describe('AC-23 安全与纯函数边界', () => {
  it('仅处理自有属性，不合并 __proto__ 或原型链键', () => {
    const result = classifyAndRepairSave(PROTO_POLLUTION_SAVE_JSON, FIXED_NOW_ISO);

    expect(result.mode).toBe('normal');
    expect(result.save).toEqual({
      ...DEFAULT_SAVE_FIXTURE,
      levels: {
        '1-1': { stars: 2, bestScore: 9000, clearedAt: VALID_CLEARED_AT_Z },
      },
    });
    expect(Object.keys(result.save)).toEqual([
      'schemaVersion',
      'unlockedLevelId',
      'levels',
      'settings',
      'tutorial',
    ]);
    expect(Object.getPrototypeOf(result.save)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(result.save.settings)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.save, 'polluted')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.save.levels, '__proto__')).toBe(false);
  });

  it('repairSaveFields 忽略继承属性，只读取自有属性', () => {
    const inherited = Object.create({
      unlockedLevelId: '3-4',
      levels: { '1-1': VALID_LEVEL_1_1_RECORD },
      settings: {
        masterVolume: 10,
        musicVolume: 10,
        sfxVolume: 10,
        muted: true,
        trajectoryPreview: false,
      },
      tutorial: { introSeen: true, abilityTipsSeen: ['chuck'] },
    }) as Record<string, unknown>;
    inherited.schemaVersion = 1;

    const result = repairSaveFields(inherited, FIXED_NOW_ISO);

    expect(result.save).toEqual(DEFAULT_SAVE_FIXTURE);
  });

  it('含 <script> 文本的存档作为普通 JSON 字符串解析并完成修复，不执行脚本', () => {
    expect(SCRIPT_TEXT_SAVE_JSON).toContain('<script>');

    const result = classifyAndRepairSave(SCRIPT_TEXT_SAVE_JSON, FIXED_NOW_ISO);

    expect(result.mode).toBe('normal');
    expect(result.repaired).toBe(true);
    expect(result.save.unlockedLevelId).toBe('1-1');
    expect(result.save.tutorial.abilityTipsSeen).toEqual(['chuck']);
    expect(result.save).toEqual({
      ...DEFAULT_SAVE_FIXTURE,
      tutorial: { introSeen: false, abilityTipsSeen: ['chuck'] },
    });
  });

  it('入参冻结不抛异常、不被修改，且对同一输入两次调用结构相等', () => {
    const frozenInput = Object.freeze({
      schemaVersion: 1,
      unlockedLevelId: '9-9',
      levels: Object.freeze({
        '1-1': Object.freeze({
          stars: 3,
          bestScore: 18000,
          clearedAt: 'invalid-date',
        }),
      }),
      settings: Object.freeze({ masterVolume: 150 }),
      tutorial: Object.freeze({
        introSeen: 'yes',
        abilityTipsSeen: Object.freeze(['bomb', 'chuck', 'bomb']),
      }),
    });

    const first = repairSaveFields(frozenInput, FIXED_NOW_ISO);
    const second = repairSaveFields(frozenInput, FIXED_NOW_ISO);

    expect(first).toEqual(second);
    expect(first.save).toEqual({
      schemaVersion: 1,
      unlockedLevelId: '1-1',
      levels: {
        '1-1': { stars: 3, bestScore: 18000, clearedAt: FIXED_NOW_ISO },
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
        abilityTipsSeen: ['chuck', 'bomb'],
      },
    });
  });

  it('修复结果幂等：修复后序列化再校验得到 repaired=false 且 modifiedFields=[]', () => {
    const samples = [
      FIELD_REPAIR_SAMPLE_RAW,
      ABILITY_TIPS_INVALID_RAW,
      SCRIPT_TEXT_SAVE_JSON,
      '{"schemaVersion":1,"unlockedLevelId":"1-1","levels":{' +
        '"1-1":{"stars":9,"bestScore":"x","clearedAt":"bad"},' +
        '"1-2":{"stars":3,"bestScore":18000,"clearedAt":"bad"}},' +
        '"settings":{"masterVolume":999,"musicVolume":999,"muted":"x","trajectoryPreview":"x"},' +
        '"tutorial":{"introSeen":"yes","abilityTipsSeen":["bomb","chuck","bomb","bad"]}}',
    ];

    for (const raw of samples) {
      const first = classifyAndRepairSave(raw, FIXED_NOW_ISO);
      expect(first.mode).toBe('normal');

      const second = classifyAndRepairSave(serializeSave(first.save), FIXED_NOW_ISO);
      expect(second.mode).toBe('normal');
      expect(second.save).toEqual(first.save);
      expect(second.repaired).toBe(false);
      expect(second.modifiedFields).toEqual([]);
    }
  });

  it('classifyAndRepairSave 对同一 raw 两次调用结构相等（确定性）', () => {
    const raw = FIELD_REPAIR_SAMPLE_RAW;
    const first = classifyAndRepairSave(raw, FIXED_NOW_ISO);
    const second = classifyAndRepairSave(raw, FIXED_NOW_ISO);

    expect(first).toEqual(second);
    expect(classifyAndRepairSave(null, FIXED_NOW_ISO)).toEqual(
      classifyAndRepairSave(null, FIXED_NOW_ISO),
    );
  });
});
