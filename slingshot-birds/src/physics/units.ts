/**
 * World-unit <-> Matter.js unit conversions for the physics adapter layer.
 */

import { FIXED_DT_MS } from '../core/constants';
import type { Vec2 } from '../core/types';

export const VELOCITY_SCALE = 60;
export const ANGULAR_VELOCITY_SCALE = 60;
export const GRAVITY_SCALE = 9.8e-6;
export const SPEED_CAP_MPS = 48;

export function toMatterVelocity(velocityMps: number): number {
  return velocityMps / VELOCITY_SCALE;
}

export function fromMatterVelocity(matterVelocity: number): number {
  return matterVelocity * VELOCITY_SCALE;
}

export function toMatterAngularVelocity(angularVelocityRadPerSec: number): number {
  return angularVelocityRadPerSec / ANGULAR_VELOCITY_SCALE;
}

export function fromMatterAngularVelocity(matterAngularVelocity: number): number {
  return matterAngularVelocity * ANGULAR_VELOCITY_SCALE;
}

export function rotationDegreesToMatterAngle(rotationDegrees: number): number {
  return 0 - (rotationDegrees * Math.PI) / 180;
}

export function matterAngleToRotationRad(matterAngle: number): number {
  return 0 - matterAngle;
}

function assertFiniteNumber(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
}

function assertPositiveSpeedLimit(maxSpeedMps: number): void {
  if (!Number.isFinite(maxSpeedMps) || maxSpeedMps <= 0) {
    throw new Error('Max speed must be a positive finite number');
  }
}

export function clampSpeed(speedMps: number, maxSpeedMps: number = SPEED_CAP_MPS): number {
  assertFiniteNumber(speedMps, 'Speed');
  assertPositiveSpeedLimit(maxSpeedMps);
  if (speedMps > maxSpeedMps) return maxSpeedMps;
  if (speedMps < -maxSpeedMps) return -maxSpeedMps;
  return speedMps;
}

export function clampVelocity(velocity: Vec2, maxSpeedMps: number = SPEED_CAP_MPS): Vec2 {
  assertFiniteNumber(velocity.x, 'Velocity x');
  assertFiniteNumber(velocity.y, 'Velocity y');
  assertPositiveSpeedLimit(maxSpeedMps);
  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed <= maxSpeedMps) return { x: velocity.x, y: velocity.y };
  const scale = maxSpeedMps / speed;
  return { x: velocity.x * scale, y: velocity.y * scale };
}

export function substepDeltaMs(substeps: number): number {
  return FIXED_DT_MS / substeps;
}
