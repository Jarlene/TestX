/**
 * Pure round-state rule functions: bird quiet timer, settling timer,
 * next-bird delay, out-of-bounds check, substepping and settle outcome.
 */

import {
  BIRD_QUIET_ANGULAR_SPEED,
  BIRD_QUIET_LINEAR_SPEED,
  BIRD_QUIET_TICKS,
  BOUNDS_X_MAX,
  BOUNDS_X_MIN,
  BOUNDS_Y_MAX,
  BOUNDS_Y_MIN,
  FIXED_DT_SECONDS,
  MAX_SUBSTEP_DISPLACEMENT,
  MAX_SUBSTEPS,
  MIN_SUBSTEPS,
  SETTLING_MAX_TICKS,
  STABLE_TICKS,
} from './constants';
import type { BirdState, Vec2 } from './types';

export interface BirdQuietState {
  readonly state: BirdState;
  readonly ticks: number;
}

export interface BirdQuietResult {
  readonly ticks: number;
  readonly spent: boolean;
}

export function stepBirdQuiet(
  birdState: BirdQuietState,
  velocity: Vec2,
  angularVelocity: number,
): BirdQuietResult {
  const linearSpeed = Math.hypot(velocity.x, velocity.y);
  const quiet =
    linearSpeed < BIRD_QUIET_LINEAR_SPEED && Math.abs(angularVelocity) < BIRD_QUIET_ANGULAR_SPEED;
  if (!quiet) {
    return { ticks: 0, spent: false };
  }
  const ticks = birdState.ticks + 1;
  return { ticks, spent: ticks >= BIRD_QUIET_TICKS };
}

export type SettleReason = 'stable' | 'timeout' | null;

export interface SettlingResult {
  readonly stableTicks: number;
  readonly settleTicks: number;
  readonly completed: boolean;
  readonly reason: SettleReason;
}

export function stepSettling(
  stableTicks: number,
  settleTicks: number,
  allDynamicWithinLimits: boolean,
): SettlingResult {
  const nextStableTicks = allDynamicWithinLimits ? stableTicks + 1 : 0;
  const nextSettleTicks = settleTicks + 1;
  const timedOut = nextSettleTicks >= SETTLING_MAX_TICKS;
  const stable = nextStableTicks >= STABLE_TICKS;
  const reason: SettleReason = timedOut ? 'timeout' : stable ? 'stable' : null;
  return {
    stableTicks: nextStableTicks,
    settleTicks: nextSettleTicks,
    completed: reason !== null,
    reason,
  };
}

export function tickDelay(elapsedTicks: number, targetTicks: number): boolean {
  return elapsedTicks >= targetTicks;
}

export function isOutOfBounds(center: Vec2): boolean {
  return (
    center.x < BOUNDS_X_MIN ||
    center.x > BOUNDS_X_MAX ||
    center.y < BOUNDS_Y_MIN ||
    center.y > BOUNDS_Y_MAX
  );
}

export function substepCount(vMax: number): number {
  const raw = Math.ceil((vMax * FIXED_DT_SECONDS) / MAX_SUBSTEP_DISPLACEMENT);
  return Math.min(MAX_SUBSTEPS, Math.max(MIN_SUBSTEPS, raw));
}

export type SettleOutcome = 'complete' | 'next_bird' | 'failed';

export function resolveSettleOutcome(alivePigs: number, queueLength: number): SettleOutcome {
  if (alivePigs <= 0) {
    return 'complete';
  }
  return queueLength > 0 ? 'next_bird' : 'failed';
}
