export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MemoryStorageOptions {
  readonly throwOnGet?: boolean;
  readonly throwOnSet?: boolean;
  readonly readBackOverride?: string | null;
  readonly failAfterN?: number;
}

export class MemoryStorageAdapter implements StoragePort {
  private readonly data = new Map<string, string>();
  private readonly options: MemoryStorageOptions;
  private setCount = 0;

  constructor(options: MemoryStorageOptions = {}) {
    this.options = { ...options };
  }

  getItem(key: string): string | null {
    if (this.options.throwOnGet) {
      throw new Error('MemoryStorageAdapter: simulated getItem failure');
    }
    if (this.options.readBackOverride !== undefined) {
      return this.options.readBackOverride;
    }
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.options.throwOnSet) {
      throw new Error('MemoryStorageAdapter: simulated setItem failure');
    }
    const { failAfterN } = this.options;
    if (failAfterN !== undefined && this.setCount >= failAfterN) {
      throw new Error(`MemoryStorageAdapter: simulated setItem failure (failAfterN=${failAfterN})`);
    }
    this.setCount += 1;
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }
}

export class LocalStorageAdapter implements StoragePort {
  private readonly storage: StorageLike | undefined;

  constructor(storage?: StorageLike) {
    this.storage = storage;
  }

  private target(): StorageLike {
    return this.storage ?? globalThis.localStorage;
  }

  getItem(key: string): string | null {
    return this.target().getItem(key);
  }

  setItem(key: string, value: string): void {
    this.target().setItem(key, value);
  }

  removeItem(key: string): void {
    this.target().removeItem(key);
  }
}
