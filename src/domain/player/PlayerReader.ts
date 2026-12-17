import type { PlayerProjection, PlayerReceipt } from '../player';

/** Checked generation token; it fences commands, it does not attest a physical effect. */
export type ProjectionToken = { readonly revision: number; readonly epoch: number };
const shape = (p: unknown): p is PlayerProjection => {
  if (!p || typeof p !== 'object') return false;
  const r = p as Record<string, unknown>;
  return Number.isSafeInteger(r.revision) && (r.revision as number) >= 0
    && ['idle', 'checking', 'playing', 'stopping', 'error', 'exhausted'].includes(r.phase as string)
    && typeof r.actionId === 'string' && typeof r.message === 'string'
    && (r.trackId === null || typeof r.trackId === 'string')
    && Number.isFinite(r.position) && Number.isFinite(r.volume) && typeof r.muted === 'boolean';
};
/** Original receipt publication and a monotone immutable read model. */
export class PlayerReader {
  private current: PlayerProjection;
  private receipts: PlayerReceipt[] = [];
  private delivered = new WeakSet<PlayerReceipt>();
  private listeners = new Set<() => void>();
  private epoch = 0;
  private stopped = false;
  private releasing = false;
  constructor(initial: PlayerProjection) {
    if (!shape(initial)) throw new Error('Invalid player projection');
    this.current = initial;
  }
  snapshot = (): PlayerProjection => this.current;
  publicSnapshot = (): PlayerProjection => this.current;
  /** UI subscriptions receive a stable value; it never creates objects per read. */
  renderSnapshot = this.snapshot;
  live = this.snapshot;
  stateToken = (): ProjectionToken => Object.freeze({ revision: this.current.revision, epoch: this.epoch });
  receiptLog = (): readonly PlayerReceipt[] => Object.freeze([...this.receipts]);
  /** A response's projection is separate from the original receipt and from the live read. */
  publicReceipt = (receipt: PlayerReceipt): PlayerReceipt => this.receipts.includes(receipt)
    ? Object.freeze({ ...receipt, projection: Object.freeze({ ...receipt.projection }) }) : receipt;
  subscribe = (listener: () => void): (() => void) => {
    if (this.stopped) return () => {};
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private notify() { for (const listener of [...this.listeners]) listener(); }
  private next(projection: PlayerProjection): boolean {
    if (this.stopped || !shape(projection)) return false;
    if (projection.revision < this.current.revision) return false;
    this.current = projection;
    if (projection.revision === this.tokenRevision) return true;
    this.tokenRevision = projection.revision;
    this.epoch++;
    this.notify();
    return true;
  }
  private tokenRevision = 0;
  preview(projection: PlayerProjection): void { this.next(projection); }
  /** Release begins: previews may show releasing/closed, but no action receipt may enter. */
  beginRelease(): void { this.releasing = true; }
  /** Log a synchronous controller receipt without allowing an older projection to overwrite. */
  deliver(receipt: PlayerReceipt): boolean {
    if (this.stopped || this.releasing || this.delivered.has(receipt)) return false;
    if (!shape(receipt.projection)) return false;
    this.delivered.add(receipt);
    this.receipts = [...this.receipts, receipt];
    this.next(receipt.projection);
    return true;
  }
  async publish(before: ProjectionToken, action: Promise<PlayerReceipt>): Promise<PlayerReceipt> {
    const receipt = await action;
    if (!shape(receipt.projection) || receipt.kind !== 'player'
      || typeof receipt.actionId !== 'string' || !['accepted', 'no-change', 'rejected'].includes(receipt.result)
      || receipt.version !== receipt.projection.revision || receipt.actionId !== receipt.projection.actionId) {
      throw new Error('Invalid player receipt');
    }
    if (this.delivered.has(receipt)) throw new Error('Duplicate player receipt');
    if (this.stopped || this.releasing || before.revision > receipt.projection.revision) return receipt;
    if (before.revision === receipt.projection.revision && before.epoch !== this.epoch) return receipt;
    if (!shape(receipt.projection)) return receipt;
    this.delivered.add(receipt);
    // Keep every settled original receipt; next() still refuses to let an older
    // projection overwrite a newer atomic read model.
    this.receipts = [...this.receipts, receipt];
    this.next(receipt.projection);
    return receipt;
  }
  dispose(): void {
    this.stopped = true;
    this.listeners.clear();
  }
}
