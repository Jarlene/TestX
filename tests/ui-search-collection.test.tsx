import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { cleanup,fireEvent,render,screen,within } from '@testing-library/react';
import { App } from '../src/App';
describe('actual UI integration', () => {
 beforeEach(()=>{window.localStorage.clear();window.location.hash='';window.scrollTo=()=>{};});
 afterEach(cleanup);
 it('submits real search and rejects empty',async()=>{
  render(<App/>); const search=screen.getByRole('searchbox');fireEvent.change(search,{target:{value:' Golden Hour '}});fireEvent.submit(search.closest('form'));
  expect(screen.getByRole('main').textContent).toContain('Golden Hour');
  const live=screen.getByRole('searchbox');fireEvent.change(live,{target:{value:' '}});fireEvent.submit(live.closest('form'));expect(screen.getByRole('alert')).toBeTruthy();
 });
 it('favorites and persists',async()=>{
  window.location.hash='#/discover';let view=render(<App/>);const main=view.getByRole('main');
  const fav=main.querySelector('[aria-label="收藏 Golden Hour"]');expect(fav).toBeTruthy();fireEvent.click(fav!);
  expect(JSON.parse(localStorage.getItem('echo-music:v1')||'{}').songs).toEqual(['golden-hour']);
  const liked=main.querySelector('[aria-label="取消收藏 Golden Hour"]');
  expect(liked?.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('.sidebar [aria-label="1 首收藏歌曲"]')?.textContent).toBe('1');
  view.unmount();window.location.hash='#/mine';view=render(<App/>);
  expect(view.getByRole('tab',{name:/单曲/}).textContent).toContain('1');
 });
});
