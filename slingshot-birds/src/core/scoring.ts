/**
 * Scoring, star rating, unlock progression, best records and level max score
 * pure functions (AC-01 / AC-06 / AC-07 / AC-12 / AC-13 / AC-15 / AC-18 / DR-03).
 */

import { LEVEL_ORDER, type LevelId } from './levelOrder';
import type { PigTypeId } from './types';

const BLOCK_DESTROY_SCORE = 500;
const SMALL_PIG_SCORE = 5000;
const BIG_PIG_SCORE = 10000;
const REMAINING_BIRD_SCORE = 10000;
const MAX_TOTAL_STARS = LEVEL_ORDER.length * 3;

export interface ScoreDetailsInput {
  readonly smallCount: number;
  readonly bigCount: number;
  readonly destroyedBlockCount: number;
  readonly remainingBirdCount: number;
}

export interface ScoreDetails {
  readonly pigScore: number;
  readonly blockScore: number;
  readonly remainingBirdScore: number;
  readonly finalScore: number;
}

export interface ScoreResult {
  readonly finalScore: number;
  readonly stars: number;
}

export interface BestRecord {
  readonly stars: number;
  readonly bestScore: number;
  readonly clearedAt: string;
}

export interface BestRecordUpdate {
  readonly record: BestRecord;
  readonly newRecord: boolean;
}

export interface ProgressSave<TSettings = unknown, TTutorial = unknown> {
  readonly schemaVersion: number;
  readonly unlockedLevelId: LevelId;
  readonly levels: Partial<Record<LevelId, BestRecord>>;
  readonly settings: TSettings;
  readonly tutorial: TTutorial;
}

export function scoreForBlockDestroyed(): number {
  return BLOCK_DESTROY_SCORE;
}

export function scoreForPigDefeated(pigType: PigTypeId): number {
  return pigType === 'big' ? BIG_PIG_SCORE : SMALL_PIG_SCORE;
}

export function computeFinalScore(realtimeScore: number, remainingBirdCount: number): number {
  return realtimeScore + REMAINING_BIRD_SCORE * remainingBirdCount;
}

export function buildScoreDetails(input: ScoreDetailsInput): ScoreDetails {
  const pigScore = input.smallCount * SMALL_PIG_SCORE + input.bigCount * BIG_PIG_SCORE;
  const blockScore = input.destroyedBlockCount * BLOCK_DESTROY_SCORE;
  const remainingBirdScore = input.remainingBirdCount * REMAINING_BIRD_SCORE;
  return {
    pigScore,
    blockScore,
    remainingBirdScore,
    finalScore: pigScore + blockScore + remainingBirdScore,
  };
}

export function evaluateStars(
  finalScore: number,
  star2Score: number,
  star3Score: number,
  cleared = true,
): 0 | 1 | 2 | 3 {
  if (!cleared) {
    return 0;
  }
  if (finalScore >= star3Score) {
    return 3;
  }
  if (finalScore >= star2Score) {
    return 2;
  }
  return 1;
}

export function updateBestRecord(
  oldRecord: BestRecord | undefined,
  result: ScoreResult,
  clearedAtIso: string,
): BestRecordUpdate {
  return {
    record: {
      stars: Math.max(oldRecord?.stars ?? 0, result.stars),
      bestScore: Math.max(oldRecord?.bestScore ?? -1, result.finalScore),
      clearedAt: clearedAtIso,
    },
    newRecord:
      oldRecord === undefined ||
      result.finalScore > oldRecord.bestScore ||
      result.stars > oldRecord.stars,
  };
}

export function nextLevelId(levelId: LevelId): LevelId | null {
  return LEVEL_ORDER[LEVEL_ORDER.indexOf(levelId) + 1] ?? null;
}

export function computeUnlockedAfterClear(
  currentUnlocked: LevelId,
  clearedLevelId: LevelId,
): LevelId {
  const next = nextLevelId(clearedLevelId);
  if (next === null) {
    return currentUnlocked;
  }
  return LEVEL_ORDER.indexOf(next) > LEVEL_ORDER.indexOf(currentUnlocked) ? next : currentUnlocked;
}

export function computeTotalStars(
  levels: Partial<Record<LevelId, Pick<BestRecord, 'stars'>>>,
): number {
  let total = 0;
  for (const levelId of LEVEL_ORDER) {
    total += levels[levelId]?.stars ?? 0;
  }
  return Math.min(Math.max(total, 0), MAX_TOTAL_STARS);
}

export function applyResetProgress<TSettings, TTutorial>(
  save: ProgressSave<TSettings, TTutorial>,
): ProgressSave<TSettings, TTutorial> {
  return {
    ...save,
    unlockedLevelId: '1-1',
    levels: {},
  };
}

export function isLevelUnlocked(levelId: LevelId, unlockedLevelId: LevelId): boolean {
  return LEVEL_ORDER.indexOf(levelId) <= LEVEL_ORDER.indexOf(unlockedLevelId);
}

export function computeLevelMaxScore(P: number, B: number, U_cap: number): number {
  return P + B + U_cap;
}
