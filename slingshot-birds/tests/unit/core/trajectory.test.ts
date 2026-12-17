import { describe, expect, it } from 'vitest';
import { predictTrajectory } from '../../../src/core/trajectory';
import type { Vec2 } from '../../../src/core/types';

const SAMPLE_COUNT = 24;
const SAMPLE_DT = 0.05;
const GRAVITY = 9.8;

function expectedPoint(p0: Vec2, v0: Vec2, t: number): Vec2 {
  return {
    x: p0.x + v0.x * t,
    y: p0.y + v0.y * t + 0.5 * -GRAVITY * t * t,
  };
}

function expectVecClose(actual: Vec2, expected: Vec2, digits = 9): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.y).toBeCloseTo(expected.y, digits);
}

describe('TC-007 轨迹预测 predictTrajectory', () => {
  it('固定返回 24 个采样点，t_i = i × 0.05，逐点满足 p(t)=p0+v0·t+0.5·(0,-9.8)·t²', () => {
    const p0: Vec2 = { x: 0, y: 0 };
    const v0: Vec2 = { x: 10, y: 20 };
    const points = predictTrajectory(p0, v0);

    expect(points).toHaveLength(SAMPLE_COUNT);

    for (let i = 0; i < SAMPLE_COUNT; i += 1) {
      const t = i * SAMPLE_DT;
      const point = points[i];
      expect(point).toBeDefined();
      expectVecClose(point!, expectedPoint(p0, v0, t), 9);
    }
  });

  it('具体采样点数值：t=0.05→(0.5, 0.98775)、t=1→(10, 15.1)、t=1.15→(11.5, 16.51975)', () => {
    const points = predictTrajectory({ x: 0, y: 0 }, { x: 10, y: 20 });

    expect(points).toHaveLength(SAMPLE_COUNT);
    expectVecClose(points[1]!, { x: 0.5, y: 0.98775 }, 9);
    expectVecClose(points[20]!, { x: 10, y: 15.1 }, 9);
    expectVecClose(points[23]!, { x: 11.5, y: 16.51975 }, 9);
  });

  it('t=0 的第 0 个点严格等于 p0，不受初速度影响', () => {
    const p0: Vec2 = Object.freeze({ x: 2.5, y: 4.5 });
    const velocities: readonly Vec2[] = [
      Object.freeze({ x: 0, y: 0 }),
      Object.freeze({ x: 13.2, y: -4.4 }),
    ];

    for (const v0 of velocities) {
      const points = predictTrajectory(p0, v0);
      expect(points).toHaveLength(SAMPLE_COUNT);
      expect(points[0]).toEqual(p0);
      expect(points[0]).not.toBe(p0);
      expectVecClose(points[0]!, p0, 12);
    }
  });

  it('零初速度时仅受重力影响：t=0.05 时 y=1.98775、t=1.15 时 y=-4.48025', () => {
    const points = predictTrajectory({ x: 1, y: 2 }, { x: 0, y: 0 });

    expect(points).toHaveLength(SAMPLE_COUNT);
    expectVecClose(points[0]!, { x: 1, y: 2 }, 12);
    expectVecClose(points[1]!, { x: 1, y: 1.98775 }, 9);
    expectVecClose(points[23]!, { x: 1, y: -4.48025 }, 9);
  });

  it('拉伸小于 0.4 时仍返回 24 个采样点并符合抛物线公式', () => {
    const p0: Vec2 = { x: 2.5, y: 4.5 };
    const lowStretch = 0.2;
    const speed = (lowStretch / 2) * 22;
    const theta = (45 * Math.PI) / 180;
    const v0: Vec2 = { x: speed * Math.cos(theta), y: speed * Math.sin(theta) };

    const belowMin = predictTrajectory(p0, v0, lowStretch);
    expect(belowMin).toHaveLength(SAMPLE_COUNT);
    expectVecClose(belowMin[0]!, p0, 12);
    expectVecClose(belowMin[1]!, expectedPoint(p0, v0, 0.05), 9);
    expectVecClose(belowMin[23]!, expectedPoint(p0, v0, 1.15), 9);

    for (const stretch of [0, 0.1, 0.39]) {
      const points = predictTrajectory(p0, v0, stretch);
      expect(points).toHaveLength(SAMPLE_COUNT);
      expectVecClose(points[0]!, p0, 12);
    }

    expect(predictTrajectory(p0, v0, 0.4)).toHaveLength(SAMPLE_COUNT);
    expect(predictTrajectory(p0, v0, 2.0)).toHaveLength(SAMPLE_COUNT);
  });

  it('冻结入参时调用无异常、不修改入参，返回的每个点均为新对象', () => {
    const p0: Vec2 = Object.freeze({ x: 2.5, y: 4.5 });
    const v0: Vec2 = Object.freeze({ x: 9.3, y: 9.3 });
    const lowStretch = Object.freeze(0.2);

    let points: Vec2[] = [];
    expect(() => {
      points = predictTrajectory(p0, v0, lowStretch);
    }).not.toThrow();

    expect(points).toHaveLength(SAMPLE_COUNT);
    expect(p0).toEqual({ x: 2.5, y: 4.5 });
    expect(v0).toEqual({ x: 9.3, y: 9.3 });
    for (const point of points) {
      expect(point).not.toBe(p0);
      expect(point).not.toBe(v0);
    }
    expectVecClose(points[23]!, expectedPoint(p0, v0, 1.15), 9);

    const repeat = predictTrajectory(p0, v0, lowStretch);
    expect(repeat).toHaveLength(SAMPLE_COUNT);
    expect(repeat).not.toBe(points);
    for (let i = 0; i < SAMPLE_COUNT; i += 1) {
      expect(repeat[i]).not.toBe(points[i]);
    }
  });
});
