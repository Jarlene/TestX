import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface PauseViewState {
  readonly hidden?: boolean;
}

export interface PauseActions {
  readonly resumeGame?: () => void;
  readonly replayLevel?: () => void;
  readonly openSettings?: () => void;
  readonly openHelp?: () => void;
  readonly requestExitLevel?: () => void;
}

export interface PauseViewHandle {
  mount(root: HTMLElement): void;
  update(state?: PauseViewState): void;
  destroy(): void;
}

interface NormalizedPauseState {
  readonly hidden: boolean;
}

function normalizePauseState(input: unknown): NormalizedPauseState {
  const source =
    typeof input === 'object' && input !== null ? (input as Partial<PauseViewState>) : {};
  return { hidden: source.hidden === true };
}

export function createPauseView(actions: PauseActions = {}): PauseViewHandle {
  let container: HTMLElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedPauseState = normalizePauseState(undefined);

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
      ? `view-button pause-view__button ${extraClass}`
      : 'view-button pause-view__button';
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
        className: 'pause-view__title',
        text: t('pause.title'),
      });
      title.id = 'pause-view-title';

      const menu = createEl(doc, 'div', {
        className: 'pause-view__menu',
        children: [
          createButton(
            doc,
            'pause-resume',
            t('pause.resume'),
            actions.resumeGame,
            'view-button--primary',
          ),
          createButton(doc, 'pause-replay', t('pause.replay'), actions.replayLevel),
          createButton(doc, 'pause-settings', t('pause.settings'), actions.openSettings),
          createButton(doc, 'pause-help', t('pause.help'), actions.openHelp),
          createButton(doc, 'pause-exit', t('pause.exit'), actions.requestExitLevel),
        ],
      });

      const panel = createEl(doc, 'div', {
        className: 'pause-view__panel',
        children: [title, menu],
      });

      container = createEl(doc, 'div', {
        className: 'view pause-view',
        children: [panel],
      });
      container.setAttribute('role', 'dialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', title.id);
      root.appendChild(container);
      render();
    },

    update(next?: PauseViewState): void {
      state = normalizePauseState(next);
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
