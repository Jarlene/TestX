import { useState } from 'react';
import { catalog, genres, type Genre, type Kind } from '../domain/catalog';
import { Cards, SectionHead } from '../ui/Cards';
import { routeHash } from '../app/router';
import { Icon } from '../ui/Icons';

const allTypes: { kind?: Kind; name: string; note: string }[] = [
  { name: '全部', note: '全部好音乐' }, { kind: 'song', name: '单曲', note: '一首刚刚好' },
  { kind: 'playlist', name: '歌单', note: '收藏一种心情' }, { kind: 'album', name: '专辑', note: '完整地听一张' },
  { kind: 'artist', name: '歌手', note: '认识声音的主人' },
];
export function Discover() {
  const [kind, setKind] = useState<Kind | undefined>();
  const [genre, setGenre] = useState<Genre>();
  const items = catalog.filter(item => (!kind || item.kind === kind) && (!genre || item.genre === genre));
  return <main id="content" className="content discovery" tabIndex={-1}>
    <div className="page-heading"><span className="eyebrow">CURATED FOR YOU  /  每一首都有理由</span><h1>发现音乐</h1><p>不必迎合谁。从风格、心情或一个新鲜的歌单开始。</p></div>
    <div className="type-filter" role="group" aria-label="内容类型">{allTypes.map(t => <button key={t.name} className={kind === t.kind ? 'selected' : ''} aria-pressed={kind === t.kind} onClick={() => setKind(t.kind)}><b>{t.name}</b><small>{t.note}</small></button>)}</div>
    <div className="genre-filter" role="group" aria-label="风格筛选"><button className={!genre ? 'selected' : ''} aria-pressed={!genre} onClick={() => setGenre(undefined)}>全部风格</button>{genres.map(item => <button className={genre === item ? 'selected' : ''} aria-pressed={genre === item} key={item} onClick={() => setGenre(item)}>{item}</button>)}</div>
    <SectionHead title={genre ? `${genre} · 为你精选` : kind === 'artist' ? '声音的主人' : kind === 'album' ? '值得完整听的唱片' : kind === 'playlist' ? '给今天换个心情' : '不止一首好歌'} sub={`共 ${items.length} 张原创音乐卡片`}/>
    {items.length ? <Cards items={items} className="four-grid"/> : <div className="empty-state"><Icon name="headphones" size={44}/><h3>这个组合暂时没有作品</h3><p>换一个风格或内容类型，遇到不一样的声音。</p><button className="solid" onClick={() => { setKind(undefined); setGenre(undefined); }}>查看全部音乐</button></div>}
    <section className="discovery-callout"><span><Icon name="wave" size={34}/></span><div><h2>让音乐，带你走一段路</h2><p>探索原创音乐、编辑歌单与电子唱片。这里没有万能榜单，只有适合此刻的声音。</p></div><a href={routeHash({ page: 'radio' })}>开始漫游 <Icon name="arrow" size={17}/></a></section>
  </main>;
}
