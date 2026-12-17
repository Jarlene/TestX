import { catalog, genres } from '../domain/catalog';
import { Cards } from '../ui/Cards';
import { routeHash } from '../app/router';
import { Icon } from '../ui/Icons';

export default function Genre({ genre }: { genre: string }) {
  const valid = genres.find(value => value === genre);
  const genrePlaylists: Record<string, string[]> = {
    流行: ['daily', 'daily'], 治愈: ['weekend-mix', 'weekend-mix'], 电子: ['drive-mix', 'drive-mix'], 'R&B': ['weekend-mix', 'weekend-mix'],
  };
  const items = valid ? catalog.filter(item => item.kind === 'song' && item.genre === valid).slice(0, 2)
    .concat((genrePlaylists[valid] ?? []).map(id => catalog.find(item => item.id === id)!)
      .filter((item, i, list) => list.findIndex(other => other.id === item.id) === i)) : [];
  return <main id="content" className="content genre" tabIndex={-1}>
    <div className="page-heading"><span className="eyebrow">A MOOD FOR NOW  /  这一刻的音乐</span><h1>{valid ? `${valid}音乐` : '未找到这个频道'}</h1><p>{valid ? '为此刻的心情，挑一段刚刚好的旋律。' : '这可能是旧链接或输入错误。从一个正在播放的频道重新开始。'}</p></div>
    <div className="genre-filter" aria-label="选择风格">{genres.map(item => <a className={valid === item ? 'selected' : ''} key={item} href={routeHash({ page: 'genre', genre: item })}>{item}</a>)}</div>
    {valid && items.length > 0 ? <><Cards items={items} className="genre-grid"/><p className="note-bar"><Icon name="wave" size={16}/>推荐只基于本页原创示例的固定风格标签，不推断个人偏好。</p></> : <div className="empty-state"><Icon name="compass" size={48} strokeWidth={1}/><h3>建议从「潮流前线」开始</h3><p>这个标签下暂时没有内容。你可以换一个频道，或者回到发现音乐逛逛。</p><a className="solid" href="#/discover">回到发现音乐 <Icon name="arrow" size={13}/></a></div>}
  </main>;
}
