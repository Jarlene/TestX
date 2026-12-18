import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  validatePlaybackAnswer, type PlaybackCommandChannel, type PlaybackUiIntent,
  type PlaybackUiProjection, type PlaybackUiReceipt,
} from '../../contracts/events';

/**
 * Translation only: no state, storage, audio, arbitration or retry here. The
 * injected public command owns event routing and preserves the original return.
 * It depends only on the independent public event contract, never on a domain
 * controller, composition root or concrete application instance.
 */
export function PlaybackControls({ channel, subscribe, read, children }: {
  channel: PlaybackCommandChannel;
  subscribe: (notify: () => void) => () => void;
  read: () => PlaybackUiProjection;
  children: (actions: {
    play(intent: PlaybackUiIntent): Promise<PlaybackUiReceipt>;
    projection: PlaybackUiProjection;
    subscribe: (notify: () => void) => () => void;
    read: () => PlaybackUiProjection;
  }) => ReactNode;
}) {
  const projection = useSyncExternalStore(subscribe, read, read);
  const play = async (intent: PlaybackUiIntent) => {
    const { answer, sequence, requestId } = await channel.send(intent);
    return validatePlaybackAnswer(answer, sequence, requestId);
  };
  const actions = { play, projection, subscribe, read };
  return <>{children(actions)}</>;
}
