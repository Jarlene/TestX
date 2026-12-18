import { byId, type CatalogItem } from './catalog';
import type { CollectionIntent, CollectionScope, CollectionUiReceipt } from '../contracts/events';
export type CollectionKind = 'songs' | 'playlists' | 'albums' | 'artists';
export interface Preferences { volume: number; soundEffect: 'loud' | 'subtle'; reduceMotion: boolean; }
export interface CollectionState {
  readonly songs: readonly string[];
  readonly playlists: readonly string[];
  readonly albums: readonly string[];
  readonly artists: readonly string[];
  readonly preferences: Preferences;
  readonly revision: number;
  readonly status: 'ready' | 'unavailable';
  readonly message: string;
}
export interface CollectionStorage {
  read(): string | null;
  write(value: string): boolean;
}
export const defaultPreferences: Preferences = { volume: 0.65, soundEffect: 'loud', reduceMotion: false };
export const emptyCollection = (): CollectionState => ({
  songs: [], playlists: [], albums: [], artists: [], preferences: defaultPreferences,
  revision: 0, status: 'ready', message: '把喜欢的声音留在这里。',
});
const field: Record<CollectionKind, keyof Pick<CollectionState, CollectionKind>> = {
  songs: 'songs', playlists: 'playlists', albums: 'albums', artists: 'artists',
};
const listKeyForKind: Record<CatalogItem['kind'], CollectionKind> = {
  song: 'songs', playlist: 'playlists', album: 'albums', artist: 'artists',
};
export class CollectionController {
  private state: CollectionState;
  private readonly listeners = new Set<() => void>();
  constructor(private readonly storage: CollectionStorage) {
    this.state = emptyCollection();
    const serialized = storage.read();
    if (serialized === null) return;
    try {
      const data: unknown = JSON.parse(serialized);
      if (!data || typeof data !== 'object') throw new Error('无效存储');
      const obj = data as Record<string, unknown>;
      const keys = ['songs', 'playlists', 'albums', 'artists'] as const;
      for (const key of keys) {
        const arr = obj[key];
        if (!Array.isArray(arr) || arr.length > 2000 || arr.some(id => typeof id !== 'string' || id.length > 80)) throw new Error('无效列表');
      }
      const pref = obj.preferences as Preferences | undefined;
      if (!pref || typeof pref.volume !== 'number' || !Number.isFinite(pref.volume) || pref.volume < 0 || pref.volume > 1 ||
          !['loud', 'subtle'].includes(pref.soundEffect) || typeof pref.reduceMotion !== 'boolean') throw new Error('无效偏好');
      this.state = {
        songs: [...new Set(obj.songs as string[])], playlists: [...new Set(obj.playlists as string[])],
        albums: [...new Set(obj.albums as string[])], artists: [...new Set(obj.artists as string[])],
        preferences: { volume: pref.volume, soundEffect: pref.soundEffect, reduceMotion: pref.reduceMotion },
        revision: 0, status: 'ready', message: '已从本机读取音乐收藏。',
      };
    } catch {
      this.state = { ...emptyCollection(), status: 'unavailable', message: '本页收藏暂不可读；仍可浏览，刷新后将重新读取。' };
    }
  }
  snapshot = (): CollectionState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener); return () => { this.listeners.delete(listener); };
  };
  private publish(state: CollectionState): void {
    this.state = { ...state, revision: this.state.revision + 1 };
    for (const listener of [...this.listeners]) listener();
  }
  private write(state: CollectionState): boolean {
    const { songs, playlists, albums, artists, preferences } = state;
    try { return this.storage.write(JSON.stringify({ songs, playlists, albums, artists, preferences })); } catch { return false; }
  }
  /**
   * Canonical collection command with versioned receipts. Field, scope and
   * revision checks precede any storage write; no-change and rejected commands
   * never call setItem or advance the confirmed revision.
   */
  command(intent: CollectionIntent): CollectionUiReceipt {
    const actionId = intent && typeof intent === 'object' && typeof intent.actionId === 'string' ? intent.actionId : '';
    const scope: CollectionScope = intent && typeof intent === 'object'
      && (intent.scope === 'favorites' || intent.scope === 'preferences' || intent.scope === 'both')
      ? intent.scope : 'favorites';
    const result = (outcome: CollectionUiReceipt['result'], reason?: string): CollectionUiReceipt => Object.freeze({
      actionId, kind: 'collection' as const, domain: 'collection' as const, scope,
      version: this.state.revision, result: outcome, ...(reason ? { reason } : {}),
    });
    if (!intent || typeof intent !== 'object' || !actionId) return result('rejected', 'invalidInput');
    if (!Number.isSafeInteger(intent.expectedUserRevision) || intent.expectedUserRevision !== this.state.revision) {
      return result('rejected', 'versionConflict');
    }
    if (this.state.status === 'unavailable') return result('rejected', 'storageUnavailable');
    if (intent.kind === 'favorite' || intent.kind === 'unfavorite') {
      if (intent.scope !== 'favorites' && intent.scope !== 'both') return result('rejected', 'invalidScope');
      if (typeof intent.targetId !== 'string' || !intent.targetId) return result('rejected', 'invalidInput');
      const item = byId(intent.targetId);
      if (!item) return result('rejected', 'unknownTarget');
      const listKey = listKeyForKind[item.kind];
      const saved = this.state[listKey];
      const present = saved.includes(intent.targetId);
      if (intent.kind === 'favorite' && present) return result('no-change');
      if (intent.kind === 'unfavorite' && !present) return result('no-change');
      const nextKey = intent.kind === 'favorite' ? [...saved, intent.targetId] : saved.filter(id => id !== intent.targetId);
      const next: CollectionState = { ...this.state, [listKey]: nextKey };
      if (!this.write(next)) return result('rejected', 'writeFailed');
      this.publish({
        ...next, status: 'ready',
        message: intent.kind === 'favorite' ? '已收藏，并保存在本机。' : '已取消收藏。',
      });
      return result('accepted');
    }
    if (intent.kind === 'setPreference') {
      if (intent.scope !== 'preferences' && intent.scope !== 'both') return result('rejected', 'invalidScope');
      const value = intent.value;
      if (!value || typeof value !== 'object') return result('rejected', 'invalidInput');
      const keys = Object.keys(value).filter(key => (value as Record<string, unknown>)[key] !== undefined);
      if (keys.length !== 1) return result('rejected', 'invalidInput');
      const current = this.state.preferences;
      let nextPreferences: Preferences;
      const key = keys[0];
      if (key === 'volume') {
        const volume = (value as { volume?: unknown }).volume;
        if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0 || volume > 1) return result('rejected', 'invalidInput');
        if (current.volume === volume) return result('no-change');
        nextPreferences = { ...current, volume };
      } else if (key === 'soundEffect') {
        const soundEffect = (value as { soundEffect?: unknown }).soundEffect;
        if (soundEffect !== 'loud' && soundEffect !== 'subtle') return result('rejected', 'invalidInput');
        if (current.soundEffect === soundEffect) return result('no-change');
        nextPreferences = { ...current, soundEffect };
      } else if (key === 'reduceMotion') {
        const reduceMotion = (value as { reduceMotion?: unknown }).reduceMotion;
        if (typeof reduceMotion !== 'boolean') return result('rejected', 'invalidInput');
        if (current.reduceMotion === reduceMotion) return result('no-change');
        nextPreferences = { ...current, reduceMotion };
      } else {
        return result('rejected', 'invalidInput');
      }
      const next: CollectionState = { ...this.state, preferences: nextPreferences };
      if (!this.write(next)) return result('rejected', 'writeFailed');
      this.publish({ ...next, message: '设置已保存到本机。' });
      return result('accepted');
    }
    if (intent.kind === 'clearAll') {
      if (intent.scope !== 'favorites' && intent.scope !== 'preferences' && intent.scope !== 'both') return result('rejected', 'invalidScope');
      const clearFavorites = intent.scope === 'favorites' || intent.scope === 'both';
      const clearPreferences = intent.scope === 'preferences' || intent.scope === 'both';
      const hasFavorites = this.state.songs.length + this.state.playlists.length + this.state.albums.length + this.state.artists.length > 0;
      const preferencesAreDefault = this.state.preferences.volume === defaultPreferences.volume
        && this.state.preferences.soundEffect === defaultPreferences.soundEffect
        && this.state.preferences.reduceMotion === defaultPreferences.reduceMotion;
      if ((!clearFavorites || !hasFavorites) && (!clearPreferences || preferencesAreDefault)) return result('no-change');
      const next: CollectionState = {
        ...this.state,
        ...(clearFavorites ? { songs: [], playlists: [], albums: [], artists: [] } : {}),
        ...(clearPreferences ? { preferences: { ...defaultPreferences } } : {}),
      };
      if (!this.write(next)) return result('rejected', 'writeFailed');
      this.publish({
        ...next,
        message: intent.scope === 'favorites' ? '收藏已清空，偏好设置保留。'
          : intent.scope === 'preferences' ? '偏好设置已恢复默认。' : '收藏与偏好已清空。',
      });
      return result('accepted');
    }
    return result('rejected', 'invalidInput');
  }
  toggle(kind: CollectionKind, id: string, declaredKind: CatalogItem['kind']): CollectionState {
    if (declaredKind !== kind.replace(/s$/, '')) {
      this.publish({ ...this.state, message: '请选择内容所属的收藏类型。' });
      return this.state;
    }
    const key = field[kind];
    const saved = this.state[key];
    const present = saved.includes(id);
    const next = { ...this.state, [key]: present ? saved.filter(value => value !== id) : [...saved, id] };
    if (this.state.status === 'unavailable') {
      this.publish({ ...this.state, message: '收藏存储暂不可用，本次没有更改。' });
    } else if (this.write(next)) {
      this.publish({ ...next, status: 'ready', message: present ? '已取消收藏。' : '已收藏，并保存在本机。' });
    } else {
      this.publish({ ...this.state, message: '未能保存更改，收藏列表保持原样。' });
    }
    return this.state;
  }
  prefer(change: Partial<Preferences>): CollectionState {
    if (this.state.status === 'unavailable') {
      this.publish({ ...this.state, message: '设置暂不可用，本次没有保存更改。' });
      return this.state;
    }
    const next = { ...this.state, preferences: { ...this.state.preferences, ...change } };
    if (this.write(next)) this.publish({ ...next, message: '设置已保存到本机。' });
    else this.publish({ ...this.state, message: '未能保存设置，原设置保持不变。' });
    return this.state;
  }
  clear(): void {
    const next = { ...emptyCollection(), preferences: this.state.preferences };
    if (this.state.status !== 'unavailable' && this.write(next)) {
      this.publish({ ...next, message: '收藏已清空，偏好设置保留。' });
    } else {
      this.publish({ ...this.state, status: this.state.status === 'ready' ? 'ready' : this.state.status, message: '未能清空收藏，列表保持原样。' });
    }
  }
}
