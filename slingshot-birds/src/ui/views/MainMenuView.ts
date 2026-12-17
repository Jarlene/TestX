import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface MainMenuViewState {
  readonly hidden?: boolean;
}

export interface MainMenuActions {
  readonly startGame?: () => void;
  readonly openHelp?: () => void;
  readonly openSettings?: () => void;
}

export interface MainMenuViewHandle {
  mount(root: HTMLElement): void;
  update(state?: MainMenuViewState): void;
  destroy(): void;
}

export function createMainMenuView(actions: MainMenuActions = {}): MainMenuViewHandle {
  let container: HTMLElement | null = null;
  let disposers: Array<() => void> = [];

  function createMenuButton(
    doc: Document,
    testId: string,
    label: string,
    action: (() => void) | undefined,
    modifier?: string,
  ): HTMLButtonElement {
    const className = modifier
      ? `view-button main-menu-view__button ${modifier}`
      : 'view-button main-menu-view__button';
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
        className: 'main-menu-view__title',
        text: t('menu.title'),
      });

      const startButton = createMenuButton(
        doc,
        'menu-start',
        t('menu.start'),
        actions.startGame,
        'view-button--primary',
      );
      const helpButton = createMenuButton(doc, 'menu-help', t('menu.help'), actions.openHelp);
      const settingsButton = createMenuButton(
        doc,
        'menu-settings',
        t('menu.settings'),
        actions.openSettings,
      );

      const menu = createEl(doc, 'div', {
        className: 'main-menu-view__menu',
        children: [startButton, helpButton, settingsButton],
      });

      container = createEl(doc, 'div', {
        className: 'view main-menu-view',
        children: [title, menu],
      });
      root.appendChild(container);
    },

    update(state?: MainMenuViewState): void {
      if (!container) {
        return;
      }
      const source =
        typeof state === 'object' && state !== null ? (state as Partial<MainMenuViewState>) : {};
      container.hidden = source.hidden === true;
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
