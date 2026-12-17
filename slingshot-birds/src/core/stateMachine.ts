/**
 * Pure state transition tables for top-level session state, level phase,
 * bird lifecycle and entity lifecycle.
 */

import { MIN_LAUNCH_STRETCH } from './constants';
import type { BirdState, BlockState, Phase, PigState, TopState } from './types';

export type ReturnState = 'main_menu' | 'level_select' | 'paused';

export type PauseTrigger = 'button' | 'p' | 'escape' | 'hidden' | 'portrait';

export type BgmTrack = 'menu' | 'level';

export type TopStateAction =
  | 'LOAD_SUCCEEDED'
  | 'LOAD_FAILED'
  | 'RETRY_LOADING'
  | 'START_GAME'
  | 'OPEN_SETTINGS'
  | 'OPEN_HELP'
  | 'SELECT_LEVEL'
  | 'BACK'
  | 'PAUSE'
  | 'SETTLE_COMPLETE'
  | 'SETTLE_FAILED'
  | 'RESUME'
  | 'CONFIRM_EXIT'
  | 'REPLAY'
  | 'NEXT_LEVEL'
  | 'BACK_TO_LEVEL_SELECT'
  | 'CLOSE_OVERLAY'
  | 'RESET_PROGRESS'
  | 'UNCAUGHT_ERROR'
  | 'RETRY_LAST_ACTION'
  | 'RETURN_TO_MAIN_MENU';

export interface TopStateContext {
  readonly returnState?: ReturnState | null;
  readonly phase?: Phase;
  readonly pausedSubState?: Phase | null;
  readonly pauseTrigger?: PauseTrigger;
  readonly canSelectLevel?: boolean;
  readonly hasNextLevel?: boolean;
  readonly hasOneTimeNotice?: boolean;
  readonly errorFreeze?: boolean;
}

export interface TopStateSideEffects {
  readonly returnState?: ReturnState;
  readonly pausedSubState?: Phase;
  readonly restorePausedSubState?: Phase;
  readonly targetPhase?: Phase;
  readonly resetLevelRuntime?: boolean;
  readonly initializeLevel?: boolean;
  readonly releaseLevelRuntime?: boolean;
  readonly rebuildLevelRuntime?: boolean;
  readonly clearPausedState?: boolean;
  readonly clearPausedSnapshot?: boolean;
  readonly clearErrorFreeze?: boolean;
  readonly errorFreeze?: boolean;
  readonly showErrorPrompt?: boolean;
  readonly freezePhysics?: boolean;
  readonly pauseBgm?: boolean;
  readonly resumeLevelBgm?: boolean;
  readonly switchBgm?: BgmTrack;
  readonly writeScore?: boolean;
  readonly resetProgress?: boolean;
  readonly rerenderView?: boolean;
  readonly retryLoading?: boolean;
  readonly queueOneTimeNotice?: boolean;
}

export type TopStateTransition =
  | {
      readonly next: TopState;
      readonly sideEffects: TopStateSideEffects;
      readonly rejected?: never;
    }
  | {
      readonly next: TopState;
      readonly rejected: true;
      readonly sideEffects?: never;
    };

const ERROR_FREEZE_EFFECTS: TopStateSideEffects = { errorFreeze: true, showErrorPrompt: true };

function retryLastAction(current: TopState): TopStateTransition {
  switch (current) {
    case 'loading':
      return { next: 'loading', sideEffects: { retryLoading: true, clearErrorFreeze: true } };
    case 'playing':
      return {
        next: 'playing',
        sideEffects: {
          rebuildLevelRuntime: true,
          targetPhase: 'ready',
          clearErrorFreeze: true,
        },
      };
    case 'paused':
      return {
        next: 'paused',
        sideEffects: {
          rebuildLevelRuntime: true,
          pausedSubState: 'ready',
          clearPausedSnapshot: true,
          clearErrorFreeze: true,
        },
      };
    default:
      return { next: current, sideEffects: { rerenderView: true, clearErrorFreeze: true } };
  }
}

