/**
 * Shared test fakes reusable by later save/app integration tests.
 * Fixed, deterministic replacements for real platform ports; no global state.
 */

import type { LoggerCounters, LoggerPort } from '../../src/platform/logger';
import type { StoragePort } from '../../src/platform/storage';
import type { NoticeKey } from '../../src/save/SaveService';

export { FixedClock } from '../../src/platform/clock';

export interface LogRecord {
  readonly module: string;
  readonly errorType: string;
  readonly message: string;
}

export class CollectingLogger implements LoggerPort {
  readonly errors: LogRecord[] = [];
  readonly warns: LogRecord[] = [];
  readonly infos: LogRecord[] = [];
  private uncaught = 0;

  error(module: string, errorType: string, message: string): void {
    this.errors.push({ module, errorType, message });
  }

  warn(module: string, errorType: string, message: string): void {
    this.warns.push({ module, errorType, message });
  }

  info(module: string, errorType: string, message: string): void {
    this.infos.push({ module, errorType, message });
  }

  countUncaught(): number {
    this.uncaught += 1;
    return this.uncaught;
  }

  getCounters(): LoggerCounters {
    return {
      error: this.errors.length,
      warn: this.warns.length,
      info: this.infos.length,
      uncaught: this.uncaught,
    };
  }

  reset(): void {
    this.errors.length = 0;
    this.warns.length = 0;
    this.infos.length = 0;
    this.uncaught = 0;
  }
}

export class NotifyCollector {
  readonly keys: NoticeKey[] = [];

  readonly notify = (key: NoticeKey): void => {
    this.keys.push(key);
  };

  count(key?: NoticeKey): number {
    return key === undefined ? this.keys.length : this.keys.filter((item) => item === key).length;
  }

  reset(): void {
    this.keys.length = 0;
  }
}

export type StorageCall =
  | { readonly op: 'getItem'; readonly key: string }
  | { readonly op: 'setItem'; readonly key: string; readonly value: string }
  | { readonly op: 'removeItem'; readonly key: string };

export class RecordingStorage implements StoragePort {
  readonly calls: StorageCall[] = [];

  constructor(private readonly inner: StoragePort) {}

  getItem(key: string): string | null {
    this.calls.push({ op: 'getItem', key });
    return this.inner.getItem(key);
  }

  setItem(key: string, value: string): void {
    this.calls.push({ op: 'setItem', key, value });
    this.inner.setItem(key, value);
  }

  removeItem(key: string): void {
    this.calls.push({ op: 'removeItem', key });
    this.inner.removeItem(key);
  }

  count(op: StorageCall['op'], key?: string): number {
    return this.calls.filter((call) => call.op === op && (key === undefined || call.key === key))
      .length;
  }

  setItemKeys(): string[] {
    return this.calls.filter((call) => call.op === 'setItem').map((call) => call.key);
  }

  reset(): void {
    this.calls.length = 0;
  }
}
