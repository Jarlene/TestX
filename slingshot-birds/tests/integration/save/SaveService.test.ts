import { describe, expect, it } from 'vitest';
import {
  getSaveByteLength,
  SAVE_KEYS,
  SAVE_MAX_BYTES,
  serializeSave,
  type SaveData,
} from '../../../src/core/saveSchema';
import { MemoryStorageAdapter, type StoragePort } from '../../../src/platform/storage';
import {
  SaveService,
  type SaveServiceLoadResult,
  type SaveWriteTrigger,
} from '../../../src/save/SaveService';
import {
  CollectingLogger,
  FixedClock,
  NotifyCollector,
  RecordingStorage,
} from '../../fixtures/fakes';
import {
  CONFLICT_CORRUPT_RAW,
  CORRUPT_RAW_SAMPLES,
  DEFAULT_SAVE_FIXTURE,
  FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS,
  FIELD_REPAIR_EXPECTED_SAVE,
  FIELD_REPAIR_SAMPLE_RAW,
  FIXED_NOW_ISO,
  HIGH_VERSION_SAVE_JSON,
  ILLEGAL_JSON_RAW,
  LATER_NOW_ISO,
  VALID_MULTI_LEVEL_SAVE,
  VALID_MULTI_LEVEL_SAVE_JSON,
} from '../../fixtures/saveFixtures';

const DEFAULT_SAVE_JSON = serializeSave(DEFAULT_SAVE_FIXTURE);

interface Harness {
  readonly service: SaveService;
  readonly logger: CollectingLogger;
  readonly notifier: NotifyCollector;
}

function createHarness(storage: StoragePort, clockIso: string = FIXED_NOW_ISO): Harness {
  const logger = new CollectingLogger();
  const notifier = new NotifyCollector();
  const clock = new FixedClock(Date.parse(clockIso), clockIso);
  const service = new SaveService({ storage, clock, logger, notify: notifier.notify });
  return { service, logger, notifier };
}

interface CorruptSeedHooks {
  readonly throwOnBackupGet?: boolean;
  readonly throwOnCorruptSet?: boolean;
  readonly throwOnMainSet?: boolean;
  readonly readBackMain?: string | null;
}

function createCorruptSeedStorage(
  mainRaw: string,
  hooks: CorruptSeedHooks = {},
): { inner: MemoryStorageAdapter; storage: RecordingStorage } {
  const inner = new MemoryStorageAdapter();
  inner.setItem(SAVE_KEYS.main, mainRaw);
  let mainSets = 0;
  const port: StoragePort = {
    getItem(key: string): string | null {
      if (hooks.throwOnBackupGet && key === SAVE_KEYS.corrupt) {
        throw new Error('simulated backup getItem failure');
      }
      if (mainSets > 0 && hooks.readBackMain !== undefined && key === SAVE_KEYS.main) {
        return hooks.readBackMain;
      }
      return inner.getItem(key);
    },
    setItem(key: string, value: string): void {
      if (hooks.throwOnCorruptSet && key === SAVE_KEYS.corrupt) {
        throw new Error('simulated backup setItem failure');
      }
      if (key === SAVE_KEYS.main) {
        if (hooks.throwOnMainSet) {
          throw new Error('simulated main setItem failure');
        }
        mainSets += 1;
      }
      inner.setItem(key, value);
    },
    removeItem(key: string): void {
      inner.removeItem(key);
    },
  };
  return { inner, storage: new RecordingStorage(port) };
}

function createSaveWithExactBytes(targetBytes: number): SaveData {
  const base: SaveData = {
    ...DEFAULT_SAVE_FIXTURE,
    levels: { '1-1': { stars: 3, bestScore: 18000, clearedAt: '' } },
  };
  const baseBytes = getSaveByteLength(serializeSave(base));
  const padding = targetBytes - baseBytes;
  if (padding < 0) {
    throw new Error(`targetBytes ${targetBytes} is smaller than base save (${baseBytes})`);
  }
  return {
    ...base,
    levels: { '1-1': { stars: 3, bestScore: 18000, clearedAt: 'x'.repeat(padding) } },
  };
}

