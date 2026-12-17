import type { LevelId } from '../core/levelOrder';
import type {
  BirdState,
  BirdTypeId,
  BlockMaterialId,
  BlockState,
  Phase,
  PigState,
  PigTypeId,
  TopState,
} from '../core/types';
import type { SaveMode, Settings, TutorialState } from './GameSession';

export interface DebugVec2 {
  readonly x: number;
  readonly y: number;
}

export interface DebugPig {
  readonly id: string;
  readonly pigType: PigTypeId;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: PigState;
  readonly position: DebugVec2;
  readonly radius: number;
}

export interface DebugBlock {
  readonly id: string;
  readonly material: BlockMaterialId;
  readonly hp: number;
  readonly maxHp: number;
  readonly state: BlockState;
  readonly position: DebugVec2;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
}

export interface DebugBird {
  readonly id: string;
  readonly birdType: BirdTypeId;
  readonly state: BirdState;
  readonly abilityUsed: boolean;
  readonly isClone: boolean;
  readonly radius: number;
  readonly position: DebugVec2;
  readonly velocity: DebugVec2;
  readonly angle: number;
}

export interface DebugFrameStats {
  readonly frames: number;
  readonly lastFrameDtMs: number;
  readonly lastFrameSteps: number;
  readonly maxFrameSteps: number;
  readonly totalSteps: number;
  readonly accumulatorMs: number;
  readonly lastSubsteps: number;
  readonly maxSubsteps: number;
}

export type DebugSettings = Settings;

export type DebugTutorial = TutorialState;

export interface DebugSnapshot {
  readonly topState: TopState;
  readonly phase: Phase | null;
  readonly levelId: LevelId | null;
  readonly score: number;
  readonly birdQueue: readonly BirdTypeId[];
  readonly pigs: readonly DebugPig[];
  readonly blocks: readonly DebugBlock[];
  readonly roundBirds: readonly DebugBird[];
  readonly settings: DebugSettings;
  readonly saveMode: SaveMode;
  readonly saveRaw?: string;
  readonly frameStats: DebugFrameStats;
  readonly uncaughtErrorCount: number;
  readonly notices: readonly string[];
  readonly tutorial: DebugTutorial;
}

export interface DebugSnapshotSource {
  buildDebugSnapshot(): DebugSnapshot;
}

export interface DebugExposureOptions {
  readonly isDev: boolean;
  readonly testHooks: boolean;
}

export interface TestDriver {
  pauseClock(): void;
  stepTicks(n: number): void;
  resumeClock(): void;
  snapshot(): DebugSnapshot;
}

export interface TestDriverHost {
  pauseClock(): void;
  stepTicks(n: number): void;
  resumeClock(): void;
  getDebugSnapshot(): DebugSnapshot;
  buildDebugSnapshot(): DebugSnapshot;
}

function cloneDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry !== undefined) {
        output[key] = cloneDeep(entry);
      }
    }
    return output as T;
  }
  return value;
}

function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) {
      freezeDeep(entry);
    }
    Object.freeze(value);
  }
  return value;
}

export function createReadonlySnapshot(snapshot: DebugSnapshot): DebugSnapshot {
  return freezeDeep(cloneDeep(snapshot));
}

export class DebugPort {
  constructor(private readonly source: DebugSnapshotSource) {}

  getSnapshot(): DebugSnapshot {
    return createReadonlySnapshot(this.source.buildDebugSnapshot());
  }
}

export function createTestDriver(host: TestDriverHost): TestDriver {
  const snapshot = (): DebugSnapshot => host.getDebugSnapshot();
  return {
    pauseClock(): void {
      host.pauseClock();
    },
    stepTicks(n: number): void {
      host.stepTicks(n);
    },
    resumeClock(): void {
      host.resumeClock();
    },
    snapshot,
  };
}

export function resolveDebugExposure(options: DebugExposureOptions): {
  readonly debugPort: boolean;
  readonly testDriver: boolean;
} {
  return {
    debugPort: options.isDev || options.testHooks,
    testDriver: options.testHooks,
  };
}

function defineReadonlyGlobal(target: Record<string, unknown>, key: string, value: unknown): void {
  try {
    Object.defineProperty(target, key, {
      value,
      writable: false,
      configurable: true,
      enumerable: false,
    });
  } catch {
    try {
      target[key] = value;
    } catch {
      // Ignore hostile global objects.
    }
  }
}

export function exposeDebugPort(
  target: Record<string, unknown>,
  source: DebugSnapshotSource,
  options: DebugExposureOptions,
): boolean {
  if (!options.isDev && !options.testHooks) {
    return false;
  }
  defineReadonlyGlobal(
    target,
    '__SLINGSHOT_DEBUG_READONLY__',
    Object.freeze(new DebugPort(source)),
  );
  return true;
}

export function exposeTestDriver(
  target: Record<string, unknown>,
  host: TestDriverHost,
  options: DebugExposureOptions,
): boolean {
  if (!options.testHooks) {
    return false;
  }
  defineReadonlyGlobal(target, '__SLINGSHOT_TEST__', Object.freeze(createTestDriver(host)));
  return true;
}
