import { useSyncExternalStore } from 'react';
import { Icon } from './Icons';
import type { Route } from '../app/router';
import { routeHash } from '../app/router';
import { useServices } from '../app/services';

const primary: { page: Route['page']; name: string; icon: 'compass' | 'broadcast' | 'music' | 'heart'; text: string }[] = [
  { page: 'home', name: '发现音乐', icon: 'compass', text: '发现音乐，听见好心情' },
  { page: 'discover', name: '精选推荐', icon: 'broadcast', text: '为你挑选的每一首' },
  { page: 'radio', name: '私人漫游', icon: 'music', text: '让音符带你出发' },
  { page: 'mine', name: '我的音乐', icon: 'heart', text: '每一首都值得珍藏' },
];
const secondary: { page: Route['page']; name: string; icon: string; text: string }[] = [
  { page: 'playlists', name: '歌单', icon: '≡', text: '收集心情的播放列表' },
  { page: 'albums', name: '专辑', icon: '◉', text: '一张唱片，一个世界' },
  { page: 'artists', name: '歌手', icon: '♙', text: '与音乐人再次相遇' },
];
export function Sidebar({ route, open, close, login, qr }: { route: Route; open: boolean; close: () => void; login: () => void; qr: () => void }) {
  const collection = useServices().collection;
  const library = useSyncExternalStore(collection.subscribe, collection.snapshot, collection.snapshot);
  return (
    <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="音乐导航">
      <a className="logo" href="#/" aria-label="回声音乐，首页" onClick={close}><span className="logo-mark"><Icon name="music" size={29} strokeWidth={2}/></span><span><b>回声音乐</b><span className="logo-latin">ECHO MUSIC</span></span></a>
      <div className="side-members"><button className="side-join" onClick={() => login()}><Icon name="user" size={16}/> 登录，开启专属推荐</button><button className="side-join-vip" onClick={() => qr()}><Icon name="wave" size={16}/> 激活会员 <Icon name="arrow" size={11}/></button></div>
      <nav className="side-nav">
        <div className="side-section"><h2>发现</h2>
          {primary.slice(0, 3).map(item => <a key={item.page} href={routeHash({ page: item.page } as Route)} className={route.page === item.page ? 'active' : ''} onClick={close} aria-current={route.page === item.page ? 'page' : undefined}><Icon name={item.icon}/><span>{item.name}</span></a>)}</div>
        <div className="side-section"><h2>我的</h2>
          {primary.slice(3).map(item => <a key={item.page} href={routeHash({ page: item.page } as Route)} className={route.page === item.page ? 'active' : ''} onClick={close} aria-current={route.page === item.page ? 'page' : undefined}><Icon name={item.icon}/><span>{item.name}</span><span className="nav-count" aria-label={`${library.songs.length} 首收藏歌曲`}>{library.songs.length || ''}</span></a>)}</div>
        <div className="side-section"><h2>音乐馆</h2>
          {secondary.map(item => <a key={item.page} href={routeHash({ page: item.page } as Route)} className={route.page === item.page ? 'active' : ''} onClick={close} aria-current={route.page === item.page ? 'page' : undefined}><span className="glyph" aria-hidden="true">{item.icon}</span><span>{item.name}</span></a>)}</div>
      </nav>
      <div className="side-footer"><button className="text-btn" onClick={qr}><Icon name="download" size={15}/>扫码体验移动端</button><span className="slogan">让每一次聆听，都有回音。</span><span className="small-version">ECHO MUSIC · BETA</span></div>
      <a className="skip-link" href="#content" onClick={close}>跳到主要内容</a>
    </aside>
  );
}