function createMultibyteSaveWithExactBytes(targetBytes: number): SaveData {
  const base: SaveData = {
    ...DEFAULT_SAVE_FIXTURE,
    levels: { '1-1': { stars: 3, bestScore: 18000, clearedAt: '' } },
  };
  const baseBytes = getSaveByteLength(serializeSave(base));
  const padding = targetBytes - baseBytes;
  if (padding < 0) {
    throw new Error(`targetBytes ${targetBytes} is smaller than base save (${baseBytes})`);
  }
  const multibyteChars = Math.floor(padding / 3);
  const asciiChars = padding - multibyteChars * 3;
  return {
    ...base,
    levels: {
      '1-1': {
        stars: 3,
        bestScore: 18000,
        clearedAt: '中'.repeat(multibyteChars) + 'x'.repeat(asciiChars),
      },
    },
  };
}

function expectModeGetters(
  service: SaveService,
  expected: { mode: 'normal' | 'readonly' | 'degraded'; readonly: boolean; degraded: boolean },
): void {
  expect(service.mode).toBe(expected.mode);
  expect(service.isReadonly).toBe(expected.readonly);
  expect(service.isDegraded).toBe(expected.degraded);
}

describe('AC-16 / RT-004 正常加载、默认存档与字段级修复', () => {
  it('无存档：返回 normal 默认存档，不备份也不写任何键', () => {
    const storage = new RecordingStorage(new MemoryStorageAdapter());
    const { service, logger, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'normal',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(storage.calls).toEqual([{ op: 'getItem', key: SAVE_KEYS.main }]);
    expect(notifier.keys).toEqual([]);
    expect(logger.warns).toEqual([]);
  });

  it('合法存档：使用现有存档，不主动写回、不备份、无修复日志', () => {
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, VALID_MULTI_LEVEL_SAVE_JSON);
    const storage = new RecordingStorage(inner);
    const { service, logger, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'normal',
      save: VALID_MULTI_LEVEL_SAVE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(storage.calls).toEqual([{ op: 'getItem', key: SAVE_KEYS.main }]);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(VALID_MULTI_LEVEL_SAVE_JSON);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBeNull();
    expect(notifier.keys).toEqual([]);
    expect(logger.warns).toEqual([]);
  });

  it('字段级修复：使用修复后存档、不备份不写回，并以 SAVE_FIELDS_REPAIRED 记录 warn', () => {
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, FIELD_REPAIR_SAMPLE_RAW);
    const storage = new RecordingStorage(inner);
    const { service, logger, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'normal',
      save: FIELD_REPAIR_EXPECTED_SAVE,
      repaired: true,
      backedUp: false,
      modifiedFields: [...FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS],
    });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(storage.count('setItem')).toBe(0);
    expect(storage.count('removeItem')).toBe(0);
    expect(storage.count('getItem')).toBe(1);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(FIELD_REPAIR_SAMPLE_RAW);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBeNull();
    expect(notifier.keys).toEqual([]);
    expect(logger.warns).toEqual([
      {
        module: 'save',
        errorType: 'SAVE_FIELDS_REPAIRED',
        message: FIELD_REPAIR_EXPECTED_MODIFIED_FIELDS.join(','),
      },
    ]);
    expect(logger.errors).toEqual([]);

    // 修复结果在下次显式完整写入时整份落盘。
    expect(service.write(result.save, 'level_complete')).toEqual({ ok: true });
    expect(inner.getItem(SAVE_KEYS.main)).toBe(serializeSave(FIELD_REPAIR_EXPECTED_SAVE));
  });

  it('时钟注入：字段修复的 clearedAt 使用注入 ClockPort.nowDateIso()', () => {
    const rawMissingClearedAt = JSON.stringify({
      schemaVersion: 1,
      unlockedLevelId: '1-1',
      levels: { '1-1': { stars: 2, bestScore: 9000 } },
      settings: VALID_MULTI_LEVEL_SAVE.settings,
      tutorial: VALID_MULTI_LEVEL_SAVE.tutorial,
    });
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, rawMissingClearedAt);
    const storage = new RecordingStorage(inner);
    const { service, logger } = createHarness(storage, LATER_NOW_ISO);

    const result = service.load();

    expect(result).toEqual({
      mode: 'normal',
      save: {
        schemaVersion: 1,
        unlockedLevelId: '1-1',
        levels: {
          '1-1': { stars: 2, bestScore: 9000, clearedAt: LATER_NOW_ISO },
        },
        settings: VALID_MULTI_LEVEL_SAVE.settings,
        tutorial: VALID_MULTI_LEVEL_SAVE.tutorial,
      },
      repaired: true,
      backedUp: false,
      modifiedFields: ['levels.1-1.clearedAt'],
    });
    expect(storage.count('setItem')).toBe(0);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(rawMissingClearedAt);
    expect(logger.warns).toEqual([
      { module: 'save', errorType: 'SAVE_FIELDS_REPAIRED', message: 'levels.1-1.clearedAt' },
    ]);
  });
});

