import type { PlayerProjection, PlayerReceipt } from '../player';

/** Commit whole projections and their original receipts together, never a reader-owned shadow state. */
export class PlayerReader {
  private current: PlayerProjection;
  private receipts: PlayerReceipt[];
  private readonly listeners = new Set<() => void>();
  constructor(initial: PlayerProjection, receipts: readonly PlayerReceipt[] = []) {
    this.current = initial;
    this.receipts = [...receipts];
  }
  snapshot = (): PlayerProjection => this.current;
  receiptLog = (): readonly PlayerReceipt[] => this.receipts;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  publish(projection: PlayerProjection, receipt: PlayerReceipt): void {
    if (receipt.projection !== projection) throw new Error('回执与投影不是同一次提交');
    if (projection.revision <= this.current.revision) return;
    this.current = projection;
    this.receipts = [...this.receipts, receipt];
    for (const listener of this.listeners) listener();
  }
  clear(): void {
    this.receipts = [];
    this.listeners.clear();
  }
}
