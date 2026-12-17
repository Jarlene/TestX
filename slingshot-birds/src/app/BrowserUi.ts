import { LEVEL_ORDER, type LevelId } from '../core/levelOrder';
import type { GameSessionState } from './GameSession';
import type { LevelRuntime } from './LevelController';
import {
  createCompleteView,
  type CompleteActions,
  type CompleteViewHandle,
} from '../ui/views/CompleteView';
import { createDialogView, type DialogViewHandle } from '../ui/views/DialogView';
import { createErrorPromptView, type ErrorPromptViewHandle } from '../ui/views/ErrorPromptView';
import { createFailedView, type FailedViewHandle } from '../ui/views/FailedView';
import { createHelpView, type HelpViewHandle } from '../ui/views/HelpView';
import { createHudView, type HudViewHandle } from '../ui/views/HudView';
import { createLevelSelectView, type LevelSelectViewHandle } from '../ui/views/LevelSelectView';
import { createLoadingView, type LoadingViewHandle } from '../ui/views/LoadingView';
import { createMainMenuView, type MainMenuViewHandle } from '../ui/views/MainMenuView';
import { createNoticeView, type NoticeViewHandle } from '../ui/views/NoticeView';
import { createPauseView, type PauseViewHandle } from '../ui/views/PauseView';
import { createPortraitView, type PortraitViewHandle } from '../ui/views/PortraitView';
import {
  createSettingsView,
  type SettingsPatch,
  type SettingsViewHandle,
} from '../ui/views/SettingsView';
import {
  createTutorialView,
  type TutorialPrompt,
  type TutorialViewHandle,
} from '../ui/views/TutorialView';

export interface UiLoadingState {
  readonly percent: number;
  readonly failed: boolean;
}

export interface CompleteUiResult {
  readonly levelId: LevelId;
  readonly details: {
    readonly pigScore: number;
    readonly blockScore: number;
    readonly remainingBirdScore: number;
    readonly finalScore: number;
  };
  readonly finalScore: number;
  readonly stars: 1 | 2 | 3;
  readonly newRecord: boolean;
  readonly nextLevelId: LevelId | null;
}

export interface UiRenderState {
  readonly session: GameSessionState;
  readonly runtime: LevelRuntime | null;
  readonly loading: UiLoadingState;
  readonly chapterLoading: UiLoadingState | null;
  readonly complete: CompleteUiResult | null;
  readonly tutorialPrompt: TutorialPrompt | null;
  readonly fullscreenSupported: boolean;
  readonly fullscreenActive: boolean;
  readonly levelNames: Readonly<Record<string, string>>;
}

export interface AppUi {
  mount(): void;
  render(state: UiRenderState): void;
  destroy(): void;
}

export interface AppUiActions {
  retryLoading(): void;
  startGame(): void;
  openSettings(): void;
  openHelp(): void;
  closeOverlay(): void;
  selectLevel(levelId: LevelId): void;
  backFromLevelSelect(): void;
  requestResetProgress(): void;
  retryChapter(): void;
  cancelChapter(): void;
  updateSettings(patch: SettingsPatch): void;
  toggleFullscreen(): void;
  pauseGame(): void;
  resumeGame(): void;
  replayLevel(): void;
  nextLevel(): void;
  backToLevelSelect(): void;
  requestExitLevel(): void;
  cancelDialog(): void;
  confirmDialog(): void;
  retryLastAction(): void;
  returnToMainMenu(): void;
  dismissNotice(): void;
  tutorialAdvance(): void;
  tutorialSkip(): void;
  abilityTipDismiss(): void;
}

export class NullUi implements AppUi {
  mount(): void {}
  render(): void {}
  destroy(): void {}
}