describe('AC-16 / AC-23 / RT-004 致命损坏备份与备份幂等', () => {
  const corruptPriorityCases: ReadonlyArray<{ readonly label: string; readonly raw: string }> = [
    { label: '非法 JSON', raw: ILLEGAL_JSON_RAW },
    { label: 'schemaVersion=2 且 levels 非法（致命优先于只读）', raw: CONFLICT_CORRUPT_RAW },
  ];

  for (const { label, raw } of corruptPriorityCases) {
    it(`${label}：备份原始串一次、默认存档写回并读回校验成功→normal`, () => {
      const { inner, storage } = createCorruptSeedStorage(raw);
      const { service, logger, notifier } = createHarness(storage);

      const result = service.load();

      expect(result).toEqual({
        mode: 'normal',
        save: DEFAULT_SAVE_FIXTURE,
        repaired: false,
        backedUp: true,
        modifiedFields: [],
      });
      expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
      expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt, SAVE_KEYS.main]);
      expect(storage.count('setItem', SAVE_KEYS.corrupt)).toBe(1);
      expect(storage.count('setItem', SAVE_KEYS.main)).toBe(1);
      expect(storage.count('removeItem')).toBe(0);
      expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(raw);
      expect(inner.getItem(SAVE_KEYS.main)).toBe(DEFAULT_SAVE_JSON);
      expect(notifier.keys).toEqual([]);
      expect(logger.warns).toEqual([]);
    });
  }

  for (const { label, raw } of CORRUPT_RAW_SAMPLES) {
    it(`全部致命损坏样本（${label}）：备份原始串一次并恢复默认存档`, () => {
      const { inner, storage } = createCorruptSeedStorage(raw);
      const { service, notifier } = createHarness(storage);

      const result = service.load();

      expect(result).toEqual({
        mode: 'normal',
        save: DEFAULT_SAVE_FIXTURE,
        repaired: false,
        backedUp: true,
        modifiedFields: [],
      });
      expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
      expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt, SAVE_KEYS.main]);
      expect(storage.count('setItem', SAVE_KEYS.corrupt)).toBe(1);
      expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(raw);
      expect(inner.getItem(SAVE_KEYS.main)).toBe(DEFAULT_SAVE_JSON);
      expect(notifier.keys).toEqual([]);
    });
  }

  it('备份键已等于 raw：跳过备份写入（幂等），仅写回默认存档到主键', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW);
    inner.setItem(SAVE_KEYS.corrupt, ILLEGAL_JSON_RAW);
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'normal',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: true,
      modifiedFields: [],
    });
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.main]);
    expect(storage.count('setItem', SAVE_KEYS.corrupt)).toBe(0);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(ILLEGAL_JSON_RAW);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(DEFAULT_SAVE_JSON);
    expect(notifier.keys).toEqual([]);
  });

  it('备份键内容与 raw 不同：覆盖写入 raw 一次', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW);
    inner.setItem(SAVE_KEYS.corrupt, 'older-corrupt-backup');
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result.mode).toBe('normal');
    expect(result.backedUp).toBe(true);
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt, SAVE_KEYS.main]);
    expect(storage.count('setItem', SAVE_KEYS.corrupt)).toBe(1);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(ILLEGAL_JSON_RAW);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(DEFAULT_SAVE_JSON);
    expect(notifier.keys).toEqual([]);
  });

  it('同一致命损坏二次启动：备份 setItem 累计调用次数仍为 1', () => {
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, ILLEGAL_JSON_RAW);
    const storage = new RecordingStorage(inner);
    const first = createHarness(storage);

    const firstResult = first.service.load();
    expect(firstResult).toEqual({
      mode: 'normal',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: true,
      modifiedFields: [],
    });
    expect(storage.count('setItem', SAVE_KEYS.corrupt)).toBe(1);

    // 模拟同一损坏串再次出现在主键（例如上一次默认写回失败后仍保留损坏串）。
    inner.setItem(SAVE_KEYS.main, ILLEGAL_JSON_RAW);
    const second = createHarness(storage);
    const secondResult = second.service.load();

    expect(secondResult).toEqual({
      mode: 'normal',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: true,
      modifiedFields: [],
    });
    expect(storage.count('setItem', SAVE_KEYS.corrupt)).toBe(1);
    expect(storage.count('setItem', SAVE_KEYS.main)).toBe(2);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(ILLEGAL_JSON_RAW);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(DEFAULT_SAVE_JSON);
    expect(first.notifier.keys).toEqual([]);
    expect(second.notifier.keys).toEqual([]);
  });

  it('备份键读取异常→degraded 默认存档并提示一次，不写任何键', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW, {
      throwOnBackupGet: true,
    });
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'degraded',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    expect(storage.count('setItem')).toBe(0);
    expect(storage.count('removeItem')).toBe(0);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(ILLEGAL_JSON_RAW);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBeNull();
  });

  it('备份键写入异常→degraded 默认存档并提示一次，不写主键', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW, {
      throwOnCorruptSet: true,
    });
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'degraded',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt]);
    expect(storage.count('setItem', SAVE_KEYS.main)).toBe(0);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(ILLEGAL_JSON_RAW);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBeNull();
  });

  it('备份成功但默认存档写回异常→degraded 并提示一次', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW, {
      throwOnMainSet: true,
    });
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'degraded',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt, SAVE_KEYS.main]);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(ILLEGAL_JSON_RAW);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(ILLEGAL_JSON_RAW);
  });

  it('默认存档写回后读回不一致→degraded 并提示一次', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW, {
      readBackMain: JSON.stringify({ schemaVersion: 1, unlockedLevelId: '9-9' }),
    });
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'degraded',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt, SAVE_KEYS.main]);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(ILLEGAL_JSON_RAW);
  });

  it('默认存档写回后读回为格式化 JSON 但深度一致→normal', () => {
    const { inner, storage } = createCorruptSeedStorage(ILLEGAL_JSON_RAW, {
      readBackMain: JSON.stringify(DEFAULT_SAVE_FIXTURE, null, 2),
    });
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'normal',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: true,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(notifier.keys).toEqual([]);
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.corrupt, SAVE_KEYS.main]);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBe(ILLEGAL_JSON_RAW);
  });
});

