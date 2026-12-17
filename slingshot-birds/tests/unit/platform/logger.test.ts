import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../../src/platform/clock';
import type { ClockPort } from '../../../src/platform/clock';
import { ConsoleLogger, createLogger } from '../../../src/platform/logger';
import type { LoggerOptions, LoggerPort, LoggerSink } from '../../../src/platform/logger';

afterEach(() => {
  vi.unstubAllGlobals();
});

const FIXED_ISO = '2026-12-17T08:00:00.000Z';

type Spy = ReturnType<typeof vi.fn>;

interface CapturedSink {
  error: Spy;
  warn: Spy;
  info: Spy;
}

function createSink(): CapturedSink {
  return {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  };
}

function createTestLogger(overrides: Partial<LoggerOptions> = {}): {
  logger: ConsoleLogger;
  sink: CapturedSink;
  clock: ClockPort;
} {
  const sink = createSink();
  const clock = new FixedClock(1_700_000_000_000, FIXED_ISO);
  const logger = new ConsoleLogger({
    sink: sink as unknown as LoggerSink,
    clock,
    infoEnabled: true,
    ...overrides,
  });
  return { logger, sink, clock };
}

function firstArg(spy: Spy): string {
  const call = spy.mock.calls[0];
  if (!call) {
    throw new Error('expected sink to have been called at least once');
  }
  return String(call[0]);
}

describe('LoggerPort 日志格式与级别分流', () => {
  it('error 输出含时间戳、模块、UPPER_SNAKE_CASE 类型与消息的固定格式', () => {
    const { logger, sink } = createTestLogger();

    logger.error('save', 'SAVE_WRITE_FAILED', 'disk full');

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(firstArg(sink.error)).toBe(`[${FIXED_ISO}] [ERROR] [save] SAVE_WRITE_FAILED: disk full`);
    expect(firstArg(sink.error)).toMatch(
      /^\[2026-12-17T08:00:00\.000Z\] \[ERROR\] \[save\] [A-Z][A-Z0-9_]*: disk full$/,
    );
    expect(sink.warn).not.toHaveBeenCalled();
    expect(sink.info).not.toHaveBeenCalled();
  });

  it('error/warn/info 分别路由到对应控制台方法', () => {
    const { logger, sink } = createTestLogger();

    logger.error('global', 'UNCAUGHT_ERROR', 'boom');
    logger.warn('save', 'SAVE_FIELDS_REPAIRED', 'levels.1-1.stars');
    logger.info('app', 'LEVEL_STARTED', '1-1');

    expect(sink.error.mock.calls).toEqual([
      [`[${FIXED_ISO}] [ERROR] [global] UNCAUGHT_ERROR: boom`],
    ]);
    expect(sink.warn.mock.calls).toEqual([
      [`[${FIXED_ISO}] [WARN] [save] SAVE_FIELDS_REPAIRED: levels.1-1.stars`],
    ]);
    expect(sink.info.mock.calls).toEqual([[`[${FIXED_ISO}] [INFO] [app] LEVEL_STARTED: 1-1`]]);
  });

  it('未注入时钟时仍输出 UTC ISO 时间戳', () => {
    const sink = createSink();
    const logger = new ConsoleLogger({ sink: sink as unknown as LoggerSink, infoEnabled: true });

    logger.error('save', 'SAVE_WRITE_FAILED', 'disk full');

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(firstArg(sink.error)).toMatch(
      /^\[\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\] \[ERROR\] \[save\] SAVE_WRITE_FAILED: disk full$/,
    );
  });

  it('createLogger 返回具备相同格式与级别行为的 LoggerPort', () => {
    const sink = createSink();
    const logger: LoggerPort = createLogger({
      sink: sink as unknown as LoggerSink,
      clock: new FixedClock(0, FIXED_ISO),
      infoEnabled: true,
    });

    logger.warn('save', 'SAVE_FIELDS_REPAIRED', 'levels.1-1');

    expect(sink.warn.mock.calls).toEqual([
      [`[${FIXED_ISO}] [WARN] [save] SAVE_FIELDS_REPAIRED: levels.1-1`],
    ]);
  });
});

describe('LoggerPort 计数与读取', () => {
  it('getCounters 初始全为 0，各日志方法分别递增对应级别计数', () => {
    const { logger } = createTestLogger();

    expect(logger.getCounters()).toEqual({ error: 0, warn: 0, info: 0, uncaught: 0 });

    logger.error('save', 'SAVE_WRITE_FAILED', 'first');
    logger.error('save', 'SAVE_WRITE_FAILED', 'second');
    logger.warn('save', 'SAVE_FIELDS_REPAIRED', 'levels.1-1');
    logger.warn('audio', 'AUDIO_DECODE_FAILED', 'sfx.launch');
    logger.warn('fullscreen', 'FULLSCREEN_REQUEST_FAILED', 'denied');
    logger.info('app', 'LEVEL_STARTED', '1-1');

    expect(logger.getCounters()).toEqual({ error: 2, warn: 3, info: 1, uncaught: 0 });
  });

  it('countUncaught 递增未捕获计数并返回最新值，不影响级别计数', () => {
    const { logger } = createTestLogger();

    expect(logger.countUncaught()).toBe(1);
    expect(logger.countUncaught()).toBe(2);

    expect(logger.getCounters()).toEqual({ error: 0, warn: 0, info: 0, uncaught: 2 });
  });

  it('getCounters 返回快照，外部修改不污染内部计数', () => {
    const { logger } = createTestLogger();
    logger.error('save', 'SAVE_WRITE_FAILED', 'disk full');

    const snapshot = logger.getCounters();
    expect(snapshot).toEqual({ error: 1, warn: 0, info: 0, uncaught: 0 });

    (snapshot as { error: number }).error = 99;
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 0 });
  });
});

