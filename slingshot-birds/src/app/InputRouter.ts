/**
 * Input command router: combines normalized input commands with session /
 * runtime state (design §11.3, §7.4, §3.7.2) and dispatches accepted commands
 * either to action handlers or to the fixed-step pending command queue.
 */

import type {
  InputCommand,
  KeyboardAimAdjustCommand,
  KeyboardAimCancelCommand,
  KeyboardAimConfirmCommand,
  KeyboardAimStartCommand,
  PendingCommand,
  PointerAimEndCommand,
  PointerAimMoveCommand,
  PointerAimStartCommand,
  PointerCancelCommand,
  PauseToggleCommand,
  AimInputMode,
} from '../input/types';
import type { BirdState, BirdTypeId, Phase } from '../core/types';
import type { GameSession } from './GameSession';

export type InputIgnoreReason =
  | 'error_freeze'
  | 'portrait'
  | 'overlay'
  | 'top_state'
  | 'phase'
  | 'aim_mutex'
  | 'not_aiming'
  | 'ability_state'
  | 'duplicate';

export type InputRouteResult =
  { readonly accepted: true } | { readonly accepted: false; readonly reason: InputIgnoreReason };

export interface ActiveBirdInputState {
  readonly birdId: string;
  readonly birdType: BirdTypeId;
  readonly state: BirdState;
  readonly abilityUsed: boolean;
  readonly isClone: boolean;
}

export interface InputRuntimeSnapshot {
  readonly phase: Phase;
  readonly isPortrait: boolean;
  readonly activeBird?: ActiveBirdInputState | null;
}

export interface InputActionHandlers {
  readonly pointerAimStart: (command: PointerAimStartCommand) => void;
  readonly pointerAimMove: (command: PointerAimMoveCommand) => void;
  readonly pointerAimEnd: (command: PointerAimEndCommand) => void;
  readonly pointerCancel: (command: PointerCancelCommand) => void;
  readonly keyboardAimStart: (command: KeyboardAimStartCommand) => void;
  readonly keyboardAimAdjust: (command: KeyboardAimAdjustCommand) => void;
  readonly keyboardAimConfirm: (command: KeyboardAimConfirmCommand) => void;
  readonly keyboardAimCancel: (command: KeyboardAimCancelCommand) => void;
  readonly pauseGame: () => void;
  readonly resumeGame: () => void;
  readonly closeOverlay: () => void;
}

export interface InputRouterOptions {
  readonly session: GameSession;
  readonly getRuntime: () => InputRuntimeSnapshot;
  readonly actions: InputActionHandlers;
}

const ACCEPTED: InputRouteResult = { accepted: true };

function ignore(reason: InputIgnoreReason): InputRouteResult {
  return { accepted: false, reason };
}

export class InputRouter {
  private readonly options: InputRouterOptions;
  private aimMode: AimInputMode | null = null;
  private pointerId: number | null = null;
  private pending: PendingCommand[] = [];

  constructor(options: InputRouterOptions) {
    this.options = options;
  }

  route(command: InputCommand): InputRouteResult {
    const { session } = this.options;
    const runtime = this.options.getRuntime();

    if (session.errorFreeze) return ignore('error_freeze');
    if (session.overlays.dialog !== null || session.overlays.errorPrompt) return ignore('overlay');
    if (session.overlays.portrait || runtime.isPortrait) return ignore('portrait');

    const topState = session.topState;
    if (topState === 'paused') {
      if (command.type === 'PauseToggle') {
        this.options.actions.resumeGame();
        return ACCEPTED;
      }
      return ignore('top_state');
    }
    if (topState === 'settings' || topState === 'help') {
      if (command.type === 'PauseToggle' && command.trigger === 'escape') {
        this.options.actions.closeOverlay();
        return ACCEPTED;
      }
      return ignore('top_state');
    }
    if (topState !== 'playing') return ignore('top_state');

    if (command.type === 'PauseToggle') return this.routePauseToggle(command, runtime.phase);

    switch (runtime.phase) {
      case 'ready':
        return this.routeReady(command);
      case 'aiming':
        return this.routeAiming(command);
      case 'flying':
        return this.routeFlying(command, runtime.activeBird ?? null);
      case 'settling':
        return ignore('phase');
    }
  }

  consumePendingCommands(): readonly PendingCommand[] {
    const pending = this.pending;
    this.pending = [];
    return pending;
  }

