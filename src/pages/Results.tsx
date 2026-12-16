import { useState } from 'react';
import { getSearchResults } from '../domain/catalog';
import { Cards } from '../ui/Cards';
import { Icon } from '../ui/Icons';
import { routeHash } from '../app/router';

export default function Results({ query }: { query: string }) {
  const results = getSearchResults(query);
  const [filter, setFilter] = useState<'all' | 'song' | 'playlist' | 'album' | 'artist'>('all');
  return <main id="content" className="content search-page" tabIndex={-1}>
    <div className="page-heading"><span className="eyebrow">SEARCH  /  找到你的下一首</span><h1>搜索「{query}」</h1><p role="status">{results.length ? `找到 ` : '换个关键词再试试。'} {results.length ? `${results.length} 条匹配的原创内容。` : 'Try “Golden Hour” 或 “治愈”。'}</p></div>
    {results.length ? <><div className="result-tools"><span>{results.length} 条结果</span><div className="segmented"><button className={filter === 'all' ? 'selected' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>全部</button>{(['song', 'playlist', 'album', 'artist'] as const).map(kind => <button key={kind} className={filter === kind ? 'selected' : ''} aria-pressed={filter === kind} disabled={!results.some(item => item.kind === kind)} onClick={() => setFilter(kind)}>{{ song: '单曲', playlist: '歌单', album: '专辑', artist: '歌手' }[kind]}</button>)}</div></div><Cards items={results.filter(item => filter === 'all' || item.kind === filter)} className="result-grid"/></> : <div className="empty-state search-empty"><span className="empty-record"><Icon name="search" size={48} strokeWidth={1}/></span><h3>没有找到「{query}」</h3><p>试试作品名、音乐人或专辑，也可以用更短的关键词。</p><div className="search-suggestions">{['Golden Hour', '治愈', 'Night Drive'].map(text => <a href={routeHash({ page: 'results', query: text })} key={text}>{text}<Icon name="arrow" size={11}/></a>)}</div></div>}
    <p className="note-bar"><Icon name="search" size={16}/>结果仅在本地原创目录中查找；不连接第三方平台，不返回无来源的曲库。</p>
  </main>;
}
