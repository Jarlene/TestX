import { useState, useSyncExternalStore } from 'react';
import { byId } from '../domain/catalog';
import { Artwork } from '../ui/Artwork';
import type { CollectionKind } from '../domain/collection';
import { useCollection } from '../app/services';
import { usePlaybackActions } from '../ui/adapters/PlaybackContext';
import { Cards, PlayButton, SectionHead } from '../ui/Cards';
import { Icon } from '../ui/Icons';
import { detailPath } from '../app/router';

export default function MyMusic() {
  const collection = useCollection();
  const { play } = usePlaybackActions();
  const state = useSyncExternalStore(collection.subscribe, collection.snapshot);
  const [tab, setTab] = useState<CollectionKind>('songs'); const [confirm, setConfirm] = useState(false);
  const preferences = state.preferences;
  const active = state[tab].map(id => byId(id)).filter(item => item !== undefined);
  const apply = (reduceMotion: boolean) => document.documentElement.classList.toggle('reduce-motion', reduceMotion);
  const remove = () => { if (confirm) { collection.clear(); setConfirm(false); } else setConfirm(true); };
  return <main id="content" className="content my-music" tabIndex={-1}>
    <section className="library-hero"><div><span className="eyebrow">MY MUSIC  /  只属于你的声音</span><h1>我的音乐</h1><p>把喜欢留在这里。收藏与聆听偏好由本机存储保存，刷新后回来，仍能找到它们。</p></div><div className="library-count"><span>{state.songs.length}</span><small>首喜欢的单曲</small><Artwork art="blossom" label="回声音乐" size="mini"/></div></section>
    <div className="sync-line"><span className={`sync-orb ${state.status}`}><Icon name={state.status === 'ready' ? 'check' : 'close'} size={15}/></span><div><b>本机同步 · {state.status === 'ready' ? '已连接当前浏览器' : '暂不可读'}</b><span role="status">{state.message}</span></div><small>版本 {state.revision} · 不自动写入</small></div>
    <nav className="library-tabs" role="tablist" aria-label="收藏分类">{(['songs', 'playlists', 'albums', 'artists'] as CollectionKind[]).map(kind => <button role="tab" id={`tab-${kind}`} aria-selected={tab === kind} aria-controls="collection-panel" key={kind} onClick={() => setTab(kind)}>{({ songs: '单曲', playlists: '歌单', albums: '专辑', artists: '歌手' } as const)[kind]}<span>{state[kind].length}</span></button>)}<button className="trash-btn" disabled={state.status !== 'ready' || !(state.songs.length + state.playlists.length + state.albums.length + state.artists.length)} onClick={remove}><Icon name="trash" size={14}/>{confirm ? '确认清空？' : '清空收藏'}</button></nav>
    {confirm && <p className="clear-hint" role="status">这会移除全部收藏，保留偏好设置。再次点击「确认清空？」完成清空。<button onClick={() => setConfirm(false)}>保留收藏</button></p>}
    <section id="collection-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="collection-panel">
      <SectionHead title={active.length ? `${({ songs: '喜欢的单曲', playlists: '收藏的歌单', albums: '收藏的专辑', artists: '关注的歌手' } as const)[tab]}` : '收藏属于你的第一首歌'} sub={active.length ? '想听的，都在这里。' : '看到喜欢的内容，点一下爱心就能收藏。'}/>
      {active.length ? <Cards items={active} className="collection-grid"/> : <div className="empty-state"><span className="empty-record"><Icon name="heart" size={40} strokeWidth={1}/></span><h3>还没有{({ songs: '喜欢的单曲', playlists: '收藏的歌单', albums: '收藏的专辑', artists: '关注的歌手' } as const)[tab]}</h3><p>不必从排行榜开始。遇见喜欢的声音时，点一下爱心。</p><a className="solid" href="#/">去发现好音乐 <Icon name="arrow" size={15}/></a></div>}
      {!active.length && state.songs.length > 0 && tab !== 'songs' && <div className="liked-jump"><b>我已经收藏了 {state.songs.length} 首喜欢的歌。</b><button onClick={() => setTab('songs')}>看看单曲 <Icon name="arrow" size={12}/></button></div>}
    </section>
    <section className="preferences" aria-label="聆听偏好"><SectionHead title="按你的方式聆听" sub="偏好保存在本机，不会跟随其他账号或浏览器。"/><div className="preference-grid">
      <label className="pref-card"><span><b>试听音量</b><small>当前 {Math.round(preferences.volume * 100)}% · 同步到播放器</small></span><input aria-label="偏好试听音量" type="range" min="0" max="100" value={Math.round(preferences.volume * 100)} onChange={event => { const volume = Number(event.target.value) / 100; apply(preferences.reduceMotion); const result = collection.prefer({ volume }); if (result.status === 'ready') void play({ type: 'volume', value: volume }); }}/></label>
      <div className="pref-card"><span><b>动效强度</b><small>{preferences.reduceMotion ? '已减少页面动效' : '跟随音乐，轻轻流动'}</small></span><div className="segmented"><button aria-pressed={preferences.soundEffect === 'loud'} onClick={() => collection.prefer({ soundEffect: 'loud' })}>饱满</button><button aria-pressed={preferences.soundEffect === 'subtle'} onClick={() => collection.prefer({ soundEffect: 'subtle' })}>轻柔</button></div></div>
      <label className="pref-card pref-switch"><span><b>减少动态效果</b><small>减少视觉运动，不影响试听与收藏</small></span><input type="checkbox" checked={preferences.reduceMotion} onChange={event => { collection.prefer({ reduceMotion: event.target.checked }); apply(event.target.checked); }} role="switch"/></label>
    </div></section>
    {state.songs[0] && byId(state.songs[0])? <section className="liked-preview"><div className="liked-preview-copy"><span className="eyebrow">FROM YOUR LIKED SONGS  /  即刻重温</span><h2>再听一遍，还是喜欢。</h2><p>这是你最近收藏的一首：{byId(state.songs[0])?.title}。点播放，回到第一次心动的时候。</p></div><PlayButton item={byId(state.songs[0])!} label="重温这首"/><a className="more-link" href={detailPath(byId(state.songs[0])!)}>查看详情 <Icon name="arrow" size={13}/></a></section> : null}
  </main>;
}
