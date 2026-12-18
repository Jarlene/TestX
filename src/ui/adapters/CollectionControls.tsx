import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  validateCollectionAnswer, type CollectionCommandChannel, type CollectionIntent,
  type CollectionUiReceipt, type CollectionUiState,
} from '../../contracts/events';

/**
 * Translation only: no state, storage or write path here. The injected public
 * collection command owns routing and returns the writer's original receipt.
 * It depends only on the independent public event contract.
 */
export function CollectionControls({ channel, subscribe, read, children }: {
  channel: CollectionCommandChannel;
  subscribe: (notify: () => void) => () => void;
  read: () => CollectionUiState;
  children: (actions: {
    send(intent: CollectionIntent): Promise<CollectionUiReceipt>;
    state: CollectionUiState;
    subscribe: (notify: () => void) => () => void;
    read: () => CollectionUiState;
  }) => ReactNode;
}) {
  const state = useSyncExternalStore(subscribe, read, read);
  const send = async (intent: CollectionIntent) => {
    const { answer, sequence, requestId } = await channel.send(intent);
    return validateCollectionAnswer(answer, sequence, requestId);
  };
  const actions = { send, state, subscribe, read };
  return <>{children(actions)}</>;
}
