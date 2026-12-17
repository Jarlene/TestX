import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  expect,
  launchGame,
  openLevelFromMenu,
  pointerDragWorld,
  saveForLevel,
  test,
} from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = resolve(HERE, '..', '..', 'reports', 'perf-signal.json');

interface StepSample {
  readonly lastSubsteps: number;
  readonly maxSubsteps: number;
  readonly lastFrameSteps: number;
  readonly maxFrameSteps: number;
  readonly topState: string;
}

interface StepSamplingResult {
  readonly samples: readonly StepSample[];
  readonly totalSteps: number;
  readonly uncaughtErrorCount: number;
}

test('TC-037 / TC-038 主循环性能信号：每帧不超过 5 步、子步不超过 4、无未捕获异常', async ({
  browser,
}, testInfo) => {
  const game = await launchGame(browser, { save: saveForLevel('3-4') });
  try {
    await game.pauseClock();
    await openLevelFromMenu(game, '3-4');
    await pointerDragWorld(game.page, { x: 2.5, y: 4.5 }, { x: 0.8, y: 4.5 });

    await game.resumeClock();
    await game.page.waitForTimeout(350);
    await game.pauseClock();
    const liveSnapshot = await game.snapshot();
    expect(liveSnapshot.frameStats.frames).toBeGreaterThan(0);
    expect(liveSnapshot.frameStats.lastFrameSteps).toBeLessThanOrEqual(5);
    expect(liveSnapshot.frameStats.maxFrameSteps).toBeLessThanOrEqual(5);
    expect(liveSnapshot.frameStats.maxSubsteps).toBeLessThanOrEqual(4);

    const sampling = await game.page.evaluate(() => {
      const scope = window as unknown as {
        __SLINGSHOT_TEST__: {
          stepTicks(n: number): void;
          snapshot(): {
            topState: string;
            uncaughtErrorCount: number;
            frameStats: {
              lastSubsteps: number;
              maxSubsteps: number;
              lastFrameSteps: number;
              maxFrameSteps: number;
              totalSteps: number;
            };
          };
        };
      };
      const driver = scope.__SLINGSHOT_TEST__;
      const samples: StepSample[] = [];
      for (let index = 0; index < 180; index += 1) {
        driver.stepTicks(1);
        const snapshot = driver.snapshot();
        samples.push({
          lastSubsteps: snapshot.frameStats.lastSubsteps,
          maxSubsteps: snapshot.frameStats.maxSubsteps,
          lastFrameSteps: snapshot.frameStats.lastFrameSteps,
          maxFrameSteps: snapshot.frameStats.maxFrameSteps,
          topState: snapshot.topState,
        });
      }
      const finalSnapshot = driver.snapshot();
      return {
        samples,
        totalSteps: finalSnapshot.frameStats.totalSteps,
        uncaughtErrorCount: finalSnapshot.uncaughtErrorCount,
      } as StepSamplingResult;
    });

    expect(sampling.samples).toHaveLength(180);
    for (const sample of sampling.samples) {
      expect(sample.lastSubsteps).toBeLessThanOrEqual(4);
      expect(sample.maxSubsteps).toBeLessThanOrEqual(4);
      expect(sample.lastFrameSteps).toBeLessThanOrEqual(5);
      expect(sample.maxFrameSteps).toBeLessThanOrEqual(5);
    }
    expect(sampling.totalSteps).toBeGreaterThanOrEqual(180);
    expect(sampling.uncaughtErrorCount).toBe(0);
    expect(game.pageErrors).toEqual([]);
    expect(game.externalRequests).toEqual([]);

    const maxSubsteps = Math.max(
      liveSnapshot.frameStats.maxSubsteps,
      ...sampling.samples.map((sample) => sample.maxSubsteps),
    );
    const maxFrameSteps = Math.max(
      liveSnapshot.frameStats.maxFrameSteps,
      ...sampling.samples.map((sample) => sample.maxFrameSteps),
    );
    const signal = {
      levelId: '3-4',
      browser: testInfo.project.name,
      liveFrames: liveSnapshot.frameStats.frames,
      liveLastFrameSteps: liveSnapshot.frameStats.lastFrameSteps,
      liveMaxFrameSteps: liveSnapshot.frameStats.maxFrameSteps,
      stepSamples: sampling.samples.length,
      maxSubsteps,
      maxFrameSteps,
      totalSteps: sampling.totalSteps,
      uncaughtErrorCount: sampling.uncaughtErrorCount,
      externalRequests: game.externalRequests.length,
      pageErrors: game.pageErrors,
    };
    expect(maxSubsteps).toBeLessThanOrEqual(4);
    expect(maxFrameSteps).toBeLessThanOrEqual(5);
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    writeFileSync(REPORT_PATH, `${JSON.stringify(signal, null, 2)}\n`, 'utf8');
  } finally {
    await game.close();
  }
});
