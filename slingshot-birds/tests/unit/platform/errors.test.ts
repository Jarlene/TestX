import { describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../../src/platform/clock';
import { ConsoleLogger } from '../../../src/platform/logger';
import type { LoggerSink } from '../../../src/platform/logger';
import { registerGlobalErrorHandlers } from '../../../src/platform/errors';
import type {
  ErrorEventListener,
  ErrorEventTarget,
  GlobalErrorHandlerHandle,
} from '../../../src/platform/errors';

const FIXED_ISO = '2026-12-17T08:00:00.000Z';

type Spy = ReturnType<typeof vi.fn>;

class FakeErrorTarget implements ErrorEventTarget {
  private readonly listeners = new Map<string, Set<ErrorEventListener>>();

  addEventListener(type: string, listener: ErrorEventListener): void {
    const set = this.listeners.get(type) ?? new Set<ErrorEventListener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: ErrorEventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }
}

interface Fixture {
  sink: { error: Spy; warn: Spy; info: Spy };
  logger: ConsoleLogger;
  onErrorPrompt: Spy;
  target: FakeErrorTarget;
  register: () => GlobalErrorHandlerHandle;
}

function createFixture(): Fixture {
  const sink: { error: Spy; warn: Spy; info: Spy } = {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  };
  const logger = new ConsoleLogger({
    sink: sink as unknown as LoggerSink,
    clock: new FixedClock(1_700_000_000_000, FIXED_ISO),
  });
  const onErrorPrompt = vi.fn();
  const target = new FakeErrorTarget();

  return {
    sink,
    logger,
    onErrorPrompt,
    target,
    register: () => registerGlobalErrorHandlers({ logger, onErrorPrompt, target }),
  };
}

describe('GlobalErrorHandler 单次捕获', () => {
  it('error 事件触发 UNCAUGHT_ERROR 日志、未捕获计数与提示回调', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();

    target.emit('error', { message: 'Uncaught Error: boom', error: new Error('boom') });

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(sink.error.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [ERROR] [global] UNCAUGHT_ERROR: boom`,
    ]);
    expect(sink.warn).not.toHaveBeenCalled();
    expect(sink.info).not.toHaveBeenCalled();
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 1 });
    expect(handle.count).toBe(1);
    expect(onErrorPrompt).toHaveBeenCalledTimes(1);
    expect(onErrorPrompt).toHaveBeenCalledWith({ count: 1, message: 'boom' });
  });

  it('unhandledrejection 事件触发 UNHANDLED_REJECTION 日志、未捕获计数与提示回调', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();
    const reason = new Error('async boom');
    reason.stack = 'Error: async boom\n    at asyncSecret (/srv/internal/asyncSecret.ts:9:3)';

    target.emit('unhandledrejection', { reason });

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(sink.error.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [ERROR] [global] UNHANDLED_REJECTION: async boom`,
    ]);
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 1 });
    expect(handle.count).toBe(1);
    expect(onErrorPrompt).toHaveBeenCalledTimes(1);
    expect(onErrorPrompt).toHaveBeenCalledWith({ count: 1, message: 'async boom' });
    expect(JSON.stringify(onErrorPrompt.mock.calls[0]?.[0])).not.toContain('asyncSecret');
  });

  it('error 事件仅含 message 字段时仍去除浏览器前缀并完成处理', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();

    target.emit('error', { message: 'Uncaught TypeError: only message' });

    expect(sink.error.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [ERROR] [global] UNCAUGHT_ERROR: only message`,
    ]);
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 1 });
    expect(handle.count).toBe(1);
    expect(onErrorPrompt).toHaveBeenCalledWith({ count: 1, message: 'only message' });
  });

  it('unhandledrejection 原因为字符串时去除拒绝前缀并完成处理', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();

    target.emit('unhandledrejection', { reason: 'Unhandled Rejection: string reason' });

    expect(sink.error.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [ERROR] [global] UNHANDLED_REJECTION: string reason`,
    ]);
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 1 });
    expect(handle.count).toBe(1);
    expect(onErrorPrompt).toHaveBeenCalledWith({ count: 1, message: 'string reason' });
  });
});

describe('GlobalErrorHandler 连续异常合并提示', () => {
  it('连续异常只保留一个提示回调，日志与计数持续递增', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();

    target.emit('error', { message: 'first', error: new Error('first') });
    target.emit('unhandledrejection', { reason: new Error('second') });
    target.emit('error', { message: 'third', error: new Error('third') });

    expect(sink.error).toHaveBeenCalledTimes(3);
    expect(sink.error.mock.calls.map((call) => call[0])).toEqual([
      `[${FIXED_ISO}] [ERROR] [global] UNCAUGHT_ERROR: first`,
      `[${FIXED_ISO}] [ERROR] [global] UNHANDLED_REJECTION: second`,
      `[${FIXED_ISO}] [ERROR] [global] UNCAUGHT_ERROR: third`,
    ]);
    expect(logger.getCounters()).toEqual({ error: 3, warn: 0, info: 0, uncaught: 3 });
    expect(handle.count).toBe(3);
    expect(onErrorPrompt).toHaveBeenCalledTimes(1);
    expect(onErrorPrompt).toHaveBeenCalledWith({ count: 1, message: 'first' });
  });
});