describe('AC-23 高版本只读保护', () => {
  it('schemaVersion=2 合法存档：readonly 默认存档内存、不写任何键、不产生备份、notify 一次', () => {
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, HIGH_VERSION_SAVE_JSON);
    const storage = new RecordingStorage(inner);
    const { service, notifier } = createHarness(storage);

    const result = service.load();

    expect(result).toEqual({
      mode: 'readonly',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    });
    expectModeGetters(service, { mode: 'readonly', readonly: true, degraded: false });
    expect(notifier.keys).toEqual(['notice.versionIncompatible']);
    expect(notifier.count('notice.storageUnavailable')).toBe(0);
    expect(storage.count('setItem')).toBe(0);
    expect(storage.count('removeItem')).toBe(0);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(HIGH_VERSION_SAVE_JSON);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBeNull();
  });

  it('readonly 模式所有写入返回 skipped readonly，原存档保持不变', () => {
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, HIGH_VERSION_SAVE_JSON);
    const storage = new RecordingStorage(inner);
    const { service, notifier } = createHarness(storage);
    expect(service.load().mode).toBe('readonly');
    storage.reset();

    const writes: Array<{ save: SaveData; trigger: SaveWriteTrigger }> = [
      { save: VALID_MULTI_LEVEL_SAVE, trigger: 'level_complete' },
      {
        save: {
          ...VALID_MULTI_LEVEL_SAVE,
          settings: { ...VALID_MULTI_LEVEL_SAVE.settings, masterVolume: 40 },
        },
        trigger: 'settings_change',
      },
      {
        save: {
          ...DEFAULT_SAVE_FIXTURE,
          settings: VALID_MULTI_LEVEL_SAVE.settings,
          tutorial: VALID_MULTI_LEVEL_SAVE.tutorial,
        },
        trigger: 'reset_progress',
      },
    ];

    for (const write of writes) {
      expect(service.write(write.save, write.trigger)).toEqual({
        skipped: true,
        reason: 'readonly',
      });
      expectModeGetters(service, { mode: 'readonly', readonly: true, degraded: false });
    }

    expect(storage.count('setItem')).toBe(0);
    expect(storage.count('removeItem')).toBe(0);
    expect(storage.setItemKeys()).toEqual([]);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(HIGH_VERSION_SAVE_JSON);
    expect(inner.getItem(SAVE_KEYS.corrupt)).toBeNull();
    expect(notifier.keys).toEqual(['notice.versionIncompatible']);
  });

  it('readonly 重复 load 不重复 notify versionIncompatible', () => {
    const inner = new MemoryStorageAdapter();
    inner.setItem(SAVE_KEYS.main, HIGH_VERSION_SAVE_JSON);
    const storage = new RecordingStorage(inner);
    const { service, notifier } = createHarness(storage);

    const first = service.load();
    const second = service.load();

    expect(first.mode).toBe('readonly');
    expect(second.mode).toBe('readonly');
    expect(second.save).toEqual(DEFAULT_SAVE_FIXTURE);
    expect(notifier.keys).toEqual(['notice.versionIncompatible']);
    expect(storage.count('setItem')).toBe(0);
    expect(storage.count('removeItem')).toBe(0);
  });
});

