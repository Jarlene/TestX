import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useServices } from '../../app/services';
import type { PlayerIntent, PlayerReceipt } from '../../domain/player';

/**
 * Translation only: no state, storage, audio, arbitration or retry here. The
 * injected public command owns event routing and preserves the original return.
 */
export function PlaybackControls({ port, children }: {
  port?: { dispatch(intent: PlayerIntent): Promise<PlayerReceipt> };
  children: (actions: { play(intent: PlayerIntent): Promise<PlayerReceipt>; projection: import('../../domain/player').PlayerProjection }) => ReactNode;
}) {
  const services = useServices();
  const source = services.reader;
  const projection = useSyncExternalStore(source.subscribe, source.snapshot);
  const actions = { play: async (intent: PlayerIntent) => port?.dispatch(intent) ?? services.commands.dispatch(intent), projection };
  return <>{children(actions)}</>;
}
