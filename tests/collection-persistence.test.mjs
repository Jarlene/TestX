import { describe, expect, it } from 'vitest';
import { CollectionController } from '../src/domain/collection';
import { byId } from '../src/domain/catalog';

function disk(initial = null) {
  const value = { text: initial, writes: 0, fail: false };
  return { value, read: () => value.text, write: text => { value.writes++; if (value.fail) throw new Error('quota'); value.text = text; return true; } };
}
describe('规范收藏与可信存储提交', () => {
  it('不因读取或刷新写值；单曲、歌单、专辑、歌手可分别收藏与取消', () => {
    const s = disk(); const a = new CollectionController(s); expect(s.value.writes).toBe(0);
    for (const kind of ['song', 'playlist', 'album', 'artist']) {
      const item = byId({ song: 'golden-hour', playlist: 'daily', album: 'album-soft', artist: 'studio' }[kind]);
      const state = a.toggle(kind + 's', item.id, kind); expect(state[kind + 's']).toContain(item.id);
    }
    const b = new CollectionController(s); expect(b.snapshot().songs).toEqual(['golden-hour']); expect(b.snapshot().artists).toEqual(['studio']);
    expect(s.value.writes).toBe(4);
    expect(a.toggle('songs', 'golden-hour', 'playlist').songs).toEqual(['golden-hour']);
    expect(a.toggle('songs', 'golden-hour', 'song').songs).toEqual([]);
  });
  it('拒绝坏版本、越界数据与失效的底层读取', () => {
    const bad = disk('{"songs":["x"],"playlists":[],"albums":[],"artists":[],"preferences":{"volume":115,"soundEffect":"loud","reduceMotion":false}}');
    expect(new CollectionController(bad).snapshot().status).toBe('unavailable');
    const veryBad = disk('{"songs":"not-list","playlists":[],"albums":[],"artists":[],"preferences":{}}');
    const state = new CollectionController(veryBad); expect(state.toggle('songs', 'golden-hour', 'song').songs).toEqual([]);
    expect(veryBad.value.writes).toBe(0);
  });
  it('存储提交失败不改可见收藏或设置；清空保留设置，写入失败不丢原数据', () => {
    const s = disk(); const c = new CollectionController(s); c.prefer({ volume: .3, reduceMotion: true });
    c.toggle('songs', 'paper-moon', 'song'); s.value.fail = true;
    expect(c.toggle('songs', 'blue-hour', 'song').songs).toEqual(['paper-moon']);
    expect(c.prefer({ volume: .88 }).preferences.volume).toBe(.3);
    c.clear(); expect(c.snapshot().songs).toEqual(['paper-moon']);
    s.value.fail = false; c.clear(); expect(new CollectionController(s).snapshot().songs).toEqual([]);
    expect(new CollectionController(s).snapshot().preferences.volume).toBe(.3);
  });
});