describe('LoggerPort INFO 门禁', () => {
  it('infoEnabled=false 时 info 不输出到 sink，但 error/warn 仍正常输出', () => {
    const { logger, sink } = createTestLogger({ infoEnabled: false });

    logger.info('app', 'LEVEL_STARTED', '1-1');
    expect(sink.info).not.toHaveBeenCalled();

    logger.warn('save', 'SAVE_FIELDS_REPAIRED', 'levels.1-1');
    logger.error('save', 'SAVE_WRITE_FAILED', 'disk full');
    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.error).toHaveBeenCalledTimes(1);
  });

  it('infoEnabled=false 时 info 不递增 info 计数，也不影响 error/warn 计数', () => {
    const { logger } = createTestLogger({ infoEnabled: false });

    logger.info('app', 'LEVEL_STARTED', '1-1');
    logger.warn('save', 'SAVE_FIELDS_REPAIRED', 'levels.1-1');
    logger.error('save', 'SAVE_WRITE_FAILED', 'disk full');

    expect(logger.getCounters()).toEqual({ error: 1, warn: 1, info: 0, uncaught: 0 });
  });

  it('infoEnabled=true 时 info 输出到 sink', () => {
    const { logger, sink } = createTestLogger({ infoEnabled: true });

    logger.info('app', 'LEVEL_STARTED', '1-1');

    expect(sink.info.mock.calls).toEqual([[`[${FIXED_ISO}] [INFO] [app] LEVEL_STARTED: 1-1`]]);
  });

  it('默认在开发/测试构建启用 INFO 输出，生产可通过显式 infoEnabled=false 关闭', () => {
    const sink = createSink();
    const logger = new ConsoleLogger({
      sink: sink as unknown as LoggerSink,
      clock: new FixedClock(0, FIXED_ISO),
    });

    logger.info('app', 'LEVEL_STARTED', '1-1');

    expect(sink.info).toHaveBeenCalledTimes(1);
    expect(firstArg(sink.info)).toBe(`[${FIXED_ISO}] [INFO] [app] LEVEL_STARTED: 1-1`);
  });
});

describe('LoggerPort 敏感存档数据保护', () => {
  const rawSave = JSON.stringify({
    schemaVersion: 1,
    unlockedLevelId: '1-1',
    levels: {
      '1-1': { bestScore: 50000, stars: 3, clearedAt: '2026-12-17T08:00:00.000Z' },
    },
    settings: { master: 80, music: 60, sfx: 80, muted: false },
    tutorial: { introSeen: true, abilityTipsSeen: [] },
  });

  it('消息中夹带完整存档原始串时脱敏，不打印原始串与核心字段', () => {
    const { logger, sink } = createTestLogger();

    logger.error('save', 'SAVE_CORRUPT', `load failed raw=${rawSave}`);

    const line = firstArg(sink.error);
    expect(line).toContain(`[${FIXED_ISO}] [ERROR] [save] SAVE_CORRUPT: `);
    expect(line).toContain('[REDACTED_SAVE_PAYLOAD]');
    expect(line).not.toContain(rawSave);
    expect(line).not.toContain('"schemaVersion"');
    expect(line).not.toContain('"unlockedLevelId"');
    expect(line).not.toContain('"levels"');
    expect(line).not.toContain('"settings"');
  });

  it('warn 消息中夹带完整存档原始串时同样脱敏', () => {
    const { logger, sink } = createTestLogger();

    logger.warn('save', 'SAVE_FIELDS_REPAIRED', rawSave);

    const line = firstArg(sink.warn);
    expect(line).toContain(`[${FIXED_ISO}] [WARN] [save] SAVE_FIELDS_REPAIRED: `);
    expect(line).toContain('[REDACTED_SAVE_PAYLOAD]');
    expect(line).not.toContain(rawSave);
    expect(line).not.toContain('bestScore');
  });

  it('消息中前后夹带其他 JSON 对象时只脱敏存档对象并保留其余内容', () => {
    const { logger, sink } = createTestLogger();

    logger.error('save', 'SAVE_CORRUPT', `ctx={"code":1} raw=${rawSave} tail={"ok":true}`);

    const line = firstArg(sink.error);
    expect(line).toBe(
      `[${FIXED_ISO}] [ERROR] [save] SAVE_CORRUPT: ` +
        `ctx={"code":1} raw=[REDACTED_SAVE_PAYLOAD] tail={"ok":true}`,
    );
    expect(line).not.toContain('"schemaVersion"');
    expect(line).not.toContain('bestScore');
  });

  it('缩进格式化且含嵌套对象的存档串整体脱敏', () => {
    const { logger, sink } = createTestLogger();
    const prettySave = JSON.stringify(
      {
        schemaVersion: 1,
        levels: { '1-1': { stars: 3, clearedAt: '2026-12-17T08:00:00.000Z' } },
      },
      null,
      2,
    );

    logger.warn('save', 'SAVE_FIELDS_REPAIRED', `payload=\n${prettySave}`);

    const line = firstArg(sink.warn);
    expect(line).toBe(
      `[${FIXED_ISO}] [WARN] [save] SAVE_FIELDS_REPAIRED: payload=\n[REDACTED_SAVE_PAYLOAD]`,
    );
    expect(line).not.toContain('clearedAt');
  });

  it('不含存档字段的普通 JSON 消息原样输出', () => {
    const { logger, sink } = createTestLogger();

    logger.info('app', 'CONFIG_LOADED', 'cfg={"theme":"dark","volume":0.8}');

    expect(firstArg(sink.info)).toBe(
      `[${FIXED_ISO}] [INFO] [app] CONFIG_LOADED: cfg={"theme":"dark","volume":0.8}`,
    );
  });

  it('仅含字节长度/版本号/修复字段路径的安全摘要原样输出', () => {
    const { logger, sink } = createTestLogger();

    logger.info('save', 'SAVE_MODE_CHANGED', 'bytes=512 version=1 fields=levels.1-1.stars');

    const line = firstArg(sink.info);
    expect(line).toBe(
      `[${FIXED_ISO}] [INFO] [save] SAVE_MODE_CHANGED: bytes=512 version=1 fields=levels.1-1.stars`,
    );
    expect(line).not.toContain('[REDACTED_SAVE_PAYLOAD]');
  });
});

