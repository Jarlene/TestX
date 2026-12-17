import type { ClockPort } from './clock';
import { SystemClock } from './clock';

export type LogLevel = 'ERROR' | 'WARN' | 'INFO';

export interface LoggerCounters {
  readonly error: number;
  readonly warn: number;
  readonly info: number;
  readonly uncaught: number;
}

export interface LoggerSink {
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  info(...args: unknown[]): void;
}

export interface LoggerOptions {
  readonly sink?: LoggerSink;
  readonly clock?: ClockPort;
  readonly infoEnabled?: boolean;
}

export interface LoggerPort {
  error(module: string, errorType: string, message: string): void;
  warn(module: string, errorType: string, message: string): void;
  info(module: string, errorType: string, message: string): void;
  countUncaught(): number;
  getCounters(): LoggerCounters;
}

const REDACTED = '[REDACTED_SAVE_PAYLOAD]';
const SAVE_FIELD_PATTERN =
  /"(?:schemaVersion|unlockedLevelId|levels|settings|tutorial|bestScore)"\s*:/;

function findObjectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function redactSavePayload(message: string): string {
  let result = '';
  let cursor = 0;
  let start = message.indexOf('{');
  while (start !== -1) {
    const end = findObjectEnd(message, start);
    if (end !== -1 && SAVE_FIELD_PATTERN.test(message.slice(start, end + 1))) {
      result += `${message.slice(cursor, start)}${REDACTED}`;
      cursor = end + 1;
      start = message.indexOf('{', cursor);
    } else {
      start = message.indexOf('{', start + 1);
    }
  }
  return cursor === 0 ? message : `${result}${message.slice(cursor)}`;
}

export class ConsoleLogger implements LoggerPort {
  private readonly sink: LoggerSink;
  private readonly clock: ClockPort;
  private readonly infoEnabled: boolean;
  private errors = 0;
  private warns = 0;
  private infos = 0;
  private uncaughtCount = 0;

  constructor(options: LoggerOptions = {}) {
    this.sink = options.sink ?? console;
    this.clock = options.clock ?? new SystemClock();
    this.infoEnabled = options.infoEnabled ?? true;
  }

  private format(level: LogLevel, module: string, errorType: string, message: string): string {
    return `[${this.clock.nowDateIso()}] [${level}] [${module}] ${errorType}: ${redactSavePayload(message)}`;
  }

  error(module: string, errorType: string, message: string): void {
    this.errors += 1;
    this.sink.error(this.format('ERROR', module, errorType, message));
  }

  warn(module: string, errorType: string, message: string): void {
    this.warns += 1;
    this.sink.warn(this.format('WARN', module, errorType, message));
  }

  info(module: string, errorType: string, message: string): void {
    if (!this.infoEnabled) {
      return;
    }
    this.infos += 1;
    this.sink.info(this.format('INFO', module, errorType, message));
  }

  countUncaught(): number {
    this.uncaughtCount += 1;
    return this.uncaughtCount;
  }

  getCounters(): LoggerCounters {
    return {
      error: this.errors,
      warn: this.warns,
      info: this.infos,
      uncaught: this.uncaughtCount,
    };
  }
}

export function createLogger(options: LoggerOptions = {}): LoggerPort {
  return new ConsoleLogger(options);
}