  getAimMode(): AimInputMode | null {
    return this.aimMode;
  }

  private routePauseToggle(command: PauseToggleCommand, phase: Phase): InputRouteResult {
    if (command.trigger === 'escape' && phase === 'aiming') {
      if (this.aimMode === 'pointer') {
        const pointerId = this.pointerId ?? 0;
        this.resetAim();
        this.options.actions.pointerCancel({ type: 'PointerCancel', pointerId });
        return ACCEPTED;
      }
      if (this.aimMode === 'keyboard') {
        this.resetAim();
        this.options.actions.keyboardAimCancel({ type: 'KeyboardAimCancel' });
        return ACCEPTED;
      }
      return ignore('not_aiming');
    }
    this.options.actions.pauseGame();
    return ACCEPTED;
  }

  private routeReady(command: InputCommand): InputRouteResult {
    if (command.type === 'PointerAimStart') {
      if (this.aimMode !== null) return ignore('aim_mutex');
      this.aimMode = 'pointer';
      this.pointerId = command.pointerId;
      this.options.actions.pointerAimStart(command);
      return ACCEPTED;
    }
    if (command.type === 'KeyboardAimStart') {
      if (this.aimMode !== null) return ignore('aim_mutex');
      this.aimMode = 'keyboard';
      this.options.actions.keyboardAimStart(command);
      return ACCEPTED;
    }
    return ignore('phase');
  }

  private routeAiming(command: InputCommand): InputRouteResult {
    switch (command.type) {
      case 'PointerAimStart':
        return this.aimMode === 'keyboard' ? ignore('aim_mutex') : ignore('phase');
      case 'KeyboardAimStart':
        return this.aimMode === 'pointer' ? ignore('aim_mutex') : ignore('phase');
      case 'PointerAimMove': {
        const ignored = this.requireAimMode('pointer');
        if (ignored) return ignored;
        this.options.actions.pointerAimMove(command);
        return ACCEPTED;
      }
      case 'PointerAimEnd': {
        const ignored = this.requireAimMode('pointer');
        if (ignored) return ignored;
        this.resetAim();
        this.options.actions.pointerAimEnd(command);
        return ACCEPTED;
      }
      case 'PointerCancel': {
        const ignored = this.requireAimMode('pointer');
        if (ignored) return ignored;
        this.resetAim();
        this.options.actions.pointerCancel(command);
        return ACCEPTED;
      }
      case 'KeyboardAimAdjust': {
        const ignored = this.requireAimMode('keyboard');
        if (ignored) return ignored;
        this.options.actions.keyboardAimAdjust(command);
        return ACCEPTED;
      }
      case 'KeyboardAimConfirm': {
        const ignored = this.requireAimMode('keyboard');
        if (ignored) return ignored;
        this.resetAim();
        this.options.actions.keyboardAimConfirm(command);
        return ACCEPTED;
      }
      case 'KeyboardAimCancel': {
        const ignored = this.requireAimMode('keyboard');
        if (ignored) return ignored;
        this.resetAim();
        this.options.actions.keyboardAimCancel(command);
        return ACCEPTED;
      }
      case 'Launch':
        this.pending.push(command);
        return ACCEPTED;
      default:
        return ignore('phase');
    }
  }

  private routeFlying(
    command: InputCommand,
    activeBird: ActiveBirdInputState | null,
  ): InputRouteResult {
    if (command.type !== 'TriggerAbility') return ignore('phase');

    if (
      activeBird !== null &&
      (activeBird.state !== 'flying' || activeBird.abilityUsed || activeBird.isClone)
    ) {
      return ignore('ability_state');
    }
    if (this.pending.some((pending) => pending.type === 'TriggerAbility')) {
      return ignore('duplicate');
    }

    this.pending.push({
      type: 'TriggerAbility',
      source: command.source,
      birdId: activeBird?.birdId ?? null,
      birdType: activeBird?.birdType ?? null,
      abilityHint: activeBird?.birdType === 'red' ? 'red_noop' : 'trigger',
    });
    return ACCEPTED;
  }

  private requireAimMode(expected: AimInputMode): InputRouteResult | null {
    if (this.aimMode === expected) return null;
    return ignore(this.aimMode === null ? 'phase' : 'aim_mutex');
  }

  private resetAim(): void {
    this.aimMode = null;
    this.pointerId = null;
  }
}
