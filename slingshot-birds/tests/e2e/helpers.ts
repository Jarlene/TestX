import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DebugSnapshot, TestDriver } from '../../src/app/DebugPort';
import type { SaveData, Settings } from '../../src/app/GameSession';
import type { LevelId } from '../../src/core/levelOrder';
import type { BirdTypeId, TopState } from '../../src/core/types';

export const BASE_URL = 'http://localhost:4173';
export const SAVE_KEY = 'slingshot-birds-save';
export const CORRUPT_SAVE_KEY = 'slingshot-birds-save-corrupt';
export const WORLD_WIDTH = 20;
export const WORLD_HEIGHT = 12;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface SaveSeed {
  readonly schemaVersion?: number;
  readonly unlockedLevelId?: LevelId;
  readonly levels?: SaveData['levels'];
  readonly settings?: Partial<Settings>;
  readonly tutorial?: Partial<SaveData['tutorial']>;
}

export interface GameFixtureOptions {
  readonly viewport?: { readonly width: number; readonly height: number };
  readonly save?: SaveSeed | null;
  readonly rawSave?: string | null;
  readonly initScript?: string;
  readonly waitMainMenu?: boolean;
  readonly url?: string;
  readonly setup?: (page: Page) => Promise<void>;
}

export interface GameSession {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly externalRequests: string[];
  readonly pageErrors: string[];
  readonly consoleErrors: string[];
  snapshot(): Promise<DebugSnapshot>;
  pauseClock(): Promise<void>;
  stepTicks(n: number): Promise<void>;
  resumeClock(): Promise<void>;
  waitForState(state: TopState, timeoutMs?: number): Promise<void>;
  waitForMenu(): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_SETTINGS: Settings = {
  masterVolume: 80,
  musicVolume: 60,
  sfxVolume: 80,
  muted: false,
  trajectoryPreview: true,
};

export function buildSave(seed: SaveSeed = {}): SaveData {
  return {
    schemaVersion: seed.schemaVersion ?? 1,
    unlockedLevelId: seed.unlockedLevelId ?? '1-1',
    levels: seed.levels ?? {},
    settings: { ...DEFAULT_SETTINGS, ...(seed.settings ?? {}) },
    tutorial: {
      introSeen: seed.tutorial?.introSeen ?? true,
      abilityTipsSeen: seed.tutorial?.abilityTipsSeen ?? [],
    },
  };
}

export function saveForLevel(levelId: LevelId, overrides: SaveSeed = {}): SaveData {
  return buildSave({ unlockedLevelId: levelId, ...overrides });
}

export function saveForChapterClear(levelId: LevelId, overrides: SaveSeed = {}): SaveData {
  return buildSave({
    unlockedLevelId: levelId,
    levels: { [levelId]: { stars: 3, bestScore: 30000, clearedAt: '2026-12-17T00:00:00.000Z' } },
    ...overrides,
  });
}

export async function launchGame(
  browser: Browser,
  options: GameFixtureOptions = {},
): Promise<GameSession> {
  const viewport = options.viewport ?? { width: 1280, height: 720 };
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    baseURL: BASE_URL,
  });
  const initScript = options.initScript;
  const rawSave = options.rawSave;
  const saveSeed = options.save;
  await context.addInitScript(
    (payload: { save: string | null }) => {
      try {
        if (window.sessionStorage.getItem('__slingshot_e2e_initialized__') === '1') {
          return;
        }
        window.sessionStorage.setItem('__slingshot_e2e_initialized__', '1');
      } catch {
        // Ignore sessionStorage failures; still clear localStorage below.
      }
      try {
        window.localStorage.clear();
      } catch {
        // Storage may be blocked by the test harness.
      }
      if (payload.save !== null) {
        try {
          window.localStorage.setItem('slingshot-birds-save', payload.save);
        } catch {
          // Storage may be intentionally unavailable.
        }
      }
    },
    {
      save:
        rawSave !== undefined && rawSave !== null
          ? rawSave
          : saveSeed
            ? JSON.stringify(buildSave(saveSeed))
            : null,
    },
  );
  if (initScript !== undefined) {
    await context.addInitScript({ content: initScript });
  }

  const page = await context.newPage();
  const externalRequests: string[] = [];
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const allowedOrigin = new URL(BASE_URL).origin;

  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      consoleErrors.push(message.text());
    }
  });
  page.on('request', (request) => {
    const url = request.url();
    if (!/^https?:\/\//i.test(url)) {
      return;
    }
    try {
      if (new URL(url).origin !== allowedOrigin) {
        externalRequests.push(url);
      }
    } catch {
      externalRequests.push(url);
    }
  });

  if (options.setup !== undefined) {
    await options.setup(page);
  }
  await page.goto(options.url ?? '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => {
      const scope = window as unknown as { __SLINGSHOT_TEST__?: unknown };
      return typeof scope.__SLINGSHOT_TEST__ === 'object' && scope.__SLINGSHOT_TEST__ !== null;
    },
    undefined,
    { timeout: 20_000 },
  );

  const game: GameSession = {
    context,
    page,
    externalRequests,
    pageErrors,
    consoleErrors,
    async snapshot(): Promise<DebugSnapshot> {
      return page.evaluate(() => {
        const scope = window as unknown as { __SLINGSHOT_TEST__: TestDriver };
        return scope.__SLINGSHOT_TEST__.snapshot();
      });
    },
    async pauseClock(): Promise<void> {
      await page.evaluate(() => {
        const scope = window as unknown as { __SLINGSHOT_TEST__: TestDriver };
        scope.__SLINGSHOT_TEST__.pauseClock();
      });
    },
    async stepTicks(n: number): Promise<void> {
      await page.evaluate((count) => {
        const scope = window as unknown as { __SLINGSHOT_TEST__: TestDriver };
        scope.__SLINGSHOT_TEST__.stepTicks(count);
      }, n);
    },
    async resumeClock(): Promise<void> {
      await page.evaluate(() => {
        const scope = window as unknown as { __SLINGSHOT_TEST__: TestDriver };
        scope.__SLINGSHOT_TEST__.resumeClock();
      });
    },
    async waitForState(state: TopState, timeoutMs = 10_000): Promise<void> {
      await page.waitForFunction(
        (expected) => {
          const scope = window as unknown as { __SLINGSHOT_TEST__?: TestDriver };
          return scope.__SLINGSHOT_TEST__?.snapshot().topState === expected;
        },
        state,
        { timeout: timeoutMs },
      );
    },
    async waitForMenu(): Promise<void> {
      await game.waitForState('main_menu');
    },
    async close(): Promise<void> {
      await context.close();
    },
  };

  if (options.waitMainMenu !== false) {
    await game.waitForMenu();
  }
  return game;
}

