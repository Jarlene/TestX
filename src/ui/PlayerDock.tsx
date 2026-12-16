import { useSyncExternalStore, useEffect } from 'react';
import { visibleAction } from '../app/commands';
import { usePlaybackActions } from './adapters/PlaybackContext';
import { useServices } from '../app/services';
import { byId } from '../domain/catalog';
import { formatTime } from '../domain/player';
import { Artwork } from './Artwork';
import { Icon } from './Icons';

export function PlayerDock() {
  const services = useServices();
  const { reader, playback, collection } = services;
  const {play} = usePlaybackActions();
  const state = useSyncExternalStore(reader.subscribe, playback.projection);
  useEffect(() => {
    if (state.phase !== 'playing' || !services.player.driver) return;
    const timer = window.setInterval(() => {
      const from = services.player.driver.transportPosition?.();
      if (from !== undefined) services.player.elapsed(from);
      else services.player.elapsed((services.player.snapshot().position + .25));
    }, 250);
    return () => clearInterval(timer);
  }, [reader, playback, state.phase, services.player]);
  const liked = collection.snapshot().songs.includes(state.trackId ?? '');
  const item = state.trackId ? byId(state.trackId) : undefined;
  const pending = state.phase === 'checking' || state.phase === 'stopping';
  const idle = !pending; const intent = visibleAction(state.phase, state.trackId, state.phase === 'error' ? state.failedId : null);
  return <section className="dock" aria-label="音乐播放器">
    <span className="dock-handle" aria-hidden="true"/>
    {item ? <>
      <a className="dock-art" href={`#/detail/${item.id}`} aria-label={`查看正在播放的 ${item.title}`}><Artwork art={item.art} label={item.artist} size="mini"/></a>
      <div className="now-playing"><a href={`#/detail/${item.id}`} className="now-title">{item.title}</a><span className="now-artist">{item.artist}</span></div>
      <button className={`icon-btn dock-heart ${liked ? 'liked' : ''}`} aria-label={liked ? '取消喜欢当前歌曲' : '喜欢当前歌曲'} aria-pressed={liked} onClick={() => collection.toggle('songs', item.id, item.kind)}><Icon name={liked ? 'heartFill' : 'heart'} size={17}/></button>
    </> : <>
      <a className="dock-art dock-empty" href="#/" aria-label="回声音乐"><Icon name="music" size={28}/></a>
      <div className="now-playing"><span className="now-title">让音乐，刚刚好</span><span className="now-artist">回声音乐 · 私人频道</span></div>
    </>}
    <div className="transport">
      <div className="transport-buttons"><span /><button className="icon-btn" aria-label="上一首" disabled={!item || !idle || state.position <= 2} onClick={() => state.phase === 'playing' && state.position > 2 ? void play({ type: 'seek', seconds: 0 }) : undefined}><Icon name="prev" size={17}/></button>
        <button className="main-play icon-btn" aria-label={state.phase === 'playing' ? '暂停播放' : state.phase === 'error' ? '重试试听' : '继续播放'} disabled={pending || !intent} onClick={() => { if (intent) void play(intent); }}><Icon name={pending ? 'wave' : state.phase === 'playing' ? 'pause' : state.phase === 'error' ? 'retry' : 'play'} size={19}/></button>
        <button className="icon-btn" aria-label="重新开始当前歌曲" disabled={!item || !idle} onClick={() => item && idle && void play({ type: 'seek', seconds: 0 })}><Icon name="next" size={17}/></button><span /></div>
      <div className="timeline"><span className="time">{formatTime(state.position)}</span><input aria-label="播放进度" type="range" min="0" max="35" value={state.position} disabled={!item || !idle} onChange={event => void play({ type: 'seek', seconds: Number(event.target.value) })} style={{ '--fill': `${state.position / 35 * 100}%` } as React.CSSProperties}/><span className="time">00:35</span></div>
      <div className="dock-readout" role="status"><span className={`status-dot ${state.phase}`}/>{state.message} <span className="playback-mode">· 本页独占播放</span></div>
    </div>
    <div className="dock-controls"><button className="icon-btn" disabled={!state.trackId} aria-label="收藏当前音乐" onClick={() => item && collection.toggle('songs', item.id, item.kind)}><Icon name={liked ? 'heartFill' : 'heart'} size={17}/></button><button className="icon-btn" aria-label={state.muted ? '取消静音' : '静音'} aria-pressed={state.muted} onClick={() => void play({ type: 'mute' })}><Icon name={state.muted ? 'mute' : 'volume'} size={19}/></button><input aria-label="音量" type="range" min="0" max="100" value={Math.round(state.volume * 100)} onChange={event => void play({ type: 'volume', value: Number(event.target.value) / 100 })} style={{ '--fill': `${state.volume * 100}%` } as React.CSSProperties}/><button className="icon-btn desk-only" aria-label="展开播放器" onClick={() => document.querySelector<HTMLButtonElement>('#sheet-toggle')?.click()}><Icon name="expand" size={16}/></button></div>
  </section>;
}

