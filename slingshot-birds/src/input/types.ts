/**
 * Normalized input command types shared by input adapters (`input/`) and the
 * application router (`app/InputRouter`). Commands carry already-normalized
 * data (world coordinates, pointer id, key semantics); no DOM or physics types.
 */

import type { PauseTrigger } from '../core/stateMachine';
import type { BirdTypeId, Vec2 } from '../core/types';

export type AimInputMode = 'pointer' | 'keyboard';

export type TriggerAbilitySource = 'pointer' | 'keyboard';

export type AbilityHint = 'trigger' | 'red_noop';

export interface PointerAimStartCommand {
  readonly type: 'PointerAimStart';
  readonly pointerId: number;
  readonly world: Vec2;
}

export interface PointerAimMoveCommand {
  readonly type: 'PointerAimMove';
  readonly pointerId: number;
  readonly world: Vec2;
}

export interface PointerAimEndCommand {
  readonly type: 'PointerAimEnd';
  readonly pointerId: number;
  readonly world: Vec2;
  readonly stretch: number;
}

export interface PointerCancelCommand {
  readonly type: 'PointerCancel';
  readonly pointerId: number;
}

export interface LaunchCommand {
  readonly type: 'Launch';
  readonly source: TriggerAbilitySource;
  readonly direction: Vec2;
  readonly speed: number;
  readonly stretch: number;
}

export interface TriggerAbilityCommand {
  readonly type: 'TriggerAbility';
  readonly source: TriggerAbilitySource;
}

export interface KeyboardAimStartCommand {
  readonly type: 'KeyboardAimStart';
}

export interface KeyboardAimAdjustCommand {
  readonly type: 'KeyboardAimAdjust';
  readonly axis: 'angle' | 'power';
  readonly delta: number;
}

export interface KeyboardAimConfirmCommand {
  readonly type: 'KeyboardAimConfirm';
}

export interface KeyboardAimCancelCommand {
  readonly type: 'KeyboardAimCancel';
}

export interface PauseToggleCommand {
  readonly type: 'PauseToggle';
  readonly trigger: PauseTrigger;
}

export type InputCommand =
  | PointerAimStartCommand
  | PointerAimMoveCommand
  | PointerAimEndCommand
  | PointerCancelCommand
  | LaunchCommand
  | TriggerAbilityCommand
  | KeyboardAimStartCommand
  | KeyboardAimAdjustCommand
  | KeyboardAimConfirmCommand
  | KeyboardAimCancelCommand
  | PauseToggleCommand;

/**
 * Annotated trigger command retained in the fixed-step pending queue.
 * `abilityHint` is derived at routing time; `red_noop` still enters the queue
 * and is handled by the fixed step via `canTriggerAbility`.
 */
export interface PendingTriggerAbilityCommand {
  readonly type: 'TriggerAbility';
  readonly source: TriggerAbilitySource;
  readonly birdId: string | null;
  readonly birdType: BirdTypeId | null;
  readonly abilityHint: AbilityHint;
}

export type PendingCommand = LaunchCommand | PendingTriggerAbilityCommand;

/** Result of mapping a browser key event to a normalized input command. */
export interface KeyboardMappingResult {
  readonly command: InputCommand | null;
  readonly preventDefault: boolean;
}
