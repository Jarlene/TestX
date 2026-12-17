import {
  clickTestId,
  driveUntilTopState,
  expect,
  launchGame,
  openLevelFromMenu,
  pointerDragWorld,
  runPlaythrough,
  SAVE_KEY,
  saveForLevel,
  test,
} from './helpers';
import type { GameSession } from './helpers';
import type { TopState } from '../../src/core/types';

async function readSave(game: GameSession): Promise<Record<string, unknown>> {
  const raw = await game.page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
  return JSON.parse(raw ?? '{}') as Record<string, unknown>;
}

async function failOneOneWithWeakShots(game: GameSession): Promise<void> {
  await game.pauseClock();
  await openLevelFromMenu(game, '1-1');
  for (let shot = 0; shot < 3; shot += 1) {
    await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 2.1, y: 4.5 });
    if (shot < 2) {
      const expectedQueue = 1 - shot;
      let snapshot = await game.snapshot();
      let guard = 0;
      while (
        snapshot.topState === 'playing' &&
        !(snapshot.phase === 'ready' && snapshot.birdQueue.length === expectedQueue) &&
        guard < 50
      ) {
        await game.stepTicks(10);
        snapshot = await game.snapshot();
        guard += 1;
      }
    } else {
      await driveUntilTopState(game, ['level_complete', 'level_failed']);
    }
  }
}

test.describe('关卡进程与结果（TC-005 / TC-006 / TC-007）', () => {
  test('TC-005 初始主菜单进入关卡选择：仅 1-1 解锁，1-2 起为锁定卡且不可进入', async ({
    browser,
  }) => {
    const game = await launchGame(browser);
    try {
      await clickTestId(game.page, 'menu-start');
      await expect(game.page.locator('.level-select-view__title')).toBeVisible();
      const card11 = game.page.locator('[data-testid="level-card-1-1"]');
      const card12 = game.page.locator('[data-testid="level-card-1-2"]');
      await expect(card11).toHaveAttribute('aria-disabled', 'false');
      await expect(card12).toHaveAttribute('aria-disabled', 'true');
      await expect(game.page.locator('[data-testid="level-card-3-4"]')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await card12.dispatchEvent('click');
      await expect(game.page.locator('[data-testid="level-card-1-1"]')).toBeVisible();
      expect((await game.snapshot()).topState).toBe('level_select');
      expect((await game.snapshot()).levelId).toBeNull();

      await clickTestId(game.page, 'level-select-back');
      await game.waitForState('main_menu');
      expect(game.externalRequests).toEqual([]);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-006 通关 1-1：结算界面展示星级与得分、写入存档并解锁 1-2 与进入下一关', async ({
    browser,
  }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      const snapshot = await runPlaythrough(game, '1-1');
      expect(snapshot.topState).toBe('level_complete');
      expect(snapshot.levelId).toBe('1-1');

      await expect(game.page.locator('[data-testid="complete-title"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="complete-stars"]')).toContainText('3 星');
      const finalScore = await game.page
        .locator('[data-testid="complete-final-score"]')
        .textContent();
      expect(Number(finalScore)).toBeGreaterThanOrEqual(10000);

      const saved = await readSave(game);
      expect(saved['unlockedLevelId']).toBe('1-2');
      const levels = saved['levels'] as Record<string, { stars: number; bestScore: number }>;
      expect(levels['1-1']?.stars).toBeGreaterThanOrEqual(3);

      await clickTestId(game.page, 'complete-next-level');
      await game.waitForState('playing');
      const next = await game.snapshot();
      expect(next.levelId).toBe('1-2');
      expect(next.phase).toBe('ready');
    } finally {
      await game.close();
    }
  });

  test('TC-007 关卡失败展示失败界面，重玩重置关卡，暂停退出确认后返回关卡选择', async ({
    browser,
  }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await failOneOneWithWeakShots(game);
      const failed = await game.snapshot();
      expect(failed.topState).toBe('level_failed');
      await expect(game.page.locator('[data-testid="failed-title"]')).toBeVisible();

      await clickTestId(game.page, 'failed-replay');
      await game.waitForState('playing');
      const replayed = await game.snapshot();
      expect(replayed.topState).toBe('playing');
      expect(replayed.phase).toBe('ready');
      expect(replayed.score).toBe(0);
      await expect(game.page.locator('[data-testid="failed-title"]')).toBeHidden();

      await clickTestId(game.page, 'hud-pause');
      await game.waitForState('paused');
      await clickTestId(game.page, 'pause-exit');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeVisible();
      await clickTestId(game.page, 'dialog-cancel');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeHidden();
      expect((await game.snapshot()).topState).toBe('paused');

      await clickTestId(game.page, 'pause-exit');
      await clickTestId(game.page, 'dialog-confirm');
      await game.waitForState('level_select');
      const back = await game.snapshot();
      expect(back.levelId).toBeNull();
      expect(game.externalRequests).toEqual([]);
    } finally {
      await game.close();
    }
  });
});

