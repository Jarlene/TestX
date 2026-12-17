import { describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../../src/platform/clock';
import { ConsoleLogger } from '../../../src/platform/logger';
import type { LoggerPort, LoggerSink } from '../../../src/platform/logger';
import { createFullscreenAdapter } from '../../../src/platform/fullscreen';
import type {
  FullscreenAdapter,
  FullscreenDocumentElementLike,
  FullscreenDocumentLike,
} from '../../../src/platform/fullscreen';

const FIXED_ISO = '2026-12-17T08:00:00.000Z';

type Spy = ReturnType<typeof vi.fn>;

interface CapturedSink {
  error: Spy;
  warn: Spy;
  info: Spy;
}

function createTestLogger(): { logger: LoggerPort; sink: CapturedSink } {
  const sink: CapturedSink = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const logger = new ConsoleLogger({
    sink: sink as unknown as LoggerSink,
    clock: new FixedClock(0, FIXED_ISO),
  });
  return { logger, sink };
}

class FakeFullscreenDocument implements FullscreenDocumentLike {
  documentElement: FullscreenDocumentElementLike | null = {};
  fullscreenElement: unknown = null;
  webkitFullscreenElement: unknown = null;
  exitFullscreen: (() => Promise<void> | void) | undefined = undefined;
  webkitExitFullscreen: (() => Promise<void> | void) | undefined = undefined;
  private readonly listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener();
    }
  }
}

function requireAdapter(doc: FullscreenDocumentLike, logger: LoggerPort): FullscreenAdapter {
  const adapter = createFullscreenAdapter({ document: doc, logger });
  if (!adapter) {
    throw new Error('expected fullscreen adapter to be created');
  }
  return adapter;
}

