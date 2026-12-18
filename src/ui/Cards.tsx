import { useSyncExternalStore } from 'react';
import { Artwork, coverStyle } from './Artwork';
import { Icon } from './Icons';
import { detailPath } from '../app/router';
import { usePlaybackActions } from './adapters/PlaybackContext';
import { useCollection } from '../app/services';
import type { CatalogItem } from '../domain/catalog';

export function PlayIcon({ playing, size = 17 }: { playing: boolean; size?: number }) {
  return <Icon name={playing ? 'pause' : 'play'} size={size}/>;
}
export function PlayButton({ item, compact = false, label, className = '' }: { item: CatalogItem; compact?: boolean; label?: string; className?: string }) {
  const { play, subscribe, read } = usePlaybackActions();
  const playerState = useSyncExternalStore(subscribe, read, read); const playing = playerState.phase === 'playing' && playerState.trackId === item.id;
  return <button className={`listen ${playing ? 'is-playing' : ''} ${className}`} aria-label={`${playing ? '暂停' : '播放'} ${item.title}${item.kind === 'song' ? '' : ' 歌单'}`} aria-pressed={playing} data-listen={item.id} disabled={item.kind !== 'song'} onClick={() => void play(playing ? { type: 'toggle' } : { type: 'start', trackId: item.id })}><PlayIcon playing={playing} size={compact ? 16 : 19}/>{!compact && (label ?? (item.kind === 'song' ? '播放' : '歌单'))}</button>;
}
export function Cards({ items, className = '' }: { items: readonly CatalogItem[]; className?: string }) {
  const collection = useCollection();
  const library = useSyncExternalStore(collection.subscribe, collection.snapshot, collection.snapshot);
  return <div className={`grid ${className}`}>{items.map(item => {
    const kind = item.kind === 'song' ? 'songs' : item.kind === 'playlist' ? 'playlists' : item.kind === 'album' ? 'albums' : 'artists';
    const liked = library[kind].includes(item.id);
    return <article className="music-card" style={coverStyle(item.accent)} key={item.id} data-kind={item.kind}>
      <div className="cover-wrap"><Artwork art={item.art} label={item.artist} title={item.title}/>
        <a className="cover-link" href={detailPath(item)} aria-label={`查看 ${item.title} 的详情`}/>
        <button className={`favorite-on-cover ${liked ? 'liked' : ''}`} aria-label={`${liked ? '取消收藏' : '收藏'} ${item.title}`} aria-pressed={liked} onClick={() => collection.toggle(kind, item.id, item.kind)}><Icon name={liked ? 'heartFill' : 'heart'} size={16}/></button>
        <PlayButton item={item} compact/>
      </div>
      <div className="card-info"><a className="card-title" href={detailPath(item)} title={item.title}>{item.title}</a><a className="card-artist" href={detailPath(item)} tabIndex={-1}>{item.artist}</a></div>
    </article>;
  })}</div>;
}
export function SectionHead({ title, sub, link, action }: { title: string; sub?: string; link?: string; action?: () => void }) {
  return <div className="section-head"><div><h2>{title}</h2>{sub && <span>{sub}</span>}</div>{link ? <a className="more-link" href={link}>查看全部 <Icon name="arrow" size={13}/></a> : action && <button className="more-link" onClick={action}>换一批 <Icon name="retry" size={14}/></button>}</div>;
}
