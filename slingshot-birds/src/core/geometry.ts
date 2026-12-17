/**
 * Pure vector and rotated bounding box geometry helpers.
 */

import type { Vec2 } from './types';

export interface RotatedBoundingBox {
  readonly halfWidth: number;
  readonly halfHeight: number;
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

export function subtract(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(v: Vec2, scalar: number): Vec2 {
  if (scalar === 0) {
    return { x: 0, y: 0 };
  }
  return { x: v.x * scalar, y: v.y * scalar };
}

export function length(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

export function rotate(v: Vec2, angleRadians: number): Vec2 {
  const cos = Math.cos(angleRadians);
  const sin = Math.sin(angleRadians);
  return { x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos };
}

export function normalize(v: Vec2): Vec2 {
  const len = length(v);
  if (len === 0) {
    return { x: 0, y: 0 };
  }
  return { x: v.x / len, y: v.y / len };
}

export function distance(a: Vec2, b: Vec2): number {
  return length(subtract(a, b));
}

/**
 * Rotation is expressed in degrees (counter-clockwise positive), matching the
 * level configuration format.
 */
export function rotateBoundingBox(
  width: number,
  height: number,
  rotationDegrees: number,
): RotatedBoundingBox {
  const theta = (rotationDegrees * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return {
    halfWidth: (Math.abs(width * cos) + Math.abs(height * sin)) / 2,
    halfHeight: (Math.abs(width * sin) + Math.abs(height * cos)) / 2,
  };
}
