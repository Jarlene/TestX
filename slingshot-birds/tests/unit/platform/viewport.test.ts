import { describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../../../src/platform/clock';
import { ConsoleLogger } from '../../../src/platform/logger';
import type { LoggerPort } from '../../../src/platform/logger';
import {
  clampViewportDpr,
  computeViewportMetrics,
  createViewport,
  isPortraitViewport,
} from '../../../src/platform/viewport';
import type {
  ResizeObserverFactory,
  ResizeObserverLike,
  ViewportWindowLike,
} from '../../../src/platform/viewport';
import type {
  FullscreenDocumentElementLike,
  FullscreenDocumentLike,
} from '../../../src/platform/fullscreen';

const FIXED_ISO = '2026-12-17T08:00:00.000Z';

function createTestLogger(): LoggerPort {
  const sink = {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  };
  return new ConsoleLogger({ sink, clock: new FixedClock(0, FIXED_ISO) });
}

class FakeViewportWindow implements ViewportWindowLike {
  innerWidth: number;
  innerHeight: number;
  devicePixelRatio: number | undefined;
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(width: number, height: number, dpr?: number) {
    this.innerWidth = width;
    this.innerHeight = height;
    this.devicePixelRatio = dpr;
  }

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

  resize(width: number, height: number, dpr?: number): void {
    this.innerWidth = width;
    this.innerHeight = height;
    if (dpr !== undefined) {
      this.devicePixelRatio = dpr;
    }
  }
}

interface ResizeObserverHarness {
  readonly factory: ResizeObserverFactory;
  readonly observed: unknown[];
  readonly trigger: () => void;
}

function createResizeObserverHarness(): ResizeObserverHarness {
  let callback: (() => void) | undefined;
  const observed: unknown[] = [];
  const observer: ResizeObserverLike = {
    observe(target: unknown): void {
      observed.push(target);
    },
    disconnect(): void {},
  };

  return {
    factory: (cb: () => void) => {
      callback = cb;
      return observer;
    },
    observed,
    trigger: () => {
      callback?.();
    },
  };
}

function createDocument(
  documentElement: FullscreenDocumentElementLike | null,
  extras: {
    exitFullscreen?: (() => Promise<void> | void) | undefined;
    webkitExitFullscreen?: (() => Promise<void> | void) | undefined;
  } = {},
): FullscreenDocumentLike {
  return {
    documentElement,
    exitFullscreen: extras.exitFullscreen,
    webkitExitFullscreen: extras.webkitExitFullscreen,
    addEventListener(): void {},
    removeEventListener(): void {},
  };
}

describe('视口指标纯函数', () => {
  it('computeViewportMetrics：横屏 1280×720、dpr=1 生成完整指标', () => {
    expect(computeViewportMetrics(1280, 720, 1)).toEqual({
      width: 1280,
      height: 720,
      dpr: 1,
      isPortrait: false,
    });
  });

  it('DPR 上限为 2：dpr>2 截断为 2，dpr=2 保持 2', () => {
    expect(clampViewportDpr(3)).toBe(2);
    expect(clampViewportDpr(4)).toBe(2);
    expect(clampViewportDpr(2)).toBe(2);
    expect(computeViewportMetrics(1280, 720, 3).dpr).toBe(2);
  });

  it('DPR 小数保留，缺失或为 0 时回退为 1', () => {
    expect(clampViewportDpr(1.5)).toBe(1.5);
    expect(clampViewportDpr(1)).toBe(1);
    expect(clampViewportDpr(0)).toBe(1);
    expect(clampViewportDpr(undefined)).toBe(1);
    expect(computeViewportMetrics(1280, 720, undefined).dpr).toBe(1);
  });

  it('isPortrait = width < height：宽小高为竖屏，宽大于高或等宽高均非竖屏', () => {
    expect(isPortraitViewport(720, 1280)).toBe(true);
    expect(isPortraitViewport(360, 640)).toBe(true);
    expect(isPortraitViewport(1280, 720)).toBe(false);
    expect(isPortraitViewport(720, 720)).toBe(false);
    expect(computeViewportMetrics(720, 1280, 2)).toEqual({
      width: 720,
      height: 1280,
      dpr: 2,
      isPortrait: true,
    });
  });
});

describe('createViewport 初始指标', () => {
  it('从 window 读取宽高与 DPR（上限 2），横屏判定正确', () => {
    const win = new FakeViewportWindow(1280, 720, 3);
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });

    expect(viewport.getMetrics()).toEqual({
      width: 1280,
      height: 720,
      dpr: 2,
      isPortrait: false,
    });
  });

  it('竖屏窗口（高>宽）初始即标记 isPortrait=true 且保留小数 DPR', () => {
    const win = new FakeViewportWindow(390, 844, 1.5);
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });

    expect(viewport.getMetrics()).toEqual({
      width: 390,
      height: 844,
      dpr: 1.5,
      isPortrait: true,
    });
  });

  it('window.devicePixelRatio 缺失时 dpr 回退为 1', () => {
    const win = new FakeViewportWindow(640, 360);
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });

    expect(viewport.getMetrics()).toEqual({
      width: 640,
      height: 360,
      dpr: 1,
      isPortrait: false,
    });
  });
});

