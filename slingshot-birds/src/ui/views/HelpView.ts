import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface HelpViewState {
  readonly hidden?: boolean;
}

export interface HelpActions {
  readonly closeOverlay?: () => void;
}

export interface HelpViewHandle {
  mount(root: HTMLElement): void;
  update(state?: HelpViewState): void;
  destroy(): void;
}

interface HelpSectionDef {
  readonly id: string;
  readonly titleKey: string;
  readonly itemKeys: readonly string[];
}

interface NormalizedHelpState {
  readonly hidden: boolean;
}

const HELP_SECTIONS: readonly HelpSectionDef[] = [
  {
    id: 'controls',
    titleKey: 'help.section.controls',
    itemKeys: [
      'help.controls.pointer',
      'help.controls.ability',
      'help.controls.keyboard',
      'help.controls.pause',
    ],
  },
  {
    id: 'birds',
    titleKey: 'help.section.birds',
    itemKeys: ['help.birds.red', 'help.birds.chuck', 'help.birds.blues', 'help.birds.bomb'],
  },
  {
    id: 'entities',
    titleKey: 'help.section.entities',
    itemKeys: [
      'help.entities.pigSmall',
      'help.entities.pigBig',
      'help.entities.glass',
      'help.entities.wood',
      'help.entities.stone',
    ],
  },
  {
    id: 'scoring',
    titleKey: 'help.section.scoring',
    itemKeys: [
      'help.scoring.pigs',
      'help.scoring.blocks',
      'help.scoring.remainingBirds',
      'help.scoring.stars',
      'help.scoring.failure',
    ],
  },
  {
    id: 'pause',
    titleKey: 'help.section.pause',
    itemKeys: ['help.pause.controls', 'help.pause.replay', 'help.pause.exit'],
  },
];

function normalizeHelpState(input: unknown): NormalizedHelpState {
  const source =
    typeof input === 'object' && input !== null ? (input as Partial<HelpViewState>) : {};
  return { hidden: source.hidden === true };
}

export function createHelpView(actions: HelpActions = {}): HelpViewHandle {
  let container: HTMLElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedHelpState = normalizeHelpState(undefined);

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

      const title = createEl(doc, 'h1', {
        className: 'help-view__title',
        text: t('help.title'),
      });
      title.id = 'help-view-title';
      title.setAttribute('data-testid', 'help-title');

      const sections: HTMLElement[] = [];
      for (const section of HELP_SECTIONS) {
        const heading = createEl(doc, 'h2', {
          className: 'help-view__section-title',
          text: t(section.titleKey),
        });
        const items: HTMLElement[] = [];
        for (const itemKey of section.itemKeys) {
          items.push(createEl(doc, 'li', { className: 'help-view__item', text: t(itemKey) }));
        }
        const list = createEl(doc, 'ul', {
          className: 'help-view__list',
          children: items,
        });
        const sectionEl = createEl(doc, 'section', {
          className: 'help-view__section',
          children: [heading, list],
        });
        sectionEl.setAttribute('data-section', section.id);
        sectionEl.setAttribute('data-testid', `help-section-${section.id}`);
        sections.push(sectionEl);
      }

      const backButton = createEl(doc, 'button', {
        className: 'view-button help-view__back',
        text: t('help.close'),
      });
      backButton.type = 'button';
      backButton.setAttribute('data-testid', 'help-back');
      disposers.push(
        on(backButton, 'click', () => {
          actions.closeOverlay?.();
        }),
      );

      container = createEl(doc, 'div', {
        className: 'view help-view',
        children: [title, ...sections, backButton],
      });
      container.setAttribute('role', 'dialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', title.id);
      root.appendChild(container);
      render();
    },

    update(next?: HelpViewState): void {
      state = normalizeHelpState(next);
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
