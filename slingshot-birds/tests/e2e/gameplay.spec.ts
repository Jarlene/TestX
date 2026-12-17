import {
  clickTestId,
  driveUntilTopState,
  expect,
  launchGame,
  openLevelFromMenu,
  pointerDragWorld,
  pointerTapWorld,
  runPlaythrough,
  saveForLevel,
  test,
  worldToClient,
} from './helpers';

test.describe('核心玩法与物理交互（TC-012 / TC-013 / TC-014）', () => {
  test('TC-012 指针拖拽只在命中弹弓小鸟时进入瞄准，松手后发射并进入飞行', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await expect(game.page.locator('[data-testid="hud-score"]')).toHaveText('0');

      const miss = await worldToClient(game.page, { x: 10, y: 10 });
      await game.page.mouse.move(miss.x, miss.y);
      await game.page.mouse.down();
      await game.page.mouse.up();
      expect((await game.snapshot()).phase).toBe('ready');

      const bird = await worldToClient(game.page, { x: 2.5, y: 4.5 });
      const drag = await worldToClient(game.page, { x: 0.9, y: 4.5 });
      await game.page.mouse.move(bird.x, bird.y);
      await game.page.mouse.down();
      await game.page.mouse.move(drag.x, drag.y);
      expect((await game.snapshot()).phase).toBe('aiming');
      await game.page.mouse.up();

      const afterRelease = await game.snapshot();
      expect(afterRelease.phase).toBe('flying');
      expect(afterRelease.roundBirds).toHaveLength(1);
      expect(afterRelease.roundBirds[0]?.birdType).toBe('red');
      expect(afterRelease.birdQueue).toEqual(['red', 'red']);

      await game.stepTicks(3);
      const flying = await game.snapshot();
      expect(flying.phase).toBe('flying');
      expect(flying.roundBirds[0]?.position.x).not.toBeCloseTo(0.9, 1);
      expect(game.externalRequests).toEqual([]);
      expect(game.pageErrors).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-013 完整通关 1-1 后关卡完成界面、计分明细与分数一致', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      const snapshot = await runPlaythrough(game, '1-1');
      expect(snapshot.topState).toBe('level_complete');
      expect(snapshot.pigs.every((pig) => pig.state === 'defeated')).toBe(true);
      expect(snapshot.roundBirds).toEqual([]);
      await expect(game.page.locator('[data-testid="complete-title"]')).toBeVisible();
      const finalScore = Number(
        await game.page.locator('[data-testid="complete-final-score"]').textContent(),
      );
      const pigScore = Number(
        await game.page.locator('[data-testid="complete-pig-score"]').textContent(),
      );
      const blockScore = Number(
        await game.page.locator('[data-testid="complete-block-score"]').textContent(),
      );
      const remainingScore = Number(
        await game.page.locator('[data-testid="complete-remaining-bird-score"]').textContent(),
      );
      expect(pigScore).toBeGreaterThanOrEqual(5000);
      expect(finalScore).toBe(pigScore + blockScore + remainingScore);
      expect(finalScore).toBeGreaterThanOrEqual(10000);
      await expect(game.page.locator('[data-testid="complete-stars"]')).toContainText('3 星');
    } finally {
      await game.close();
    }
  });

  test('TC-014 飞行中点击屏幕触发黄鸟冲刺技能，速度提升并标记 abilityUsed', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('2-3') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '2-3');
      await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 0.8, y: 4.5 });
      await game.stepTicks(3);
      const before = await game.snapshot();
      expect(before.phase).toBe('flying');
      const birdBefore = before.roundBirds[0];
      expect(birdBefore?.birdType).toBe('chuck');
      expect(birdBefore?.abilityUsed).toBe(false);
      const speedBefore = Math.hypot(birdBefore?.velocity.x ?? 0, birdBefore?.velocity.y ?? 0);

      await pointerTapWorld(game.page, { x: 10, y: 6 });
      await game.stepTicks(1);
      const after = await game.snapshot();
      const birdAfter = after.roundBirds[0];
      expect(birdAfter?.abilityUsed).toBe(true);
      const speedAfter = Math.hypot(birdAfter?.velocity.x ?? 0, birdAfter?.velocity.y ?? 0);
      expect(speedAfter).toBeGreaterThan(speedBefore);
    } finally {
      await game.close();
    }
  });
});

