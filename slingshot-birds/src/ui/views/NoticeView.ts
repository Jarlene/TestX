import { t, type TranslateParams } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface NoticeViewState {
  readonly key?: string | null;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly hidden?: boolean;
}

export interface NoticeActions {
  readonly dismiss?: () => void;
}

export interface NoticeViewHandle {
  mount(root: HTMLElement): void;
  update(state?: NoticeViewState): void;
  destroy(): void;
}

const NOTICE_DURATION_MS = 4000;

interface NormalizedNoticeState {
  readonly key: string | null;
  readonly params: TranslateParams | null;
  readonly hidden: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeNoticeState(input: unknown): NormalizedNoticeState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  const key = typeof source.key === 'string' && source.key.length > 0 ? source.key : null;
  const rawParams = isRecord(source.params) ? source.params : null;
  const params: TranslateParams | null = rawParams
    ? Object.fromEntries(
        Object.entries(rawParams).map(([name, value]) => [
          name,
          typeof value === 'number' ? value : String(value),
        ]),
      )
    : null;
  return { key, params, hidden: source.hidden === true };
}

export function createNoticeView(actions: NoticeActions = {}): NoticeViewHandle {
  let container: HTMLElement | null = null;
  let textEl: HTMLElement | null = null;
  let closeButton: HTMLButtonElement | null = null;
  let disposers: Array<() => void> = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const shownKeys = new Set<string>();
  let currentKey: string | null = null;

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function hide(): void {
    clearTimer();
    currentKey = null;
    if (container) {
      container.hidden = true;
    }
  }

  function dismiss(): void {
    hide();
    actions.dismiss?.();
  }

  function show(key: string, params: TranslateParams | null): void {
    if (!container || !textEl) {
      return;
    }
    clearTimer();
    currentKey = key;
    textEl.textContent = params ? t(key, params) : t(key);
    container.hidden = false;
    timer = setTimeout(() => {
      timer = null;
      dismiss();
    }, NOTICE_DURATION_MS);
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      textEl = createEl(doc, 'span', { className: 'notice-view__text' });
      textEl.setAttribute('data-testid', 'notice-text');

      closeButton = createEl(doc, 'button', {
        className: 'view-button notice-view__close',
        text: t('notice.close'),
      });
      closeButton.type = 'button';
      closeButton.setAttribute('data-testid', 'notice-close');
      disposers.push(on(closeButton, 'click', dismiss));

      container = createEl(doc, 'div', {
        className: 'notice-view notice-view--toast',
        children: [textEl, closeButton],
      });
      container.hidden = true;
      container.setAttribute('role', 'status');
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'true');
      container.setAttribute('data-testid', 'notice-view');
      root.appendChild(container);
    },

    update(next?: NoticeViewState): void {
      const state = normalizeNoticeState(next);
      if (state.hidden || state.key === null) {
        hide();
        return;
      }
      if (state.key === currentKey) {
        return;
      }
      if (shownKeys.has(state.key)) {
        hide();
        return;
      }
      shownKeys.add(state.key);
      show(state.key, state.params);
    },

    destroy(): void {
      clearTimer();
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      shownKeys.clear();
      currentKey = null;
      container?.remove();
      container = null;
      textEl = null;
      closeButton = null;
    },
  };
}
