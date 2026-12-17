import { createFullscreenAdapter } from './fullscreen';
import type { FullscreenAdapter, FullscreenDocumentLike } from './fullscreen';
import { createLogger } from './logger';
import type { LoggerPort } from './logger';

export interface ViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly isPortrait: boolean;
}

export type ViewportChangeListener = (metrics: ViewportMetrics) => void;

export interface ViewportPort {
  getMetrics(): ViewportMetrics;
  onChange(callback: ViewportChangeListener): () => void;
  getFullscreenSupport(): FullscreenAdapter | null;
}

export interface OrientationMediaQueryListLike {
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
  addListener?(listener: () => void): void;
  removeListener?(listener: () => void): void;
}

export interface ViewportWindowLike {
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly devicePixelRatio?: number | undefined;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  matchMedia?(query: string): OrientationMediaQueryListLike;
}

export interface ResizeObserverLike {
  observe(target: unknown): void;
  disconnect(): void;
}

export type ResizeObserverFactory = (callback: () => void) => ResizeObserverLike;

export interface ViewportOptions {
  readonly window?: ViewportWindowLike | undefined;
  readonly document?: FullscreenDocumentLike | undefined;
  readonly logger?: LoggerPort | undefined;
  readonly resizeObserverFactory?: ResizeObserverFactory | null | undefined;
}

export function clampViewportDpr(devicePixelRatio: number | undefined | null): number {
  if (
    typeof devicePixelRatio !== 'number' ||
    !Number.isFinite(devicePixelRatio) ||
    devicePixelRatio <= 0
  ) {
    return 1;
  }
  return Math.min(devicePixelRatio, 2);
}

export function isPortraitViewport(width: number, height: number): boolean {
  return width < height;
}

export function computeViewportMetrics(
  width: number,
  height: number,
  devicePixelRatio?: number | undefined,
): ViewportMetrics {
  return {
    width,
    height,
    dpr: clampViewportDpr(devicePixelRatio),
    isPortrait: isPortraitViewport(width, height),
  };
}

function defaultWindow(): ViewportWindowLike {
  const candidate = (globalThis as { window?: ViewportWindowLike }).window;
  if (candidate) {
    return candidate;
  }
  return {
    innerWidth: 0,
    innerHeight: 0,
    devicePixelRatio: 1,
    addEventListener(): void {},
    removeEventListener(): void {},
  };
}

function defaultDocument(): FullscreenDocumentLike | undefined {
  return (globalThis as { document?: FullscreenDocumentLike }).document;
}

interface ResizeObserverConstructor {
  new (callback: () => void): ResizeObserverLike;
}

function defaultResizeObserverFactory(): ResizeObserverFactory | null {
  const ctor = (globalThis as { ResizeObserver?: ResizeObserverConstructor }).ResizeObserver;
  if (typeof ctor !== 'function') {
    return null;
  }
  return (callback) => new ctor(callback);
}

export function createViewport(options: ViewportOptions = {}): ViewportPort {
  const win = options.window ?? defaultWindow();
  const doc = options.document ?? defaultDocument();
  const logger = options.logger ?? createLogger();
  const listeners = new Set<ViewportChangeListener>();

  const readMetrics = (): ViewportMetrics =>
    computeViewportMetrics(win.innerWidth, win.innerHeight, win.devicePixelRatio);

  let metrics = readMetrics();

  const notify = (): void => {
    metrics = readMetrics();
    for (const listener of [...listeners]) {
      listener(metrics);
    }
  };

  const resizeObserverFactory =
    options.resizeObserverFactory !== undefined
      ? options.resizeObserverFactory
      : defaultResizeObserverFactory();

  if (resizeObserverFactory) {
    const observer = resizeObserverFactory(notify);
    const element = doc?.documentElement;
    if (element) {
      observer.observe(element);
    } else {
      win.addEventListener('resize', notify);
    }
  } else {
    win.addEventListener('resize', notify);
  }
  win.addEventListener('orientationchange', notify);

  return {
    getMetrics(): ViewportMetrics {
      return metrics;
    },
    onChange(callback: ViewportChangeListener): () => void {
      if (listeners.has(callback)) {
        return () => {};
      }
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    getFullscreenSupport(): FullscreenAdapter | null {
      return createFullscreenAdapter({ document: doc, logger });
    },
  };
}
