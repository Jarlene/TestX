import { useSyncExternalStore } from 'react';
import { useServices } from '../../app/services';
import type { PlayerIntent, PlayerReceipt } from '../../domain/player';

/** Real UI adapter context. Wraps the actual page; never supplies a shadow backend or receipt. */
export function PlaybackControls({ children }: { children: (actions: { act: (intent: PlayerIntent) => Promise<PlayerReceipt> }) => React.ReactNode }) {
  const services = useServices();
  useSyncExternalStore(services.reader.subscribe, services.reader.snapshot);
  return <>{children({ act: services.commands.dispatch })}</>;
}