export async function clearFocus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && typeof active.blur === 'function') {
      active.blur();
    }
  });
}

export async function worldToClient(
  page: Page,
  world: Point,
): Promise<{ readonly x: number; readonly y: number }> {
  const box = await page.locator('#game-canvas').boundingBox();
  if (!box) {
    throw new Error('game canvas is not visible');
  }
  const metrics = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const scale = Math.min(metrics.width / WORLD_WIDTH, metrics.height / WORLD_HEIGHT);
  const offsetX = (metrics.width - WORLD_WIDTH * scale) / 2;
  const offsetY = (metrics.height - WORLD_HEIGHT * scale) / 2;
  return {
    x: Math.round(box.x + offsetX + world.x * scale),
    y: Math.round(box.y + offsetY + (WORLD_HEIGHT - world.y) * scale),
  };
}

export async function clientToWorld(
  page: Page,
  client: { readonly x: number; readonly y: number },
): Promise<Point> {
  const box = await page.locator('#game-canvas').boundingBox();
  if (!box) {
    throw new Error('game canvas is not visible');
  }
  const metrics = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const scale = Math.min(metrics.width / WORLD_WIDTH, metrics.height / WORLD_HEIGHT);
  const offsetX = (metrics.width - WORLD_WIDTH * scale) / 2;
  const offsetY = (metrics.height - WORLD_HEIGHT * scale) / 2;
  const cssX = client.x - box.x;
  const cssY = client.y - box.y;
  return {
    x: (cssX - offsetX) / scale,
    y: WORLD_HEIGHT - (cssY - offsetY) / scale,
  };
}

export async function pointerDragWorld(
  page: Page,
  fromWorld: Point,
  toWorld: Point,
): Promise<void> {
  const from = await worldToClient(page, fromWorld);
  const to = await worldToClient(page, toWorld);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}

export async function pointerTapWorld(page: Page, world: Point): Promise<void> {
  const point = await worldToClient(page, world);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
}

export async function clickTestId(page: Page, testId: string): Promise<void> {
  await page.locator(`[data-testid="${testId}"]`).click();
}

export async function seedSavedLevel(page: Page, seed: SaveSeed): Promise<void> {
  await page.evaluate(
    (payload) => {
      window.localStorage.setItem('slingshot-birds-save', payload);
    },
    JSON.stringify(buildSave(seed)),
  );
}

export interface PlaythroughInput {
  readonly tick: number;
  readonly type: 'pointer' | 'keyboard';
  readonly action: string;
  readonly world?: Point;
  readonly code?: string;
  readonly pointerId?: number;
  readonly count?: number;
}

export interface PlaythroughFile {
  readonly levelId: LevelId;
  readonly description: string;
  readonly inputs: readonly PlaythroughInput[];
  readonly expect: {
    readonly result: 'level_complete';
    readonly starsAtLeast: number;
  };
}

export async function waitForTutorialDismiss(page: Page): Promise<void> {
  const skip = page.locator('[data-testid="tutorial-skip"]');
  if (await skip.isVisible().catch(() => false)) {
    await skip.click();
  }
}