describe('createViewport 视口变化监听', () => {
  it('提供 ResizeObserver 时观察 documentElement，回调触发后以新指标通知监听者', () => {
    const win = new FakeViewportWindow(1280, 720, 2);
    const element: FullscreenDocumentElementLike = {};
    const harness = createResizeObserverHarness();
    const viewport = createViewport({
      window: win,
      document: createDocument(element),
      resizeObserverFactory: harness.factory,
      logger: createTestLogger(),
    });
    const onChange = vi.fn();
    viewport.onChange(onChange);

    expect(harness.observed).toEqual([element]);

    win.resize(800, 600);
    harness.trigger();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({
      width: 800,
      height: 600,
      dpr: 2,
      isPortrait: false,
    });
    expect(viewport.getMetrics()).toEqual({
      width: 800,
      height: 600,
      dpr: 2,
      isPortrait: false,
    });
  });

  it('ResizeObserver 不可用时回退 window.resize，resize 事件触发回调', () => {
    const win = new FakeViewportWindow(1280, 720, 1);
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });
    const onChange = vi.fn();
    viewport.onChange(onChange);

    win.resize(640, 360, 3);
    win.emit('resize');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({
      width: 640,
      height: 360,
      dpr: 2,
      isPortrait: false,
    });
    expect(viewport.getMetrics()).toEqual({
      width: 640,
      height: 360,
      dpr: 2,
      isPortrait: false,
    });
  });

  it('orientationchange 事件触发回调并反映横竖屏切换', () => {
    const win = new FakeViewportWindow(1280, 720, 2);
    const harness = createResizeObserverHarness();
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: harness.factory,
      logger: createTestLogger(),
    });
    const onChange = vi.fn();
    viewport.onChange(onChange);

    win.resize(720, 1280);
    win.emit('orientationchange');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({
      width: 720,
      height: 1280,
      dpr: 2,
      isPortrait: true,
    });

    win.resize(1280, 720);
    win.emit('orientationchange');

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({
      width: 1280,
      height: 720,
      dpr: 2,
      isPortrait: false,
    });
  });

  it('onChange 对同一回调去重，解绑后不再触发且不影响其他监听者', () => {
    const win = new FakeViewportWindow(1280, 720, 1);
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });
    const onChange = vi.fn();
    const other = vi.fn();
    const offA = viewport.onChange(onChange);
    const offB = viewport.onChange(onChange);
    const offOther = viewport.onChange(other);

    win.resize(800, 600);
    win.emit('resize');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);

    offB();
    expect(() => offA()).not.toThrow();

    win.resize(640, 360);
    win.emit('resize');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(2);

    offOther();
    win.emit('orientationchange');
    expect(other).toHaveBeenCalledTimes(2);
  });
});

describe('ViewportPort.getFullscreenSupport', () => {
  it('文档支持标准 Fullscreen API 时返回可用的 FullscreenAdapter', () => {
    const win = new FakeViewportWindow(1280, 720, 1);
    const doc = createDocument(
      { requestFullscreen: vi.fn(() => Promise.resolve()) },
      { exitFullscreen: vi.fn(() => Promise.resolve()) },
    );
    const viewport = createViewport({
      window: win,
      document: doc,
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });

    const adapter = viewport.getFullscreenSupport();
    expect(adapter).not.toBeNull();
    expect(adapter?.isSupported()).toBe(true);
    expect(adapter?.isFullscreen()).toBe(false);
  });

  it('文档不支持 Fullscreen API 时返回 null', () => {
    const win = new FakeViewportWindow(1280, 720, 1);
    const viewport = createViewport({
      window: win,
      document: createDocument({}),
      resizeObserverFactory: null,
      logger: createTestLogger(),
    });

    expect(viewport.getFullscreenSupport()).toBeNull();
  });
});
