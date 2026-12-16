import type { PlayerIntent, PlayerReceipt } from '../domain/player';
import type { ProjectionToken } from '../domain/player/PlayerReader';

/** Stable public command seam. No retries, invented receipts or state repair. */
export class PlaybackCommands {
  constructor(private readonly player: { dispatch: (intent: PlayerIntent, before?: ProjectionToken) => Promise<PlayerReceipt> }) {}
  dispatch = (intent: PlayerIntent, before?: ProjectionToken): Promise<PlayerReceipt> => this.player.dispatch(intent, before);
}
export const visibleAction = (phase: string, trackId: string | null, failedId: string | null): PlayerIntent | null => {
  if (phase === 'playing') return { type: 'toggle' };
  if (phase === 'idle' && trackId) return { type: 'start', trackId };
  if (phase === 'error' && failedId) return { type: 'start', trackId: failedId };
  return null;
};