describe('GlobalErrorHandler 重复注册与解绑', () => {
  it('对同一目标重复注册不重复绑定监听、不重复计数', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const first = register();
    const second = register();

    expect(second).toBe(first);
    expect(target.listenerCount('error')).toBe(1);
    expect(target.listenerCount('unhandledrejection')).toBe(1);

    target.emit('error', { message: 'boom', error: new Error('boom') });

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 1 });
    expect(first.count).toBe(1);
    expect(onErrorPrompt).toHaveBeenCalledTimes(1);

    second.unbind();
    target.emit('error', { message: 'ignored', error: new Error('ignored') });

    expect(sink.error).toHaveBeenCalledTimes(1);
    expect(logger.getCounters().uncaught).toBe(1);
    expect(onErrorPrompt).toHaveBeenCalledTimes(1);
  });

  it('解绑后 error 与 unhandledrejection 均不再处理，重复解绑幂等', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();
    expect(target.listenerCount('error')).toBe(1);
    expect(target.listenerCount('unhandledrejection')).toBe(1);

    handle.unbind();
    expect(target.listenerCount('error')).toBe(0);
    expect(target.listenerCount('unhandledrejection')).toBe(0);

    target.emit('error', { message: 'late', error: new Error('late') });
    target.emit('unhandledrejection', { reason: new Error('late rejection') });

    expect(sink.error).not.toHaveBeenCalled();
    expect(sink.warn).not.toHaveBeenCalled();
    expect(sink.info).not.toHaveBeenCalled();
    expect(logger.getCounters()).toEqual({ error: 0, warn: 0, info: 0, uncaught: 0 });
    expect(handle.count).toBe(0);
    expect(onErrorPrompt).not.toHaveBeenCalled();
    expect(() => handle.unbind()).not.toThrow();
  });

  it('解绑后重新注册会重新绑定监听并以新处理器开始计数', () => {
    const { sink, onErrorPrompt, target, register } = createFixture();
    const first = register();

    target.emit('error', { error: new Error('before') });
    expect(first.count).toBe(1);

    first.unbind();
    const second = register();

    expect(second).not.toBe(first);
    expect(target.listenerCount('error')).toBe(1);
    expect(target.listenerCount('unhandledrejection')).toBe(1);

    target.emit('error', { error: new Error('after') });

    expect(second.count).toBe(1);
    expect(sink.error).toHaveBeenCalledTimes(2);
    expect(onErrorPrompt).toHaveBeenCalledTimes(2);
    expect(onErrorPrompt).toHaveBeenLastCalledWith({ count: 1, message: 'after' });
  });
});

describe('GlobalErrorHandler 堆栈保护', () => {
  it('回调载荷与日志均不泄露异常堆栈与源码路径', () => {
    const { sink, onErrorPrompt, target, register } = createFixture();
    const handle = register();
    const error = new Error('render failed');
    error.stack =
      'Error: render failed\n    at paintSecretScene (/internal/src/secretRenderer.ts:42:11)';

    target.emit('error', { message: `Uncaught ${String(error.stack)}`, error });

    expect(onErrorPrompt).toHaveBeenCalledTimes(1);
    const promptInfo = onErrorPrompt.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(promptInfo).toEqual({ count: 1, message: 'render failed' });
    expect(Object.keys(promptInfo).sort()).toEqual(['count', 'message']);
    expect(JSON.stringify(promptInfo)).not.toContain('secretRenderer');
    expect(JSON.stringify(promptInfo)).not.toContain('secretRenderer.ts:42:11');
    expect(String(promptInfo.message)).not.toContain('\n');

    const loggedLine = String(sink.error.mock.calls[0]?.[0]);
    expect(loggedLine).toBe(`[${FIXED_ISO}] [ERROR] [global] UNCAUGHT_ERROR: render failed`);
    expect(loggedLine).not.toContain('secretRenderer');
    expect(loggedLine).not.toContain('at paintSecretScene');
    expect(handle.count).toBe(1);
  });

  it('无法提取 message 的对象回退为 Unknown error，不暴露对象内部字段', () => {
    const { sink, logger, onErrorPrompt, target, register } = createFixture();
    const handle = register();

    target.emit('unhandledrejection', {
      reason: { stack: 'Error\n    at secretInternal (/internal/secret.ts:1:1)' },
    });

    expect(sink.error.mock.calls[0]).toEqual([
      `[${FIXED_ISO}] [ERROR] [global] UNHANDLED_REJECTION: Unknown error`,
    ]);
    expect(onErrorPrompt).toHaveBeenCalledWith({ count: 1, message: 'Unknown error' });
    expect(JSON.stringify(onErrorPrompt.mock.calls[0]?.[0])).not.toContain('secretInternal');
    expect(logger.getCounters()).toEqual({ error: 1, warn: 0, info: 0, uncaught: 1 });
    expect(handle.count).toBe(1);
  });
});
