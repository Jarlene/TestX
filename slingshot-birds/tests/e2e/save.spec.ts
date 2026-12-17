import type { Page } from '@playwright/test';
import {
  clickTestId,
  CORRUPT_SAVE_KEY,
  expect,
  launchGame,
  SAVE_KEY,
  setRangeValue,
  test,
} from './helpers';

interface StoredSave {
  schemaVersion: number;
  unlockedLevelId: string;
  levels: Record<string, unknown>;
  settings: {
    masterVolume: number;
    musicVolume: number;
    sfxVolume: number;
    muted: boolean;
    trajectoryPreview: boolean;
  };
  tutorial: { introSeen: boolean; abilityTipsSeen: string[] };
}

async function readLocalStorage(game: { page: Page }, key: string): Promise<string | null> {
  return game.page.evaluate((storageKey) => window.localStorage.getItem(storageKey), key);
}

test.describe('本地存档与降级策略（TC-023 / TC-024 / TC-025 / TC-026）', () => {
  test('TC-023 首次无存档启动不写入存档，修改设置写入完整 SaveData 且删除后可恢复默认', async ({
    browser,
  }) => {
    const game = await launchGame(browser);
    try {
      expect(await readLocalStorage(game, SAVE_KEY)).toBeNull();
      let snapshot = await game.snapshot();
      expect(snapshot.saveMode).toBe('normal');
      expect(snapshot.saveRaw).toBeUndefined();

      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await setRangeValue(game.page, 'settings-master-volume', 50);
      await game.page.locator('[data-testid="settings-muted"]').check();
      await game.page.locator('[data-testid="settings-trajectory-preview"]').uncheck();

      const raw = await readLocalStorage(game, SAVE_KEY);
      expect(raw).not.toBeNull();
      const saved = JSON.parse(raw as string) as StoredSave;
      expect(Object.keys(saved).sort()).toEqual([
        'levels',
        'schemaVersion',
        'settings',
        'tutorial',
        'unlockedLevelId',
      ]);
      expect(saved.schemaVersion).toBe(1);
      expect(saved.unlockedLevelId).toBe('1-1');
      expect(saved.levels).toEqual({});
      expect(saved.settings).toEqual({
        masterVolume: 50,
        musicVolume: 60,
        sfxVolume: 80,
        muted: true,
        trajectoryPreview: false,
      });
      expect(saved.tutorial).toBeDefined();

      snapshot = await game.snapshot();
      expect(snapshot.settings).toEqual(saved.settings);
      expect(snapshot.saveRaw).toBe(raw);

      await clickTestId(game.page, 'settings-back');
      await game.waitForState('main_menu');
      await game.page.reload({ waitUntil: 'domcontentloaded' });
      await game.waitForState('main_menu');
      const restored = await game.snapshot();
      expect(restored.settings).toEqual(saved.settings);
      expect(restored.saveMode).toBe('normal');

      await game.page.evaluate(() => window.localStorage.clear());
      await game.page.reload({ waitUntil: 'domcontentloaded' });
      await game.waitForState('main_menu');
      expect((await game.snapshot()).settings).toEqual({
        masterVolume: 80,
        musicVolume: 60,
        sfxVolume: 80,
        muted: false,
        trajectoryPreview: true,
      });
    } finally {
      await game.close();
    }
  });

  test('TC-024 设置与静音跨刷新持久化并在设置界面回显', async ({ browser }) => {
    const game = await launchGame(browser, {
      save: { settings: { masterVolume: 70, musicVolume: 40, sfxVolume: 50, muted: false } },
    });
    try {
      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await setRangeValue(game.page, 'settings-music-volume', 20);
      await setRangeValue(game.page, 'settings-sfx-volume', 90);
      await game.page.locator('[data-testid="settings-muted"]').check();
      await game.page.locator('[data-testid="settings-trajectory-preview"]').uncheck();
      await expect(game.page.locator('[data-testid="settings-music-volume-value"]')).toHaveText(
        '20',
      );
      await expect(game.page.locator('[data-testid="settings-sfx-volume-value"]')).toHaveText('90');

      await game.page.reload({ waitUntil: 'domcontentloaded' });
      await game.waitForState('main_menu');
      const restored = await game.snapshot();
      expect(restored.settings.musicVolume).toBe(20);
      expect(restored.settings.sfxVolume).toBe(90);
      expect(restored.settings.muted).toBe(true);
      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await expect(game.page.locator('[data-testid="settings-music-volume"]')).toHaveValue('20');
      await expect(game.page.locator('[data-testid="settings-sfx-volume"]')).toHaveValue('90');
      await expect(game.page.locator('[data-testid="settings-muted"]')).toBeChecked();
    } finally {
      await game.close();
    }
  });

  test('TC-025 损坏存档会被备份并重置为默认合法存档', async ({ browser }) => {
    const corrupt = '{"schemaVersion":1,"levels":broken';
    const game = await launchGame(browser, { rawSave: corrupt });
    try {
      const mainRaw = await readLocalStorage(game, SAVE_KEY);
      expect(mainRaw).not.toBeNull();
      const saved = JSON.parse(mainRaw as string) as StoredSave;
      expect(saved.schemaVersion).toBe(1);
      expect(saved.unlockedLevelId).toBe('1-1');
      expect(saved.levels).toEqual({});
      expect(saved.settings.masterVolume).toBe(80);
      expect(saved.tutorial.introSeen).toBe(false);

      expect(await readLocalStorage(game, CORRUPT_SAVE_KEY)).toBe(corrupt);
      const snapshot = await game.snapshot();
      expect(snapshot.topState).toBe('main_menu');
      expect(snapshot.saveMode).toBe('normal');
      expect(snapshot.uncaughtErrorCount).toBe(0);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-026 不兼容版本存档进入只读模式并提示，进度写入被跳过', async ({ browser }) => {
    const futureSave = JSON.stringify({
      schemaVersion: 2,
      unlockedLevelId: '3-4',
      levels: {},
      settings: {},
      tutorial: {},
    });
    const game = await launchGame(browser, { rawSave: futureSave });
    try {
      const snapshot = await game.snapshot();
      expect(snapshot.saveMode).toBe('readonly');
      expect(snapshot.notices).toContain('notice.versionIncompatible');
      await expect(game.page.locator('[data-testid="notice-view"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="notice-text"]')).toContainText(
        '存档版本不兼容',
      );

      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await game.page.locator('[data-testid="settings-muted"]').check();
      expect(await readLocalStorage(game, SAVE_KEY)).toBe(futureSave);
      const after = await game.snapshot();
      expect(after.saveMode).toBe('readonly');
      expect(after.saveRaw).toBe(futureSave);
      expect(game.externalRequests).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-027 存储写入失败进入 degraded 并提示，后续写入跳过且游戏不崩溃', async ({ browser }) => {
    const initScript = `
      (() => {
        const originalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === 'slingshot-birds-save') {
            throw new Error('quota exceeded');
          }
          return originalSetItem.call(this, key, value);
        };
      })();
    `;
    const game = await launchGame(browser, { initScript });
    try {
      await expect(game.page.locator('[data-testid="menu-start"]')).toBeVisible();
      let snapshot = await game.snapshot();
      expect(snapshot.saveMode).toBe('normal');

      await clickTestId(game.page, 'menu-settings');
      await game.waitForState('settings');
      await game.page.locator('[data-testid="settings-muted"]').check();
      await expect(game.page.locator('[data-testid="notice-view"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="notice-text"]')).toContainText(
        '本地存储不可用',
      );

      snapshot = await game.snapshot();
      expect(snapshot.saveMode).toBe('degraded');
      expect(snapshot.notices).toContain('notice.storageUnavailable');
      expect(snapshot.settings.muted).toBe(true);
      expect(snapshot.saveRaw).toBeUndefined();

      await setRangeValue(game.page, 'settings-master-volume', 30);
      expect((await game.snapshot()).settings.masterVolume).toBe(30);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });
});
