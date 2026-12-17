/**
 * Render-layer theme constants (colors, sizes, non-color markers).
 */

import type { BirdTypeId, BlockMaterialId, PigTypeId } from '../core/types';

export interface RenderColors {
  readonly clear: string;
  readonly background: string;
  readonly ground: string;
  readonly slingshot: string;
  readonly trajectory: string;
  readonly particle: string;
  readonly crack: string;
  readonly text: string;
}

export type BlockPattern = 'stripes' | 'grain' | 'facets';

export interface BlockMaterialStyle {
  readonly fill: string;
  readonly stroke: string;
  readonly label: string;
  readonly pattern: BlockPattern;
}

export interface PigStyle {
  readonly fill: string;
  readonly stroke: string;
  readonly label: string;
  readonly outlineWidth: number;
}

export interface BirdStyle {
  readonly fill: string;
  readonly stroke: string;
  readonly label: string;
  readonly outlineWidth: number;
}

export const COLORS: RenderColors = {
  clear: '#000000',
  background: '#87ceeb',
  ground: '#228833',
  slingshot: '#7b4a12',
  trajectory: '#ffffff',
  particle: '#ffd54f',
  crack: '#2b2b2b',
  text: '#111111',
};

export const BLOCK_STYLES: Readonly<Record<BlockMaterialId, BlockMaterialStyle>> = {
  glass: { fill: '#a8e6ff', stroke: '#2e86ab', label: 'G', pattern: 'facets' },
  wood: { fill: '#c98a4b', stroke: '#6e3f12', label: 'W', pattern: 'grain' },
  stone: { fill: '#9aa0a6', stroke: '#5f6368', label: 'S', pattern: 'stripes' },
};

export const PIG_STYLES: Readonly<Record<PigTypeId, PigStyle>> = {
  small: { fill: '#8fd14f', stroke: '#2e7d32', label: 'S', outlineWidth: 2 },
  big: { fill: '#5aa82f', stroke: '#1b5e20', label: 'L', outlineWidth: 3 },
};

export const BIRD_STYLES: Readonly<Record<BirdTypeId, BirdStyle>> = {
  red: { fill: '#e53935', stroke: '#8e0000', label: 'R', outlineWidth: 2 },
  chuck: { fill: '#fdd835', stroke: '#9e7c00', label: 'Y', outlineWidth: 2 },
  blues: { fill: '#1e88e5', stroke: '#0d47a1', label: 'B', outlineWidth: 2 },
  bomb: { fill: '#424242', stroke: '#000000', label: 'K', outlineWidth: 3 },
};

export const DAMAGED_MARKER = '!';

export const PARTICLE_COLORS: Readonly<Record<string, string>> = {
  spark: '#ffd54f',
  explosion: '#ff7043',
};

export function resolveParticleColor(colorKey: string): string {
  return Object.prototype.hasOwnProperty.call(PARTICLE_COLORS, colorKey)
    ? PARTICLE_COLORS[colorKey]!
    : COLORS.particle;
}