describe('LoggerPort 无外部副作用', () => {
  it('不发起网络请求、不写 localStorage、不写 Cookie', () => {
    const { logger, sink } = createTestLogger();
    const fetchSpy = vi.fn(() => Promise.resolve(new Response('{}')));
    const sendBeaconSpy = vi.fn(() => true);
    const localStorageSpy = {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    };
    const cookieSetter = vi.fn();
    const documentStub = {
      get cookie(): string {
        return '';
      },
      set cookie(value: string) {
        cookieSetter(value);
      },
    };

    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('navigator', { sendBeacon: sendBeaconSpy });
    vi.stubGlobal('localStorage', localStorageSpy);
    vi.stubGlobal('document', documentStub);

    logger.error('save', 'SAVE_WRITE_FAILED', 'disk full');
    logger.warn('save', 'SAVE_FIELDS_REPAIRED', 'levels.1-1');
    logger.info('app', 'LEVEL_STARTED', '1-1');
    logger.countUncaught();

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.info).toHaveBeenCalledTimes(1);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(sendBeaconSpy).not.toHaveBeenCalled();
    expect(localStorageSpy.getItem).not.toHaveBeenCalled();
    expect(localStorageSpy.setItem).not.toHaveBeenCalled();
    expect(localStorageSpy.removeItem).not.toHaveBeenCalled();
    expect(localStorageSpy.clear).not.toHaveBeenCalled();
    expect(cookieSetter).not.toHaveBeenCalled();
  });
});

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const platformDir = join(projectRoot, 'src', 'platform');
const srcDir = join(projectRoot, 'src');
const SOURCE_EXT = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;

function listPlatformFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listPlatformFiles(fullPath));
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('平台层依赖方向', () => {
  it('src/platform/** 仅依赖 platform 自身与 core，不导入任何上层模块', () => {
    const files = listPlatformFiles(platformDir);
    const relativeNames = files.map((file) => relative(platformDir, file).split(sep).join('/'));
    expect(relativeNames).toEqual(expect.arrayContaining(['storage.ts', 'clock.ts', 'logger.ts']));

    const violations: string[] = [];
    for (const file of files) {
      const relPath = relative(projectRoot, file).split(sep).join('/');
      const code = stripComments(readFileSync(file, 'utf8'));

      const specifierPattern = /\b(?:from|import)\s*(?:\(\s*)?['"]([^'"]+)['"]/g;
      for (const match of code.matchAll(specifierPattern)) {
        const specifier = match[1] ?? '';
        if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
          violations.push(`${relPath} 引用了外部/非相对依赖: ${specifier}`);
          continue;
        }
        const target = resolve(dirname(file), specifier);
        const relToPlatform = relative(platformDir, target);
        if (!relToPlatform.startsWith('..') && !isAbsolute(relToPlatform)) {
          continue;
        }
        const relToSrc = relative(srcDir, target).split(sep).join('/');
        if (relToSrc !== 'core' && !relToSrc.startsWith('core/')) {
          violations.push(`${relPath} 引用了平台层与 core 之外的路径: ${specifier}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