export function transitionTopState(
  current: TopState,
  action: TopStateAction,
  context: TopStateContext = {},
): TopStateTransition {
  if (action === 'RETURN_TO_MAIN_MENU') {
    return {
      next: 'main_menu',
      sideEffects: { releaseLevelRuntime: true, clearErrorFreeze: true },
    };
  }
  if (action === 'RETRY_LAST_ACTION') {
    return retryLastAction(current);
  }
  if (action === 'UNCAUGHT_ERROR') {
    return current === 'loading'
      ? { next: current, rejected: true }
      : { next: current, sideEffects: ERROR_FREEZE_EFFECTS };
  }

  const rejected: TopStateTransition = { next: current, rejected: true };

  switch (current) {
    case 'loading':
      switch (action) {
        case 'LOAD_SUCCEEDED':
          return {
            next: 'main_menu',
            sideEffects: {
              switchBgm: 'menu',
              ...(context.hasOneTimeNotice ? { queueOneTimeNotice: true } : {}),
            },
          };
        case 'LOAD_FAILED':
          return { next: 'loading', sideEffects: ERROR_FREEZE_EFFECTS };
        case 'RETRY_LOADING':
          return { next: 'loading', sideEffects: { retryLoading: true, clearErrorFreeze: true } };
        default:
          return rejected;
      }

    case 'main_menu':
      switch (action) {
        case 'START_GAME':
          return { next: 'level_select', sideEffects: { switchBgm: 'menu' } };
        case 'OPEN_SETTINGS':
          return { next: 'settings', sideEffects: { returnState: 'main_menu' } };
        case 'OPEN_HELP':
          return { next: 'help', sideEffects: { returnState: 'main_menu' } };
        default:
          return rejected;
      }

    case 'level_select':
      switch (action) {
        case 'SELECT_LEVEL':
          return context.canSelectLevel
            ? {
                next: 'playing',
                sideEffects: { initializeLevel: true, targetPhase: 'ready' },
              }
            : rejected;
        case 'BACK':
          return { next: 'main_menu', sideEffects: {} };
        case 'OPEN_SETTINGS':
          return { next: 'settings', sideEffects: { returnState: 'level_select' } };
        case 'OPEN_HELP':
          return { next: 'help', sideEffects: { returnState: 'level_select' } };
        case 'RESET_PROGRESS':
          return { next: 'level_select', sideEffects: { resetProgress: true } };
        default:
          return rejected;
      }

    case 'playing':
      switch (action) {
        case 'PAUSE': {
          if (context.pauseTrigger === 'escape' && context.phase === 'aiming') {
            return rejected;
          }
          return {
            next: 'paused',
            sideEffects: {
              ...(context.phase ? { pausedSubState: context.phase } : {}),
              freezePhysics: true,
              pauseBgm: true,
            },
          };
        }
        case 'SETTLE_COMPLETE':
          return { next: 'level_complete', sideEffects: { writeScore: true } };
        case 'SETTLE_FAILED':
          return { next: 'level_failed', sideEffects: {} };
        default:
          return rejected;
      }

    case 'paused':
      switch (action) {
        case 'RESUME':
          return {
            next: 'playing',
            sideEffects: {
              resumeLevelBgm: true,
              ...(context.pausedSubState ? { restorePausedSubState: context.pausedSubState } : {}),
            },
          };
        case 'CONFIRM_EXIT':
          return { next: 'level_select', sideEffects: { releaseLevelRuntime: true } };
        case 'REPLAY':
          return {
            next: 'playing',
            sideEffects: {
              resetLevelRuntime: true,
              targetPhase: 'ready',
              clearPausedState: true,
              clearErrorFreeze: true,
              resumeLevelBgm: true,
            },
          };
        case 'OPEN_SETTINGS':
          return { next: 'settings', sideEffects: { returnState: 'paused' } };
        case 'OPEN_HELP':
          return { next: 'help', sideEffects: { returnState: 'paused' } };
        default:
          return rejected;
      }

    case 'level_complete':
      switch (action) {
        case 'REPLAY':
          return {
            next: 'playing',
            sideEffects: { resetLevelRuntime: true, targetPhase: 'ready' },
          };
        case 'NEXT_LEVEL':
          return context.hasNextLevel
            ? {
                next: 'playing',
                sideEffects: { initializeLevel: true, targetPhase: 'ready' },
              }
            : rejected;
        case 'BACK_TO_LEVEL_SELECT':
          return { next: 'level_select', sideEffects: {} };
        default:
          return rejected;
      }

    case 'level_failed':
      switch (action) {
        case 'REPLAY':
          return {
            next: 'playing',
            sideEffects: { resetLevelRuntime: true, targetPhase: 'ready' },
          };
        case 'BACK_TO_LEVEL_SELECT':
          return { next: 'level_select', sideEffects: {} };
        default:
          return rejected;
      }

    case 'settings':
      switch (action) {
        case 'CLOSE_OVERLAY':
          return { next: context.returnState ?? 'main_menu', sideEffects: {} };
        case 'RESET_PROGRESS':
          return { next: 'settings', sideEffects: { resetProgress: true } };
        default:
          return rejected;
      }

    case 'help':
      switch (action) {
        case 'CLOSE_OVERLAY':
          return { next: context.returnState ?? 'main_menu', sideEffects: {} };
        default:
          return rejected;
      }
  }
}

