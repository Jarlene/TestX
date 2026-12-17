import { getAbilityTipKey } from '../../core/registry';
import type { BirdTypeId } from '../../core/types';
import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export type TutorialPromptKind = 'intro' | 'ability';

export interface TutorialPrompt {
  readonly kind: TutorialPromptKind;
  readonly step?: 1 | 2 | 3;
  readonly birdType?: BirdTypeId;
  readonly textKey?: string;
}

export type TutorialViewState =
  | {
      readonly prompt?: TutorialPrompt | null;
      readonly hidden?: boolean;
      readonly kind?: undefined;
    }
  | TutorialPrompt;

export interface TutorialActions {
  readonly onTutorialAdvance?: () => void;
  readonly onTutorialSkip?: () => void;
  readonly onAbilityTipDismiss?: () => void;
}

export interface TutorialViewHandle {
  mount(root: HTMLElement): void;
  update(state?: TutorialViewState): void;
  destroy(): void;
}

interface NormalizedTutorialPrompt {
  readonly kind: TutorialPromptKind;
  readonly step: number | null;
  readonly textKey: string;
}

interface NormalizedTutorialState {
  readonly prompt: NormalizedTutorialPrompt | null;
  readonly hidden: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveIntroStep(value: unknown): number {
  return value === 2 || value === 3 ? value : 1;
}

function normalizePrompt(input: unknown): NormalizedTutorialPrompt | null {
  if (!isRecord(input)) {
    return null;
  }
  if (input.kind === 'intro') {
    const step = resolveIntroStep(input.step);
    const textKey =
      typeof input.textKey === 'string' && input.textKey.length > 0
        ? input.textKey
        : `tutorial.intro.step${step}`;
    return { kind: 'intro', step, textKey };
  }
  if (input.kind === 'ability') {
    const birdType =
      typeof input.birdType === 'string' && input.birdType.length > 0 ? input.birdType : null;
    const textKey =
      typeof input.textKey === 'string' && input.textKey.length > 0
        ? input.textKey
        : birdType
          ? getAbilityTipKey(birdType)
          : '';
    if (textKey.length === 0) {
      return null;
    }
    return { kind: 'ability', step: null, textKey };
  }
  return null;
}

function normalizeTutorialState(input: unknown): NormalizedTutorialState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  if (source.kind === 'intro' || source.kind === 'ability') {
    const prompt = normalizePrompt(source);
    return { prompt, hidden: prompt === null };
  }
  const prompt = normalizePrompt(source.prompt);
  return { prompt, hidden: source.hidden === true || prompt === null };
}

export function createTutorialView(actions: TutorialActions = {}): TutorialViewHandle {
  let container: HTMLElement | null = null;
  let stepEl: HTMLElement | null = null;
  let textEl: HTMLElement | null = null;
  let advanceButton: HTMLButtonElement | null = null;
  let skipButton: HTMLButtonElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedTutorialState = normalizeTutorialState(undefined);

  function handleAdvance(): void {
    if (!state.prompt) {
      return;
    }
    if (state.prompt.kind === 'ability') {
      actions.onAbilityTipDismiss?.();
    } else {
      actions.onTutorialAdvance?.();
    }
  }

  function handleSkip(): void {
    if (!state.prompt) {
      return;
    }
    if (state.prompt.kind === 'ability') {
      actions.onAbilityTipDismiss?.();
    } else {
      actions.onTutorialSkip?.();
    }
  }

  function render(): void {
    if (!container || !stepEl || !textEl || !advanceButton || !skipButton) {
      return;
    }
    const prompt = state.prompt;
    if (!prompt || state.hidden) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    container.setAttribute('data-kind', prompt.kind);
    textEl.textContent = t(prompt.textKey);
    if (prompt.kind === 'intro') {
      stepEl.hidden = false;
      stepEl.textContent = `${prompt.step ?? 1}/3`;
      advanceButton.textContent = prompt.step === 3 ? t('tutorial.gotIt') : t('tutorial.next');
      skipButton.textContent = t('tutorial.skip');
    } else {
      stepEl.hidden = true;
      stepEl.textContent = '';
      advanceButton.textContent = t('tutorial.gotIt');
      skipButton.textContent = t('tutorial.close');
    }
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      stepEl = createEl(doc, 'span', { className: 'tutorial-view__step' });
      stepEl.setAttribute('data-testid', 'tutorial-step');

      textEl = createEl(doc, 'p', { className: 'tutorial-view__text' });
      textEl.setAttribute('data-testid', 'tutorial-text');
      textEl.setAttribute('aria-live', 'polite');

      advanceButton = createEl(doc, 'button', {
        className: 'view-button tutorial-view__advance',
      });
      advanceButton.type = 'button';
      advanceButton.setAttribute('data-testid', 'tutorial-advance');
      disposers.push(on(advanceButton, 'click', handleAdvance));

      skipButton = createEl(doc, 'button', { className: 'view-button tutorial-view__skip' });
      skipButton.type = 'button';
      skipButton.setAttribute('data-testid', 'tutorial-skip');
      disposers.push(on(skipButton, 'click', handleSkip));

      const actionBar = createEl(doc, 'div', {
        className: 'tutorial-view__actions',
        children: [advanceButton, skipButton],
      });

      container = createEl(doc, 'div', {
        className: 'tutorial-view',
        children: [stepEl, textEl, actionBar],
      });
      container.setAttribute('role', 'region');
      container.setAttribute('data-testid', 'tutorial-view');
      root.appendChild(container);
      render();
    },

    update(next?: TutorialViewState): void {
      state = normalizeTutorialState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      container?.remove();
      container = null;
      stepEl = null;
      textEl = null;
      advanceButton = null;
      skipButton = null;
    },
  };
}