export async function openLevelFromMenu(game: GameSession, levelId: LevelId): Promise<void> {
  const { page } = game;
  await clickTestId(page, 'menu-start');
  await page.locator(`[data-testid="level-card-${levelId}"]`).click();
  await game.waitForState('playing');
}

export function abilityTipsSeenAll(): BirdTypeId[] {
  return ['chuck', 'blues', 'bomb'];
}

const E2E_DIR = dirname(fileURLToPath(import.meta.url));
const PLAYTHROUGH_DIR = resolve(E2E_DIR, '..', 'playthroughs');

export function playthroughPath(levelId: LevelId): string {
  return join(PLAYTHROUGH_DIR, `${levelId}.json`);
}

export function loadPlaythrough(levelId: LevelId): PlaythroughFile {
  return JSON.parse(readFileSync(playthroughPath(levelId), 'utf8')) as PlaythroughFile;
}

export async function executePlaythroughInputs(
  game: GameSession,
  inputs: readonly PlaythroughInput[],
): Promise<void> {
  const sorted = inputs
    .map((input, index) => ({ input, index }))
    .sort((a, b) => a.input.tick - b.input.tick || a.index - b.index)
    .map((entry) => entry.input);
  let elapsedTicks = 0;
  let shotPlannedTick = 0;
  let shotActualTick = 0;

  const advanceTo = async (targetTick: number): Promise<void> => {
    if (targetTick > elapsedTicks) {
      const delta = targetTick - elapsedTicks;
      await game.stepTicks(delta);
      elapsedTicks = targetTick;
    }
  };

  for (const input of sorted) {
    if (input.type === 'pointer' && input.action === 'down') {
      await advanceTo(input.tick);
      // 等待上一发子弹结算完毕、下一只小鸟就绪；物理时长在不同浏览器可能有差异。
      let snapshot = await game.snapshot();
      let guard = 0;
      while (snapshot.topState === 'playing' && snapshot.phase !== 'ready' && guard < 1200) {
        await game.stepTicks(1);
        elapsedTicks += 1;
        guard += 1;
        snapshot = await game.snapshot();
      }
      if (snapshot.topState !== 'playing') {
        break;
      }
      shotPlannedTick = input.tick;
      shotActualTick = elapsedTicks;
      const point = await worldToClient(game.page, input.world as Point);
      await game.page.mouse.move(point.x, point.y);
      await game.page.mouse.down();
      continue;
    }
    if (input.type === 'pointer' && input.action === 'tap') {
      const offset = input.tick - shotPlannedTick;
      const target = shotActualTick + Math.max(0, offset);
      await advanceTo(target);
      await pointerTapWorld(game.page, input.world as Point);
      continue;
    }
    await advanceTo(input.tick);
    if (input.type === 'pointer') {
      if (input.action === 'move') {
        const point = await worldToClient(game.page, input.world as Point);
        await game.page.mouse.move(point.x, point.y);
      } else if (input.action === 'up') {
        const point = await worldToClient(game.page, input.world as Point);
        await game.page.mouse.move(point.x, point.y);
        await game.page.mouse.up();
      }
    } else if (input.type === 'keyboard') {
      const count = input.count ?? 1;
      for (let index = 0; index < count; index += 1) {
        await game.page.keyboard.press(input.code as string);
      }
    }
  }
}

export async function driveUntilTopState(
  game: GameSession,
  targetStates: readonly TopState[],
  options: { readonly chunkTicks?: number; readonly maxTicks?: number } = {},
): Promise<DebugSnapshot> {
  const chunkTicks = options.chunkTicks ?? 20;
  const maxTicks = options.maxTicks ?? 1600;
  let elapsed = 0;
  let snapshot = await game.snapshot();
  while (!targetStates.includes(snapshot.topState) && elapsed < maxTicks) {
    await game.stepTicks(chunkTicks);
    elapsed += chunkTicks;
    snapshot = await game.snapshot();
  }
  return snapshot;
}

export async function runPlaythrough(game: GameSession, levelId: LevelId): Promise<DebugSnapshot> {
  const playthrough = loadPlaythrough(levelId);
  await executePlaythroughInputs(game, playthrough.inputs);
  return driveUntilTopState(game, ['level_complete', 'level_failed']);
}

export async function setRangeValue(page: Page, testId: string, value: number): Promise<void> {
  await page.locator(`[data-testid="${testId}"]`).evaluate((element, next) => {
    const input = element as HTMLInputElement;
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

export const test = base.extend<{
  gameOptions: GameFixtureOptions;
  game: GameSession;
}>({
  gameOptions: [{}, { option: true }],
  game: async ({ browser, gameOptions }, use) => {
    const game = await launchGame(browser, gameOptions);
    await use(game);
    await game.close();
  },
});

export { expect };
