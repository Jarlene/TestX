/**
 * Viewport transform and world/screen coordinate mapping pure functions.
 */

import { WORLD_HEIGHT, WORLD_WIDTH } from '../core/constants';

export interface ViewportTransform {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface BufferSize {
  readonly width: number;
  readonly height: number;
}

const MAX_DPR = 2;

export function createViewportTransform(cssWidth: number, cssHeight: number): ViewportTransform {
  const scale = Math.min(cssWidth / WORLD_WIDTH, cssHeight / WORLD_HEIGHT);
  const offsetX = (cssWidth - WORLD_WIDTH * scale) / 2;
  const offsetY = (cssHeight - WORLD_HEIGHT * scale) / 2;
  return { cssWidth, cssHeight, scale, offsetX, offsetY };
}

export function worldToScreenCss(
  viewport: ViewportTransform,
  worldX: number,
  worldY: number,
): Point {
  return {
    x: viewport.offsetX + worldX * viewport.scale,
    y: viewport.offsetY + (WORLD_HEIGHT - worldY) * viewport.scale,
  };
}

export function screenCssToWorld(
  viewport: ViewportTransform,
  screenX: number,
  screenY: number,
): Point {
  return {
    x: (screenX - viewport.offsetX) / viewport.scale,
    y: WORLD_HEIGHT - (screenY - viewport.offsetY) / viewport.scale,
  };
}

export function screenRotationRad(rotationRad: number): number {
  return -rotationRad;
}

export function clampDpr(dpr: number): number {
  return Math.min(dpr, MAX_DPR);
}

export function computeDprBufferSize(cssWidth: number, cssHeight: number, dpr: number): BufferSize {
  const effectiveDpr = clampDpr(dpr);
  return {
    width: Math.round(cssWidth * effectiveDpr),
    height: Math.round(cssHeight * effectiveDpr),
  };
}
