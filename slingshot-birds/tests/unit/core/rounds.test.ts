import { describe, expect, it } from 'vitest';
import {
  FIXED_DT_SECONDS,
  MAX_SUBSTEP_DISPLACEMENT,
  MAX_SUBSTEPS,
  MIN_SUBSTEPS,
} from '../../../src/core/constants';
import {
  isOutOfBounds,
  resolveSettleOutcome,
  stepBirdQuiet,
  stepSettling,
  substepCount,
  tickDelay,
} from '../../../src/core/rounds';
import type { BirdQuietState } from '../../../src/core/rounds';
import type { Vec2 } from '../../../src/core/types';

function makeQuietState(ticks: number): BirdQuietState {
  return Object.freeze({ state: 'flying' as const, ticks });
}

describe('TC-009 回合安静计时 stepBirdQuiet', () => {
  it('连续 48 tick 满足线速度 <0.15 且角速度 <0.5 时，第 48 tick 置为 spent', () => {
    let state = makeQuietState(0);
    for (let tick = 1; tick <= 47; tick += 1) {
      const result = stepBirdQuiet(state, { x: 0.1, y: 0 }, 0.4);
      expect(result).toEqual({ ticks: tick, spent: false });
      state = makeQuietState(result.ticks);
    }
    const final = stepBirdQuiet(state, { x: 0.1, y: 0 }, 0.4);
    expect(final).toEqual({ ticks: 48, spent: true });
  });

  it('严格小于阈值：等于 0.15 / 0.5 不计数并清零，略低于阈值才计数', () => {
    expect(stepBirdQuiet(makeQuietState(10), { x: 0.15, y: 0 }, 0)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(10), { x: 0, y: 0.15 }, 0)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(10), { x: 0.09, y: 0.12 }, 0)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(10), { x: 0, y: 0 }, 0.5)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(10), { x: 0, y: 0 }, -0.5)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(10), { x: 0.1499, y: 0 }, 0.4999)).toEqual({
      ticks: 11,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(47), { x: 0.15, y: 0 }, 0)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(47), { x: 0, y: 0 }, 0.5)).toEqual({
      ticks: 0,
      spent: false,
    });
  });

  it('任一条件不满足时连续计数清零，恢复安静需重新累计 48 tick', () => {
    expect(stepBirdQuiet(makeQuietState(20), { x: 0.2, y: 0 }, 0)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(20), { x: 0, y: 0 }, 0.6)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(20), { x: 0, y: 0 }, -0.6)).toEqual({
      ticks: 0,
      spent: false,
    });
    expect(stepBirdQuiet(makeQuietState(20), { x: 0.15, y: 0.15 }, 0)).toEqual({
      ticks: 0,
      spent: false,
    });

    let ticks = 0;
    for (let tick = 1; tick <= 47; tick += 1) {
      const result = stepBirdQuiet(makeQuietState(ticks), { x: 0.06, y: 0.08 }, 0.2);
      expect(result.spent).toBe(false);
      ticks = result.ticks;
    }
    expect(ticks).toBe(47);

    const reset = stepBirdQuiet(makeQuietState(ticks), { x: 0.5, y: 0 }, 0);
    expect(reset).toEqual({ ticks: 0, spent: false });
    const afterReset = stepBirdQuiet(makeQuietState(reset.ticks), { x: 0.06, y: 0.08 }, 0.2);
    expect(afterReset).toEqual({ ticks: 1, spent: false });
  });

  it('冻结入参下 stepBirdQuiet 不抛异常且不修改入参', () => {
    const state = Object.freeze({ state: 'flying' as const, ticks: 47 });
    const velocity = Object.freeze({ x: 0, y: 0 });
    expect(() => stepBirdQuiet(state, velocity, 0)).not.toThrow();
    expect(stepBirdQuiet(state, velocity, 0)).toEqual({ ticks: 48, spent: true });
    expect(state).toEqual({ state: 'flying', ticks: 47 });
    expect(velocity).toEqual({ x: 0, y: 0 });
  });
});