describe('RT-003 写入成功、完整存档写入与 16384/16385 字节边界', () => {
  it('正常写入：整份写入 + 读回深度一致→{ok:true}，内存模式保持 normal', () => {
    const inner = new MemoryStorageAdapter();
    const storage = new RecordingStorage(inner);
    const { service, logger, notifier } = createHarness(storage);

    const result = service.write(VALID_MULTI_LEVEL_SAVE, 'level_complete');

    expect(result).toEqual({ ok: true });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.main]);
    expect(storage.count('setItem')).toBe(1);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(VALID_MULTI_LEVEL_SAVE_JSON);
    expect(JSON.parse(inner.getItem(SAVE_KEYS.main) ?? 'null')).toEqual(VALID_MULTI_LEVEL_SAVE);
    expect(notifier.keys).toEqual([]);
    expect(logger.infos).toHaveLength(1);
    expect(logger.infos[0]?.module).toBe('save');
  });

  const fullSaveCases: ReadonlyArray<{
    readonly label: string;
    readonly trigger: SaveWriteTrigger;
    readonly save: SaveData;
  }> = [
    {
      label: '重置进度',
      trigger: 'reset_progress',
      save: {
        schemaVersion: 1,
        unlockedLevelId: '1-1',
        levels: {},
        settings: VALID_MULTI_LEVEL_SAVE.settings,
        tutorial: VALID_MULTI_LEVEL_SAVE.tutorial,
      },
    },
    {
      label: '设置变更',
      trigger: 'settings_change',
      save: {
        ...VALID_MULTI_LEVEL_SAVE,
        settings: { ...VALID_MULTI_LEVEL_SAVE.settings, masterVolume: 40 },
      },
    },
    {
      label: '引导更新',
      trigger: 'tutorial_update',
      save: {
        ...VALID_MULTI_LEVEL_SAVE,
        tutorial: { introSeen: true, abilityTipsSeen: ['chuck'] },
      },
    },
    {
      label: '技能提示展示',
      trigger: 'ability_tip_seen',
      save: {
        ...VALID_MULTI_LEVEL_SAVE,
        tutorial: { introSeen: true, abilityTipsSeen: ['chuck', 'bomb'] },
      },
    },
    {
      label: '通关',
      trigger: 'level_complete',
      save: VALID_MULTI_LEVEL_SAVE,
    },
    {
      label: '1-1 失败仅更新引导',
      trigger: 'level_failed',
      save: {
        schemaVersion: 1,
        unlockedLevelId: '1-1',
        levels: {},
        settings: DEFAULT_SAVE_FIXTURE.settings,
        tutorial: { introSeen: true, abilityTipsSeen: [] },
      },
    },
  ];

  for (const { label, trigger, save } of fullSaveCases) {
    it(`完整 SaveData 显式写入（${label} / ${trigger}）：整份覆盖落盘且读回一致`, () => {
      const inner = new MemoryStorageAdapter();
      inner.setItem(SAVE_KEYS.main, VALID_MULTI_LEVEL_SAVE_JSON);
      const storage = new RecordingStorage(inner);
      const { service, notifier } = createHarness(storage);

      const result = service.write(save, trigger);

      expect(result).toEqual({ ok: true });
      expect(storage.setItemKeys()).toEqual([SAVE_KEYS.main]);
      const stored = inner.getItem(SAVE_KEYS.main);
      expect(stored).toBe(serializeSave(save));
      const parsed = JSON.parse(stored ?? 'null') as Record<string, unknown>;
      expect(parsed).toEqual(save);
      expect(Object.keys(parsed)).toEqual([
        'schemaVersion',
        'unlockedLevelId',
        'levels',
        'settings',
        'tutorial',
      ]);
      expect(notifier.keys).toEqual([]);
    });
  }

  it('16384 字节上限边界：serialize 后恰好 16384 字节可写入并读回一致', () => {
    const save = createSaveWithExactBytes(SAVE_MAX_BYTES);
    expect(getSaveByteLength(serializeSave(save))).toBe(16384);
    const inner = new MemoryStorageAdapter();
    const storage = new RecordingStorage(inner);
    const { service, notifier } = createHarness(storage);

    const result = service.write(save, 'level_complete');

    expect(result).toEqual({ ok: true });
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.main]);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(serializeSave(save));
    expect(getSaveByteLength(inner.getItem(SAVE_KEYS.main) ?? '')).toBe(16384);
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(notifier.keys).toEqual([]);
  });

  it('16385 字节超限：返回 too_large、记录 ERROR、不落盘且不进入 degraded', () => {
    const save = createSaveWithExactBytes(SAVE_MAX_BYTES + 1);
    expect(getSaveByteLength(serializeSave(save))).toBe(16385);
    const inner = new MemoryStorageAdapter();
    const storage = new RecordingStorage(inner);
    const { service, logger, notifier } = createHarness(storage);

    const result = service.write(save, 'level_complete');

    expect(result).toEqual({ ok: false, reason: 'too_large' });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(storage.count('setItem')).toBe(0);
    expect(inner.getItem(SAVE_KEYS.main)).toBeNull();
    expect(notifier.keys).toEqual([]);
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0]?.module).toBe('save');
  });

  it('UTF-8 多字节边界：按 UTF-8 字节数计算，恰好 16384 字节可写入', () => {
    const save = createMultibyteSaveWithExactBytes(SAVE_MAX_BYTES);
    expect(getSaveByteLength(serializeSave(save))).toBe(16384);
    expect(serializeSave(save).length).toBeLessThan(16384);
    const inner = new MemoryStorageAdapter();
    const storage = new RecordingStorage(inner);
    const { service, notifier } = createHarness(storage);

    const result = service.write(save, 'level_complete');

    expect(result).toEqual({ ok: true });
    expect(storage.setItemKeys()).toEqual([SAVE_KEYS.main]);
    expect(inner.getItem(SAVE_KEYS.main)).toBe(serializeSave(save));
    expect(getSaveByteLength(inner.getItem(SAVE_KEYS.main) ?? '')).toBe(16384);
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(notifier.keys).toEqual([]);
  });

  it('UTF-8 多字节边界：16385 字节超限返回 too_large 且不落盘', () => {
    const save = createMultibyteSaveWithExactBytes(SAVE_MAX_BYTES + 1);
    expect(getSaveByteLength(serializeSave(save))).toBe(16385);
    expect(serializeSave(save).length).toBeLessThan(16385);
    const inner = new MemoryStorageAdapter();
    const storage = new RecordingStorage(inner);
    const { service, logger, notifier } = createHarness(storage);

    const result = service.write(save, 'level_complete');

    expect(result).toEqual({ ok: false, reason: 'too_large' });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(storage.count('setItem')).toBe(0);
    expect(inner.getItem(SAVE_KEYS.main)).toBeNull();
    expect(notifier.keys).toEqual([]);
    expect(logger.errors).toHaveLength(1);
  });

  it('读回校验按解析后的深度相等判定（格式化 JSON 仍算一致）', () => {
    const storage = new RecordingStorage(
      new MemoryStorageAdapter({
        readBackOverride: JSON.stringify(VALID_MULTI_LEVEL_SAVE, null, 2),
      }),
    );
    const { service, notifier } = createHarness(storage);

    const result = service.write(VALID_MULTI_LEVEL_SAVE, 'level_complete');

    expect(result).toEqual({ ok: true });
    expectModeGetters(service, { mode: 'normal', readonly: false, degraded: false });
    expect(notifier.keys).toEqual([]);
  });
});

