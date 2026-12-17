import { t } from '../../i18n/t';
import { createEl } from '../dom';

export interface PortraitViewState {
  readonly hidden?: boolean;
}

export interface PortraitViewHandle {
  mount(root: HTMLElement): void;
  update(state?: PortraitViewState): void;
  destroy(): void;
}

export function createPortraitView(): PortraitViewHandle {
  let container: HTMLElement | null = null;
  let state = { hidden: false };

  function render(): void {
    if (!container) {
      return;
    }
    container.hidden = state.hidden;
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const prompt = createEl(doc, 'p', {
        className: 'portrait-view__prompt',
        text: t('portrait.prompt'),
      });
      prompt.setAttribute('data-testid', 'portrait-prompt');

      container = createEl(doc, 'div', {
        className: 'portrait-view',
        children: [prompt],
      });
      container.setAttribute('role', 'status');
      container.setAttribute('data-testid', 'portrait-view');
      root.appendChild(container);
      render();
    },

    update(next?: PortraitViewState): void {
      const source =
        typeof next === 'object' && next !== null ? (next as Partial<PortraitViewState>) : {};
      state = { hidden: source.hidden === true };
      render();
    },

    destroy(): void {
      container?.remove();
      container = null;
    },
  };
}