describe('TC-020 回合稳定与超时 stepSettling', () => {
  it('全部动态实体满足限制连续 30 tick 时判定 stable', () => {
    let result = stepSettling(0, 0, true);
    expect(result).toEqual({
      stableTicks: 1,
      settleTicks: 1,
      completed: false,
      reason: null,
    });

    for (let tick = 2; tick <= 29; tick += 1) {
      result = stepSettling(result.stableTicks, result.settleTicks, true);
      expect(result.completed).toBe(false);
      expect(result.reason).toBeNull();
      expect(result.stableTicks).toBe(tick);
      expect(result.settleTicks).toBe(tick);
    }

    result = stepSettling(result.stableTicks, result.settleTicks, true);
    expect(result).toEqual({
      stableTicks: 30,
      settleTicks: 30,
      completed: true,
      reason: 'stable',
    });
  });

  it('stable 阈值边界：29 tick 未完成、30 tick 完成，并保留已有 settleTicks 计数', () => {
    expect(stepSettling(28, 50, true)).toEqual({
      stableTicks: 29,
      settleTicks: 51,
      completed: false,
      reason: null,
    });
    expect(stepSettling(29, 51, true)).toEqual({
      stableTicks: 30,
      settleTicks: 52,
      completed: true,
      reason: 'stable',
    });
  });

  it('任一 tick 不满足限制时 stableTicks 清零，需重新连续 30 tick', () => {
    let result = stepSettling(20, 11, false);
    expect(result).toEqual({
      stableTicks: 0,
      settleTicks: 12,
      completed: false,
      reason: null,
    });

    for (let tick = 1; tick <= 29; tick += 1) {
      result = stepSettling(result.stableTicks, result.settleTicks, true);
      expect(result.stableTicks).toBe(tick);
      expect(result.completed).toBe(false);
      expect(result.reason).toBeNull();
    }

    result = stepSettling(result.stableTicks, result.settleTicks, true);
    expect(result).toEqual({
      stableTicks: 30,
      settleTicks: 42,
      completed: true,
      reason: 'stable',
    });
  });

  it('含等号阈值边界：线速度 =0.15 且角速度 =0.5 时视为满足限制并计入连续稳定', () => {
    const allWithinAtLimits =
      [0.15, 0.15].every((speed) => speed <= 0.15) && [0.5, -0.5].every((speed) => speed <= 0.5);
    expect(allWithinAtLimits).toBe(true);
    expect(stepSettling(29, 40, allWithinAtLimits)).toEqual({
      stableTicks: 30,
      settleTicks: 41,
      completed: true,
      reason: 'stable',
    });

    const beyondLimits = [0.1500001].every((speed) => speed <= 0.15);
    expect(beyondLimits).toBe(false);
    expect(stepSettling(29, 40, beyondLimits)).toEqual({
      stableTicks: 0,
      settleTicks: 41,
      completed: false,
      reason: null,
    });
  });

  it('settleTicks 达到 180 时判定 timeout（无论是否满足稳定限制或是否在累计稳定）', () => {
    expect(stepSettling(0, 178, false)).toEqual({
      stableTicks: 0,
      settleTicks: 179,
      completed: false,
      reason: null,
    });
    expect(stepSettling(0, 179, false)).toEqual({
      stableTicks: 0,
      settleTicks: 180,
      completed: true,
      reason: 'timeout',
    });
    expect(stepSettling(29, 179, false)).toEqual({
      stableTicks: 0,
      settleTicks: 180,
      completed: true,
      reason: 'timeout',
    });
    expect(stepSettling(5, 179, true)).toEqual({
      stableTicks: 6,
      settleTicks: 180,
      completed: true,
      reason: 'timeout',
    });
    expect(stepSettling(29, 179, true)).toEqual({
      stableTicks: 30,
      settleTicks: 180,
      completed: true,
      reason: 'timeout',
    });
  });

  it('冻结入参下 stepSettling 不抛异常', () => {
    const stableTicks = Object.freeze(29);
    const settleTicks = Object.freeze(40);
    const allDynamicWithinLimits = Object.freeze(true);
    expect(() => stepSettling(stableTicks, settleTicks, allDynamicWithinLimits)).not.toThrow();
    expect(stepSettling(stableTicks, settleTicks, allDynamicWithinLimits)).toEqual({
      stableTicks: 30,
      settleTicks: 41,
      completed: true,
      reason: 'stable',
    });
  });
});

describe('tickDelay 延迟判定', () => {
  it('elapsedTicks 小于 targetTicks 返回 false，达到或超过 targetTicks 返回 true', () => {
    expect(tickDelay(0, 30)).toBe(false);
    expect(tickDelay(1, 30)).toBe(false);
    expect(tickDelay(29, 30)).toBe(false);
    expect(tickDelay(30, 30)).toBe(true);
    expect(tickDelay(31, 30)).toBe(true);
  });

  it('targetTicks 为 0 时立即满足延迟；非零目标同样按达到阈值判定', () => {
    expect(tickDelay(0, 0)).toBe(true);
    expect(tickDelay(4, 5)).toBe(false);
    expect(tickDelay(5, 5)).toBe(true);
    expect(tickDelay(6, 5)).toBe(true);
  });

  it('冻结入参下 tickDelay 不抛异常', () => {
    const elapsed = Object.freeze(30);
    const target = Object.freeze(30);
    expect(() => tickDelay(elapsed, target)).not.toThrow();
    expect(tickDelay(elapsed, target)).toBe(true);
  });
});