describe('FullscreenAdapter 标准 API 路径', () => {
  it('标准 API 可用时 isSupported=true，request/exit 调用原生方法并通知全屏状态变化', async () => {
    const doc = new FakeFullscreenDocument();
    const requestFullscreen = vi.fn(() => Promise.resolve());
    const exitFullscreen = vi.fn(() => Promise.resolve());
    doc.documentElement = { requestFullscreen };
    doc.exitFullscreen = exitFullscreen;
    const { logger, sink } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();

    expect(adapter.isSupported()).toBe(true);
    expect(adapter.isFullscreen()).toBe(false);

    const unsubscribe = adapter.onChange(onChange);
    await adapter.request();

    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(sink.warn).not.toHaveBeenCalled();
    expect(sink.error).not.toHaveBeenCalled();
    expect(adapter.isFullscreen()).toBe(false);

    doc.fullscreenElement = doc.documentElement;
    doc.emit('fullscreenchange');

    expect(adapter.isFullscreen()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);

    await adapter.exit();

    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    doc.fullscreenElement = null;
    doc.emit('fullscreenchange');

    expect(adapter.isFullscreen()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(false);
    unsubscribe();
  });

  it('request 被拒绝时被吞并、记录 WARN 且全屏状态不变', async () => {
    const doc = new FakeFullscreenDocument();
    doc.documentElement = {
      requestFullscreen: vi.fn(() => Promise.reject(new Error('denied by permissions policy'))),
    };
    doc.exitFullscreen = vi.fn(() => Promise.resolve());
    const { logger, sink } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();
    adapter.onChange(onChange);

    await expect(adapter.request()).resolves.toBeUndefined();

    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.warn.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [WARN] [fullscreen] FULLSCREEN_REQUEST_FAILED: denied by permissions policy`,
    ]);
    expect(sink.error).not.toHaveBeenCalled();
    expect(adapter.isFullscreen()).toBe(false);
    expect(doc.fullscreenElement).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('request 同步抛异常时同样被吞并、记录 WARN 且全屏状态不变', async () => {
    const doc = new FakeFullscreenDocument();
    doc.documentElement = {
      requestFullscreen: vi.fn(() => {
        throw new Error('sync denied');
      }),
    };
    doc.exitFullscreen = vi.fn(() => Promise.resolve());
    const { logger, sink } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();
    adapter.onChange(onChange);

    await expect(adapter.request()).resolves.toBeUndefined();

    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.warn.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [WARN] [fullscreen] FULLSCREEN_REQUEST_FAILED: sync denied`,
    ]);
    expect(sink.error).not.toHaveBeenCalled();
    expect(adapter.isFullscreen()).toBe(false);
    expect(doc.fullscreenElement).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('exit 被拒绝时被吞并、记录 WARN 且保持全屏状态不变', async () => {
    const doc = new FakeFullscreenDocument();
    doc.documentElement = { requestFullscreen: vi.fn(() => Promise.resolve()) };
    doc.exitFullscreen = vi.fn(() => Promise.reject(new Error('exit denied')));
    doc.fullscreenElement = doc.documentElement;
    const { logger, sink } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();
    adapter.onChange(onChange);

    expect(adapter.isFullscreen()).toBe(true);
    await expect(adapter.exit()).resolves.toBeUndefined();

    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.warn.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [WARN] [fullscreen] FULLSCREEN_EXIT_FAILED: exit denied`,
    ]);
    expect(sink.error).not.toHaveBeenCalled();
    expect(adapter.isFullscreen()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('onChange 对同一回调去重，解绑后不再收到通知且重复解绑幂等', () => {
    const doc = new FakeFullscreenDocument();
    doc.documentElement = { requestFullscreen: vi.fn(() => Promise.resolve()) };
    doc.exitFullscreen = vi.fn(() => Promise.resolve());
    const { logger } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();
    const offFirst = adapter.onChange(onChange);
    adapter.onChange(onChange);

    doc.fullscreenElement = doc.documentElement;
    doc.emit('fullscreenchange');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);

    offFirst();
    doc.fullscreenElement = null;
    doc.emit('fullscreenchange');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(() => offFirst()).not.toThrow();
  });
});

describe('FullscreenAdapter webkit 前缀路径', () => {
  it('仅 webkit 前缀可用时使用 webkitRequestFullscreen/webkitExitFullscreen 与 webkitfullscreenchange', async () => {
    const doc = new FakeFullscreenDocument();
    const webkitRequestFullscreen = vi.fn(() => Promise.resolve());
    const webkitExitFullscreen = vi.fn(() => Promise.resolve());
    doc.documentElement = { webkitRequestFullscreen };
    doc.webkitExitFullscreen = webkitExitFullscreen;
    const { logger, sink } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();

    expect(adapter.isSupported()).toBe(true);
    expect(adapter.isFullscreen()).toBe(false);

    adapter.onChange(onChange);
    await adapter.request();

    expect(webkitRequestFullscreen).toHaveBeenCalledTimes(1);
    expect(sink.warn).not.toHaveBeenCalled();
    expect(adapter.isFullscreen()).toBe(false);

    doc.webkitFullscreenElement = doc.documentElement;
    doc.emit('webkitfullscreenchange');

    expect(adapter.isFullscreen()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);

    await adapter.exit();

    expect(webkitExitFullscreen).toHaveBeenCalledTimes(1);
    doc.webkitFullscreenElement = null;
    doc.emit('webkitfullscreenchange');

    expect(adapter.isFullscreen()).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('webkit request 被拒绝时被吞并、记录 WARN 且全屏状态不变', async () => {
    const doc = new FakeFullscreenDocument();
    doc.documentElement = {
      webkitRequestFullscreen: vi.fn(() => Promise.reject(new Error('webkit denied'))),
    };
    doc.webkitExitFullscreen = vi.fn(() => Promise.resolve());
    const { logger, sink } = createTestLogger();
    const adapter = requireAdapter(doc, logger);
    const onChange = vi.fn();
    adapter.onChange(onChange);

    await expect(adapter.request()).resolves.toBeUndefined();

    expect(sink.warn).toHaveBeenCalledTimes(1);
    expect(sink.warn.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [WARN] [fullscreen] FULLSCREEN_REQUEST_FAILED: webkit denied`,
    ]);
    expect(sink.error).not.toHaveBeenCalled();
    expect(adapter.isFullscreen()).toBe(false);
    expect(doc.webkitFullscreenElement).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('FullscreenAdapter 不支持路径', () => {
  it('标准与 webkit 前缀均不可用时返回 null', () => {
    const doc = new FakeFullscreenDocument();
    doc.documentElement = {};
    const { logger } = createTestLogger();

    expect(createFullscreenAdapter({ document: doc, logger })).toBeNull();
  });

  it('无 document 环境时返回 null 且不抛异常', () => {
    const { logger } = createTestLogger();

    expect(() => createFullscreenAdapter({ logger })).not.toThrow();
    expect(createFullscreenAdapter({ logger })).toBeNull();
  });
});
