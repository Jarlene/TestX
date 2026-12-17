import type { LoggerPort } from './logger';

export interface FullscreenDocumentElementLike {
  requestFullscreen?: (() => Promise<void> | void) | undefined;
  webkitRequestFullscreen?: (() => Promise<void> | void) | undefined;
}

export interface FullscreenDocumentLike {
  readonly documentElement: FullscreenDocumentElementLike | null;
  readonly fullscreenElement?: unknown;
  readonly webkitFullscreenElement?: unknown;
  exitFullscreen?: (() => Promise<void> | void) | undefined;
  webkitExitFullscreen?: (() => Promise<void> | void) | undefined;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface FullscreenAdapter {
  isSupported(): boolean;
  isFullscreen(): boolean;
  request(): Promise<void>;
  exit(): Promise<void>;
  onChange(callback: (isFullscreen: boolean) => void): () => void;
}

export interface FullscreenAdapterOptions {
  readonly logger: LoggerPort;
  readonly document?: FullscreenDocumentLike | undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultDocument(): FullscreenDocumentLike | undefined {
  return (globalThis as { document?: FullscreenDocumentLike }).document;
}

export function createFullscreenAdapter(
  options: FullscreenAdapterOptions,
): FullscreenAdapter | null {
  const doc = options.document ?? defaultDocument();
  if (!doc) {
    return null;
  }
  const element = doc.documentElement;
  if (!element) {
    return null;
  }

  const hasStandard = typeof element.requestFullscreen === 'function';
  const hasWebkit = typeof element.webkitRequestFullscreen === 'function';
  if (!hasStandard && !hasWebkit) {
    return null;
  }
  const useWebkit = !hasStandard && hasWebkit;
  const eventName = useWebkit ? 'webkitfullscreenchange' : 'fullscreenchange';

  const readFullscreen = (): boolean =>
    useWebkit ? doc.webkitFullscreenElement != null : doc.fullscreenElement != null;

  const listeners = new Set<(isFullscreen: boolean) => void>();
  let lastFullscreen = readFullscreen();

  const handleChange = (): void => {
    const next = readFullscreen();
    if (next === lastFullscreen) {
      return;
    }
    lastFullscreen = next;
    for (const listener of [...listeners]) {
      listener(next);
    }
  };
  doc.addEventListener(eventName, handleChange);

  const request = async (): Promise<void> => {
    try {
      const result = useWebkit
        ? element.webkitRequestFullscreen?.call(element)
        : element.requestFullscreen?.call(element);
      await result;
    } catch (error) {
      options.logger.warn('fullscreen', 'FULLSCREEN_REQUEST_FAILED', errorMessage(error));
    }
  };

  const exit = async (): Promise<void> => {
    try {
      const fn = useWebkit ? doc.webkitExitFullscreen : doc.exitFullscreen;
      await fn?.call(doc);
    } catch (error) {
      options.logger.warn('fullscreen', 'FULLSCREEN_EXIT_FAILED', errorMessage(error));
    }
  };

  const onChange = (callback: (isFullscreen: boolean) => void): (() => void) => {
    if (listeners.has(callback)) {
      return () => {};
    }
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
    };
  };

  return {
    isSupported(): boolean {
      return true;
    },
    isFullscreen(): boolean {
      return readFullscreen();
    },
    request,
    exit,
    onChange,
  };
}
