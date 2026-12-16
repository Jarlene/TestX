import type { PlayerIntent, PlayerReceipt } from '../domain/player';

/** Stable public command seam. Deliberately no retries, synthesized receipts or state repairs. */
export class PlaybackCommands {
  constructor(private readonly player: { dispatch: (intent: PlayerIntent) => Promise<PlayerReceipt> }) {}
  dispatch = (intent: PlayerIntent): Promise<PlayerReceipt> => this.player.dispatch(intent);
}
export const visibleAction = (phase: string, trackId: string | null, failedId: string | null): PlayerIntent | null => {
  if (phase === 'playing') return { type: 'toggle' };
  if (phase === 'idle' && trackId) return { type: 'start', trackId };
  if (phase === 'error' && failedId) return { type: 'start', trackId: failedId };
  return null;
};
