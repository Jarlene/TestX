import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from './Icons';
import { useServices } from '../app/services';
import { routeHash, type Route } from '../app/router';

export function Topbar({ route, menu, openMenu, login, qr, toast }: { route: Route; menu: boolean; openMenu: () => void; login: () => void; qr: () => void; toast: (text: string) => void }) {
  const [query, setQuery] = useState(route.page === 'results' ? route.query : '');
  const [account, setAccount] = useState(false);
  const [notice, setNotice] = useState(''); const input = useRef<HTMLInputElement>(null); const user = useRef<HTMLButtonElement>(null);
  const { collection } = useServices();
  useEffect(() => { setQuery(route.page === 'results' ? route.query : ''); setAccount(false); setNotice(''); }, [route.page, route.page === 'results' ? route.query : '']);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement).tagName) && !(event.target as HTMLElement).isContentEditable) {
        event.preventDefault(); input.current?.focus();
      }
      if (event.key === 'Escape' && !account) input.current?.blur();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [account]);
  const submit = (event: FormEvent) => {
    event.preventDefault(); const cleaned = query.trim().replace(/\s+/g, ' ');
    if (!cleaned) { setNotice('请输入关键词。'); input.current?.focus(); return; }
    setNotice(''); window.location.hash = routeHash({ page: 'results', query: cleaned });
  };
  return <header className="topbar">
    <div className="top-prefix"><button className="mobile-menu icon-btn" aria-label={menu ? '关闭导航' : '打开导航'} aria-expanded={menu} onClick={openMenu}><span className="burger"/></button><button className="icon-btn nav-back" aria-label="后退" onClick={() => window.history.back()}><Icon name="back"/></button><button className="icon-btn" aria-label="前进" onClick={() => window.history.forward()}><Icon name="forward"/></button></div>
    <form className="search-form" role="search" onSubmit={submit} noValidate><Icon name="search" size={19}/><input ref={input} type="search" aria-label="搜索音乐" aria-describedby={notice ? 'search-note' : undefined} maxLength={120} placeholder="搜索你喜欢的音乐" value={query} onChange={event => { setQuery(event.target.value); setNotice(''); }}/><button type="submit" className="go" aria-label="搜索"><Icon name="arrow" size={16}/></button></form>
    {notice && <span className="sr-only" id="search-note" role="status">{notice}</span>}
    <div className="top-actions">
      <button className="text-btn show-desk" onClick={() => toast('这里展示原创系列企划；没有可领取的外部权益。')}>回声音乐企划 <b className="tiny-badge">HOT</b></button>
      <button className="text-btn" onClick={login}><Icon name="user" size={17}/><span>登录</span></button><button className="vip-btn" onClick={() => qr()} aria-label="开通回声会员">开通会员</button>
      <div className="account-wrap"><button ref={user} className="icon-btn" aria-label="更多账户选项" aria-expanded={account} aria-haspopup="dialog" onClick={() => setAccount(old => !old)}><span className="shirt">♟</span></button>
        {account && <div className="account-card popover" role="dialog" aria-modal="false" aria-label="账户选项" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setAccount(false); user.current?.focus(); } }}><b>欢迎来到回声音乐</b><p>无需登录即可播放和收藏。收藏与偏好仅保存在这个浏览器。</p><button className="solid" onClick={() => { setAccount(false); login(); }}>了解本页账户</button><button onClick={() => { setAccount(false); localStorage.removeItem('echo-music:v1'); toast('已移除本地配置，请刷新页面重新读取。'); }}>移除本地配置</button></div>}
      </div>
      <button className="icon-btn" aria-label="客户端" onClick={() => collection.snapshot().status === 'ready' ? qr() : toast(collection.snapshot().message)}><Icon name="headphones" size={19}/></button>
      <button className="icon-btn" aria-label="消息" onClick={() => toast('暂时没有新的音乐消息。')}><Icon name="mail" size={19}/></button>
    </div>
    {notice && <div className="search-warning" role="alert">{notice}</div>}
  </header>;
}
