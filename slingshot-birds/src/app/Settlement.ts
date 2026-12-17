import {
  buildScoreDetails,
  computeUnlockedAfterClear,
  evaluateStars,
  nextLevelId,
  updateBestRecord,
} from '../core/scoring';
import type { ScoreDetails } from '../core/scoring';
import type { LevelId } from '../core/levelOrder';
import type { ClockPort } from '../platform/clock';
import type { SaveService } from '../save/SaveService';
import type { EventDispatcher } from './events';
import type { GameSession, LevelRecord, SaveData } from './GameSession';
import type { LevelRuntime, LevelSettlementHandler } from './LevelController';

export interface SettlementLevel {
  readonly star2Score: number;
  readonly star3Score: number;
}

export interface SettlementContext {
  readonly session: GameSession;
  readonly events: EventDispatcher;
  readonly saveService: Pick<SaveService, 'write'>;
  readonly clock: Pick<ClockPort, 'nowDateIso'>;
  readonly level: SettlementLevel;
}

export type SettlementContextProvider = (levelId: LevelId) => SettlementContext;

export interface SettlementResult {
  readonly levelId: LevelId;
  readonly details: ScoreDetails;
  readonly finalScore: number;
  readonly stars: 1 | 2 | 3;
  readonly record: LevelRecord;
  readonly newRecord: boolean;
  readonly unlockedLevelId: LevelId;
  readonly nextLevelId: LevelId | null;
  readonly save: SaveData;
}

export interface FailedSettlementResult {
  readonly levelId: LevelId;
  readonly stars: 0;
  readonly details: null;
  readonly finalScore: 0;
  readonly record: null;
  readonly newRecord: false;
  readonly unlockedLevelId: LevelId;
  readonly nextLevelId: null;
  readonly save: SaveData | null;
}

function isSettlementContext(value: unknown): value is SettlementContext {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return 'session' in value && 'events' in value && 'saveService' in value && 'clock' in value;
}

export class Settlement implements LevelSettlementHandler {
  constructor(private readonly contextProvider?: SettlementContextProvider) {}

  handleComplete(
    levelId: LevelId,
    runtime: LevelRuntime,
    ctx?: SettlementContext,
  ): SettlementResult {
    const context = ctx ?? this.requireContext(levelId);
    const session = context.session;
    const details = buildScoreDetails({
      smallCount: runtime.roundStats.smallPigsDefeated,
      bigCount: runtime.roundStats.bigPigsDefeated,
      destroyedBlockCount: runtime.roundStats.blocksDestroyed,
      remainingBirdCount: runtime.birdQueue.length,
    });
    const finalScore = details.finalScore;
    const stars = evaluateStars(finalScore, context.level.star2Score, context.level.star3Score) as
      1 | 2 | 3;
    const clearedAt = context.clock.nowDateIso();
    const { record, newRecord } = updateBestRecord(
      session.levels[levelId],
      { finalScore, stars },
      clearedAt,
    );
    const nextUnlockedLevelId = computeUnlockedAfterClear(session.unlockedLevelId, levelId);
    const nextTutorial =
      levelId === '1-1' && session.tutorial.introSeen === false
        ? { ...session.tutorial, introSeen: true }
        : session.tutorial;
    const nextLevels = { ...session.levels, [levelId]: record };
    const nextSave: SaveData = {
      schemaVersion: 1,
      unlockedLevelId: nextUnlockedLevelId,
      levels: nextLevels,
      settings: session.settings,
      tutorial: nextTutorial,
    };
    const result: SettlementResult = {
      levelId,
      details,
      finalScore,
      stars,
      record,
      newRecord,
      unlockedLevelId: nextUnlockedLevelId,
      nextLevelId: nextLevelId(levelId),
      save: nextSave,
    };

    try {
      context.saveService.write(nextSave, 'level_complete');
    } catch {
      // write failures must not block settlement
    }

    session.update({
      topState: 'level_complete',
      levels: nextLevels,
      unlockedLevelId: nextUnlockedLevelId,
      tutorial: nextTutorial,
    });
    context.events.dispatch('LevelCompleted', result);
    return result;
  }

  handleFailed(
    levelId: LevelId,
    ctxOrRuntime?: SettlementContext | LevelRuntime,
  ): FailedSettlementResult {
    const context = isSettlementContext(ctxOrRuntime) ? ctxOrRuntime : this.requireContext(levelId);
    const session = context.session;
    const updateIntro = levelId === '1-1' && session.tutorial.introSeen === false;
    const nextTutorial = updateIntro ? { ...session.tutorial, introSeen: true } : session.tutorial;
    const updatedSave: SaveData | null = updateIntro
      ? {
          schemaVersion: 1,
          unlockedLevelId: session.unlockedLevelId,
          levels: session.levels,
          settings: session.settings,
          tutorial: nextTutorial,
        }
      : null;

    session.update({ topState: 'level_failed', tutorial: nextTutorial });
    if (updatedSave !== null) {
      try {
        context.saveService.write(updatedSave, 'level_failed');
      } catch {
        // write failures must not block settlement
      }
    }

    const result: FailedSettlementResult = {
      levelId,
      stars: 0,
      details: null,
      finalScore: 0,
      record: null,
      newRecord: false,
      unlockedLevelId: session.unlockedLevelId,
      nextLevelId: null,
      save: updatedSave,
    };
    context.events.dispatch('LevelFailed', result);
    return result;
  }

  private requireContext(levelId: LevelId): SettlementContext {
    if (this.contextProvider === undefined) {
      throw new Error(`Settlement context is required to settle level ${levelId}`);
    }
    return this.contextProvider(levelId);
  }
}
