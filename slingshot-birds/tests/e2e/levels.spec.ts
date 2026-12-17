import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  abilityTipsSeenAll,
  clearFocus,
  clickTestId,
  driveUntilTopState,
  executePlaythroughInputs,
  expect,
  launchGame,
  loadPlaythrough,
  saveForLevel,
  SAVE_KEY,
  test,
} from './helpers';
import type { LevelId } from '../../src/core/levelOrder';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = resolve(HERE, '..', '..', 'reports', 'playthroughs.json');

const LEVEL_IDS: readonly LevelId[] = [
  '1-1',
  '1-2',
  '1-3',
  '1-4',
  '2-1',
  '2-2',
  '2-3',
  '2-4',
  '3-1',
  '3-2',
  '3-3',
  '3-4',
];

interface PlaythroughRecord {
  readonly levelId: LevelId;
  readonly browser: string;
  readonly topState: string;
  readonly stars: number;
  readonly score: number;
  readonly externalRequests: number;
  readonly pageErrors: readonly string[];
  readonly passed: boolean;
}

const records: PlaythroughRecord[] = [];

test.describe.configure({ mode: 'serial' });

test.afterAll(() => {
  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
});

for (const levelId of LEVEL_IDS) {
  test(`TC-039/TC-040 真实输入通关 ${levelId}：level_complete、星级达标、外部请求为 0 且无未捕获异常`, async ({
    browser,
  }, testInfo) => {
    const playthrough = loadPlaythrough(levelId);
    expect(playthrough.levelId).toBe(levelId);
    expect(playthrough.expect.result).toBe('level_complete');
    expect(playthrough.expect.starsAtLeast).toBeGreaterThanOrEqual(1);
    expect(playthrough.inputs.length).toBeGreaterThanOrEqual(3);
    expect(
      playthrough.inputs.every((input) => input.type === 'pointer' || input.type === 'keyboard'),
    ).toBe(true);

    const game = await launchGame(browser, {
      save: saveForLevel(levelId, {
        tutorial: { introSeen: true, abilityTipsSeen: abilityTipsSeenAll() },
      }),
    });
    try {
      await game.pauseClock();
      await clickTestId(game.page, 'menu-start');
      await game.waitForState('level_select');
      await game.page.locator(`[data-testid="level-card-${levelId}"]`).click();
      await game.waitForState('playing');
      await clearFocus(game.page);

      await executePlaythroughInputs(game, playthrough.inputs);
      const snapshot = await driveUntilTopState(game, ['level_complete', 'level_failed'], {
        chunkTicks: 20,
        maxTicks: 1800,
      });

      expect(snapshot.topState).toBe('level_complete');
      expect(snapshot.levelId).toBe(levelId);
      expect(snapshot.uncaughtErrorCount).toBe(0);
      expect(game.pageErrors).toEqual([]);
      expect(game.externalRequests).toEqual([]);

      const saveRaw =
        snapshot.saveRaw ??
        (await game.page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY));
      const saved = JSON.parse(saveRaw as string) as {
        unlockedLevelId: string;
        levels: Record<string, { stars: number; bestScore: number }>;
      };
      const record = saved.levels[levelId];
      expect(record, `关卡 ${levelId} 应写入通关记录`).toBeDefined();
      expect(record?.stars ?? 0).toBeGreaterThanOrEqual(playthrough.expect.starsAtLeast);
      expect(record?.bestScore ?? 0).toBeGreaterThan(0);
      expect(saved.unlockedLevelId).toBeDefined();

      await expect(game.page.locator('[data-testid="complete-title"]')).toBeVisible();
      await expect(game.page.locator('[data-testid="complete-stars"]')).toContainText(
        `${record?.stars ?? 0} 星`,
      );

      records.push({
        levelId,
        browser: testInfo.project.name,
        topState: snapshot.topState,
        stars: record?.stars ?? 0,
        score: record?.bestScore ?? 0,
        externalRequests: game.externalRequests.length,
        pageErrors: [...game.pageErrors],
        passed: true,
      });
    } finally {
      await game.close();
    }
  });
}
