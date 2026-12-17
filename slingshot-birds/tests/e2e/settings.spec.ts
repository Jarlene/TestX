import { clickTestId, expect, launchGame, SAVE_KEY, setRangeValue, test } from './helpers';

test.describe('设置与帮助界面（TC-028 / TC-029 / TC-030 / TC-031）', () => {
  test('TC-028 主菜单打开设置：音量滑块、静音与轨迹预览回显并写入存档后返回主菜单', async ({
    browser,
  }) => {
    const game = await launchGame(browser);
    try {
      await expect(game.page.locator('[data-testid="menu-settings"]')).toBeVisible();
      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await expect(game.page.locator('[data-testid="settings-master-volume-value"]')).toHaveText(
        '80',
      );
      await expect(game.page.locator('[data-testid="settings-music-volume-value"]')).toHaveText(
        '60',
      );
      await expect(game.page.locator('[data-testid="settings-sfx-volume-value"]')).toHaveText('80');

      await setRangeValue(game.page, 'settings-master-volume', 70);
      await setRangeValue(game.page, 'settings-music-volume', 40);
      await setRangeValue(game.page, 'settings-sfx-volume', 90);
      await game.page.locator('[data-testid="settings-muted"]').check();
      await game.page.locator('[data-testid="settings-trajectory-preview"]').uncheck();

      await expect(game.page.locator('[data-testid="settings-master-volume-value"]')).toHaveText(
        '70',
      );
      await expect(game.page.locator('[data-testid="settings-music-volume-value"]')).toHaveText(
        '40',
      );
      await expect(game.page.locator('[data-testid="settings-sfx-volume-value"]')).toHaveText('90');
      const snapshot = await game.snapshot();
      expect(snapshot.settings).toEqual({
        masterVolume: 70,
        musicVolume: 40,
        sfxVolume: 90,
        muted: true,
        trajectoryPreview: false,
      });
      const raw = await game.page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
      const saved = JSON.parse(raw as string) as { settings: Record<string, unknown> };
      expect(saved.settings).toEqual(snapshot.settings);

      await clickTestId(game.page, 'settings-back');
      await game.waitForState('main_menu');
      expect(game.externalRequests).toEqual([]);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-029 帮助页包含全部说明章节；关卡选择打开设置与帮助均返回关卡选择', async ({
    browser,
  }) => {
    const game = await launchGame(browser);
    try {
      await clickTestId(game.page, 'menu-help');
      await game.waitForState('help');
      await expect(game.page.locator('[data-testid="help-title"]')).toContainText('玩法说明');
      for (const section of ['controls', 'birds', 'entities', 'scoring', 'pause']) {
        await expect(game.page.locator(`[data-testid="help-section-${section}"]`)).toBeVisible();
      }
      await clickTestId(game.page, 'help-back');
      await game.waitForState('main_menu');

      await clickTestId(game.page, 'menu-start');
      await game.waitForState('level_select');
      await clickTestId(game.page, 'level-select-settings');
      await game.waitForState('settings');
      await clickTestId(game.page, 'settings-back');
      await game.waitForState('level_select');

      await clickTestId(game.page, 'level-select-help');
      await game.waitForState('help');
      await clickTestId(game.page, 'help-back');
      await game.waitForState('level_select');
      expect((await game.snapshot()).topState).toBe('level_select');
    } finally {
      await game.close();
    }
  });

  test('TC-030 设置页重置进度：取消不生效，确认后保持 settings/returnState 并在返回时回到关卡选择', async ({
    browser,
  }) => {
    const game = await launchGame(browser, {
      save: {
        unlockedLevelId: '1-2',
        levels: { '1-1': { stars: 2, bestScore: 15000, clearedAt: '2026-12-17T00:00:00.000Z' } },
      },
    });
    try {
      await clickTestId(game.page, 'menu-start');
      await game.waitForState('level_select');
      await clickTestId(game.page, 'level-select-settings');
      await game.waitForState('settings');

      await clickTestId(game.page, 'settings-reset');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeVisible();
      await clickTestId(game.page, 'dialog-cancel');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeHidden();
      expect((await game.snapshot()).topState).toBe('settings');
      let raw = await game.page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
      expect(JSON.parse(raw as string).unlockedLevelId).toBe('1-2');

      await clickTestId(game.page, 'settings-reset');
      await clickTestId(game.page, 'dialog-confirm');
      await expect(game.page.locator('[data-testid="dialog-view"]')).toBeHidden();
      const afterConfirm = await game.snapshot();
      expect(afterConfirm.topState).toBe('settings');
      expect(game.externalRequests).toEqual([]);

      await clickTestId(game.page, 'settings-back');
      await game.waitForState('level_select');
      await expect(game.page.locator('[data-testid="level-card-1-2"]')).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      raw = await game.page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
      const saved = JSON.parse(raw as string) as { unlockedLevelId: string; levels: unknown };
      expect(saved.unlockedLevelId).toBe('1-1');
      expect(saved.levels).toEqual({});
    } finally {
      await game.close();
    }
  });

  test('TC-031 设置页全屏按钮可见/可点击且不产生未捕获异常，控件具备关联标签', async ({
    browser,
  }) => {
    const game = await launchGame(browser);
    try {
      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await expect(game.page.locator('[data-testid="settings-fullscreen"]')).toHaveCount(1);
      const fullscreen = game.page.locator('[data-testid="settings-fullscreen"]');
      if (await fullscreen.isVisible()) {
        await fullscreen.click();
      }
      for (const testId of [
        'settings-master-volume',
        'settings-music-volume',
        'settings-sfx-volume',
      ]) {
        const input = game.page.locator(`[data-testid="${testId}"]`);
        await expect(input).toHaveAttribute('aria-label', /.+/);
        await expect(input).toHaveAttribute('max', '100');
        await expect(input).toHaveAttribute('min', '0');
      }
      await expect(game.page.locator('[data-testid="settings-muted"]')).toHaveAttribute(
        'type',
        'checkbox',
      );
      await expect(game.page.locator('[data-testid="settings-reset"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="settings-back"]')).toBeVisible();
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });
});
