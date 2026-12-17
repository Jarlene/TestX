import { afterEach, describe, expect, it, vi } from 'vitest';
import { FixedClock, SystemClock } from '../../../src/platform/clock';
import type { ClockPort } from '../../../src/platform/clock';
import { LocalStorageAdapter, MemoryStorageAdapter } from '../../../src/platform/storage';
import type { MemoryStorageOptions, StorageLike, StoragePort } from '../../../src/platform/storage';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MemoryStorageAdapter 正常读写与删除', () => {
  it('支持 setItem/getItem/覆盖/多键隔离/removeItem 与空值', () => {
    const storage: StoragePort = new MemoryStorageAdapter();

    expect(storage.getItem('slingshot-birds-save')).toBeNull();

    storage.setItem('slingshot-birds-save', '{"schemaVersion":1,"unlockedLevelId":"1-1"}');
    expect(storage.getItem('slingshot-birds-save')).toBe(
      '{"schemaVersion":1,"unlockedLevelId":"1-1"}',
    );

    storage.setItem('slingshot-birds-save', '{"schemaVersion":1,"unlockedLevelId":"1-2"}');
    expect(storage.getItem('slingshot-birds-save')).toBe(
      '{"schemaVersion":1,"unlockedLevelId":"1-2"}',
    );

    storage.setItem('slingshot-birds-save-corrupt', 'raw-backup');
    expect(storage.getItem('slingshot-birds-save')).toBe(
      '{"schemaVersion":1,"unlockedLevelId":"1-2"}',
    );
    expect(storage.getItem('slingshot-birds-save-corrupt')).toBe('raw-backup');

    storage.removeItem('slingshot-birds-save');
    expect(storage.getItem('slingshot-birds-save')).toBeNull();
    expect(storage.getItem('slingshot-birds-save-corrupt')).toBe('raw-backup');

    expect(() => storage.removeItem('never-written')).not.toThrow();
    expect(storage.getItem('never-written')).toBeNull();

    storage.setItem('empty', '');
    expect(storage.getItem('empty')).toBe('');

    storage.setItem('unicode', '存档-中文-🎯');
    expect(storage.getItem('unicode')).toBe('存档-中文-🎯');
  });

  it('构造后外部修改 options 对象不影响已创建适配器的异常配置', () => {
    const options: { throwOnGet?: boolean; throwOnSet?: boolean } = {};
    const storage = new MemoryStorageAdapter(options as MemoryStorageOptions);

    options.throwOnGet = true;
    options.throwOnSet = true;

    expect(storage.getItem('key')).toBeNull();
    expect(() => storage.setItem('key', 'value')).not.toThrow();
    expect(storage.getItem('key')).toBe('value');
  });

  it('不读取也不写入真实浏览器 localStorage', () => {
    const browserStorage = {
      getItem: vi.fn(() => 'browser-value'),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    };
    vi.stubGlobal('localStorage', browserStorage);

    const storage = new MemoryStorageAdapter();
    expect(storage.getItem('slingshot-birds-save')).toBeNull();
    storage.setItem('slingshot-birds-save', 'memory-value');
    expect(storage.getItem('slingshot-birds-save')).toBe('memory-value');
    storage.removeItem('slingshot-birds-save');
    expect(storage.getItem('slingshot-birds-save')).toBeNull();

    expect(browserStorage.getItem).not.toHaveBeenCalled();
    expect(browserStorage.setItem).not.toHaveBeenCalled();
    expect(browserStorage.removeItem).not.toHaveBeenCalled();
    expect(browserStorage.clear).not.toHaveBeenCalled();
  });
});

