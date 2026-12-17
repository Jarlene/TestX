import { BASE_URL, clickTestId, expect, launchGame, test } from './helpers';

test.describe('启动与首屏加载（TC-001 / TC-002 / TC-003）', () => {
  test('TC-001 首屏加载展示进度并进入主菜单，无外部请求与未捕获异常', async ({ browser }) => {
    const game = await launchGame(browser, {
      waitMainMenu: false,
      setup: async (page) => {
        await page.route('**/assets/**', async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 120));
          await route.continue();
        });
      },
    });
    try {
      await expect(game.page.locator('[data-testid="loading-progress"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="loading-percent"]')).toContainText('%');
      await game.waitForState('main_menu');
      await expect(game.page.locator('[data-testid="menu-start"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="menu-help"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="menu-settings"]')).toBeVisible();

      const snapshot = await game.snapshot();
      expect(snapshot.topState).toBe('main_menu');
      expect(snapshot.phase).toBeNull();
      expect(snapshot.levelId).toBeNull();
      expect(snapshot.uncaughtErrorCount).toBe(0);
      expect(snapshot.saveMode).toBe('normal');
      expect(snapshot.notices).toEqual([]);
      expect(game.externalRequests).toEqual([]);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-002 首屏资源加载失败进入失败态，点击重试后恢复进入主菜单', async ({ browser }) => {
    let shouldFail = true;
    const game = await launchGame(browser, {
      waitMainMenu: false,
      setup: async (page) => {
        await page.route('**/assets/images/world-ground.svg', async (route) => {
          if (shouldFail) {
            shouldFail = false;
            await route.fulfill({ status: 500, body: 'failed' });
            return;
          }
          await route.continue();
        });
      },
    });
    try {
      const retry = game.page.locator('[data-testid="loading-retry"]');
      await expect(retry).toBeVisible();
      await expect(game.page.locator('[data-testid="loading-progress"]')).toBeHidden();

      let snapshot = await game.snapshot();
      expect(snapshot.topState).toBe('loading');
      expect(snapshot.uncaughtErrorCount).toBe(0);

      await retry.click();
      await game.waitForState('main_menu');
      await expect(game.page.locator('[data-testid="menu-start"]')).toBeVisible();
      snapshot = await game.snapshot();
      expect(snapshot.topState).toBe('main_menu');
      expect(game.externalRequests).toEqual([]);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-003 未捕获错误显示错误提示，重试与返回主菜单均可恢复', async ({ game }) => {
    // 触发真实未捕获错误。
    await game.page.evaluate(() => {
      setTimeout(() => {
        throw new Error('startup boom');
      }, 0);
    });
    const prompt = game.page.locator('[data-testid="error-prompt"]');
    await expect(prompt).toBeVisible();
    let snapshot = await game.snapshot();
    expect(snapshot.topState).toBe('main_menu');
    expect(snapshot.uncaughtErrorCount).toBe(1);

    await clickTestId(game.page, 'error-retry');
    await expect(prompt).toBeHidden();
    snapshot = await game.snapshot();
    expect(snapshot.topState).toBe('main_menu');

    await game.page.evaluate(() => {
      setTimeout(() => {
        throw new Error('startup boom again');
      }, 0);
    });
    await expect(prompt).toBeVisible();
    snapshot = await game.snapshot();
    expect(snapshot.uncaughtErrorCount).toBe(2);
    await clickTestId(game.page, 'error-home');
    await expect(prompt).toBeHidden();
    snapshot = await game.snapshot();
    expect(snapshot.topState).toBe('main_menu');
    expect(snapshot.saveMode).toBe('normal');
  });

  test('TC-004 测试构建挂载只读调试快照与测试驱动，生产地址为同源静态资源', async ({ browser }) => {
    const game = await launchGame(browser);
    try {
      const descriptors = await game.page.evaluate(() => {
        const debugDescriptor = Object.getOwnPropertyDescriptor(
          globalThis,
          '__SLINGSHOT_DEBUG_READONLY__',
        );
        const driverDescriptor = Object.getOwnPropertyDescriptor(globalThis, '__SLINGSHOT_TEST__');
        const debug = (
          globalThis as unknown as {
            __SLINGSHOT_DEBUG_READONLY__: { getSnapshot(): unknown };
          }
        ).__SLINGSHOT_DEBUG_READONLY__;
        return {
          debugWritable: debugDescriptor?.writable,
          driverWritable: driverDescriptor?.writable,
          snapshotFrozen: Object.isFrozen(debug.getSnapshot()),
        };
      });
      expect(descriptors.debugWritable).toBe(false);
      expect(descriptors.driverWritable).toBe(false);
      expect(descriptors.snapshotFrozen).toBe(true);
      expect(game.externalRequests).toEqual([]);
      expect(BASE_URL).toContain('localhost');
    } finally {
      await game.close();
    }
  });
});
