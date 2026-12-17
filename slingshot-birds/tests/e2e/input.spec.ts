import {
  clearFocus,
  clickTestId,
  expect,
  launchGame,
  openLevelFromMenu,
  pointerDragWorld,
  saveForLevel,
  test,
  worldToClient,
} from './helpers';

test.describe('键盘与指针输入路由（TC-019 / TC-020 / TC-021 / TC-022）', () => {
  test('TC-019 键盘方向键进入瞄准并调整角度力度，Backspace/Esc 取消，Enter 发射', async ({
    browser,
  }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');
      await clearFocus(game.page);

      await game.page.keyboard.press('ArrowRight');
      expect((await game.snapshot()).phase).toBe('aiming');
      await expect(game.page.locator('[data-testid="hud-keyboard-aim"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="hud-keyboard-aim"]')).toContainText(
        '角度 45° · 力度 70%',
      );

      await game.page.keyboard.press('ArrowLeft');
      await game.page.keyboard.press('ArrowUp');
      await expect(game.page.locator('[data-testid="hud-keyboard-aim"]')).toContainText(
        '角度 44° · 力度 75%',
      );

      await game.page.keyboard.press('Backspace');
      expect((await game.snapshot()).phase).toBe('ready');
      await expect(game.page.locator('[data-testid="hud-keyboard-aim"]')).toBeHidden();

      await game.page.keyboard.press('ArrowUp');
      expect((await game.snapshot()).phase).toBe('aiming');
      await game.page.keyboard.press('Escape');
      expect((await game.snapshot()).phase).toBe('ready');
      expect((await game.snapshot()).topState).toBe('playing');

      await game.page.keyboard.press('ArrowRight');
      await game.page.keyboard.press('Enter');
      expect((await game.snapshot()).phase).toBe('flying');
      await game.stepTicks(1);
      const flying = await game.snapshot();
      expect(flying.phase).toBe('flying');
      expect(flying.roundBirds).toHaveLength(1);
      expect(flying.roundBirds[0]?.birdType).toBe('red');
    } finally {
      await game.close();
    }
  });

  test('TC-020 P 与 Escape 在游玩中暂停/恢复；主菜单与暂停态忽略其他玩法输入', async ({
    browser,
  }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await clearFocus(game.page);
      await game.page.keyboard.press('p');
      await game.page.keyboard.press('ArrowRight');
      expect((await game.snapshot()).topState).toBe('main_menu');

      await openLevelFromMenu(game, '1-1');
      await clearFocus(game.page);
      await game.page.keyboard.press('p');
      await game.waitForState('paused');
      await expect(game.page.locator('[data-testid="pause-resume"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="hud-keyboard-aim"]')).toBeHidden();

      await clearFocus(game.page);
      await game.page.keyboard.press('ArrowRight');
      expect((await game.snapshot()).phase).toBe('ready');

      await game.page.keyboard.press('p');
      await game.waitForState('playing');

      await game.page.keyboard.press('Escape');
      await game.waitForState('paused');
      await clearFocus(game.page);
      await game.page.keyboard.press('Escape');
      await game.waitForState('playing');
      expect((await game.snapshot()).phase).toBe('ready');
    } finally {
      await game.close();
    }
  });

  test('TC-021 指针命中判定、指针取消与键盘瞄准互斥，暂停态指针输入被忽略', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('1-1') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '1-1');

      const outside = await worldToClient(game.page, { x: 10, y: 10 });
      await game.page.mouse.move(outside.x, outside.y);
      await game.page.mouse.down();
      await game.page.mouse.up();
      expect((await game.snapshot()).phase).toBe('ready');

      const bird = await worldToClient(game.page, { x: 2.5, y: 4.5 });
      const drag = await worldToClient(game.page, { x: 1.2, y: 4.2 });
      await game.page.mouse.move(bird.x, bird.y);
      await game.page.mouse.down();
      await game.page.mouse.move(drag.x, drag.y);
      expect((await game.snapshot()).phase).toBe('aiming');
      await game.page.evaluate(() => {
        window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }));
      });
      expect((await game.snapshot()).phase).toBe('ready');
      await game.page.mouse.up();

      await clearFocus(game.page);
      await game.page.keyboard.press('ArrowRight');
      expect((await game.snapshot()).phase).toBe('aiming');
      await game.page.mouse.move(bird.x, bird.y);
      await game.page.mouse.down();
      await game.page.mouse.move(drag.x, drag.y);
      await game.page.mouse.up();
      const mixed = await game.snapshot();
      expect(mixed.phase).toBe('aiming');
      expect(mixed.roundBirds).toEqual([]);
      await expect(game.page.locator('[data-testid="hud-keyboard-aim"]')).toBeVisible();

      await clickTestId(game.page, 'hud-pause');
      await game.waitForState('paused');
      await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 1.2, y: 4.2 });
      expect((await game.snapshot()).topState).toBe('paused');
      expect((await game.snapshot()).roundBirds).toEqual([]);
    } finally {
      await game.close();
    }
  });

  test('TC-022 飞行中按空格键触发黄鸟冲刺技能，重复触发不再叠加', async ({ browser }) => {
    const game = await launchGame(browser, { save: saveForLevel('2-3') });
    try {
      await game.pauseClock();
      await openLevelFromMenu(game, '2-3');
      await clearFocus(game.page);
      await game.page.keyboard.press('ArrowRight');
      await game.page.keyboard.press('Enter');
      await game.stepTicks(3);
      const before = await game.snapshot();
      expect(before.phase).toBe('flying');
      const speedBefore = Math.hypot(
        before.roundBirds[0]?.velocity.x ?? 0,
        before.roundBirds[0]?.velocity.y ?? 0,
      );

      await clearFocus(game.page);
      await game.page.keyboard.press('Space');
      await game.stepTicks(1);
      const after = await game.snapshot();
      expect(after.roundBirds[0]?.abilityUsed).toBe(true);
      const speedAfter = Math.hypot(
        after.roundBirds[0]?.velocity.x ?? 0,
        after.roundBirds[0]?.velocity.y ?? 0,
      );
      expect(speedAfter).toBeGreaterThan(speedBefore);

      await game.page.keyboard.press('Space');
      await game.stepTicks(1);
      const again = await game.snapshot();
      expect(again.roundBirds[0]?.abilityUsed).toBe(true);
      const speedAgain = Math.hypot(
        again.roundBirds[0]?.velocity.x ?? 0,
        again.roundBirds[0]?.velocity.y ?? 0,
      );
      expect(speedAgain).toBeLessThanOrEqual(speedAfter + 0.001);
    } finally {
      await game.close();
    }
  });
});
