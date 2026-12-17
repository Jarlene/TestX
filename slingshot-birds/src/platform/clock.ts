export interface ClockPort {
  nowMs(): number;
  nowDateIso(): string;
}

function toUtcIso(ms: number): string {
  return new Date(ms).toISOString();
}

export class SystemClock implements ClockPort {
  nowMs(): number {
    return Date.now();
  }

  nowDateIso(): string {
    return toUtcIso(this.nowMs());
  }
}

export class FixedClock implements ClockPort {
  private currentMs: number;
  private currentIso: string;

  constructor(nowMs: number, nowDateIso?: string) {
    this.currentMs = nowMs;
    this.currentIso = nowDateIso ?? toUtcIso(nowMs);
  }

  nowMs(): number {
    return this.currentMs;
  }

  nowDateIso(): string {
    return this.currentIso;
  }

  advance(deltaMs: number): void {
    this.currentMs += deltaMs;
    this.currentIso = toUtcIso(this.currentMs);
  }
}