export function createBrowserUi(document: Document, actions: AppUiActions): AppUi {
  let mounted = false;

  const loadingView: LoadingViewHandle = createLoadingView({
    retryLoading: () => actions.retryLoading(),
  });
  const mainMenuView: MainMenuViewHandle = createMainMenuView({
    startGame: () => actions.startGame(),
    openHelp: () => actions.openHelp(),
    openSettings: () => actions.openSettings(),
  });
  const levelSelectView: LevelSelectViewHandle = createLevelSelectView({
    selectLevel: (levelId) => actions.selectLevel(levelId),
    requestResetProgress: () => actions.requestResetProgress(),
    back: () => actions.backFromLevelSelect(),
    openHelp: () => actions.openHelp(),
    openSettings: () => actions.openSettings(),
    retryChapter: () => actions.retryChapter(),
    cancelChapter: () => actions.cancelChapter(),
  });
  const hudView: HudViewHandle = createHudView({
    pauseGame: () => actions.pauseGame(),
  });
  const pauseView: PauseViewHandle = createPauseView({
    resumeGame: () => actions.resumeGame(),
    replayLevel: () => actions.replayLevel(),
    openSettings: () => actions.openSettings(),
    openHelp: () => actions.openHelp(),
    requestExitLevel: () => actions.requestExitLevel(),
  });
  const completeActions: CompleteActions = {
    nextLevel: () => actions.nextLevel(),
    replayLevel: () => actions.replayLevel(),
    backToLevelSelect: () => actions.backToLevelSelect(),
  };
  const completeView: CompleteViewHandle = createCompleteView(completeActions);
  const failedView: FailedViewHandle = createFailedView({
    replayLevel: () => actions.replayLevel(),
    backToLevelSelect: () => actions.backToLevelSelect(),
  });
  const settingsView: SettingsViewHandle = createSettingsView({
    updateSettings: (patch) => actions.updateSettings(patch),
    requestResetProgress: () => actions.requestResetProgress(),
    toggleFullscreen: () => actions.toggleFullscreen(),
    closeOverlay: () => actions.closeOverlay(),
  });
  const helpView: HelpViewHandle = createHelpView({
    closeOverlay: () => actions.closeOverlay(),
  });
  const dialogView: DialogViewHandle = createDialogView({
    confirm: () => actions.confirmDialog(),
    cancel: () => actions.cancelDialog(),
  });
  const errorPromptView: ErrorPromptViewHandle = createErrorPromptView({
    retryLastAction: () => actions.retryLastAction(),
    returnToMainMenu: () => actions.returnToMainMenu(),
  });
  const tutorialView: TutorialViewHandle = createTutorialView({
    onTutorialAdvance: () => actions.tutorialAdvance(),
    onTutorialSkip: () => actions.tutorialSkip(),
    onAbilityTipDismiss: () => actions.abilityTipDismiss(),
  });
  const noticeView: NoticeViewHandle = createNoticeView({
    dismiss: () => actions.dismissNotice(),
  });
  const portraitView: PortraitViewHandle = createPortraitView();

  return {
    mount(): void {
      if (mounted) {
        return;
      }
      const root = document.body;
      if (!root) {
        return;
      }
      mounted = true;
      loadingView.mount(root);
      mainMenuView.mount(root);
      levelSelectView.mount(root);
      hudView.mount(root);
      pauseView.mount(root);
      completeView.mount(root);
      failedView.mount(root);
      settingsView.mount(root);
      helpView.mount(root);
      dialogView.mount(root);
      errorPromptView.mount(root);
      tutorialView.mount(root);
      noticeView.mount(root);
      portraitView.mount(root);
    },

    render(state: UiRenderState): void {
      const { session, runtime } = state;
      const topState = session.topState;
      const overlays = session.overlays;

      loadingView.update({
        percent: state.loading.percent,
        failed: state.loading.failed,
        hidden: topState !== 'loading',
      });

      mainMenuView.update({ hidden: topState !== 'main_menu' });

      const levels: Partial<
        Record<
          LevelId,
          { readonly name: string; readonly stars: number; readonly bestScore?: number }
        >
      > = {};
      for (const levelId of LEVEL_ORDER) {
        const record = session.levels[levelId];
        const name = state.levelNames[levelId] ?? '';
        levels[levelId] = {
          name,
          stars: record?.stars ?? 0,
          ...(record !== undefined ? { bestScore: record.bestScore } : {}),
        };
      }
      levelSelectView.update({
        unlockedLevelId: session.unlockedLevelId,
        levels,
        chapterLoading:
          state.chapterLoading === null
            ? null
            : { percent: state.chapterLoading.percent, failed: state.chapterLoading.failed },
        hidden: topState !== 'level_select',
      });

      const keyboardAim =
        runtime !== null &&
        runtime.phase === 'aiming' &&
        runtime.aim.mode === 'keyboard' &&
        runtime.aim.angleDeg !== null &&
        runtime.aim.power !== null
          ? { angleDeg: runtime.aim.angleDeg, power: runtime.aim.power }
          : null;
      hudView.update({
        score: runtime?.score ?? 0,
        ...(runtime !== null
          ? { birdQueueLength: runtime.birdQueue.length, phase: runtime.phase }
          : { remainingBirds: 0 }),
        keyboardAim,
        hidden: topState !== 'playing' && topState !== 'paused',
      });

      pauseView.update({ hidden: topState !== 'paused' });

      const complete = state.complete;
      completeView.update({
        ...(complete !== null
          ? {
              levelId: complete.levelId,
              details: complete.details,
              finalScore: complete.finalScore,
              stars: complete.stars,
              newRecord: complete.newRecord,
              nextLevelId: complete.nextLevelId,
            }
          : {}),
        hidden: topState !== 'level_complete' || complete === null,
      });

      failedView.update({
        hidden: topState !== 'level_failed',
        ...(runtime !== null ? { levelId: runtime.levelId } : {}),
      });

      settingsView.update({
        settings: session.settings,
        fullscreenSupported: state.fullscreenSupported,
        fullscreen: state.fullscreenActive,
        hidden: topState !== 'settings',
      });

      helpView.update({ hidden: topState !== 'help' });

      dialogView.update({
        kind: overlays.dialog?.kind ?? 'exitLevel',
        hidden: overlays.dialog === null,
      });

      errorPromptView.update({ hidden: !overlays.errorPrompt });

      tutorialView.update({
        prompt: state.tutorialPrompt,
        hidden: state.tutorialPrompt === null || (topState !== 'playing' && topState !== 'paused'),
      });

      const notice = overlays.notice;
      noticeView.update(
        notice === null
          ? { key: null, hidden: true }
          : notice.params === undefined
            ? { key: notice.key, hidden: false }
            : { key: notice.key, params: notice.params, hidden: false },
      );

      portraitView.update({ hidden: !overlays.portrait });
    },

    destroy(): void {
      if (!mounted) {
        return;
      }
      mounted = false;
      loadingView.destroy();
      mainMenuView.destroy();
      levelSelectView.destroy();
      hudView.destroy();
      pauseView.destroy();
      completeView.destroy();
      failedView.destroy();
      settingsView.destroy();
      helpView.destroy();
      dialogView.destroy();
      errorPromptView.destroy();
      tutorialView.destroy();
      noticeView.destroy();
      portraitView.destroy();
    },
  };
}
