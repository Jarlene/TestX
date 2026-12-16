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
