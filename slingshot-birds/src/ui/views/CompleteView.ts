import { LEVEL_ORDER, type LevelId } from '../../core/levelOrder';
import { t } from '../../i18n/t';
import { createEl, on } from '../dom';

export interface CompleteViewDetails {
  readonly pigScore?: number;
  readonly blockScore?: number;
  readonly remainingBirdScore?: number;
  readonly finalScore?: number;
}

export interface CompleteViewState {
  readonly levelId?: LevelId;
  readonly details?: CompleteViewDetails;
  readonly finalScore?: number;
  readonly stars?: number;
  readonly newRecord?: boolean;
  readonly nextLevelId?: LevelId | null;
  readonly hidden?: boolean;
}

export interface CompleteActions {
  readonly nextLevel?: () => void;
  readonly replayLevel?: () => void;
  readonly backToLevelSelect?: () => void;
}

export interface CompleteViewHandle {
  mount(root: HTMLElement): void;
  update(state: CompleteViewState): void;
  destroy(): void;
}

interface NormalizedCompleteState {
  readonly details: {
    readonly pigScore: number;
    readonly blockScore: number;
    readonly remainingBirdScore: number;
  };
  readonly finalScore: number;
  readonly stars: number;
  readonly newRecord: boolean;
  readonly nextLevelId: LevelId | null;
  readonly hidden: boolean;
}

