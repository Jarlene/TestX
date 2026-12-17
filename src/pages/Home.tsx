import { useState } from 'react';
import { catalog, genres, byId } from '../domain/catalog';
import { Cards, PlayButton, SectionHead } from '../ui/Cards';
import { Icon } from '../ui/Icons';
import { detailPath, routeHash } from '../app/router';
import { Artwork, coverStyle } from '../ui/Artwork';

const picks = catalog.filter(item => item.kind === 'song').slice(0, 9);
const shelves = [
  { title: '适合一个人的时刻', sub: '耳机里的留白', ids: ['blue-hour', 'mint-breeze', 'lo-fi-rain'] },
  { title: '把日常调成喜欢的频道', sub: '从今天开始，轻松一点', ids: ['golden-hour', 'spring-letter', 'paper-moon'] },
  { title: '穿过城市的声音', sub: '通勤路上的节拍', ids: ['night-drive', 'city-pop', 'echoes'] },
  { title: '睡前，轻轻说晚安', sub: '让今天平静地结束', ids: ['first-light', 'slow-dance', 'weekend'] },
];

export function Home() {
  const [shelfIndex, setShelfIndex] = useState(0);
  const shelf = shelves[shelfIndex]!;
  const [leadId, setLeadId] = useState('daily'); const lead = byId(leadId) ?? byId('daily')!;
  const banners = ['daily', 'weekend-mix', 'drive-mix'];
  return <main id="content" className="content home" tabIndex={-1}>
    <section className="hero-section" aria-label="精选推荐">
      <div className="home-picks"><div className="tab-row"><h2>发现好音乐</h2><span>把耳机分你一半，今天的快乐从这里开始。</span></div>
        <div className="home-picks-row">{picks.slice(0, 5).map((item, index) => <article key={item.id} className="home-pick" style={coverStyle(item.accent)}>
          <div className="pick-cover"><a href={detailPath(item)} tabIndex={-1} aria-hidden="true"><Artwork art={item.art} label={item.artist} size="tile"/></a><PlayButton item={item} compact/><div className="pick-index">0{index + 1}</div></div><a href={detailPath(item)} className="pick-title">{item.title}</a><span className="pick-sub">{index === 0 ? '每日推荐 · ' : index === 1 ? '编辑精选 · ' : '新歌首发 · '}{item.artist}</span>
        </article>)}</div>
      </div>
      <div className="hero-slot" aria-label="今日编辑推荐">
        <a className="mosaic-banner" href={detailPath(lead)} style={coverStyle(lead.accent)}><Artwork art={lead.art} label={lead.artist} title={lead.kind === 'playlist' || lead.kind === 'song' ? '一首属于今天的歌' : lead.title} size="banner"/><div className="banner-overlay"><span className="banner-tag">TODAY&apos;S PICK  /  今日限定</span><h2>{lead.title}<span>把耳朵，交给这一刻。</span></h2><span className="banner-meta">{lead.kind === 'song' ? `${lead.artist} · ${lead.genre}` : '由回声音乐编辑部为今天挑选'}</span></div><span className="banner-arrow"><Icon name="arrow"/></span></a>
        <div className="banner-indicators" aria-label="切换推荐">{banners.map((id, i) => <button key={id} aria-label={`切换至第 ${i + 1} 张推荐`} aria-pressed={leadId === id} className={leadId === id ? 'selected' : ''} onClick={() => setLeadId(id)}/>)}<span className="banner-no">0{banners.indexOf(leadId) + 1} / 0{banners.length}</span></div>
      </div>
    </section>
    <nav className="mood-nav" aria-label="音乐频道">{genres.map((genre, i) => <a href={routeHash({ page: 'genre', genre })} key={genre}><span className={`mood-icon mood-${i}`}><Icon name={i === 0 ? 'music' : i === 1 ? 'wave' : i === 2 ? 'broadcast' : 'heart'} size={23}/></span><span><b>{genre === '治愈' ? '治愈时刻' : genre === '流行' ? '潮流前线' : genre === '电子' ? '律动电子' : '轻享 R&B'}</b><small>{i === 0 ? '把快乐唱给你听' : i === 1 ? '给心情放一个假' : i === 2 ? '感受节拍的形状' : '慢慢靠近，刚刚好'}</small></span><Icon name="arrow" size={14}/></a>)}</nav>
    <section className="shelf" aria-label={shelf.title}><SectionHead title={shelf.title} sub={shelf.sub} action={() => setShelfIndex(old => (old + 1) % shelves.length)}/><Cards items={shelf.ids.map(id => byId(id)!)} className="shelf-three"/></section>
    <section className="home-lower" aria-label="音乐专题"><div className="radar-card"><span className="eyebrow">ECHO ORIGINAL  /  回声企划</span><h3>听见，<br/>每座城市的心跳。</h3><p>不赶路，也不赶时间。原创歌单《沿途风景》每周五更新。</p><a href="#/detail/drive-mix">进入回声企划 <Icon name="arrow" size={15}/></a><div className="radar-decoration" aria-hidden="true"><span/><span/><span/><span/></div></div><div className="mood-panel"><SectionHead title="按心情，听音乐" sub="选择此刻的你" link="#/discover"/><div className="mood-chips">{[['晴日，想轻快一点', '流行，治愈'], ['深夜，给自己留一盏灯', '治愈'], ['走在路上，就要带点风', '电子'], ['让世界再温柔一点', 'R&B']].map(([title, genres], i) => <a key={title} href={routeHash({ page: 'genre', genre: i === 0 ? '流行' : genres! })}><span className={`mood-circle mood-circle-${i}`}>{['☀', '☾', '↗', '♡'][i]}</span><span><b>{title}</b><small>{genres}</small></span><Icon name="arrow" size={15}/></a>)}</div></div></section>
  </main>;
}
