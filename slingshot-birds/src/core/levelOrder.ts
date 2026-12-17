/**
 * Canonical level order, chapter mapping and level id type.
 * Single source of truth for the 12 v1.0 levels.
 */

export type LevelId =
  '1-1' | '1-2' | '1-3' | '1-4' | '2-1' | '2-2' | '2-3' | '2-4' | '3-1' | '3-2' | '3-3' | '3-4';

export type ChapterNumber = 1 | 2 | 3;

export const LEVEL_ORDER = [
  '1-1',
  '1-2',
  '1-3',
  '1-4',
  '2-1',
  '2-2',
  '2-3',
  '2-4',
  '3-1',
  '3-2',
  '3-3',
  '3-4',
] as const;

export const CHAPTERS = {
  1: ['1-1', '1-2', '1-3', '1-4'],
  2: ['2-1', '2-2', '2-3', '2-4'],
  3: ['3-1', '3-2', '3-3', '3-4'],
} as const satisfies Readonly<Record<ChapterNumber, readonly LevelId[]>>;
