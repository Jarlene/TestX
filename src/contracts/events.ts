/** UI vocabulary. These objects never carry backend state, receipts or storage. */
export type PlayerEvent =
  | { readonly type: 'player'; readonly intent: import('../domain/player').PlayerIntent }
  | { readonly type: 'read' }
  | { readonly type: 'release' };

export type EventEnvelope<E = PlayerEvent> = {
  readonly event: E;
  /** Per-channel sequence, independent of controller action ids. */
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

/** Structural seam consumed by a control adapter; no module-global binding. */
export interface PlaybackCommandChannel {
  send(intent: import('../domain/player').PlayerIntent): Promise<{ answer: EventReturn<import('../domain/player').PlayerReceipt>; sequence: number }>;
}

/** One channel owns its own monotone sequence; two assemblies never share state. */
export class PlaybackEventChannel {
  private sequence = 0;
  constructor(private readonly port: PlayerEventPort<import('../domain/player').PlayerReceipt>) {}
  async send(intent: import('../domain/player').PlayerIntent) {
    const sequence = ++this.sequence;
    const envelope: EventEnvelope = { event: { type: 'player', intent }, scope: 'player', sequence };
    const answer = await this.port.send(envelope);
    return { answer, sequence };
  }
  read() { return this.port.read(); }
}

/** Check the public return envelope and hand back the domain's original receipt. */
export function validatePlaybackAnswer(
  answer: EventReturn<import('../domain/player').PlayerReceipt>,
  sequence: number,
): import('../domain/player').PlayerReceipt {
  if (answer.domain !== 'player' || answer.scope !== 'player' || answer.sequence !== sequence
    || !answer.receipt || !answer.actionId || answer.actionId !== answer.receipt.actionId
    || answer.version !== answer.receipt.version
    || (answer.result !== undefined && answer.result !== answer.receipt.result)) {
    throw new Error('无效的公开事件回执');
  }
  return answer.receipt;
}
