import type { PlayerProjection, PlayerReceipt } from '../player';

/** Read visibility is a checked integer generation, independent of receipt origin. */
export type ProjectionToken = { readonly revision: number; readonly epoch: number };
const shape = (p: unknown): p is PlayerProjection => {
  if (!p || typeof p !== 'object') return false;
  const record = p as Record<string, unknown>;
  return Number.isSafeInteger(record.revision) && (record.revision as number) >= 0
    && ['idle', 'checking', 'playing', 'stopping', 'error', 'exhausted'].includes(record.phase as string)
    && typeof record.actionId === 'string'
    && (record.trackId === null || typeof record.trackId === 'string');
};
/**
 * Publishes immutable read snapshots on a single monotonic generation.
 * Receipts are immutable records of original controller results. A committed
 * receipt returns the same record, never a synthesized result. At a fence,
 * an earlier receipt has no future visibility; its original result remains in
 * the log with its original version. UI reads never use a receipt as a token.
 */
export class PlayerReader {
  private current: PlayerProjection;
  private receipts: PlayerReceipt[] = [];
  private readonly listeners = new Set<() => void>();
  private epoch = 0;
  constructor(initial: PlayerProjection) {

    if (!shape(initial)) throw new Error('无效的初始投影');

    this.current = initial;

  }

  snapshot = (): PlayerProjection => this.current;

  stateToken = (): ProjectionToken => Object.freeze({ revision: this.current.revision, epoch: this.epoch });

  receiptLog = (): readonly PlayerReceipt[] => this.receipts;

  subscribe = (listener: () => void): (() => void) => {

    this.listeners.add(listener);

    return () => this.listeners.delete(listener);

  };

  private next(projection: PlayerProjection): void {

    if (!shape(projection) || projection.revision <= this.current.revision) return;

    this.current = projection;

    this.epoch++;
    for (const listener of [...this.listeners]) listener();
  }
  /** Provider-only pending projection preview. It has no receipt and never replaces one. */
  preview(projection: PlayerProjection): void { this.next(projection); }
  /** Record only the original final projection, and only once in this Reader. */
  private readonly delivered = new WeakSet<PlayerReceipt>();
  async publish(before: ProjectionToken, action: Promise<PlayerReceipt>): Promise<PlayerReceipt> {
    const receipt = await action;
    if (!shape(receipt.projection) || receipt.kind !== 'player'
      || typeof receipt.actionId !== 'string' || !['accepted', 'no-change', 'rejected'].includes(receipt.result)
      || receipt.version !== receipt.projection.revision || receipt.actionId !== receipt.projection.actionId) {
      throw new Error('无效的播放器回执');
    }
    if (this.delivered.has(receipt)) throw new Error('同一条回执不能重复交付');
    if (before.revision > receipt.projection.revision) return receipt;
    this.delivered.add(receipt);
    if (before.revision === receipt.projection.revision && before.epoch !== this.epoch) {
      // A stale fence: publish no verdict from this attempt. Its real original receipt
      // is returned to its original caller, with identity and revision intact.
      return receipt;
    }
    // A concurrent gesture may advance the live projection before this original receipt settles.
    // Record it in its own version; it never reverts the live read.
    this.receipts = [...this.receipts, receipt];
    return receipt;
  }
  /** Deliberately not hooked to component unmount: model disposal owns resource disposal. */
  dispose(): void { this.receipts = []; this.listeners.clear(); }
}
