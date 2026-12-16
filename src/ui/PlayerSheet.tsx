import { useSyncExternalStore } from 'react';
import { usePlaybackActions } from './adapters/PlaybackContext';
import { useServices } from '../app/services';
import { byId } from '../domain/catalog';
import { formatTime } from '../domain/player';
import { Artwork } from './Artwork';
import { Icon } from './Icons';
import { Dialog } from './Dialogs';

export function PlayerSheet({ open, close }: { open: boolean; close: () => void }) {
  const { reader, playback, release } = useServices();
  const {play} = usePlaybackActions();
  const state = useSyncExternalStore(reader.subscribe, playback.projection);
  const item = state.trackId ? byId(state.trackId) : undefined;
  const pending = state.phase === 'checking' || state.phase === 'stopping';
  return <Dialog open={open} close={close} title="沉浸播放" className="player-sheet">
    <div className="sheet-layout">
      <div className="sheet-art">{item ? <Artwork art={item.art} label={item.artist} title={item.title} size="tile"/> : <div className="disc-placeholder"><Icon name="headphones" size={80} strokeWidth={1}/><span>下一首喜欢的歌，正在等你。</span></div>}</div>
      <div className="sheet-body"><span className="eyebrow">NOW IN ECHO  /  此刻聆听</span><h3>{item?.title ?? '回声音乐'}</h3><p>{item?.artist ?? '从首页选一首歌，看见每一秒的变化。'}</p>
        <div className="sheet-timeline"><input aria-label="沉浸播放进度" type="range" min="0" max="35" disabled={!item || pending} value={state.position} onChange={event => void play({ type: 'seek', seconds: Number(event.target.value) })} style={{ '--fill': `${state.position / 35 * 100}%` } as React.CSSProperties}/><div className="sheet-times"><span>{formatTime(state.position)}</span><span>00:35</span></div></div>
        <div className="sheet-buttons"><button className="icon-btn" aria-label="静音" onClick={() => void play({ type: 'mute' })}><Icon name={state.muted ? 'mute' : 'volume'}/></button><button id="full-player" className="main-play icon-btn" aria-label="播放或暂停" disabled={pending || !item && state.phase !== 'exhausted'} onClick={() => void play(state.phase === 'error' && state.failedId ? { type: 'start', trackId: state.failedId } : { type: 'toggle' })}><Icon name={state.phase === 'playing' ? 'pause' : state.phase === 'error' ? 'retry' : 'play'} size={24}/></button><button className="icon-btn" onClick={close} aria-label="收起播放器"><Icon name="collapse"/></button></div>
        <p className="sheet-note" role="status">{state.message}</p><button aria-label="释放当前播放器" onClick={() => void release().catch(() => {})}>释放播放器</button><small className="sheet-disclaimer">30 秒原创音频试听 · 只在当前页播放，无跨页续播</small>
      </div>
    </div>
  </Dialog>;
}
