import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { validatePlaybackAnswer, type PlaybackCommandChannel } from '../../contracts/events';
import type { PlayerIntent, PlayerProjection, PlayerReceipt } from '../../domain/player';

/**
 * Translation only: no state, storage, audio, arbitration or retry here. The
 * injected public command owns event routing and preserves the original return.
 */
export function PlaybackControls({ channel, subscribe, read, children }: {
  channel: PlaybackCommandChannel;
  subscribe: (notify: () => void) => () => void;
  read: () => PlayerProjection;
  children: (actions: {
    play(intent: PlayerIntent): Promise<PlayerReceipt>;
    projection: PlayerProjection;
    subscribe: (notify: () => void) => () => void;
    read: () => PlayerProjection;
  }) => ReactNode;
}) {
  const projection = useSyncExternalStore(subscribe, read, read);
  const play = async (intent: PlayerIntent) => {
    const { answer, sequence } = await channel.send(intent);
    return validatePlaybackAnswer(answer, sequence);
  };
  const actions = { play, projection, subscribe, read };
  return <>{children(actions)}</>;
}