export type PhaseOutcome = Phase | 'level_complete' | 'level_failed';

export type PhaseEvent =
  | 'POINTER_DOWN'
  | 'KEYBOARD_AIM_START'
  | 'RELEASE'
  | 'ENTER'
  | 'ESCAPE'
  | 'BACKSPACE'
  | 'POINTER_CANCEL'
  | 'ALL_BIRDS_SPENT'
  | 'SETTLE_RESULT';

export interface PhaseContext {
  readonly hit?: boolean;
  readonly stretch?: number;
  readonly allBirdsSpent?: boolean;
  readonly alivePigs?: number;
  readonly queuedBirds?: number;
}

export function transitionPhase(
  phase: Phase,
  event: PhaseEvent,
  context: PhaseContext = {},
): PhaseOutcome {
  switch (phase) {
    case 'ready':
      if (event === 'POINTER_DOWN' && context.hit) return 'aiming';
      if (event === 'KEYBOARD_AIM_START') return 'aiming';
      return 'ready';

    case 'aiming':
      switch (event) {
        case 'RELEASE':
          return (context.stretch ?? 0) >= MIN_LAUNCH_STRETCH ? 'flying' : 'ready';
        case 'ENTER':
          return 'flying';
        case 'ESCAPE':
        case 'BACKSPACE':
        case 'POINTER_CANCEL':
          return 'ready';
        default:
          return 'aiming';
      }

    case 'flying':
      if (event === 'ALL_BIRDS_SPENT' && context.allBirdsSpent) return 'settling';
      return 'flying';

    case 'settling': {
      if (event !== 'SETTLE_RESULT') return 'settling';
      const { alivePigs, queuedBirds } = context;
      if (alivePigs === undefined || queuedBirds === undefined) return 'settling';
      if (alivePigs === 0) return 'level_complete';
      return queuedBirds > 0 ? 'ready' : 'level_failed';
    }
  }
}

export type BirdEvent = 'LOAD' | 'AIM_START' | 'CANCEL_AIM' | 'LAUNCH' | 'SPEND' | 'SPAWN_CLONE';

export interface BirdEventContext {
  readonly isClone?: boolean;
}

export function transitionBirdState(
  birdState: BirdState,
  event: BirdEvent,
  context: BirdEventContext = {},
): BirdState {
  if (birdState === 'spent') return 'spent';

  if (event === 'SPAWN_CLONE' && context.isClone) return 'flying';

  switch (birdState) {
    case 'queued':
      return event === 'LOAD' ? 'on_sling' : 'queued';
    case 'on_sling':
      return event === 'AIM_START' ? 'aiming' : 'on_sling';
    case 'aiming':
      if (event === 'CANCEL_AIM') return 'on_sling';
      if (event === 'LAUNCH') return 'flying';
      return 'aiming';
    case 'flying':
      return event === 'SPEND' ? 'spent' : 'flying';
  }
}

export type EntityState = PigState | BlockState;

export function transitionEntityState(
  entityState: EntityState,
  hp: number,
  maxHp: number,
  outOfBounds: boolean,
): EntityState {
  const lethal = hp <= 0 || outOfBounds;

  switch (entityState) {
    case 'alive':
      return lethal ? 'defeated' : 'alive';
    case 'defeated':
      return 'defeated';
    case 'intact':
      if (lethal) return 'destroyed';
      return hp < maxHp ? 'damaged' : 'intact';
    case 'damaged':
      return lethal ? 'destroyed' : 'damaged';
    case 'destroyed':
      return 'destroyed';
  }
}