const STAR_ICONS = ['☆☆☆', '★☆☆', '★★☆', '★★★'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLevelId(value: unknown): value is LevelId {
  return typeof value === 'string' && (LEVEL_ORDER as readonly string[]).includes(value);
}

function sanitizeScore(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}

function sanitizeStars(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(3, Math.max(0, Math.round(value)));
}

function resolveNextLevel(
  source: Record<string, unknown>,
  levelId: LevelId | null,
): LevelId | null {
  if (Object.prototype.hasOwnProperty.call(source, 'nextLevelId')) {
    return isLevelId(source.nextLevelId) ? source.nextLevelId : null;
  }
  if (levelId === null) {
    return null;
  }
  return LEVEL_ORDER[LEVEL_ORDER.indexOf(levelId) + 1] ?? null;
}

function normalizeCompleteState(input: unknown): NormalizedCompleteState {
  const source: Record<string, unknown> = isRecord(input) ? input : {};
  const nestedDetails = isRecord(source.details) ? source.details : null;
  const hasNestedDetails = nestedDetails !== null;
  const detailSource: Record<string, unknown> = nestedDetails ?? source;
  const pigScore = sanitizeScore(detailSource.pigScore);
  const blockScore = sanitizeScore(detailSource.blockScore);
  const remainingBirdScore = sanitizeScore(detailSource.remainingBirdScore);
  const hasBreakdown =
    hasNestedDetails ||
    ['pigScore', 'blockScore', 'remainingBirdScore'].some((key) =>
      Object.prototype.hasOwnProperty.call(source, key),
    );
  let finalScore: number;
  if (hasBreakdown) {
    finalScore = pigScore + blockScore + remainingBirdScore;
  } else if (typeof source.finalScore === 'number' && Number.isFinite(source.finalScore)) {
    finalScore = sanitizeScore(source.finalScore);
  } else if (
    typeof detailSource.finalScore === 'number' &&
    Number.isFinite(detailSource.finalScore)
  ) {
    finalScore = sanitizeScore(detailSource.finalScore);
  } else {
    finalScore = 0;
  }
  const levelId = isLevelId(source.levelId) ? source.levelId : null;
  return {
    details: { pigScore, blockScore, remainingBirdScore },
    finalScore,
    stars: sanitizeStars(source.stars),
    newRecord: source.newRecord === true,
    nextLevelId: resolveNextLevel(source, levelId),
    hidden: source.hidden === true,
  };
}

function createDetailRow(
  doc: Document,
  labelKey: string,
  testId: string,
): { readonly row: HTMLElement; readonly value: HTMLElement } {
  const label = createEl(doc, 'dt', {
    className: 'complete-view__detail-label',
    text: t(labelKey),
  });
  const value = createEl(doc, 'dd', { className: 'complete-view__detail-value' });
  value.setAttribute('data-testid', testId);
  const row = createEl(doc, 'div', {
    className: 'complete-view__detail',
    children: [label, value],
  });
  return { row, value };
}

export function createCompleteView(actions: CompleteActions = {}): CompleteViewHandle {
  let container: HTMLElement | null = null;
  let finalScoreEl: HTMLElement | null = null;
  let pigScoreEl: HTMLElement | null = null;
  let blockScoreEl: HTMLElement | null = null;
  let remainingBirdScoreEl: HTMLElement | null = null;
  let starsIconsEl: HTMLElement | null = null;
  let starsTextEl: HTMLElement | null = null;
  let newRecordEl: HTMLElement | null = null;
  let nextLevelButton: HTMLButtonElement | null = null;
  let disposers: Array<() => void> = [];
  let state: NormalizedCompleteState = normalizeCompleteState(undefined);

  function render(): void {
    if (
      !container ||
      !finalScoreEl ||
      !pigScoreEl ||
      !blockScoreEl ||
      !remainingBirdScoreEl ||
      !starsIconsEl ||
      !starsTextEl ||
      !newRecordEl ||
      !nextLevelButton
    ) {
      return;
    }
    container.hidden = state.hidden;
    finalScoreEl.textContent = String(state.finalScore);
    pigScoreEl.textContent = String(state.details.pigScore);
    blockScoreEl.textContent = String(state.details.blockScore);
    remainingBirdScoreEl.textContent = String(state.details.remainingBirdScore);
    starsIconsEl.textContent = STAR_ICONS[state.stars] ?? '';
    starsTextEl.textContent = t('complete.stars', { stars: state.stars });
    newRecordEl.hidden = !state.newRecord;
    newRecordEl.textContent = state.newRecord ? t('result.newRecord') : '';
    nextLevelButton.hidden = state.nextLevelId === null;
    nextLevelButton.textContent = state.nextLevelId === null ? '' : t('complete.nextLevel');
  }

  return {
    mount(root: HTMLElement): void {
      if (container || !root || !root.ownerDocument) {
        return;
      }
      const doc = root.ownerDocument;

      const title = createEl(doc, 'h1', {
        className: 'complete-view__title',
        text: t('complete.title'),
      });
      title.id = 'complete-view-title';
      title.setAttribute('data-testid', 'complete-title');

      const finalLabel = createEl(doc, 'p', {
        className: 'complete-view__final-label',
        text: t('complete.finalScore'),
      });
      finalScoreEl = createEl(doc, 'p', { className: 'complete-view__final-score' });
      finalScoreEl.setAttribute('data-testid', 'complete-final-score');

      const pigRow = createDetailRow(doc, 'complete.pigScore', 'complete-pig-score');
      pigScoreEl = pigRow.value;
      const blockRow = createDetailRow(doc, 'complete.blockScore', 'complete-block-score');
      blockScoreEl = blockRow.value;
      const remainingRow = createDetailRow(
        doc,
        'complete.remainingBirdScore',
        'complete-remaining-bird-score',
      );
      remainingBirdScoreEl = remainingRow.value;
      const detailsList = createEl(doc, 'dl', {
        className: 'complete-view__details',
        children: [pigRow.row, blockRow.row, remainingRow.row],
      });

      starsIconsEl = createEl(doc, 'span', { className: 'complete-view__stars-icons' });
      starsIconsEl.setAttribute('aria-hidden', 'true');
      starsTextEl = createEl(doc, 'span', { className: 'complete-view__stars-text' });
      starsTextEl.setAttribute('data-testid', 'complete-stars');
      const stars = createEl(doc, 'div', {
        className: 'complete-view__stars',
        children: [starsIconsEl, starsTextEl],
      });

      newRecordEl = createEl(doc, 'p', {
        className: 'complete-view__new-record',
        text: t('result.newRecord'),
      });
      newRecordEl.setAttribute('data-testid', 'complete-new-record');
      newRecordEl.hidden = true;

      const createActionButton = (
        testId: string,
        label: string,
        action: (() => void) | undefined,
        extraClass?: string,
      ): HTMLButtonElement => {
        const className = extraClass
          ? `view-button complete-view__button ${extraClass}`
          : 'view-button complete-view__button';
        const button = createEl(doc, 'button', { className, text: label });
        button.type = 'button';
        button.setAttribute('data-testid', testId);
        disposers.push(
          on(button, 'click', () => {
            action?.();
          }),
        );
        return button;
      };

      nextLevelButton = createActionButton(
        'complete-next-level',
        t('complete.nextLevel'),
        actions.nextLevel,
        'view-button--primary',
      );
      const replayButton = createActionButton(
        'complete-replay',
        t('complete.replay'),
        actions.replayLevel,
      );
      const backButton = createActionButton(
        'complete-back',
        t('complete.back'),
        actions.backToLevelSelect,
      );
      const footer = createEl(doc, 'div', {
        className: 'complete-view__actions',
        children: [nextLevelButton, replayButton, backButton],
      });

      container = createEl(doc, 'div', {
        className: 'view complete-view',
        children: [title, finalLabel, finalScoreEl, detailsList, stars, newRecordEl, footer],
      });
      container.setAttribute('role', 'dialog');
      container.setAttribute('aria-modal', 'true');
      container.setAttribute('aria-labelledby', title.id);
      root.appendChild(container);
      render();
    },

    update(next: CompleteViewState): void {
      state = normalizeCompleteState(next);
      render();
    },

    destroy(): void {
      for (const dispose of disposers) {
        dispose();
      }
      disposers = [];
      container?.remove();
      container = null;
      finalScoreEl = null;
      pigScoreEl = null;
      blockScoreEl = null;
      remainingBirdScoreEl = null;
      starsIconsEl = null;
      starsTextEl = null;
      newRecordEl = null;
      nextLevelButton = null;
    },
  };
}