describe('MemoryStorageAdapter 异常行为注入', () => {
  it('throwOnGet=true 时每次 getItem 抛出固定错误，setItem/removeItem 仍可用', () => {
    const storage = new MemoryStorageAdapter({ throwOnGet: true });

    expect(() => storage.getItem('missing')).toThrow(
      'MemoryStorageAdapter: simulated getItem failure',
    );
    expect(() => storage.getItem('missing')).toThrow(
      'MemoryStorageAdapter: simulated getItem failure',
    );

    expect(() => storage.setItem('key', 'value')).not.toThrow();
    expect(() => storage.removeItem('key')).not.toThrow();
  });

  it('throwOnSet=true 时每次 setItem 抛出固定错误且不落盘', () => {
    const storage = new MemoryStorageAdapter({ throwOnSet: true });

    expect(() => storage.setItem('key', 'value')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure',
    );
    expect(() => storage.setItem('key', 'value')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure',
    );
    expect(storage.getItem('key')).toBeNull();
    expect(() => storage.removeItem('key')).not.toThrow();
  });

  it('readBackOverride 为字符串时读回被篡改为该值（读回不一致异常）', () => {
    const storage = new MemoryStorageAdapter({ readBackOverride: '{"tampered":true}' });

    storage.setItem('slingshot-birds-save', '{"schemaVersion":1,"unlockedLevelId":"1-1"}');

    expect(storage.getItem('slingshot-birds-save')).toBe('{"tampered":true}');
    expect(storage.getItem('slingshot-birds-save')).not.toBe(
      '{"schemaVersion":1,"unlockedLevelId":"1-1"}',
    );
  });

  it('readBackOverride 为 null 时读回为 null（写入后读回缺失异常）', () => {
    const storage = new MemoryStorageAdapter({ readBackOverride: null });

    storage.setItem('slingshot-birds-save', '{"schemaVersion":1}');

    expect(storage.getItem('slingshot-birds-save')).toBeNull();
  });

  it('failAfterN=0：第 1 次 setItem 立即抛错且不落盘', () => {
    const storage = new MemoryStorageAdapter({ failAfterN: 0 });

    expect(() => storage.setItem('key', 'value')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure (failAfterN=0)',
    );
    expect(storage.getItem('key')).toBeNull();
  });

  it('failAfterN=1：前 1 次 setItem 成功，第 2 次起抛错且不改写已有值', () => {
    const storage = new MemoryStorageAdapter({ failAfterN: 1 });

    expect(() => storage.setItem('key', 'first-value')).not.toThrow();
    expect(storage.getItem('key')).toBe('first-value');

    expect(() => storage.setItem('key', 'second-value')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure (failAfterN=1)',
    );
    expect(storage.getItem('key')).toBe('first-value');

    expect(() => storage.setItem('other-key', 'other-value')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure (failAfterN=1)',
    );
    expect(storage.getItem('other-key')).toBeNull();
  });

  it('failAfterN=2：前 2 次 setItem 成功，第 3 次抛错', () => {
    const storage = new MemoryStorageAdapter({ failAfterN: 2 });

    expect(() => storage.setItem('save', 'backup')).not.toThrow();
    expect(() => storage.setItem('save-main', 'default')).not.toThrow();
    expect(storage.getItem('save')).toBe('backup');
    expect(storage.getItem('save-main')).toBe('default');

    expect(() => storage.setItem('save-cleanup', 'value')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure (failAfterN=2)',
    );
    expect(storage.getItem('save-cleanup')).toBeNull();
  });

  it('failAfterN 与正常读写配合：删除不消耗失败阈值', () => {
    const storage = new MemoryStorageAdapter({ failAfterN: 2 });

    storage.setItem('a', '1');
    storage.removeItem('a');
    storage.setItem('b', '2');
    expect(storage.getItem('a')).toBeNull();
    expect(storage.getItem('b')).toBe('2');

    expect(() => storage.setItem('c', '3')).toThrow(
      'MemoryStorageAdapter: simulated setItem failure (failAfterN=2)',
    );
  });
});

