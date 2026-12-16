import type { PlayerIntent, PlayerReceipt } from '../domain/player';
import { PlayerReader, type ProjectionToken } from '../domain/player/PlayerReader';
import type { EventEnvelope, EventReturn, PlayerEventPort } from '../contracts/events';

/** Public seam: no backend knowledge, automatic retry, fabricated success or mutable verdict. */
export class PlaybackCommands {
  private sequence = 0;
  constructor(private readonly port: PlayerEventPort<PlayerReceipt>) {}
  dispatch = async (intent: PlayerIntent, _before?: ProjectionToken): Promise<PlayerReceipt> => {
    const envelope: EventEnvelope = { event: { type: 'player', intent }, scope: 'player', sequence: ++this.sequence };
    const returned = await this.port.send(envelope);
    if (returned.domain !== 'player' || returned.scope !== 'player' || !returned.receipt || !returned.actionId) {
      throw new Error('无效的公开事件回执');
    }
    return returned.receipt;
  };
}
/** Kept distinct from the public send: read does not submit an asynchronous gesture. */
export class PlaybackProjectionPort implements PlayerEventPort<PlayerReceipt> {
  private sequence = 0;
  constructor(private readonly backend: {
    dispatch: (intent: PlayerIntent, before?: ProjectionToken) => Promise<PlayerReceipt>;
    snapshot: () => import('../domain/player').PlayerProjection;
  }, private readonly reader: PlayerReader) {}
  private response(value: Omit<EventReturn<PlayerReceipt>, 'scope'>, envelope?: EventEnvelope): EventReturn<PlayerReceipt> {
    return Object.freeze({ ...value, scope: envelope?.scope ?? 'player', ...(envelope ? { sequence: envelope.sequence } : {}) } as EventReturn<PlayerReceipt>);
  }
  read(): EventReturn<PlayerReceipt> {
    const p = this.reader.publicSnapshot();
    return this.response({ actionId: null, domain: 'player', version: p.revision, projection: p });
  }
  async send(envelope: EventEnvelope): Promise<EventReturn<PlayerReceipt>> {
    const event = envelope.event;
    if (envelope.scope !== 'player' || event.type === 'release') throw new Error('请在服务边界释放播放器');
    if (event.type === 'read') return this.read();
    if (envelope.sequence <= this.sequence) throw new Error('重复或过时的公开事件序号');
    this.sequence = envelope.sequence;
    const before = this.reader.stateToken();
    const pending = this.backend.dispatch(event.intent, before);
    if (event.intent.type === 'mute' || event.intent.type === 'volume') return this.observe(pending, envelope);
    const original = await this.reader.publish(before, pending);
    return this.response({ actionId: original.actionId, domain: 'player', version: original.version,
      result: original.result, receipt: original, projection: this.reader.publicReceipt(original).projection }, envelope);
  }
  private async observe(pending: Promise<PlayerReceipt>, envelope: EventEnvelope): Promise<EventReturn<PlayerReceipt>> {
    const original = await pending;
    // The mutation remains visible even if a quota/storage window is read-only.
    // A full log can still throw; the original public error is not replaced.
    if (!this.reader.receiptLog().includes(original)) void this.reader.publish(this.reader.stateToken(), Promise.resolve(original)).catch(() => {});
    return this.response({ actionId: original.actionId, domain: 'player', version: original.version,
      result: original.result, receipt: original, projection: this.reader.publicReceipt(original).projection }, envelope);
  }
}
export const visibleAction = (phase: string, trackId: string | null, failedId: string | null): PlayerIntent | null => {
  if (phase === 'playing') return { type: 'toggle' };
  if (phase === 'idle' && trackId) return { type: 'start', trackId };
  if (phase === 'error' && failedId) return { type: 'start', trackId: failedId };
  return null;
};
