import type { Phase } from '../../core/types';
import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface KeyboardAimInfo {
  readonly angleDeg: number;
  readonly power: number;
}

export interface HudViewState {
  readonly score: number;
  readonly remainingBirds?: number;
  readonly birdQueueLength?: number;
  readonly phase?: Phase;
  readonly keyboardAim?: KeyboardAimInfo | null;
  readonly hidden?: boolean;
}

export interface HudActions {
  readonly pauseGame?: () => void;
}

export interface HudViewHandle {
  mount(root: HTMLElement): void;
  update(state: HudViewState): void;
  destroy(): void;
}

interface NormalizedHudState {
  readonly score: number;
  readonly remainingBirds: number;
  readonly keyboardAim: KeyboardAimInfo | null;
  readonly hidden: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}

function resolveRemainingBirds(source: Record<string, unknown>): number {
  if (typeof source.remainingBirds === 'number') {
    return sanitizeNonNegativeInt(source.remainingBirds);
  }
  if (typeof source.birdQueueLength === 'number') {
    const phase = source.phase;
    const onSling = phase === 'ready' || phase === 'aiming' ? 1 : 0;
    return sanitizeNonNegativeInt(source.birdQueueLength) + onSling;
  }
  return 0;
}

function normalizeKeyboardAim(value: unknown): KeyboardAimInfo | null {
  if (!isRecord(value)) {
    return null;
  }
  const { angleDeg, power } = value;
  if (typeof angleDeg !== 'number' || !Number.isFinite(angleDeg)) {
    return null;
  }
  if (typeof power !== 'number' || !Number.isFinite(power)) {
    return null;
  }
  return { angleDeg: Math.round(angleDeg), power: Math.round(power) };
}

function normalizeHudState(input: unknown): NormalizedHudState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  return {
    score: sanitizeNonNegativeInt(source.score),
    remainingBirds: resolveRemainingBirds(source),
    keyboardAim: normalizeKeyboardAim(source.keyboardAim),
    hidden: source.hidden === true,
  };
}

export function createHudView(actions: HudActions = {}): HudViewHandle {
  let container: HTMLElement | null = null;
  let scoreValue: HTMLElement | null = null;
  let birdsValue: HTMLElement | null = null;
  let aimText: HTMLElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedHudState = normalizeHudState(undefined);

  function render(): void {
    if (!container || !scoreValue || !birdsValue || !aimText) {
      return;
    }
    container.hidden = state.hidden;
    scoreValue.textContent = String(state.score);
    birdsValue.textContent = String(state.remainingBirds);
    if (state.keyboardAim) {
      aimText.hidden = false;
      aimText.textContent = t('hud.keyboardAim', {
        angle: state.keyboardAim.angleDeg,
        power: state.keyboardAim.power,
      });
    } else {
      aimText.hidden = true;
      aimText.textContent = '';
    }
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const scoreLabel = createEl(doc, 'span', {
        className: 'hud-view__score-label',
        text: t('hud.score'),
      });
      scoreValue = createEl(doc, 'span', { className: 'hud-view__score-value' });
      scoreValue.setAttribute('data-testid', 'hud-score');
      const scoreGroup = createEl(doc, 'div', {
        className: 'hud-view__score',
        children: [scoreLabel, scoreValue],
      });

      const birdsLabel = createEl(doc, 'span', {
        className: 'hud-view__birds-label',
        text: t('hud.birds'),
      });
      birdsValue = createEl(doc, 'span', { className: 'hud-view__birds-value' });
      birdsValue.setAttribute('data-testid', 'hud-birds');
      const birdsGroup = createEl(doc, 'div', {
        className: 'hud-view__birds',
        children: [birdsLabel, birdsValue],
      });

      aimText = createEl(doc, 'p', { className: 'hud-view__aim' });
      aimText.setAttribute('data-testid', 'hud-keyboard-aim');
      aimText.setAttribute('aria-live', 'polite');
      aimText.hidden = true;

      const pauseButton = createEl(doc, 'button', {
        className: 'view-button hud-view__pause',
        text: t('hud.pause'),
      });
      pauseButton.type = 'button';
      pauseButton.setAttribute('aria-label', t('hud.pause'));
      pauseButton.setAttribute('data-testid', 'hud-pause');
      disposers.push(
        on(pauseButton, 'click', () => {
          actions.pauseGame?.();
        }),
      );

      container = createEl(doc, 'div', {
        className: 'view hud-view',
        children: [scoreGroup, birdsGroup, aimText, pauseButton],
      });
      root.appendChild(container);
      render();
    },

    update(next: HudViewState): void {
      state = normalizeHudState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      container?.remove();
      container = null;
      scoreValue = null;
      birdsValue = null;
      aimText = null;
    },
  };
}