describe('LocalStorageAdapter 注入与异常传播', () => {
  it('转发 getItem/setItem/removeItem 到注入的类似 localStorage 对象', () => {
    const backing = new Map<string, string>();
    const fakeStorage: StorageLike = {
      getItem: vi.fn((key: string) => (backing.has(key) ? (backing.get(key) ?? null) : null)),
      setItem: vi.fn((key: string, value: string) => {
        backing.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        backing.delete(key);
      }),
    };
    const adapter: StoragePort = new LocalStorageAdapter(fakeStorage);

    expect(adapter.getItem('absent')).toBeNull();
    expect(fakeStorage.getItem).toHaveBeenCalledWith('absent');

    adapter.setItem('slingshot-birds-save', '{"schemaVersion":1}');
    expect(fakeStorage.setItem).toHaveBeenCalledWith('slingshot-birds-save', '{"schemaVersion":1}');
    expect(backing.get('slingshot-birds-save')).toBe('{"schemaVersion":1}');

    expect(adapter.getItem('slingshot-birds-save')).toBe('{"schemaVersion":1}');
    expect(fakeStorage.getItem).toHaveBeenLastCalledWith('slingshot-birds-save');

    adapter.removeItem('slingshot-birds-save');
    expect(fakeStorage.removeItem).toHaveBeenCalledWith('slingshot-birds-save');
    expect(adapter.getItem('slingshot-birds-save')).toBeNull();
  });

  it('未注入存储对象时按调用时解析全局 localStorage（延迟绑定）', () => {
    const backing = new Map<string, string>();
    const globalStorage: StorageLike = {
      getItem: vi.fn((key: string) => backing.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => {
        backing.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        backing.delete(key);
      }),
    };
    const adapter = new LocalStorageAdapter();
    vi.stubGlobal('localStorage', globalStorage);

    expect(adapter.getItem('absent')).toBeNull();
    adapter.setItem('slingshot-birds-save', '{"schemaVersion":1}');
    expect(backing.get('slingshot-birds-save')).toBe('{"schemaVersion":1}');
    expect(adapter.getItem('slingshot-birds-save')).toBe('{"schemaVersion":1}');

    adapter.removeItem('slingshot-birds-save');
    expect(backing.has('slingshot-birds-save')).toBe(false);
    expect(globalStorage.setItem).toHaveBeenCalledWith(
      'slingshot-birds-save',
      '{"schemaVersion":1}',
    );
    expect(globalStorage.removeItem).toHaveBeenCalledWith('slingshot-birds-save');
  });

  it('getItem 异常原样向上抛出，不被吞掉', () => {
    const getError = new Error('storage get denied');
    const adapter = new LocalStorageAdapter({
      getItem: () => {
        throw getError;
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    });

    let caught: unknown;
    try {
      adapter.getItem('slingshot-birds-save');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(getError);
    expect(() => adapter.getItem('slingshot-birds-save')).toThrow('storage get denied');
  });

  it('setItem 异常原样向上抛出（如配额超限）', () => {
    const setError = new Error('quota exceeded');
    const adapter = new LocalStorageAdapter({
      getItem: () => null,
      setItem: () => {
        throw setError;
      },
      removeItem: () => undefined,
    });

    let caught: unknown;
    try {
      adapter.setItem('slingshot-birds-save', '{"schemaVersion":1}');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(setError);
    expect(() => adapter.setItem('slingshot-birds-save', '{"schemaVersion":1}')).toThrow(
      'quota exceeded',
    );
  });

  it('removeItem 异常原样向上抛出', () => {
    const removeError = new Error('storage remove denied');
    const adapter = new LocalStorageAdapter({
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => {
        throw removeError;
      },
    });

    let caught: unknown;
    try {
      adapter.removeItem('slingshot-birds-save');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(removeError);
    expect(() => adapter.removeItem('slingshot-birds-save')).toThrow('storage remove denied');
  });
});

describe('ClockPort 固定时钟与 UTC ISO 输出', () => {
  it('FixedClock 返回固定的毫秒值与显式 UTC ISO 时间', () => {
    const iso = '2026-12-17T08:00:00.000Z';
    const clock: ClockPort = new FixedClock(1_700_000_000_000, iso);

    expect(clock.nowMs()).toBe(1_700_000_000_000);
    expect(clock.nowMs()).toBe(1_700_000_000_000);
    expect(clock.nowDateIso()).toBe(iso);
    expect(clock.nowDateIso()).toBe(iso);
  });

  it('FixedClock 未提供 ISO 时由毫秒换算为 UTC ISO 8601 格式', () => {
    const clock = new FixedClock(1_700_000_000_000);

    expect(clock.nowDateIso()).toBe('2023-11-14T22:13:20.000Z');
    expect(clock.nowDateIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(clock.nowDateIso().endsWith('Z')).toBe(true);
  });

  it('FixedClock 支持 epoch 0 与 advance 推进时间并同步更新 ISO', () => {
    const clock = new FixedClock(0, '1970-01-01T00:00:00.000Z');

    expect(clock.nowMs()).toBe(0);
    expect(clock.nowDateIso()).toBe('1970-01-01T00:00:00.000Z');

    clock.advance(1500);
    expect(clock.nowMs()).toBe(1500);
    expect(clock.nowDateIso()).toBe('1970-01-01T00:00:01.500Z');
  });

  it('SystemClock 提供非负单调毫秒与 UTC ISO 时间', () => {
    const clock: ClockPort = new SystemClock();

    const first = clock.nowMs();
    const second = clock.nowMs();
    expect(Number.isFinite(first)).toBe(true);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThanOrEqual(first);

    const iso = clock.nowDateIso();
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(iso).toISOString()).toBe(iso);
    expect(Math.abs(Date.parse(iso) - Date.now())).toBeLessThan(5000);
  });
});
