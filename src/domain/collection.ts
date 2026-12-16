import type { CatalogItem } from './catalog';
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
