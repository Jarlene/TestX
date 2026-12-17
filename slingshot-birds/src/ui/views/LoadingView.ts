import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface LoadingViewState {
  readonly percent: number;
  readonly failed?: boolean;
  readonly hidden?: boolean;
}

export interface LoadingActions {
  readonly retryLoading?: () => void;
}

export interface LoadingViewHandle {
  mount(root: HTMLElement): void;
  update(state: LoadingViewState): void;
  destroy(): void;
}

interface NormalizedLoadingState {
  readonly percent: number;
  readonly failed: boolean;
  readonly hidden: boolean;
}

function clampPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

function normalizeLoadingState(input: unknown): NormalizedLoadingState {
  const source =
    typeof input === 'object' && input !== null ? (input as Partial<LoadingViewState>) : {};
  return {
    percent: clampPercent(source.percent),
    failed: source.failed === true,
    hidden: source.hidden === true,
  };
}

export function createLoadingView(actions: LoadingActions = {}): LoadingViewHandle {
  let container: HTMLElement | null = null;
  let progressGroup: HTMLElement | null = null;
  let progressBar: HTMLProgressElement | null = null;
  let percentText: HTMLElement | null = null;
  let errorGroup: HTMLElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedLoadingState = normalizeLoadingState(undefined);
  let lastPercent = 0;
  let wasFailed = false;

  function render(): void {
    if (!container || !progressGroup || !progressBar || !percentText || !errorGroup) {
      return;
    }
    container.hidden = state.hidden;
    if (state.failed) {
      wasFailed = true;
      progressGroup.hidden = true;
      errorGroup.hidden = false;
      return;
    }
    errorGroup.hidden = true;
    progressGroup.hidden = false;
    const percent = wasFailed ? state.percent : Math.max(lastPercent, state.percent);
    lastPercent = percent;
    wasFailed = false;
    progressBar.value = percent;
    progressBar.setAttribute('aria-valuenow', String(percent));
    progressBar.setAttribute('aria-valuetext', t('loading.progress', { percent }));
    percentText.textContent = t('loading.progress', { percent });
  }

  function handleRetry(): void {
    state = { percent: 0, failed: false, hidden: state.hidden };
    lastPercent = 0;
    wasFailed = false;
    render();
    actions.retryLoading?.();
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      progressBar = createEl(doc, 'progress', { className: 'progress-bar loading-view__bar' });
      progressBar.max = 100;
      progressBar.value = 0;
      progressBar.setAttribute('role', 'progressbar');
      progressBar.setAttribute('aria-valuemin', '0');
      progressBar.setAttribute('aria-valuemax', '100');
      progressBar.setAttribute('aria-valuenow', '0');
      progressBar.setAttribute('aria-valuetext', t('loading.progress', { percent: 0 }));
      progressBar.setAttribute('data-testid', 'loading-progress');

      percentText = createEl(doc, 'p', { className: 'loading-view__percent' });
      percentText.setAttribute('data-testid', 'loading-percent');
      percentText.setAttribute('aria-live', 'polite');

      progressGroup = createEl(doc, 'div', {
        className: 'loading-view__progress',
        children: [progressBar, percentText],
      });

      const errorText = createEl(doc, 'p', {
        className: 'loading-view__error-text',
        text: t('loading.failed'),
      });
      errorText.setAttribute('role', 'alert');

      const retryButton = createEl(doc, 'button', {
        className: 'view-button loading-view__retry',
        text: t('loading.retry'),
      });
      retryButton.type = 'button';
      retryButton.setAttribute('data-testid', 'loading-retry');
      disposers.push(on(retryButton, 'click', handleRetry));

      errorGroup = createEl(doc, 'div', {
        className: 'loading-view__error',
        children: [errorText, retryButton],
      });
      errorGroup.hidden = true;

      const title = createEl(doc, 'h1', {
        className: 'loading-view__title',
        text: t('loading.title'),
      });

      container = createEl(doc, 'div', {
        className: 'view loading-view',
        children: [title, progressGroup, errorGroup],
      });
      root.appendChild(container);
      render();
    },

    update(next: LoadingViewState): void {
      state = normalizeLoadingState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      container?.remove();
      container = null;
      progressGroup = null;
      progressBar = null;
      percentText = null;
      errorGroup = null;
    },
  };
}
