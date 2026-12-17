import type { LoggerPort } from './logger';

export interface ErrorPromptInfo {
  readonly count: number;
  readonly message: string;
}

export type ErrorEventListener = (event: unknown) => void;

export interface ErrorEventTarget {
  addEventListener(type: string, listener: ErrorEventListener): void;
  removeEventListener(type: string, listener: ErrorEventListener): void;
}

export interface GlobalErrorHandlerOptions {
  readonly logger: LoggerPort;
  readonly onErrorPrompt: (info: ErrorPromptInfo) => void;
  readonly target?: ErrorEventTarget;
}

export interface GlobalErrorHandlerHandle {
  readonly count: number;
  unbind(): void;
}

type ErrorEventType = 'UNCAUGHT_ERROR' | 'UNHANDLED_REJECTION';

const handles = new WeakMap<ErrorEventTarget, GlobalErrorHandlerHandle>();

function defaultTarget(): ErrorEventTarget | undefined {
  const candidate = globalThis as unknown as Partial<ErrorEventTarget>;
  if (
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
  ) {
    return candidate as ErrorEventTarget;
  }
  return undefined;
}

function normalizeMessage(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const firstLine = (raw.split(/\r?\n/, 1)[0] ?? '').replace(/\s+at\s+\S.*$/, '').trim();
  const text = firstLine
    .replace(/^(?:Uncaught\s+)+/i, '')
    .replace(/^Unhandled\s*Rejection:?\s*/i, '')
    .replace(/^[A-Za-z]*Error:\s*/, '')
    .trim();
  return text.length > 0 ? text : undefined;
}

function messageFromValue(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return normalizeMessage(value);
  }
  if (typeof value === 'object' && value !== null) {
    const message = readField(value, 'message');
    if (typeof message === 'string') {
      return normalizeMessage(message);
    }
  }
  return undefined;
}

function readField(event: unknown, key: string): unknown {
  if (typeof event !== 'object' || event === null) {
    return undefined;
  }
  return (event as Record<string, unknown>)[key];
}

export function registerGlobalErrorHandlers(
  options: GlobalErrorHandlerOptions,
): GlobalErrorHandlerHandle {
  const target = options.target ?? defaultTarget();
  if (!target) {
    return {
      count: 0,
      unbind(): void {},
    };
  }

  const existing = handles.get(target);
  if (existing) {
    return existing;
  }

  let count = 0;
  let prompted = false;
  let bound = true;

  const handleEvent = (errorType: ErrorEventType, message: string): void => {
    count += 1;
    options.logger.error('global', errorType, message);
    options.logger.countUncaught();
    if (!prompted) {
      prompted = true;
      options.onErrorPrompt({ count: 1, message });
    }
  };

  const onError: ErrorEventListener = (event) => {
    const message =
      messageFromValue(readField(event, 'error')) ??
      normalizeMessage(readField(event, 'message')) ??
      'Unknown error';
    handleEvent('UNCAUGHT_ERROR', message);
  };

  const onRejection: ErrorEventListener = (event) => {
    const message = messageFromValue(readField(event, 'reason')) ?? 'Unknown error';
    handleEvent('UNHANDLED_REJECTION', message);
  };

  const handle: GlobalErrorHandlerHandle = {
    get count(): number {
      return count;
    },
    unbind(): void {
      if (!bound) {
        return;
      }
      bound = false;
      target.removeEventListener('error', onError);
      target.removeEventListener('unhandledrejection', onRejection);
      handles.delete(target);
    },
  };

  handles.set(target, handle);
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return handle;
}
