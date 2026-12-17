/**
 * DR-06 save orchestration: load classification, corrupt backup idempotency,
 * readback verification and write degradation.
 */

import {
  createDefaultSave,
  getSaveByteLength,
  SAVE_KEYS,
  SAVE_MAX_BYTES,
  serializeSave,
  type SaveData,
} from '../core/saveSchema';
import { classifyAndRepairSave } from '../core/saveValidator';
import type { ClockPort } from '../platform/clock';
import type { LoggerPort } from '../platform/logger';
import type { StoragePort } from '../platform/storage';

export type NoticeKey = 'notice.storageUnavailable' | 'notice.versionIncompatible';

export type SaveServiceMode = 'normal' | 'readonly' | 'degraded';

export type SaveWriteTrigger =
  | 'level_complete'
  | 'level_failed'
  | 'settings_change'
  | 'tutorial_update'
  | 'ability_tip_seen'
  | 'reset_progress';

export interface SaveServiceLoadResult {
  readonly mode: SaveServiceMode;
  readonly save: SaveData;
  readonly repaired: boolean;
  readonly backedUp: boolean;
  readonly modifiedFields: readonly string[];
}

export type SaveWriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'too_large' | 'write_failed' | 'readback_failed' }
  | { readonly skipped: true; readonly reason: 'readonly' | 'degraded' };

export interface SaveServiceOptions {
  readonly storage: StoragePort;
  readonly clock: ClockPort;
  readonly logger: LoggerPort;
  readonly notify: (key: NoticeKey) => void;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => deepEqual(item, b[index]));
  }
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  if (aKeys.length !== Object.keys(bRecord).length) {
    return false;
  }
  return aKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(bRecord, key) && deepEqual(aRecord[key], bRecord[key]),
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class SaveService {
  private currentMode: SaveServiceMode = 'normal';
  private readonly notified = new Set<NoticeKey>();

  constructor(private readonly options: SaveServiceOptions) {}

  get mode(): SaveServiceMode {
    return this.currentMode;
  }

  get isReadonly(): boolean {
    return this.currentMode === 'readonly';
  }

  get isDegraded(): boolean {
    return this.currentMode === 'degraded';
  }

  private notifyOnce(key: NoticeKey): void {
    if (this.notified.has(key)) {
      return;
    }
    this.notified.add(key);
    this.options.notify(key);
  }

  private defaultResult(
    mode: 'normal' | 'degraded' | 'readonly',
    backedUp = false,
  ): SaveServiceLoadResult {
    return {
      mode,
      save: createDefaultSave(),
      repaired: false,
      backedUp,
      modifiedFields: [],
    };
  }

  private enterDegraded(errorType: string, error?: unknown): void {
    this.currentMode = 'degraded';
    this.notifyOnce('notice.storageUnavailable');
    const message = error === undefined ? errorType : errorMessage(error);
    this.options.logger.error('save', errorType, message);
  }

  load(): SaveServiceLoadResult {
    if (this.currentMode === 'degraded') {
      return this.defaultResult('degraded');
    }

    let raw: string | null;
    try {
      raw = this.options.storage.getItem(SAVE_KEYS.main);
    } catch (error) {
      this.enterDegraded('SAVE_READ_FAILED', error);
      return this.defaultResult('degraded');
    }

    if (raw === null) {
      this.currentMode = 'normal';
      return this.defaultResult('normal');
    }

    const classified = classifyAndRepairSave(raw, this.options.clock.nowDateIso());

    if (classified.mode === 'readonly') {
      this.currentMode = 'readonly';
      this.notifyOnce('notice.versionIncompatible');
      return this.defaultResult('readonly');
    }

    if (classified.mode === 'corrupt') {
      return this.recoverCorrupt(raw);
    }

    this.currentMode = 'normal';
    const modifiedFields = [...(classified.modifiedFields ?? [])];
    if (classified.repaired === true) {
      this.options.logger.warn('save', 'SAVE_FIELDS_REPAIRED', modifiedFields.join(','));
    }
    return {
      mode: 'normal',
      save: classified.save,
      repaired: classified.repaired === true,
      backedUp: false,
      modifiedFields,
    };
  }

  private recoverCorrupt(raw: string): SaveServiceLoadResult {
    try {
      const existingBackup = this.options.storage.getItem(SAVE_KEYS.corrupt);
      if (existingBackup !== raw) {
        this.options.storage.setItem(SAVE_KEYS.corrupt, raw);
      }
    } catch (error) {
      this.enterDegraded('SAVE_BACKUP_FAILED', error);
      return this.defaultResult('degraded');
    }

    const defaultSave = createDefaultSave();
    try {
      this.options.storage.setItem(SAVE_KEYS.main, serializeSave(defaultSave));
      const readBack = this.options.storage.getItem(SAVE_KEYS.main);
      if (readBack === null || !deepEqual(JSON.parse(readBack), defaultSave)) {
        throw new Error('default save readback mismatch');
      }
    } catch (error) {
      this.enterDegraded('SAVE_WRITE_FAILED', error);
      return this.defaultResult('degraded');
    }

    this.currentMode = 'normal';
    return this.defaultResult('normal', true);
  }

  write(save: SaveData, trigger: SaveWriteTrigger): SaveWriteResult {
    if (this.currentMode === 'readonly') {
      return { skipped: true, reason: 'readonly' };
    }
    if (this.currentMode === 'degraded') {
      return { skipped: true, reason: 'degraded' };
    }

    const json = serializeSave(save);
    const bytes = getSaveByteLength(json);
    if (bytes > SAVE_MAX_BYTES) {
      this.options.logger.error('save', 'SAVE_TOO_LARGE', String(bytes));
      return { ok: false, reason: 'too_large' };
    }

    try {
      this.options.storage.setItem(SAVE_KEYS.main, json);
    } catch (error) {
      this.enterDegraded('SAVE_WRITE_FAILED', error);
      return { ok: false, reason: 'write_failed' };
    }

    try {
      const readBack = this.options.storage.getItem(SAVE_KEYS.main);
      if (readBack === null || !deepEqual(JSON.parse(readBack), save)) {
        throw new Error('save readback mismatch');
      }
    } catch (error) {
      this.enterDegraded('SAVE_READBACK_FAILED', error);
      return { ok: false, reason: 'readback_failed' };
    }

    this.options.logger.info('save', 'SAVE_WRITTEN', trigger);
    return { ok: true };
  }
}
