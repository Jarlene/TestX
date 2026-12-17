/**
 * Pure keyboard aiming helpers: clamped angle/power state, stretch mapping,
 * sling position and launch velocity.
 */

import {
  KEYBOARD_ANGLE_DEFAULT,
  KEYBOARD_ANGLE_MAX,
  KEYBOARD_ANGLE_MIN,
  KEYBOARD_ANGLE_STEP,
  KEYBOARD_POWER_DEFAULT,
  KEYBOARD_POWER_MAX,
  KEYBOARD_POWER_MIN,
  KEYBOARD_POWER_STEP,
  MAX_LAUNCH_SPEED,
  MAX_STRETCH,
  MIN_LAUNCH_STRETCH,
  SLING_ANCHOR,
} from './constants';
import type { Vec2 } from './types';

export interface KeyboardAimState {
  readonly angleDeg: number;
  readonly power: number;
}

export interface KeyboardAimSolution {
  readonly angleDeg: number;
  readonly power: number;
  readonly stretch: number;
  readonly direction: Vec2;
  readonly position: Vec2;
  readonly speed: number;
  readonly velocity: Vec2;
}

const POWER_SPAN = KEYBOARD_POWER_MAX - KEYBOARD_POWER_MIN;
const STRETCH_SPAN = MAX_STRETCH - MIN_LAUNCH_STRETCH;

export const DEFAULT_KEYBOARD_AIM: KeyboardAimState = Object.freeze({
  angleDeg: KEYBOARD_ANGLE_DEFAULT,
  power: KEYBOARD_POWER_DEFAULT,
});

export function createDefaultKeyboardAim(): KeyboardAimState {
  return { ...DEFAULT_KEYBOARD_AIM };
}

export function clampKeyboardAngle(angleDeg: number): number {
  return Math.min(KEYBOARD_ANGLE_MAX, Math.max(KEYBOARD_ANGLE_MIN, angleDeg));
}

export function clampKeyboardPower(power: number): number {
  return Math.min(KEYBOARD_POWER_MAX, Math.max(KEYBOARD_POWER_MIN, power));
}

export function stepKeyboardAngle(angleDeg: number, steps = 1): number {
  return clampKeyboardAngle(angleDeg + steps * KEYBOARD_ANGLE_STEP);
}

export function stepKeyboardPower(power: number, steps = 1): number {
  return clampKeyboardPower(power + steps * KEYBOARD_POWER_STEP);
}

export function stretchFromPower(power: number): number {
  const clamped = clampKeyboardPower(power);
  return MIN_LAUNCH_STRETCH + ((clamped - KEYBOARD_POWER_MIN) / POWER_SPAN) * STRETCH_SPAN;
}

export function computeKeyboardAim(
  state: KeyboardAimState,
  anchor: Vec2 = SLING_ANCHOR,
): KeyboardAimSolution {
  const angleDeg = clampKeyboardAngle(state.angleDeg);
  const power = clampKeyboardPower(state.power);
  const stretch = stretchFromPower(power);
  const theta = (angleDeg * Math.PI) / 180;
  const direction: Vec2 = { x: Math.cos(theta), y: Math.sin(theta) };
  const speed = (stretch / 2) * MAX_LAUNCH_SPEED;
  return {
    angleDeg,
    power,
    stretch,
    direction,
    position: {
      x: anchor.x - direction.x * stretch,
      y: anchor.y - direction.y * stretch,
    },
    speed,
    velocity: { x: direction.x * speed, y: direction.y * speed },
  };
}
