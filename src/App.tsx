import { StrictMode, useEffect, useState, useSyncExternalStore } from 'react';
import { useRoute } from './app/router';
import { MusicProviders } from './app/services';
import { Sidebar } from './ui/Sidebar';
import { Topbar } from './ui/Topbar';
import { PlayerDock } from './ui/PlayerDock';
import { Dialog } from './ui/Dialogs';
import { PlayerSheet } from './ui/PlayerSheet';
import { Icon } from './ui/Icons';
import { Home } from './pages/Home';
import { Discover } from './pages/Discover';
import Radio from './pages/Radio';
import MyMusic from './pages/MyMusic';
import Collections from './pages/Collections';
import Results from './pages/Results';
import Genre from './pages/Genre';
import Detail from './pages/Detail';
import { useServices } from './app/services';
import { PlaybackControls } from './ui/adapters/PlaybackControls';
import { PlaybackShellContext, type PlaybackActions } from './ui/adapters/PlaybackContext';

function Shell(actions: PlaybackActions) {
  const route = useRoute(); const [menu, setMenu] = useState(false); const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState<'login' | 'qr' | null>(null); const [toastText, setToastText] = useState('');
  const { collection } = useServices();
  const library = useSyncExternalStore(collection.subscribe, collection.snapshot, collection.snapshot);
  useEffect(() => { document.body.classList.toggle('reduce-motion', library.preferences.reduceMotion); }, [library.preferences.reduceMotion]);
  useEffect(() => { if (!toastText) return; const timer = setTimeout(() => setToastText(''), 4200); return () => clearTimeout(timer); }, [toastText]);
  useEffect(() => { window.scrollTo({ top: 0 }); document.body.classList.remove('modal-open'); }, [route]);
  return <PlaybackShellContext.Provider value={actions}><div className="app-shell">
    <a className="top-skip" href="#content">跳至页面内容</a>
    <Sidebar route={route} open={menu} close={() => setMenu(false)} login={() => { setMenu(false); setDialog('login'); }} qr={() => { setMenu(false); setDialog('qr'); }}/>
    {menu && <div className="mobile-scrim" aria-hidden="true" onClick={() => setMenu(false)}/>}
    <div className="app-column"><Topbar route={route} menu={menu} openMenu={() => setMenu(open => !open)} login={() => setDialog('login')} qr={() => setDialog('qr')} toast={setToastText}/>
      {route.page === 'home' ? <Home/> : route.page === 'discover' ? <Discover/> : route.page === 'radio' ? <Radio/> :
      route.page === 'mine' ? <MyMusic/> : route.page === 'playlists' || route.page === 'albums' || route.page === 'artists' ? <Collections type={route.page}/> :
      route.page === 'results' ? <Results query={route.query}/> : route.page === 'genre' ? <Genre genre={route.genre}/> :
      route.page === 'detail' ? <Detail id={route.id}/> : <Home/>}
      <footer className="site-footer"><span>© 2026 ECHO MUSIC · 原创音乐演示</span><a href="#/">回到首页</a><small>OFFLINE BY DESIGN</small></footer>
    </div>
    <PlayerDock/>
    <button id="sheet-toggle" className="sheet-toggle" aria-label="展开沉浸播放器" onClick={() => setSheet(true)}><Icon name="expand" size={17}/></button>
    <PlayerSheet open={sheet} close={() => setSheet(false)}/>
    <Dialog open={dialog === 'login'} close={() => setDialog(null)} title="无需登录，也能听">
      <div className="info-dialog"><span className="info-mark"><Icon name="headphones" size={35}/></span><h3>好音乐，不该被登录拦住。</h3><p>回声音乐是本地原创演示站。浏览、试听与收藏无需注册，也不会索取账号或手机号码。</p><p>你的收藏与偏好保存在这个浏览器；更换浏览器或清除站点数据后不会同步。</p><button className="solid" onClick={() => { setDialog(null); window.location.hash = '#/mine'; }}>去我的音乐 <Icon name="arrow" size={15}/></button></div>
    </Dialog>
    <Dialog open={dialog === 'qr'} close={() => setDialog(null)} title="回声音乐 · 会员说明">
      <div className="info-dialog membership"><span className="info-mark"><Icon name="wave" size={34}/></span><h3>这一页，所有原创试听都开放。</h3><p>本项目不销售会员，不生成可扫码的支付码，也不提供商业平台权益。下方二维码仅编码本演示站的说明地址，不采集任何个人信息。</p><div className="static-code" aria-label="示意二维码，不含支付功能"><span/><span/><span/><span/><span/><span/><span/><span/><span/></div><small>示意图形 · 不可用于付款或领取会员</small></div>
    </Dialog>
    {toastText && <div className="toast" role="status" aria-live="polite"><Icon name="check" size={15}/><span>{toastText}</span><button aria-label="关闭通知" onClick={() => setToastText('')}><Icon name="close" size={13}/></button></div>}
  </div></PlaybackShellContext.Provider>;
}
export function MusicPage() {
  const { reader, commands } = useServices();
  return <PlaybackControls channel={commands} subscribe={reader.subscribe} read={reader.snapshot}>{(actions) => <Shell {...actions}/>}</PlaybackControls>;
}
export function App() { return <StrictMode><MusicProviders><MusicPage/></MusicProviders></StrictMode>; }
