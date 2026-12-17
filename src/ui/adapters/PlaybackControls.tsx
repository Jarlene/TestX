import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { PlayerEventPort } from '../../contracts/events';
import type { PlayerIntent, PlayerReceipt } from '../../domain/player';
import { nextPlaybackEventSequence, PLAYBACK_EVENT_PORT } from '../../contracts/events';

/**
 * Translation only: no state, storage, audio, arbitration or retry here. The
 * injected public command owns event routing and preserves the original return.
 */
export function PlaybackControls({ port, subscribe, read, children }: {
  port?: PlayerEventPort<PlayerReceipt>;
  subscribe: (notify: () => void) => () => void;
  read: () => import('../../domain/player').PlayerProjection;
  children: (actions: { play(intent: PlayerIntent): Promise<PlayerReceipt>; projection: import('../../domain/player').PlayerProjection }) => ReactNode;
}) {
  const projection = useSyncExternalStore(subscribe, read, read);
  const play = async (intent: PlayerIntent) => {
    const sequence = port ? ++nextEvent : nextPlaybackEventSequence();
    const events = port ?? PLAYBACK_EVENT_PORT;
    const envelope = { event: { type: 'player' as const, intent }, scope: 'player' as const, sequence };
    const answer = await events.send(envelope);
    if (!answer.receipt || answer.scope !== 'player' || answer.domain !== 'player'
      || answer.sequence !== envelope.sequence || answer.actionId !== answer.receipt.actionId
      || answer.version !== answer.receipt.version) throw new Error('无效的公开事件回执');
    return answer.receipt;
  };
  const actions = { play, projection };
  return <>{children(actions)}</>;
}
let nextEvent = 0;