test.describe('关卡选择、暂停与重置进度（TC-008 / TC-009 / TC-010）', () => {
  test('TC-008 暂停面板的继续、重玩、设置、帮助与退出路径保持正确状态', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await game.stepTicks(12);
      await clickTestId(game.page, 'hud-pause');
      await game.waitForState('paused');
      await expect(game.page.locator('[data-testid="pause-resume"]')).toBeVisible();

      await clickTestId(game.page, 'pause-settings');
      await game.waitForState('settings');
      await clickTestId(game.page, 'settings-back');
      await game.waitForState('paused');

      await clickTestId(game.page, 'pause-help');
      await game.waitForState('help');
      await expect(game.page.locator('[data-testid="help-title"]')).toBeVisible();
      await clickTestId(game.page, 'help-back');
      await game.waitForState('paused');

      await clickTestId(game.page, 'pause-resume');
      await game.waitForState('playing');

      await clickTestId(game.page, 'hud-pause');
      await clickTestId(game.page, 'pause-replay');
      await game.waitForState('playing');
      const replayed = await game.snapshot();
      expect(replayed.score).toBe(0);
      expect(replayed.phase).toBe('ready');
      expect(game.externalRequests).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-009 已解锁关卡在关卡选择中可选；重置进度取消不生效、确认后保持当前界面并清空进度', async ({
    browser,
  }) => {
    const game = await launchGame(browser, {
      save: {
        unlockedLevelId: '1-2',
        levels: { '1-1': { stars: 3, bestScore: 25500, clearedAt: '2026-12-17T00:00:00.000Z' } },
        settings: { muted: true, masterVolume: 60 },
      },
    });
    try {
      await clickTestId(game.page, 'menu-start');
      await game.waitForState('level_select');
      const card12 = game.page.locator('[data-testid="level-card-1-2"]');
      await expect(card12).toHaveAttribute('aria-disabled', 'false');
      await expect(game.page.locator('[data-testid="level-card-1-1"]')).toContainText('3 星');

      await clickTestId(game.page, 'level-select-reset');
      await expect(game.page.locator('[data-testid="dialog-title"]')).toContainText('重置');
      await clickTestId(game.page, 'dialog-cancel');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeHidden();
      expect((await readSave(game))['unlockedLevelId']).toBe('1-2');

      await clickTestId(game.page, 'level-select-reset');
      await clickTestId(game.page, 'dialog-confirm');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeHidden();
      expect((await game.snapshot()).topState).toBe('level_select');
      await expect(game.page.locator('[data-testid="level-card-1-2"]')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await expect(game.page.locator('[data-testid="level-card-1-1"]')).toContainText('0 星');
      const saved = await readSave(game);
      expect(saved['unlockedLevelId']).toBe('1-1');
      expect(saved['levels']).toEqual({});
      const settings = saved['settings'] as Record<string, unknown>;
      expect(settings['muted']).toBe(true);
      expect(settings['masterVolume']).toBe(60);
    } finally {
      await game.close();
    }
  });

  test('TC-010 首次进入 1-1 展示三步新手引导并可跳过，进度持久化', async ({ browser }) => {
    const game = await launchGame(browser, {
      save: { unlockedLevelId: '1-1', tutorial: { introSeen: false, abilityTipsSeen: [] } },
    });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      const tutorial = game.page.locator('[data-testid="tutorial-view"]');
      await expect(tutorial).toBeVisible();
      await expect(game.page.locator('[data-testid="tutorial-step"]')).toHaveText('1/3');
      await clickTestId(game.page, 'tutorial-advance');
      await expect(game.page.locator('[data-testid="tutorial-step"]')).toHaveText('2/3');
      await clickTestId(game.page, 'tutorial-advance');
      await expect(game.page.locator('[data-testid="tutorial-step"]')).toHaveText('3/3');
      await clickTestId(game.page, 'tutorial-advance');
      await expect(tutorial).toBeHidden();

      const saved = await readSave(game);
      const tutorialState = saved['tutorial'] as { introSeen: boolean };
      expect(tutorialState.introSeen).toBe(true);
      expect((await game.snapshot()).tutorial.introSeen).toBe(true);
    } finally {
      await game.close();
    }
  });

  test('TC-011 已完成关卡后可从未锁定关卡列表选择已解锁关卡', async ({ browser }) => {
    const game = await launchGame(browser, {
      save: {
        unlockedLevelId: '1-2',
        levels: { '1-1': { stars: 2, bestScore: 17500, clearedAt: '2026-12-17T00:00:00.000Z' } },
      },
    });
    try {
      await game.pauseClock();
      await clickTestId(game.page, 'menu-start');
      await game.waitForState('level_select');
      await game.page.locator('[data-testid="level-card-1-2"]').click();
      const states: TopState[] = ['playing'];
      await game.waitForState('playing');
      expect(states).toContain((await game.snapshot()).topState);
      expect((await game.snapshot()).levelId).toBe('1-2');
    } finally {
      await game.close();
    }
  });
});