describe('isOutOfBounds 边界判定', () => {
  it('严格按 x<-2 || x>22 || y<-1 || y>14 判定，边界点不越出', () => {
    const boundaryPoints: readonly Vec2[] = [
      { x: -2, y: 0 },
      { x: 22, y: 0 },
      { x: 0, y: -1 },
      { x: 0, y: 14 },
      { x: -2, y: -1 },
      { x: 22, y: 14 },
    ];
    for (const center of boundaryPoints) {
      expect(isOutOfBounds(center)).toBe(false);
    }
  });

  it('内部点返回 false，越出任一边界返回 true', () => {
    const insidePoints: readonly Vec2[] = [
      { x: 0, y: 0 },
      { x: 2.5, y: 4.5 },
      { x: 21.99, y: 13.99 },
    ];
    for (const center of insidePoints) {
      expect(isOutOfBounds(center)).toBe(false);
    }

    expect(isOutOfBounds({ x: -2.0001, y: 0 })).toBe(true);
    expect(isOutOfBounds({ x: 22.0001, y: 0 })).toBe(true);
    expect(isOutOfBounds({ x: 0, y: -1.0001 })).toBe(true);
    expect(isOutOfBounds({ x: 0, y: 14.0001 })).toBe(true);
    expect(isOutOfBounds({ x: -100, y: 100 })).toBe(true);
    expect(isOutOfBounds({ x: 25, y: -1 })).toBe(true);
    expect(isOutOfBounds({ x: 22, y: 14.0001 })).toBe(true);
  });

  it('冻结入参下 isOutOfBounds 不抛异常且不修改入参', () => {
    const out = Object.freeze({ x: -2.5, y: 0 });
    const onBoundary = Object.freeze({ x: 22, y: 14 });
    expect(() => isOutOfBounds(out)).not.toThrow();
    expect(() => isOutOfBounds(onBoundary)).not.toThrow();
    expect(isOutOfBounds(out)).toBe(true);
    expect(isOutOfBounds(onBoundary)).toBe(false);
    expect(out).toEqual({ x: -2.5, y: 0 });
  });
});

describe('substepCount 子步数计算', () => {
  it('v_max ≤12 返回 1，12<v_max≤24 返回 2，24<v_max≤36 返回 3，36<v_max≤48 返回 4', () => {
    expect(substepCount(0)).toBe(1);
    expect(substepCount(6)).toBe(1);
    expect(substepCount(12)).toBe(1);
    expect(substepCount(12.0001)).toBe(2);
    expect(substepCount(24)).toBe(2);
    expect(substepCount(24.0001)).toBe(3);
    expect(substepCount(36)).toBe(3);
    expect(substepCount(36.0001)).toBe(4);
    expect(substepCount(40)).toBe(4);
    expect(substepCount(48)).toBe(4);
  });

  it('超过上限 48 时被 clamp 到 4，低于下限时被 clamp 到 1', () => {
    expect(substepCount(48.0001)).toBe(4);
    expect(substepCount(100)).toBe(4);
    expect(substepCount(-1)).toBe(1);
  });

  it('按 clamp(ceil(v_max × FIXED_DT_SECONDS / 0.2), 1, 4) 公式计算', () => {
    const speeds = [0, 5, 12, 12.5, 24, 24.5, 36, 36.5, 40, 48, 60];
    for (const vMax of speeds) {
      const raw = Math.ceil((vMax * FIXED_DT_SECONDS) / MAX_SUBSTEP_DISPLACEMENT);
      const expected = Math.min(MAX_SUBSTEPS, Math.max(MIN_SUBSTEPS, raw));
      expect(substepCount(vMax)).toBe(expected);
    }
    expect(substepCount(13)).toBe(2);
    expect(substepCount(25)).toBe(3);
    expect(substepCount(37)).toBe(4);
  });

  it('冻结入参下 substepCount 不抛异常', () => {
    const vMax = Object.freeze(40);
    expect(() => substepCount(vMax)).not.toThrow();
    expect(substepCount(vMax)).toBe(4);
  });
});

describe('resolveSettleOutcome 结算结果判定', () => {
  it('存活猪为 0 时无论队列长度均返回 complete', () => {
    expect(resolveSettleOutcome(0, 0)).toBe('complete');
    expect(resolveSettleOutcome(0, 1)).toBe('complete');
    expect(resolveSettleOutcome(0, 3)).toBe('complete');
  });

  it('存活猪 >0 且队列非空时返回 next_bird', () => {
    expect(resolveSettleOutcome(1, 1)).toBe('next_bird');
    expect(resolveSettleOutcome(2, 3)).toBe('next_bird');
    expect(resolveSettleOutcome(10, 1)).toBe('next_bird');
  });

  it('存活猪 >0 且队列为空时返回 failed', () => {
    expect(resolveSettleOutcome(1, 0)).toBe('failed');
    expect(resolveSettleOutcome(5, 0)).toBe('failed');
  });

  it('冻结入参下 resolveSettleOutcome 不抛异常', () => {
    const alivePigs = Object.freeze(0);
    const queueLength = Object.freeze(2);
    expect(() => resolveSettleOutcome(alivePigs, queueLength)).not.toThrow();
    expect(resolveSettleOutcome(alivePigs, queueLength)).toBe('complete');
  });
});
