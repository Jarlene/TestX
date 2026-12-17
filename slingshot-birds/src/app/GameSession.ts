/**
 * Session-level application state skeleton (design §7.8 / §7.1).
 * Holds mutable in-memory session data with controlled updates and save
 * synchronisation; executes no rule formulas and performs no I/O.
 */

import type { LevelId } from '../core/levelOrder';
import type { ReturnState } from '../core/stateMachine';
import type { BirdTypeId, Phase, TopState, Vec2 } from '../core/types';

export interface Settings {
  readonly masterVolume: number;
  readonly musicVolume: number;
  readonly sfxVolume: number;
  readonly muted: boolean;
  readonly trajectoryPreview: boolean;
}

export interface TutorialState {
  readonly introSeen: boolean;
  readonly abilityTipsSeen: readonly BirdTypeId[];
}

export interface LevelRecord {
  readonly stars: number;
  readonly bestScore: number;
  readonly clearedAt: string;
}

export type SaveMode = 'normal' | 'readonly' | 'degraded';

export interface SaveData {
  readonly schemaVersion: number;
  readonly unlockedLevelId: LevelId;
  readonly levels: Partial<Record<LevelId, LevelRecord>>;
  readonly settings: Settings;
  readonly tutorial: TutorialState;
}

export type SaveLoadMode = 'normal' | 'corrupt' | 'readonly' | 'degraded';

export interface SaveLoadResult {
  readonly mode: SaveLoadMode;
  readonly save: SaveData;
  readonly repaired?: boolean;
  readonly backedUp?: boolean;
  readonly raw?: string;
  readonly modifiedFields?: readonly string[];
}

export type AimMode = 'pointer' | 'keyboard';

export interface PausedAimSnapshot {
  readonly mode: AimMode;
  readonly stretch: number;
  readonly stretchVec: Vec2;
  readonly angleDeg?: number;
  readonly power?: number;
}

export type ConfirmDialogKind = 'resetProgress' | 'exitLevel';

export interface DialogOverlayState {
  readonly kind: ConfirmDialogKind;
}

export interface NoticeOverlayState {
  readonly key: string;
  readonly params?: Readonly<Record<string, string>>;
}

export interface OverlayState {
  readonly dialog: DialogOverlayState | null;
  readonly portrait: boolean;
  readonly notice: NoticeOverlayState | null;
  readonly errorPrompt: boolean;
}

export interface GameSessionState {
  readonly topState: TopState;
  readonly returnState: ReturnState | null;
  readonly pausedSubState: Phase | null;
  readonly pausedSnapshot: PausedAimSnapshot | null;
  readonly currentLevelId: LevelId | null;
  readonly settings: Settings;
  readonly tutorial: TutorialState;
  readonly levels: Partial<Record<LevelId, LevelRecord>>;
  readonly unlockedLevelId: LevelId;
  readonly saveMode: SaveMode;
  readonly overlays: OverlayState;
  readonly errorFreeze: boolean;
}

export interface GameSessionUpdate {
  readonly topState?: TopState;
  readonly returnState?: ReturnState | null;
  readonly pausedSubState?: Phase | null;
  readonly pausedSnapshot?: PausedAimSnapshot | null;
  readonly currentLevelId?: LevelId | null;
  readonly settings?: Settings;
  readonly tutorial?: TutorialState;
  readonly levels?: Partial<Record<LevelId, LevelRecord>>;
  readonly unlockedLevelId?: LevelId;
  readonly saveMode?: SaveMode;
  readonly overlays?: OverlayState;
  readonly errorFreeze?: boolean;
}

export class GameSession {
  private schemaVersion: number;
  private state: GameSessionState;

  constructor(init: SaveLoadResult) {
    this.schemaVersion = init.save.schemaVersion;
    this.state = {
      topState: 'loading',
      returnState: null,
      pausedSubState: null,
      pausedSnapshot: null,
      currentLevelId: null,
      settings: init.save.settings,
      tutorial: init.save.tutorial,
      levels: init.save.levels,
      unlockedLevelId: init.save.unlockedLevelId,
      saveMode: init.mode === 'corrupt' ? 'degraded' : init.mode,
      overlays: { dialog: null, portrait: false, notice: null, errorPrompt: false },
      errorFreeze: false,
    };
  }

  getState(): GameSessionState {
    return Object.freeze({ ...this.state });
  }

  update(patch: GameSessionUpdate): void {
    this.state = {
      topState: patch.topState ?? this.state.topState,
      returnState: patch.returnState === undefined ? this.state.returnState : patch.returnState,
      pausedSubState:
        patch.pausedSubState === undefined ? this.state.pausedSubState : patch.pausedSubState,
      pausedSnapshot:
        patch.pausedSnapshot === undefined ? this.state.pausedSnapshot : patch.pausedSnapshot,
      currentLevelId:
        patch.currentLevelId === undefined ? this.state.currentLevelId : patch.currentLevelId,
      settings: patch.settings ?? this.state.settings,
      tutorial: patch.tutorial ?? this.state.tutorial,
      levels: patch.levels ?? this.state.levels,
      unlockedLevelId: patch.unlockedLevelId ?? this.state.unlockedLevelId,
      saveMode: patch.saveMode ?? this.state.saveMode,
      overlays: patch.overlays ?? this.state.overlays,
      errorFreeze: patch.errorFreeze === undefined ? this.state.errorFreeze : patch.errorFreeze,
    };
  }

  syncSave(save: SaveData): void {
    this.schemaVersion = save.schemaVersion;
    this.state = {
      ...this.state,
      settings: save.settings,
      tutorial: save.tutorial,
      levels: save.levels,
      unlockedLevelId: save.unlockedLevelId,
    };
  }

  toSaveData(): SaveData {
    return {
      schemaVersion: this.schemaVersion,
      unlockedLevelId: this.state.unlockedLevelId,
      levels: this.state.levels,
      settings: this.state.settings,
      tutorial: this.state.tutorial,
    };
  }

  get topState(): TopState {
    return this.state.topState;
  }

  get returnState(): ReturnState | null {
    return this.state.returnState;
  }

  get pausedSubState(): Phase | null {
    return this.state.pausedSubState;
  }

  get pausedSnapshot(): PausedAimSnapshot | null {
    return this.state.pausedSnapshot;
  }

  get currentLevelId(): LevelId | null {
    return this.state.currentLevelId;
  }

  get settings(): Settings {
    return this.state.settings;
  }

  get tutorial(): TutorialState {
    return this.state.tutorial;
  }

  get levels(): Partial<Record<LevelId, LevelRecord>> {
    return this.state.levels;
  }

  get unlockedLevelId(): LevelId {
    return this.state.unlockedLevelId;
  }

  get saveMode(): SaveMode {
    return this.state.saveMode;
  }

  get overlays(): OverlayState {
    return this.state.overlays;
  }

  get errorFreeze(): boolean {
    return this.state.errorFreeze;
  }
}
