import type { LevelId } from '../../core/levelOrder';
import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface FailedViewState {
  readonly levelId?: LevelId;
  readonly hidden?: boolean;
}

export interface FailedActions {
  readonly replayLevel?: () => void;
  readonly backToLevelSelect?: () => void;
}

export interface FailedViewHandle {
  mount(root: HTMLElement): void;
  update(state?: FailedViewState): void;
  destroy(): void;
}

interface NormalizedFailedState {
  readonly hidden: boolean;
}

function normalizeFailedState(input: unknown): NormalizedFailedState {
  const source =
    typeof input === 'object' && input !== null ? (input as Partial<FailedViewState>) : {};
  return { hidden: source.hidden === true };
}

export function createFailedView(actions: FailedActions = {}): FailedViewHandle {
  let container: HTMLElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedFailedState = normalizeFailedState(undefined);

  function render(): void {
    if (!container) {
      return;
    }
    container.hidden = state.hidden;
  }

  function createButton(
    doc: Document,
    testId: string,
    label: string,
    action: (() => void) | undefined,
    extraClass?: string,
  ): HTMLButtonElement {
    const className = extraClass
      ? `view-button failed-view__button ${extraClass}`
      : 'view-button failed-view__button';
    const button = createEl(doc, 'button', { className, text: label });
    button.type = 'button';
    button.setAttribute('data-testid', testId);
    disposers.push(
      on(button, 'click', () => {
        action?.();
      }),
    );
    return button;
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const title = createEl(doc, 'h1', {
        className: 'failed-view__title',
        text: t('failed.title'),
      });
      title.id = 'failed-view-title';
      title.setAttribute('data-testid', 'failed-title');

      const menu = createEl(doc, 'div', {
        className: 'failed-view__menu',
        children: [
          createButton(
            doc,
            'failed-replay',
            t('failed.replay'),
            actions.replayLevel,
            'view-button--primary',
          ),
          createButton(doc, 'failed-back', t('failed.back'), actions.backToLevelSelect),
        ],
      });

      container = createEl(doc, 'div', {
        className: 'view failed-view',
        children: [title, menu],
      });
      container.setAttribute('role', 'dialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', title.id);
      root.appendChild(container);
      render();
    },

    update(next?: FailedViewState): void {
      state = normalizeFailedState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      container?.remove();
      container = null;
    },
  };
}
