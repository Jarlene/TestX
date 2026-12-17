import { CHAPTERS, LEVEL_ORDER, type ChapterNumber, type LevelId } from '../../core/levelOrder';
import { computeTotalStars, isLevelUnlocked } from '../../core/scoring';
import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface LevelSelectLevelInfo {
  readonly name?: string;
  readonly stars?: number;
  readonly bestScore?: number;
}

export interface ChapterLoadingState {
  readonly percent: number;
  readonly failed?: boolean;
}

export interface LevelSelectViewState {
  readonly unlockedLevelId: LevelId;
  readonly levels?: Partial<Record<LevelId, LevelSelectLevelInfo>>;
  readonly chapterLoading?: ChapterLoadingState | null;
  readonly hidden?: boolean;
}

export interface LevelSelectActions {
  readonly selectLevel?: (levelId: LevelId) => void;
  readonly requestResetProgress?: () => void;
  readonly back?: () => void;
  readonly openHelp?: () => void;
  readonly openSettings?: () => void;
  readonly retryChapter?: () => void;
  readonly cancelChapter?: () => void;
}

export interface LevelSelectViewHandle {
  mount(root: HTMLElement): void;
  update(state: LevelSelectViewState): void;
  destroy(): void;
}

interface NormalizedLevel {
  readonly id: LevelId;
  readonly name: string;
  readonly stars: number;
  readonly bestScore: number | null;
  readonly unlocked: boolean;
}

interface NormalizedChapterLoading {
  readonly percent: number;
  readonly failed: boolean;
}

interface NormalizedLevelSelectState {
  readonly unlockedLevelId: LevelId;
  readonly levels: Record<LevelId, NormalizedLevel>;
  readonly chapterLoading: NormalizedChapterLoading | null;
  readonly hidden: boolean;
}

interface CardRefs {
  readonly button: HTMLButtonElement;
  readonly name: HTMLElement;
  readonly starsIcons: HTMLElement;
  readonly starsText: HTMLElement;
  readonly best: HTMLElement;
  readonly lock: HTMLElement;
}

const CHAPTER_ORDER: readonly ChapterNumber[] = [1, 2, 3];
const STAR_ICONS = ['☆☆☆', '★☆☆', '★★☆', '★★★'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLevelId(value: unknown): value is LevelId {
  return typeof value === 'string' && (LEVEL_ORDER as readonly string[]).includes(value);
}

function clampPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round(value)));
}

function sanitizeStars(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(3, Math.max(0, Math.round(value)));
}

function sanitizeBestScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return Math.round(value);
}

function normalizeChapterLoading(value: unknown): NormalizedChapterLoading | null {
  if (!isRecord(value)) {
    return null;
  }
  return { percent: clampPercent(value.percent), failed: value.failed === true };
}

function normalizeLevelSelectState(input: unknown): NormalizedLevelSelectState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  const unlockedLevelId = isLevelId(source.unlockedLevelId) ? source.unlockedLevelId : '1-1';
  const rawLevels = isRecord(source.levels) ? source.levels : {};
  const levels = {} as Record<LevelId, NormalizedLevel>;
  for (const id of LEVEL_ORDER) {
    const entry = isRecord(rawLevels[id]) ? rawLevels[id] : {};
    levels[id] = {
      id,
      name: typeof entry.name === 'string' ? entry.name.trim() : '',
      stars: sanitizeStars(entry.stars),
      bestScore: sanitizeBestScore(entry.bestScore),
      unlocked: isLevelUnlocked(id, unlockedLevelId),
    };
  }
  return {
    unlockedLevelId,
    levels,
    chapterLoading: normalizeChapterLoading(source.chapterLoading),
    hidden: source.hidden === true,
  };
}

