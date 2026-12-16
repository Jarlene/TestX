import { catalog, type Kind } from '../domain/catalog';
import { Cards } from '../ui/Cards';
import { Icon } from '../ui/Icons';

const config: Record<'playlists' | 'albums' | 'artists', { eyebrow: string; title: string; text: string; heading: string; sub: string; kind: Kind }> = {
  playlists: { eyebrow: 'PLAYLISTS  /  给日常配一段 BGM', title: '音乐歌单', text: '不必等一个特别的时刻，才听一首喜欢的歌。', heading: '找到你的下一张歌单', sub: '从通勤路上到周末午后，随时给生活换个频道。', kind: 'playlist' },
  albums: { eyebrow: 'ALBUMS  /  从第一首听到最后一首', title: '最新专辑', text: '一张唱片，一次完整的情绪旅行。', heading: '完整地听一张唱片', sub: '原创主题专辑，把想说的话慢慢放进音乐里。', kind: 'album' },
  artists: { eyebrow: 'ARTISTS  /  认识每一种独特的声音', title: '音乐人', text: '创作不必千篇一律。听见独立音乐人的不同表达。', heading: '每一种声音，都值得被听见', sub: '来自独立制作人、乐队与卧室音乐人的原创作品。', kind: 'artist' },
};
export default function Collections({ type }: { type: keyof typeof config }) {
  const text = config[type]; const items = catalog.filter(item => item.kind === text.kind);
  return <main id="content" className="content collections" tabIndex={-1}>
    <section className={`collection-cover-${type}`}><span className="eyebrow">{text.eyebrow}</span><h1>{text.title}</h1><p>{text.text}</p><div className="collection-lines" aria-hidden="true"/><span className="cover-sticker">{type === 'artists' ? '独立制作' : type === 'albums' ? '原创唱片' : '每日更新'}<Icon name="wave" size={19}/></span></section>
    <div className="section-head"><div><h2>{text.heading}</h2><span>{text.sub}</span></div><span className="count-pill">{items.length} 组内容</span></div>
    <Cards items={items} className={`collection-page-grid ${type === 'artists' ? 'artist-grid' : ''}`}/>
    <p className="note-bar"><Icon name="external" size={16}/>本页展示原创模拟内容。人物名称、唱片与作品均为演示设定，不代表商业品牌、艺人或平台关系。</p>
  </main>;
}
