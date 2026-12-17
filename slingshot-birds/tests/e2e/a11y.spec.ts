import {
  clearFocus,
  clickTestId,
  expect,
  launchGame,
  openLevelFromMenu,
  saveForLevel,
  test,
} from './helpers';

test.describe('可访问性与键盘操作（TC-032 / TC-033 / TC-034 / TC-035）', () => {
  test('TC-032 语义结构、可访问名称与状态实时区域', async ({ browser }) => {
    const game = await launchGame(browser);
    try {
      await expect(game.page.locator('.main-menu-view__title')).toContainText('弹弓小鸟');
      await expect(game.page.locator('[data-testid="menu-start"]')).toHaveRole('button');
      await expect(game.page.locator('[data-testid="menu-start"]')).toHaveText('开始游戏');
      await expect(game.page.locator('#game-canvas')).toHaveCount(1);

      const progress = game.page.locator('[data-testid="loading-progress"]');
      await expect(progress).toHaveAttribute('role', 'progressbar');
      await expect(progress).toHaveAttribute('aria-valuemin', '0');
      await expect(progress).toHaveAttribute('aria-valuemax', '100');
      await expect(game.page.locator('[data-testid="loading-percent"]')).toHaveAttribute(
        'aria-live',
        'polite',
      );

      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      const settingsDialog = game.page.locator('.settings-view');
      await expect(settingsDialog).toHaveAttribute('role', 'dialog');
      await expect(settingsDialog).toHaveAttribute('aria-modal', 'true');
      await expect(settingsDialog).toHaveAttribute('aria-labelledby', 'settings-view-title');
      await clickTestId(game.page, 'settings-back');
      await game.waitForState('main_menu');

      await clickTestId(game.page, 'menu-help');
      await game.waitForState('help');
      const helpDialog = game.page.locator('.help-view');
      await expect(helpDialog).toHaveAttribute('role', 'dialog');
      await expect(helpDialog).toHaveAttribute('aria-modal', 'true');
      await expect(helpDialog).toHaveAttribute('aria-labelledby', 'help-view-title');
      await expect(game.page.locator('[data-testid="help-section-scoring"]')).toContainText(
        '剩余小鸟',
      );
    } finally {
      await game.close();
    }
  });

  test('TC-033 退出确认对话框具备焦点陷阱、Escape 取消与焦点返回', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await clickTestId(game.page, 'hud-pause');
      await game.waitForState('paused');
      await clickTestId(game.page, 'pause-exit');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeVisible();

      const activeTestId = () =>
        game.page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
      expect(await activeTestId()).toBe('dialog-cancel');
      await game.page.keyboard.press('Tab');
      expect(await activeTestId()).toBe('dialog-confirm');
      await game.page.keyboard.press('Tab');
      expect(await activeTestId()).toBe('dialog-cancel');

      await game.page.keyboard.press('Escape');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeHidden();
      expect((await game.snapshot()).topState).toBe('paused');
      expect(await activeTestId()).toBe('pause-exit');
    } finally {
      await game.close();
    }
  });

  test('TC-034 移动端触控目标不小于 44px 且键盘焦点轮廓可见', async ({ browser }) => {
    const game = await launchGame(browser);
    try {
      for (const testId of ['menu-start', 'menu-help', 'menu-settings']) {
        const box = await game.page.locator(`[data-testid="${testId}"]`).boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      }
      await clearFocus(game.page);
      await game.page.keyboard.press('Tab');
      const focusStyle = await game.page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        if (!element) {
          return null;
        }
        const style = window.getComputedStyle(element);
        return {
          testId: element.getAttribute('data-testid'),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
        };
      });
      expect(focusStyle?.testId).toBe('menu-start');
      expect(focusStyle?.outlineStyle).not.toBe('none');
      expect(Number.parseFloat(focusStyle?.outlineWidth ?? '0')).toBeGreaterThanOrEqual(2);

      await clickTestId(game.page, 'menu-start');
      await game.waitForState('level_select');
      const cardBox = await game.page.locator('[data-testid="level-card-1-1"]').boundingBox();
      expect(cardBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      await clickTestId(game.page, 'level-select-back');
      await game.waitForState('main_menu');
    } finally {
      await game.close();
    }
  });

  test('TC-035 键盘可激活主菜单按钮；错误提示为 alertdialog 并聚焦重试按钮', async ({
    browser,
  }) => {
    const game = await launchGame(browser);
    try {
      const start = game.page.locator('[data-testid="menu-start"]');
      await start.focus();
      await game.page.keyboard.press('Enter');
      await game.waitForState('level_select');
      expect((await game.snapshot()).topState).toBe('level_select');
      await clickTestId(game.page, 'level-select-back');
      await game.waitForState('main_menu');

      await game.page.evaluate(() => {
        setTimeout(() => {
          throw new Error('a11y boom');
        }, 0);
      });
      const prompt = game.page.locator('[data-testid="error-prompt"]');
      await expect(prompt).toBeVisible();
      await expect(prompt).toHaveAttribute('role', 'alertdialog');
      await expect(prompt).toHaveAttribute('aria-modal', 'true');
      expect(
        await game.page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
      ).toBe('error-retry');
      await expect(game.page.locator('[data-testid="error-home"]')).toBeVisible();
      await clickTestId(game.page, 'error-home');
      await expect(prompt).toBeHidden();
      await game.waitForState('main_menu');
    } finally {
      await game.close();
    }
  });

  test('TC-036 提示条、竖屏遮罩与引导容器暴露状态/区域语义', async ({ browser }) => {
    const game = await launchGame(browser, {
      rawSave: JSON.stringify({
        schemaVersion: 2,
        unlockedLevelId: '1-1',
        levels: {},
        settings: {},
        tutorial: {},
      }),
    });
    try {
      const notice = game.page.locator('[data-testid="notice-view"]');
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute('role', 'status');
      await expect(notice).toHaveAttribute('aria-live', 'polite');
      await expect(game.page.locator('[data-testid="notice-text"]')).toContainText(
        '存档版本不兼容',
      );
    } finally {
      await game.close();
    }

    const tutorialGame = await launchGame(browser, {
      save: { unlockedLevelId: '1-1', tutorial: { introSeen: false, abilityTipsSeen: [] } },
    });
    try {
      await tutorialGame.pauseClock();
      await openLevelFromMenu(tutorialGame, '1-1');
      const tutorial = tutorialGame.page.locator('[data-testid="tutorial-view"]');
      await expect(tutorial).toHaveAttribute('role', 'region');
      await expect(tutorialGame.page.locator('[data-testid="tutorial-text"]')).toHaveAttribute(
        'aria-live',
        'polite',
      );
    } finally {
      await tutorialGame.close();
    }

    const portraitGame = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await portraitGame.pauseClock();
      await openLevelFromMenu(portraitGame, '1-1');
      await portraitGame.page.setViewportSize({ width: 390, height: 844 });
      const portrait = portraitGame.page.locator('[data-testid="portrait-view"]');
      await expect(portrait).toBeVisible();
      await expect(portrait).toHaveAttribute('role', 'status');
      await expect(portraitGame.page.locator('[data-testid="portrait-prompt"]')).toContainText(
        '横屏',
      );
    } finally {
      await portraitGame.close();
    }
  });
});