export function createLevelSelectView(actions: LevelSelectActions = {}): LevelSelectViewHandle {
  let container: HTMLElement | null = null;
  let totalStarsEl: HTMLElement | null = null;
  let chapterLoadingEl: HTMLElement | null = null;
  let chapterBar: HTMLProgressElement | null = null;
  let chapterPercentEl: HTMLElement | null = null;
  let chapterErrorEl: HTMLElement | null = null;
  let chapterRetryEl: HTMLButtonElement | null = null;
  const cards = new Map<LevelId, CardRefs>();
  let disposers: Array<() => void> = [];
  let state: NormalizedLevelSelectState = normalizeLevelSelectState(undefined);
  let chapterActive = false;
  let chapterPercent = 0;
  let chapterFailed = false;

  function createActionButton(
    doc: Document,
    testId: string,
    label: string,
    action: (() => void) | undefined,
    extraClass?: string,
  ): HTMLButtonElement {
    const className = extraClass
      ? `view-button level-select-view__button ${extraClass}`
      : 'view-button level-select-view__button';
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

  function renderChapterLoading(): void {
    if (
      !chapterLoadingEl ||
      !chapterBar ||
      !chapterPercentEl ||
      !chapterErrorEl ||
      !chapterRetryEl
    ) {
      return;
    }
    const loading = state.chapterLoading;
    if (!loading) {
      chapterLoadingEl.hidden = true;
      chapterActive = false;
      chapterPercent = 0;
      chapterFailed = false;
      return;
    }
    chapterLoadingEl.hidden = false;
    if (!chapterActive || (chapterFailed && !loading.failed)) {
      chapterPercent = loading.percent;
    } else {
      chapterPercent = Math.max(chapterPercent, loading.percent);
    }
    chapterActive = true;
    chapterFailed = loading.failed;
    chapterBar.value = chapterPercent;
    chapterBar.setAttribute('aria-valuenow', String(chapterPercent));
    chapterBar.setAttribute('aria-valuetext', t('loading.progress', { percent: chapterPercent }));
    chapterPercentEl.textContent = t('loading.progress', { percent: chapterPercent });
    chapterErrorEl.hidden = !loading.failed;
    chapterRetryEl.hidden = !loading.failed;
  }

  function render(): void {
    if (!container) {
      return;
    }
    container.hidden = state.hidden;

    const starMap: Partial<Record<LevelId, { stars: number }>> = {};
    for (const id of LEVEL_ORDER) {
      starMap[id] = { stars: state.levels[id].stars };
    }
    const totalStars = computeTotalStars(starMap);
    if (totalStarsEl) {
      totalStarsEl.textContent = t('levelSelect.totalStars', {
        earned: totalStars,
        max: LEVEL_ORDER.length * 3,
      });
    }

    for (const id of LEVEL_ORDER) {
      const card = cards.get(id);
      if (!card) {
        continue;
      }
      const level = state.levels[id];
      card.button.className = level.unlocked
        ? 'view-card level-select-view__card'
        : 'view-card level-select-view__card level-select-view__card--locked';
      card.button.setAttribute('aria-disabled', level.unlocked ? 'false' : 'true');
      card.name.textContent =
        level.name.length > 0 ? level.name : t('levelSelect.fallbackName', { id });
      card.starsIcons.textContent = STAR_ICONS[level.stars] ?? '';
      card.starsText.textContent = t('levelSelect.stars', { stars: level.stars });
      if (level.bestScore === null) {
        card.best.hidden = true;
        card.best.textContent = '';
      } else {
        card.best.hidden = false;
        card.best.textContent = t('levelSelect.bestScore', { score: level.bestScore });
      }
      card.lock.hidden = level.unlocked;
      card.lock.textContent = level.unlocked ? '' : t('levelSelect.locked');
    }

    renderChapterLoading();
  }

  function handleChapterRetry(): void {
    if (state.chapterLoading) {
      state = { ...state, chapterLoading: { percent: 0, failed: false } };
      chapterActive = true;
      chapterPercent = 0;
      chapterFailed = false;
      renderChapterLoading();
    }
    actions.retryChapter?.();
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const title = createEl(doc, 'h1', {
        className: 'level-select-view__title',
        text: t('levelSelect.title'),
      });
      totalStarsEl = createEl(doc, 'p', { className: 'level-select-view__total-stars' });
      totalStarsEl.setAttribute('data-testid', 'level-select-total-stars');
      const header = createEl(doc, 'header', {
        className: 'level-select-view__header',
        children: [title, totalStarsEl],
      });

      const chaptersEl = createEl(doc, 'div', { className: 'level-select-view__chapters' });
      for (const chapter of CHAPTER_ORDER) {
        const chapterTitle = createEl(doc, 'h2', {
          className: 'level-select-view__chapter-title',
          text: t(`levelSelect.chapter.${chapter}`),
        });
        const cardsEl = createEl(doc, 'div', { className: 'level-select-view__cards' });
        for (const id of CHAPTERS[chapter]) {
          const button = createEl(doc, 'button', {
            className: 'view-card level-select-view__card',
          });
          button.type = 'button';
          button.setAttribute('data-testid', `level-card-${id}`);
          button.setAttribute('data-level-id', id);

          const idEl = createEl(doc, 'span', {
            className: 'level-select-view__card-id',
            text: id,
          });
          const nameEl = createEl(doc, 'span', { className: 'level-select-view__card-name' });
          const starsIcons = createEl(doc, 'span', {
            className: 'level-select-view__card-stars-icons',
          });
          starsIcons.setAttribute('aria-hidden', 'true');
          const starsText = createEl(doc, 'span', {
            className: 'level-select-view__card-stars-text',
          });
          const starsEl = createEl(doc, 'span', {
            className: 'level-select-view__card-stars',
            children: [starsIcons, starsText],
          });
          const bestEl = createEl(doc, 'span', { className: 'level-select-view__card-best' });
          bestEl.hidden = true;
          const lockEl = createEl(doc, 'span', { className: 'level-select-view__card-lock' });
          lockEl.hidden = true;

          button.appendChild(idEl);
          button.appendChild(nameEl);
          button.appendChild(starsEl);
          button.appendChild(bestEl);
          button.appendChild(lockEl);

          disposers.push(
            on(button, 'click', () => {
              if (state.levels[id].unlocked) {
                actions.selectLevel?.(id);
              }
            }),
          );

          cardsEl.appendChild(button);
          cards.set(id, {
            button,
            name: nameEl,
            starsIcons,
            starsText,
            best: bestEl,
            lock: lockEl,
          });
        }
        const section = createEl(doc, 'section', {
          className: 'level-select-view__chapter',
          children: [chapterTitle, cardsEl],
        });
        chaptersEl.appendChild(section);
      }

      const footer = createEl(doc, 'footer', {
        className: 'level-select-view__actions',
        children: [
          createActionButton(doc, 'level-select-back', t('levelSelect.back'), actions.back),
          createActionButton(
            doc,
            'level-select-reset',
            t('levelSelect.reset'),
            actions.requestResetProgress,
            'view-button--danger',
          ),
          createActionButton(doc, 'level-select-help', t('levelSelect.help'), actions.openHelp),
          createActionButton(
            doc,
            'level-select-settings',
            t('levelSelect.settings'),
            actions.openSettings,
          ),
        ],
      });

      chapterBar = createEl(doc, 'progress', {
        className: 'progress-bar level-select-view__chapter-bar',
      });
      chapterBar.max = 100;
      chapterBar.value = 0;
      chapterBar.setAttribute('role', 'progressbar');
      chapterBar.setAttribute('aria-valuemin', '0');
      chapterBar.setAttribute('aria-valuemax', '100');
      chapterBar.setAttribute('aria-valuenow', '0');
      chapterBar.setAttribute('data-testid', 'chapter-loading-progress');

      chapterPercentEl = createEl(doc, 'p', {
        className: 'level-select-view__chapter-percent',
      });
      chapterPercentEl.setAttribute('data-testid', 'chapter-loading-percent');

      chapterErrorEl = createEl(doc, 'p', {
        className: 'level-select-view__chapter-error',
        text: t('chapter.loadFailed'),
      });
      chapterErrorEl.setAttribute('role', 'alert');
      chapterErrorEl.hidden = true;

      chapterRetryEl = createEl(doc, 'button', {
        className: 'view-button level-select-view__chapter-retry',
        text: t('loading.retry'),
      });
      chapterRetryEl.type = 'button';
      chapterRetryEl.setAttribute('data-testid', 'chapter-loading-retry');
      chapterRetryEl.hidden = true;
      disposers.push(on(chapterRetryEl, 'click', handleChapterRetry));

      const chapterCancel = createEl(doc, 'button', {
        className: 'view-button level-select-view__chapter-cancel',
        text: t('levelSelect.back'),
      });
      chapterCancel.type = 'button';
      chapterCancel.setAttribute('data-testid', 'chapter-loading-cancel');
      disposers.push(
        on(chapterCancel, 'click', () => {
          actions.cancelChapter?.();
        }),
      );

      const chapterLoadingTitle = createEl(doc, 'h2', {
        className: 'level-select-view__chapter-loading-title',
        text: t('chapter.loading'),
      });

      chapterLoadingEl = createEl(doc, 'section', {
        className: 'level-select-view__chapter-loading',
        children: [
          chapterLoadingTitle,
          chapterBar,
          chapterPercentEl,
          chapterErrorEl,
          chapterRetryEl,
          chapterCancel,
        ],
      });
      chapterLoadingEl.hidden = true;

      container = createEl(doc, 'div', {
        className: 'view level-select-view',
        children: [header, chaptersEl, footer, chapterLoadingEl],
      });
      root.appendChild(container);
      render();
    },

    update(next: LevelSelectViewState): void {
      state = normalizeLevelSelectState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      cards.clear();
      container?.remove();
      container = null;
      totalStarsEl = null;
      chapterLoadingEl = null;
      chapterBar = null;
      chapterPercentEl = null;
      chapterErrorEl = null;
      chapterRetryEl = null;
    },
  };
}
