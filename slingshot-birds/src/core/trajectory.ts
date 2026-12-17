/**
 * Pure projectile trajectory prediction for the slingshot preview.
 */

import { GRAVITY, TRAJECTORY_DT, TRAJECTORY_SAMPLE_COUNT } from './constants';
import type { Vec2 } from './types';

const GRAVITY_ACCEL_Y = -GRAVITY;

export function predictTrajectory(p0: Vec2, v0: Vec2, stretch?: number): Vec2[] {
  void stretch;
  const points: Vec2[] = [];
  for (let i = 0; i < TRAJECTORY_SAMPLE_COUNT; i += 1) {
    const t = i * TRAJECTORY_DT;
    points.push({
      x: p0.x + v0.x * t,
      y: p0.y + v0.y * t + 0.5 * GRAVITY_ACCEL_Y * t * t,
    });
  }
  return points;
}
