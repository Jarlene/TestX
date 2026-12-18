import type { PlayerIntent, PlayerProjection, PlayerReceipt } from '../domain/player';
import { PlayerReader, type ProjectionToken } from '../domain/player/PlayerReader';
import {
  isCollectionIntent, isPlaybackUiIntent, validateCollectionAnswer, validatePlaybackAnswer,
  type CollectionCommandChannel, type CollectionIntent, type CollectionUiReceipt,
  type EventEnvelope, type EventReturn, type PlaybackCommandChannel, type PlaybackUiIntent,
  type PlaybackUiProjection, type PlaybackUiReceipt, type PlayerEventPort,
} from '../contracts/events';

/** Translate independent UI vocabulary to the canonical domain command. */
function toPlayerIntent(intent: PlaybackUiIntent): PlayerIntent {
  switch (intent.type) {
    case 'start': return { type: 'start', trackId: intent.trackId };
    case 'toggle': return { type: 'toggle' };
    case 'seek': return { type: 'seek', seconds: intent.seconds };
    case 'volume': return { type: 'volume', value: intent.value };
    case 'mute': return { type: 'mute' };
  }
}

/** Public seam: no backend knowledge, automatic retry, fabricated success or mutable verdict. */
export class PlaybackCommands implements PlaybackCommandChannel {
  private sequence = 0;
  readonly channelId: string;
  constructor(
    private readonly port: PlayerEventPort<PlaybackUiReceipt, PlaybackUiProjection>,
    channelId = 'primary',
  ) {
    if (!channelId) throw new Error('无效的公开事件通道');
    this.channelId = channelId;
  }
  async send(intent: PlaybackUiIntent) {
    if (!isPlaybackUiIntent(intent)) throw new Error('无效的公开播放意图');
    const sequence = ++this.sequence;
    const requestId = `${this.channelId}:${sequence}`;
    const envelope: EventEnvelope = {
      event: { type: 'player', intent }, scope: 'player', sequence, channelId: this.channelId, requestId,
    };
    const answer = await this.port.send(envelope);
    return { answer, sequence, requestId };
  }
  dispatch = async (intent: PlaybackUiIntent, _before?: ProjectionToken): Promise<PlaybackUiReceipt> => {
    const { answer, sequence, requestId } = await this.send(intent);
    return validatePlaybackAnswer(answer, sequence, requestId);
  };
}

/** Kept distinct from the public send: read does not submit an asynchronous gesture. */
export class PlaybackProjectionPort implements PlayerEventPort<PlaybackUiReceipt, PlaybackUiProjection> {
  /** Sequence is tracked per public channel, so independent consumers never collide. */
  private readonly sequences = new Map<string, number>();
  constructor(private readonly backend: {
    dispatch: (intent: PlayerIntent, before?: ProjectionToken) => Promise<PlayerReceipt>;
    snapshot: () => PlayerProjection;
  }, private readonly reader: PlayerReader) {}
  private response(
    value: Omit<EventReturn<PlaybackUiReceipt, PlaybackUiProjection>, 'scope'>,
    envelope?: EventEnvelope,
  ): EventReturn<PlaybackUiReceipt, PlaybackUiProjection> {
    return Object.freeze({
      ...value,
      scope: 'player' as const,
      ...(envelope ? {
        sequence: envelope.sequence,
        ...(envelope.channelId ? { channelId: envelope.channelId } : {}),
        ...(envelope.requestId ? { requestId: envelope.requestId } : {}),
      } : {}),
    });
  }
  read(): EventReturn<PlaybackUiReceipt, PlaybackUiProjection> {
    const p = this.reader.publicSnapshot();
    return this.response({ actionId: null, domain: 'player', version: p.revision, projection: p });
  }
  async send(envelope: EventEnvelope): Promise<EventReturn<PlaybackUiReceipt, PlaybackUiProjection>> {
    if (!envelope || envelope.scope !== 'player') throw new Error('无效的公开播放事件');
    const event = envelope.event;
    if (!event || typeof event !== 'object') throw new Error('无效的公开播放事件');
    if (event.type === 'release') throw new Error('请在服务边界释放播放器');
    if (event.type === 'read') return this.read();
    if (event.type !== 'player' || !isPlaybackUiIntent(event.intent)) throw new Error('无效的公开播放事件');
    const channelId = envelope.channelId ?? 'primary';
    const previous = this.sequences.get(channelId) ?? 0;
    if (!Number.isSafeInteger(envelope.sequence) || envelope.sequence <= previous) {
      throw new Error('重复或过时的公开事件序号');
    }
    this.sequences.set(channelId, envelope.sequence);
    const before = this.reader.stateToken();
    const pending = this.backend.dispatch(toPlayerIntent(event.intent), before);
    if (event.intent.type === 'mute' || event.intent.type === 'volume') return this.observe(pending, envelope);
    const original = await this.reader.publish(before, pending);
    return this.receiptResponse(original, envelope);
  }
  private receiptResponse(original: PlayerReceipt, envelope: EventEnvelope): EventReturn<PlaybackUiReceipt, PlaybackUiProjection> {
    return this.response({
      actionId: original.actionId, domain: 'player', version: original.version,
      result: original.result,
      ...(original.reason ? { reason: original.reason } : {}),
      failedId: original.projection.failedId,
      receipt: original,
      projection: this.reader.publicReceipt(original).projection,
    }, envelope);
  }
  private async observe(pending: Promise<PlayerReceipt>, envelope: EventEnvelope): Promise<EventReturn<PlaybackUiReceipt, PlaybackUiProjection>> {
    const original = await pending;
    // The mutation remains visible even if a quota/storage window is read-only.
    // A full log can still throw; the original public error is not replaced.
    this.reader.deliver(original);
    return this.receiptResponse(original, envelope);
  }
}

/** Public collection seam: validates UI intents and preserves the writer's original receipt. */
export class CollectionCommands implements CollectionCommandChannel {
  private sequence = 0;
  readonly channelId: string;
  constructor(private readonly writer: { command(intent: CollectionIntent): CollectionUiReceipt }, channelId = 'primary') {
    if (!channelId) throw new Error('无效的公开事件通道');
    this.channelId = channelId;
  }
  async send(intent: CollectionIntent) {
    if (!isCollectionIntent(intent)) throw new Error('无效的公开收藏意图');
    const sequence = ++this.sequence;
    const requestId = `${this.channelId}:${sequence}`;
    const receipt = this.writer.command(intent);
    if (!receipt || receipt.actionId !== intent.actionId || receipt.domain !== 'collection' || receipt.kind !== 'collection') {
      throw new Error('无效的公开收藏回执');
    }
    const answer: EventReturn<CollectionUiReceipt> = Object.freeze({
      actionId: receipt.actionId, domain: 'collection', scope: receipt.scope,
      channelId: this.channelId, requestId, sequence, version: receipt.version,
      result: receipt.result, ...(receipt.reason ? { reason: receipt.reason } : {}), receipt,
    });
    return { answer, sequence, requestId };
  }
  dispatch = async (intent: CollectionIntent): Promise<CollectionUiReceipt> => {
    const { answer, sequence, requestId } = await this.send(intent);
    return validateCollectionAnswer(answer, sequence, requestId);
  };
}

export const visibleAction = (phase: string, trackId: string | null, failedId: string | null): PlaybackUiIntent | null => {
  if (phase === 'playing') return { type: 'toggle' };
  if (phase === 'idle' && trackId) return { type: 'start', trackId };
  if (phase === 'error' && failedId) return { type: 'start', trackId: failedId };
  return null;
};