test.describe('自动暂停与错误恢复（TC-015 / TC-016 / TC-017）', () => {
  test('TC-015 visibilitychange 隐藏时自动暂停，恢复可见保持暂停且可继续', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await game.stepTicks(4);
      expect((await game.snapshot()).topState).toBe('playing');

      await game.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await game.waitForState('paused');
      await expect(game.page.locator('[data-testid="pause-resume"]')).toBeVisible();

      await game.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect((await game.snapshot()).topState).toBe('paused');

      await clickTestId(game.page, 'pause-resume');
      await game.waitForState('playing');
    } finally {
      await game.close();
    }
  });

  test('TC-016 竖屏游玩时自动暂停并显示遮罩，转横屏后保持暂停且遮罩消失', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await game.stepTicks(4);

      await game.page.setViewportSize({ width: 390, height: 844 });
      await game.waitForState('paused');
      await expect(game.page.locator('[data-testid="portrait-view"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="portrait-prompt"]')).toBeVisible();

      await game.page.setViewportSize({ width: 1280, height: 720 });
      await expect(game.page.locator('[data-testid="portrait-view"]')).toBeHidden();
      expect((await game.snapshot()).topState).toBe('paused');
      await clickTestId(game.page, 'pause-resume');
      await game.waitForState('playing');
    } finally {
      await game.close();
    }
  });

  test('TC-017 游玩中未捕获错误显示错误提示，重试重建关卡、返回主菜单可恢复', async ({
    browser,
  }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 0.9, y: 4.5 });
      await game.stepTicks(5);
      expect((await game.snapshot()).phase).toBe('flying');

      await game.page.evaluate(() => {
        setTimeout(() => {
          throw new Error('gameplay boom');
        }, 0);
      });
      const errorPrompt = game.page.locator('[data-testid="error-prompt"]');
      await expect(errorPrompt).toBeVisible();
      let snapshot = await game.snapshot();
      expect(snapshot.topState).toBe('playing');
      expect(snapshot.uncaughtErrorCount).toBe(1);

      await clickTestId(game.page, 'error-retry');
      await expect(errorPrompt).toBeHidden();
      snapshot = await game.snapshot();
      expect(snapshot.topState).toBe('playing');
      expect(snapshot.phase).toBe('ready');
      expect(snapshot.score).toBe(0);

      await game.page.evaluate(() => {
        setTimeout(() => {
          throw new Error('gameplay boom 2');
        }, 0);
      });
      await expect(errorPrompt).toBeVisible();
      await clickTestId(game.page, 'error-home');
      await expect(errorPrompt).toBeHidden();
      await game.waitForState('main_menu');
      expect((await game.snapshot()).levelId).toBeNull();
    } finally {
      await game.close();
    }
  });

  test('TC-018 蓝鸟飞行中触发分裂生成两只克隆，并受最大活动弹丸上限约束', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('2-3') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '2-3');
      await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 2.1, y: 4.5 });
      let snapshot = await game.snapshot();
      let guard = 0;
      while (
        !(snapshot.phase === 'ready' && snapshot.birdQueue.length === 1) &&
        snapshot.topState === 'playing' &&
        guard < 60
      ) {
        await game.stepTicks(10);
        snapshot = await game.snapshot();
        guard += 1;
      }
      expect(snapshot.phase).toBe('ready');
      expect(snapshot.birdQueue).toEqual(['blues']);

      await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 0.8, y: 4.5 });
      await game.stepTicks(3);
      await pointerTapWorld(game.page, { x: 10, y: 6 });
      await game.stepTicks(1);
      snapshot = await game.snapshot();
      expect(snapshot.roundBirds).toHaveLength(3);
      expect(snapshot.roundBirds.every((bird) => bird.birdType === 'blues')).toBe(true);
      expect(snapshot.roundBirds.filter((bird) => bird.isClone)).toHaveLength(2);
      expect(
        snapshot.roundBirds.filter((bird) => bird.isClone).every((bird) => bird.abilityUsed),
      ).toBe(true);
      const final = await driveUntilTopState(game, ['level_complete', 'level_failed'], {
        maxTicks: 1200,
      });
      expect(['playing', 'level_complete', 'level_failed']).toContain(final.topState);
    } finally {
      await game.close();
    }
  });
});
