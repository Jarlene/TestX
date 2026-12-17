import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface ErrorPromptViewState {
  readonly hidden?: boolean;
}

export interface ErrorPromptActions {
  readonly retryLastAction?: () => void;
  readonly returnToMainMenu?: () => void;
}

export interface ErrorPromptViewHandle {
  mount(root: HTMLElement): void;
  update(state?: ErrorPromptViewState): void;
  destroy(): void;
}

function normalizeErrorPromptState(input: unknown): { hidden: boolean } {
  const source =
    typeof input === 'object' && input !== null ? (input as Partial<ErrorPromptViewState>) : {};
  return { hidden: source.hidden === true };
}

export function createErrorPromptView(actions: ErrorPromptActions = {}): ErrorPromptViewHandle {
  let container: HTMLElement | null = null;
  let retryButton: HTMLButtonElement | null = null;
  let disposers: Array<() => void> = [];
  let state = { hidden: true };
  let isOpen = false;
  let returnFocus: HTMLElement | null = null;

  function activate(): void {
    if (!container || !retryButton) {
      return;
    }
    isOpen = true;
    const doc = container.ownerDocument;
    const active = doc.activeElement;
    returnFocus = active instanceof HTMLElement && active !== doc.body ? active : null;
    retryButton.focus();
  }

  function deactivate(): void {
    if (!isOpen) {
      return;
    }
    isOpen = false;
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected) {
      target.focus();
    }
  }

  function render(): void {
    if (!container) {
      return;
    }
    container.hidden = state.hidden;
    if (!state.hidden && !isOpen) {
      activate();
    } else if (state.hidden && isOpen) {
      deactivate();
    }
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const title = createEl(doc, 'h1', {
        className: 'error-prompt-view__title',
        text: t('error.recoverable.title'),
      });
      title.id = 'error-prompt-title';
      title.setAttribute('data-testid', 'error-title');

      retryButton = createEl(doc, 'button', {
        className: 'view-button error-prompt-view__retry',
        text: t('error.recoverable.retry'),
      });
      retryButton.type = 'button';
      retryButton.setAttribute('data-testid', 'error-retry');
      disposers.push(
        on(retryButton, 'click', () => {
          actions.retryLastAction?.();
        }),
      );

      const homeButton = createEl(doc, 'button', {
        className: 'view-button error-prompt-view__home',
        text: t('error.recoverable.home'),
      });
      homeButton.type = 'button';
      homeButton.setAttribute('data-testid', 'error-home');
      disposers.push(
        on(homeButton, 'click', () => {
          actions.returnToMainMenu?.();
        }),
      );

      const actionBar = createEl(doc, 'div', {
        className: 'error-prompt-view__actions',
        children: [retryButton, homeButton],
      });

      container = createEl(doc, 'div', {
        className: 'view error-prompt-view',
        children: [title, actionBar],
      });
      container.setAttribute('role', 'alertdialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', title.id);
      container.setAttribute('data-testid', 'error-prompt');
      root.appendChild(container);
      render();
    },

    update(next?: ErrorPromptViewState): void {
      state = normalizeErrorPromptState(next);
      render();
    },

    destroy(): void {
      deactivate();
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      container?.remove();
      container = null;
      retryButton = null;
    },
  };
}
