/** UI vocabulary. These objects never carry backend state, receipts or storage. */
export type PlayerEvent =
  | { readonly type: 'player'; readonly intent: import('../domain/player').PlayerIntent }
  | { readonly type: 'read' }
  | { readonly type: 'release' };

export type EventEnvelope<E = PlayerEvent> = {
  readonly event: E;
  /** Adapter-wide sequence, independent of controller action ids. */
  readonly sequence: number;
  readonly scope: 'player';
};

/** The receipt is the domain's original object, not a UI acknowledgement. */
export type EventReturn<R> = {
  readonly actionId: string | null;
  readonly domain: 'player';
  readonly scope: 'player';
  readonly sequence?: number;
  readonly version: number;
  readonly result?: 'accepted' | 'no-change' | 'rejected';
  readonly receipt?: R;
  readonly projection?: R extends { readonly projection: infer P } ? P : never;
};

export interface PlayerEventPort<R> {
  send(envelope: EventEnvelope): Promise<EventReturn<R>>;
  read(): EventReturn<R>;
}

/** One transport-local sequence domain shared by every independently routed control surface. */
let sequence = 0;
let bound: PlayerEventPort<import('../domain/player').PlayerReceipt> | null = null;
export function bindPlaybackEvents(port: PlayerEventPort<import('../domain/player').PlayerReceipt>): () => void {
  const previous = bound;
  bound = port;
  return () => { if (bound === port) bound = previous; };
}
export const nextPlaybackEventSequence = () => ++sequence;
export const PLAYBACK_EVENT_PORT: PlayerEventPort<import('../domain/player').PlayerReceipt> = Object.freeze({
  send: (envelope: EventEnvelope) => bound ? bound.send(envelope) : Promise.reject(new Error('此控件未接入受控播放宿主')),
  read: () => { if (!bound) throw new Error('此控件未接入受控播放宿主'); return bound.read(); },
});
