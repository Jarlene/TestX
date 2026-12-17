/**
 * Context-aware keyboard mapping and window keydown adapter (design §11.2).
 */

import { KEYBOARD_ANGLE_STEP, KEYBOARD_POWER_STEP } from '../core/constants';
import type { Phase, TopState } from '../core/types';
import type { AimInputMode, InputCommand, KeyboardMappingResult } from './types';

export interface KeyEventLike {
  readonly key: string;
  readonly target?: unknown;
  preventDefault(): void;
}

export interface KeyboardInputContext {
  readonly topState: TopState;
  readonly phase: Phase;
  readonly aimMode: AimInputMode | null;
  readonly blocked?: boolean;
}

const FORM_TAGS = new Set(['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA']);
const INTERACTIVE_SELECTOR =
  'input, button, select, textarea, dialog, [role="dialog"], [aria-modal="true"], [contenteditable=""], [contenteditable="true"]';
const ARROW_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

const IGNORED: KeyboardMappingResult = { command: null, preventDefault: false };

function mapped(command: InputCommand): KeyboardMappingResult {
  return { command, preventDefault: true };
}

function normalizeKey(key: string): string {
  if (key === ' ' || key === 'Spacebar') return ' ';
  return key.length === 1 ? key.toLowerCase() : key;
}

function isInteractiveTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) {
    return false;
  }
  const candidate = target as {
    readonly tagName?: unknown;
    readonly isContentEditable?: unknown;
    readonly closest?: unknown;
  };
  if (typeof candidate.tagName === 'string' && FORM_TAGS.has(candidate.tagName.toUpperCase())) {
    return true;
  }
  if (candidate.isContentEditable === true) {
    return true;
  }
  if (typeof candidate.closest === 'function') {
    try {
      return (candidate.closest as (selector: string) => unknown)(INTERACTIVE_SELECTOR) !== null;
    } catch {
      return false;
    }
  }
  return false;
}

export function mapKeyAction(
  context: KeyboardInputContext,
  event: KeyEventLike,
): KeyboardMappingResult {
  if (context.blocked === true || isInteractiveTarget(event.target)) {
    return IGNORED;
  }

  const key = normalizeKey(event.key);

  if (key === 'p') {
    if (context.topState === 'playing' || context.topState === 'paused') {
      return mapped({ type: 'PauseToggle', trigger: 'p' });
    }
    return IGNORED;
  }

  if (key === 'Escape') {
    if (
      context.topState === 'playing' ||
      context.topState === 'paused' ||
      context.topState === 'settings' ||
      context.topState === 'help'
    ) {
      return mapped({ type: 'PauseToggle', trigger: 'escape' });
    }
    return IGNORED;
  }

  if (key === 'Backspace') {
    if (
      context.topState === 'playing' &&
      context.phase === 'aiming' &&
      context.aimMode === 'keyboard'
    ) {
      return mapped({ type: 'KeyboardAimCancel' });
    }
    return IGNORED;
  }

  if (key === ' ') {
    if (context.topState === 'playing' && context.phase === 'flying') {
      return mapped({ type: 'TriggerAbility', source: 'keyboard' });
    }
    return IGNORED;
  }

  if (key === 'Enter') {
    if (
      context.topState === 'playing' &&
      context.phase === 'aiming' &&
      context.aimMode === 'keyboard'
    ) {
      return mapped({ type: 'KeyboardAimConfirm' });
    }
    return IGNORED;
  }

  if (!ARROW_KEYS.has(key) || context.topState !== 'playing') {
    return IGNORED;
  }

  if (context.phase === 'ready') {
    if (context.aimMode !== null) {
      return IGNORED;
    }
    return mapped({ type: 'KeyboardAimStart' });
  }

  if (context.phase === 'aiming' && context.aimMode === 'keyboard') {
    if (key === 'ArrowLeft') {
      return mapped({ type: 'KeyboardAimAdjust', axis: 'angle', delta: -KEYBOARD_ANGLE_STEP });
    }
    if (key === 'ArrowRight') {
      return mapped({ type: 'KeyboardAimAdjust', axis: 'angle', delta: KEYBOARD_ANGLE_STEP });
    }
    if (key === 'ArrowUp') {
      return mapped({ type: 'KeyboardAimAdjust', axis: 'power', delta: KEYBOARD_POWER_STEP });
    }
    return mapped({ type: 'KeyboardAimAdjust', axis: 'power', delta: -KEYBOARD_POWER_STEP });
  }

  return IGNORED;
}

export type KeyboardEventListener = (event: unknown) => void;

export interface KeyboardEventTargetLike {
  addEventListener(
    type: string,
    listener: KeyboardEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: KeyboardEventListener,
    options?: boolean | AddEventListenerOptions,
  ): void;
}

export interface KeyboardInputOptions {
  readonly windowTarget: KeyboardEventTargetLike;
  readonly getContext: () => KeyboardInputContext;
  readonly onCommand: (command: InputCommand) => void;
}

export class KeyboardInput {
  private readonly options: KeyboardInputOptions;
  private bound = false;

  constructor(options: KeyboardInputOptions) {
    this.options = options;
    this.bind();
  }

  dispose(): void {
    this.unbind();
  }

  private bind(): void {
    if (this.bound) return;
    this.options.windowTarget.addEventListener('keydown', this.onKeyDown, true);
    this.bound = true;
  }

  private unbind(): void {
    if (!this.bound) return;
    this.options.windowTarget.removeEventListener('keydown', this.onKeyDown, true);
    this.bound = false;
  }

  private readonly onKeyDown = (event: unknown): void => {
    if (typeof event !== 'object' || event === null) {
      return;
    }
    const candidate = event as Partial<KeyEventLike>;
    if (typeof candidate.key !== 'string') {
      return;
    }
    const result = mapKeyAction(this.options.getContext(), candidate as KeyEventLike);
    if (result.command === null) {
      return;
    }
    if (result.preventDefault && typeof candidate.preventDefault === 'function') {
      candidate.preventDefault.call(candidate);
    }
    this.options.onCommand(result.command);
  };
}