describe('AC-17 / RT-003 写入异常、读回失败、降级与提示一次不重试', () => {
  it('load 读取异常→degraded 默认存档并 notify 一次；重复 load 与后续 write 不重复提示/不重试', () => {
    const storage = new RecordingStorage(new MemoryStorageAdapter({ throwOnGet: true }));
    const { service, notifier } = createHarness(storage);

    const first = service.load();
    const second = service.load();

    const expectedDegraded: SaveServiceLoadResult = {
      mode: 'degraded',
      save: DEFAULT_SAVE_FIXTURE,
      repaired: false,
      backedUp: false,
      modifiedFields: [],
    };
    expect(first).toEqual(expectedDegraded);
    expect(second).toEqual(expectedDegraded);
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);

    const writeResult = service.write(VALID_MULTI_LEVEL_SAVE, 'level_complete');
    expect(writeResult).toEqual({ skipped: true, reason: 'degraded' });
    expect(storage.count('setItem')).toBe(0);
    expect(storage.count('removeItem')).toBe(0);
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
  });

  it('setItem 抛异常→enterDegraded、返回 write_failed、提示一次；后续写入直接 skipped 不重试', () => {
    const storage = new RecordingStorage(new MemoryStorageAdapter({ throwOnSet: true }));
    const { service, notifier } = createHarness(storage);

    const first = service.write(VALID_MULTI_LEVEL_SAVE, 'level_complete');

    expect(first).toEqual({ ok: false, reason: 'write_failed' });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    expect(storage.count('setItem')).toBe(1);
    expect(storage.count('getItem')).toBe(0);

    const second = service.write(VALID_MULTI_LEVEL_SAVE, 'settings_change');

    expect(second).toEqual({ skipped: true, reason: 'degraded' });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(storage.count('setItem')).toBe(1);
    expect(storage.count('getItem')).toBe(0);
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
  });

  it('读回 getItem 抛异常→enterDegraded、返回 readback_failed、提示一次且后续不重试', () => {
    const storage = new RecordingStorage(new MemoryStorageAdapter({ throwOnGet: true }));
    const { service, notifier } = createHarness(storage);

    const first = service.write(VALID_MULTI_LEVEL_SAVE, 'level_complete');

    expect(first).toEqual({ ok: false, reason: 'readback_failed' });
    expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    expect(storage.count('setItem')).toBe(1);
    expect(storage.count('getItem')).toBe(1);

    const second = service.write(VALID_MULTI_LEVEL_SAVE, 'settings_change');

    expect(second).toEqual({ skipped: true, reason: 'degraded' });
    expect(storage.count('setItem')).toBe(1);
    expect(storage.count('getItem')).toBe(1);
    expect(notifier.keys).toEqual(['notice.storageUnavailable']);
  });

  const readbackFailureCases: ReadonlyArray<{
    readonly label: string;
    readonly readBack: string | null;
  }> = [
    { label: '读回为 null', readBack: null },
    { label: '读回 JSON 解析失败', readBack: '{not-json' },
    {
      label: '读回顶层字段不一致',
      readBack: JSON.stringify({ ...VALID_MULTI_LEVEL_SAVE, unlockedLevelId: '1-2' }),
    },
    {
      label: '读回嵌套字段不一致',
      readBack: JSON.stringify({
        ...VALID_MULTI_LEVEL_SAVE,
        settings: { ...VALID_MULTI_LEVEL_SAVE.settings, masterVolume: 90 },
      }),
    },
    {
      label: '读回关卡记录不一致',
      readBack: JSON.stringify({
        ...VALID_MULTI_LEVEL_SAVE,
        levels: {
          ...VALID_MULTI_LEVEL_SAVE.levels,
          '1-1': { ...VALID_MULTI_LEVEL_SAVE.levels['1-1']!, stars: 1 },
        },
      }),
    },
  ];

  for (const { label, readBack } of readbackFailureCases) {
    it(`读回校验失败（${label}）→enterDegraded、返回 readback_failed、提示一次不重试`, () => {
      const storage = new RecordingStorage(
        new MemoryStorageAdapter({ readBackOverride: readBack }),
      );
      const { service, notifier } = createHarness(storage);

      const first = service.write(VALID_MULTI_LEVEL_SAVE, 'level_complete');

      expect(first).toEqual({ ok: false, reason: 'readback_failed' });
      expectModeGetters(service, { mode: 'degraded', readonly: false, degraded: true });
      expect(notifier.keys).toEqual(['notice.storageUnavailable']);
      expect(storage.count('setItem')).toBe(1);

      const second = service.write(VALID_MULTI_LEVEL_SAVE, 'settings_change');

      expect(second).toEqual({ skipped: true, reason: 'degraded' });
      expect(storage.count('setItem')).toBe(1);
      expect(notifier.keys).toEqual(['notice.storageUnavailable']);
    });
  }
});
