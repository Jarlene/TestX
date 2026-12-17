import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export type ConfirmDialogKind = 'resetProgress' | 'exitLevel';

export interface DialogViewState {
  readonly kind?: ConfirmDialogKind;
  readonly hidden?: boolean;
}

export interface DialogActions {
  readonly confirm?: () => void;
  readonly cancel?: () => void;
}

export interface DialogViewHandle {
  mount(root: HTMLElement): void;
  update(state?: DialogViewState): void;
  destroy(): void;
}

interface DialogKeys {
  readonly title: string;
  readonly message: string;
  readonly cancel: string;
  readonly confirm: string;
}

const DIALOG_KEYS: Readonly<Record<ConfirmDialogKind, DialogKeys>> = {
  exitLevel: {
    title: 'dialog.exit.title',
    message: 'dialog.exit.message',
    cancel: 'dialog.exit.cancel',
    confirm: 'dialog.exit.confirm',
  },
  resetProgress: {
    title: 'dialog.reset.title',
    message: 'dialog.reset.message',
    cancel: 'dialog.reset.cancel',
    confirm: 'dialog.reset.confirm',
  },
};

interface NormalizedDialogState {
  readonly kind: ConfirmDialogKind;
  readonly hidden: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeDialogState(input: unknown): NormalizedDialogState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  return {
    kind: source.kind === 'resetProgress' ? 'resetProgress' : 'exitLevel',
    hidden: source.hidden === true,
  };
}

export function createDialogView(actions: DialogActions = {}): DialogViewHandle {
  let container: HTMLElement | null = null;
  let titleEl: HTMLElement | null = null;
  let messageEl: HTMLElement | null = null;
  let cancelButton: HTMLButtonElement | null = null;
  let confirmButton: HTMLButtonElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedDialogState = { kind: 'exitLevel', hidden: true };
  let isOpen = false;
  let returnFocus: HTMLElement | null = null;
  let docKeydownDisposer: (() => void) | null = null;

  function handleKeydown(event: Event): void {
    if (!container || !cancelButton || !confirmButton) {
      return;
    }
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === 'Escape') {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      actions.cancel?.();
      return;
    }
    if (keyEvent.key !== 'Tab') {
      return;
    }
    const doc = container.ownerDocument;
    const order: HTMLButtonElement[] = [cancelButton, confirmButton];
    const activeIndex = order.indexOf(doc.activeElement as HTMLButtonElement);
    const nextIndex = keyEvent.shiftKey
      ? activeIndex <= 0
        ? order.length - 1
        : activeIndex - 1
      : activeIndex < 0 || activeIndex >= order.length - 1
        ? 0
        : activeIndex + 1;
    keyEvent.preventDefault();
    order[nextIndex]?.focus();
  }

  function activate(): void {
    if (!container || !cancelButton) {
      return;
    }
    isOpen = true;
    const doc = container.ownerDocument;
    const active = doc.activeElement;
    returnFocus = active instanceof HTMLElement && active !== doc.body ? active : null;
    docKeydownDisposer = on(doc, 'keydown', handleKeydown);
    cancelButton.focus();
  }

  function deactivate(): void {
    if (!isOpen) {
      return;
    }
    isOpen = false;
    docKeydownDisposer?.();
    docKeydownDisposer = null;
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected) {
      target.focus();
    }
  }

  function render(): void {
    if (!container || !titleEl || !messageEl || !cancelButton || !confirmButton) {
      return;
    }
    const keys = DIALOG_KEYS[state.kind];
    titleEl.textContent = t(keys.title);
    messageEl.textContent = t(keys.message);
    cancelButton.textContent = t(keys.cancel);
    confirmButton.textContent = t(keys.confirm);
    const shouldOpen = !state.hidden;
    container.hidden = !shouldOpen;
    if (shouldOpen && !isOpen) {
      activate();
    } else if (!shouldOpen && isOpen) {
      deactivate();
    }
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      titleEl = createEl(doc, 'h1', { className: 'dialog-view__title' });
      titleEl.id = 'dialog-view-title';
      titleEl.setAttribute('data-testid', 'dialog-title');

      messageEl = createEl(doc, 'p', { className: 'dialog-view__message' });
      messageEl.id = 'dialog-view-message';
      messageEl.setAttribute('data-testid', 'dialog-message');

      cancelButton = createEl(doc, 'button', {
        className: 'view-button dialog-view__button dialog-view__cancel',
      });
      cancelButton.type = 'button';
      cancelButton.setAttribute('data-testid', 'dialog-cancel');
      disposers.push(
        on(cancelButton, 'click', () => {
          actions.cancel?.();
        }),
      );

      confirmButton = createEl(doc, 'button', {
        className: 'view-button dialog-view__button dialog-view__confirm',
      });
      confirmButton.type = 'button';
      confirmButton.setAttribute('data-testid', 'dialog-confirm');
      disposers.push(
        on(confirmButton, 'click', () => {
          actions.confirm?.();
        }),
      );

      const actionBar = createEl(doc, 'div', {
        className: 'dialog-view__actions',
        children: [cancelButton, confirmButton],
      });

      container = createEl(doc, 'div', {
        className: 'view dialog-view',
        children: [titleEl, messageEl, actionBar],
      });
      container.setAttribute('role', 'alertdialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', titleEl.id);
      container.setAttribute('aria-describedby', messageEl.id);
      container.setAttribute('data-testid', 'dialog-view');
      root.appendChild(container);
      render();
    },

    update(next?: DialogViewState): void {
      state = normalizeDialogState(next);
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
      titleEl = null;
      messageEl = null;
      cancelButton = null;
      confirmButton = null;
    },
  };
}
