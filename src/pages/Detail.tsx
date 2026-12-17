import { useSyncExternalStore } from 'react';
import { byId, type Kind } from '../domain/catalog';
import { useServices } from '../app/services';
import { Artwork, coverStyle } from '../ui/Artwork';
import { Icon } from '../ui/Icons';
import { PlayButton } from '../ui/Cards';
import { formatTime } from '../domain/player';

export default function Detail({ id }: { id: string }) {
  const item = byId(id); const { collection } = useServices();
  const library = useSyncExternalStore(collection.subscribe, collection.snapshot);
  if (!item) return <main className="content detail" id="content"><div className="empty-state"><Icon name="music" size={52} strokeWidth={1}/><h1>这首歌还没有抵达</h1><p>链接可能已经变更，或者作品不在当前原创目录中。</p><a className="solid" href="#/discover">回到发现音乐 <Icon name="arrow" size={13}/></a></div></main>;
  const kind: Record<Kind, keyof Pick<typeof library, 'songs' | 'playlists' | 'albums' | 'artists'>> = { song: 'songs', playlist: 'playlists', album: 'albums', artist: 'artists' };
  const saved = library[kind[item.kind]].includes(item.id);
  return <main className="content detail" id="content" tabIndex={-1} style={coverStyle(item.accent)}>
    <div className="detail-backdrop" aria-hidden="true"/><a className="back-link" href="#/discover"><Icon name="back" size={14}/>返回发现</a>
    <section className="detail-top"><div className="detail-cover"><Artwork art={item.art} label={item.artist} title={item.title} size="tile"/></div><div className="detail-meta"><span className="eyebrow">{item.kind === 'song' ? '单曲' : item.kind === 'playlist' ? 'CHOSEN PLAYLIST  /  编辑歌单' : item.kind === 'album' ? 'ORIGINAL ALBUM  /  原创专辑' : 'ECHO ARTIST  /  原创音乐人'}</span><h1>{item.title}</h1><div className="detail-byline">{item.kind === 'artist' && <span className="artist-roundel">{item.title.slice(0, 1)}</span>}<div><a href={item.kind === 'artist' ? '#/artists' : item.kind === 'album' ? '#/albums' : '#/artists'}>{item.artist}</a><span> · {item.album}</span></div></div><p className="detail-description">{item.description}</p><div className="detail-stats"><span>{item.genre}</span><span>原创模拟试听</span><span>30 秒</span></div><div className="detail-actions"><PlayButton item={item} label={item.kind === 'song' ? '立即试听' : '从第一首试听'}/><button className={`favorite-button ${saved ? 'liked' : ''}`} aria-pressed={saved} aria-label={saved ? `取消收藏${item.title}` : `收藏${item.title}`} onClick={() => collection.toggle(kind[item.kind], item.id, item.kind)}><Icon name={saved ? 'heartFill' : 'heart'}/> {saved ? '已收藏' : '收藏'}</button><button className="icon-btn detail-more" aria-label="分享本页" onClick={() => { void navigator.clipboard?.writeText(window.location.href); }}><Icon name="more" size={22}/></button></div></div></section>
    <section className="track-panel"><div className="section-head"><div><h2>{item.kind === 'song' ? '作品介绍' : '收录曲目'}</h2><span>{item.kind === 'song' ? '关于这一首，再多听一点。' : '这个音乐主题中的三首精选。'}</span></div><small>{item.tracks.length} TRACKS</small></div><div className="track-list">{(item.kind === 'song' ? [item] : item.tracks.map(trackId => byId(trackId)).filter((track): track is NonNullable<typeof track> => Boolean(track))).map((track, index) => <div className={`track-row ${track.kind === 'song' ? '' : 'non-playable'}`} key={track.id}><span className="track-index">0{index + 1}</span><div className="track-cover"><Artwork art={track.art} label={track.artist} size="mini"/></div><div className="track-name"><a href={`#/detail/${track.id}`}>{track.title}</a><small>{track.artist} · {track.album}</small></div>{track.kind === 'song' && <PlayButton item={track} compact/>}<span className="track-duration">{formatTime(35)}</span></div>)}</div></section>
    <section className="detail-footnote"><span><Icon name="wave" size={25}/></span><div><h3>这里的音乐，均为原创演示作品</h3><p>作品名、艺人名与封面是原创设定。试听与视觉样式用于离线展示，未使用任何商业平台素材、原站账号、真声授权或真实曲库接口。</p></div></section>
  </main>;
}
