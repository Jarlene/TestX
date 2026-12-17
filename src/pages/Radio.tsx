import { useState } from 'react';
import { catalog } from '../domain/catalog';
import { PlayButton } from '../ui/Cards';
import { Icon } from '../ui/Icons';
import { Artwork } from '../ui/Artwork';

const stations = [
  { name: '松弛频段', sub: '让整天的节奏慢下来', genre: '治愈', art: 'mint', accent: '#647c77' },
  { name: '日落飞行', sub: '在日落之前再听一首', genre: '流行', art: 'dawn', accent: '#b66962' },
  { name: '城市夜行', sub: '霓虹和鼓点为你引路', genre: '电子', art: 'grid', accent: '#786b48' },
  { name: '蓝色唱片店', sub: '旧唱片上的新故事', genre: 'R&B', art: 'satin', accent: '#956188' },
];
export default function Radio() {
  const [station, setStation] = useState(0);
  const current = stations[station]!; const list = catalog.filter(item => item.kind === 'song' && item.genre === current.genre);
  return <main className="content radio" id="content" tabIndex={-1}>
    <div className="page-heading"><span className="eyebrow">ECHO RADIO  /  随心而听</span><h1>私人漫游</h1><p>不用想下一首是什么。先选一个频道，让声音替你安排。</p></div>
    <div className="station-tabs" role="group" aria-label="漫游频道">{stations.map((item, i) => <button aria-pressed={i === station} className={i === station ? 'selected' : ''} key={item.name} onClick={() => setStation(i)}><span className="station-index">0{i + 1}</span><b>{item.name}</b><small>{item.genre} · {item.sub}</small></button>)}</div>
    <section className="station-stage"><div className="station-picture"><Artwork art={current.art} title={current.name} label={current.sub} size="tile"/></div><div className="station-copy"><span className="eyebrow">NOW TUNED  /  已调频</span><h2>{current.name}</h2><p>{current.sub}。这是本页的原创模拟试听，依次体验以下三首歌；不会自动开声。</p><ol>{list.map((item, i) => <li key={item.id}><span>0{i + 1}</span><div><a href={`#/detail/${item.id}`}>{item.title}</a><small>{item.artist} · {item.album}</small></div><PlayButton item={item} compact/></li>)}</ol></div></section>
    <p className="note-bar"><Icon name="headphones" size={16}/>本频道不记录收听时长，不使用推荐画像，不会在切换页面时继续播放。</p>
  </main>;
}
