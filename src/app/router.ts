import { useSyncExternalStore } from 'react';
import type { CatalogItem } from '../domain/catalog';
export type Route =
  | { page: 'home' } | { page: 'discover' } | { page: 'radio' } | { page: 'library' } | { page: 'mine' }
  | { page: 'playlists' } | { page: 'albums' } | { page: 'artists' } | { page: 'results'; query: string }
  | { page: 'genre'; genre: string } | { page: 'detail'; id: string };
const routes = ['discover', 'radio', 'library', 'mine', 'playlists', 'albums', 'artists'] as const;
export function parseRoute(hash: string): Route {
  if (!hash.startsWith('#/')) return { page: 'home' };
  const [name, value] = hash.slice(2).split('/');
  if (name === 'search' || name === 'result') return value ? { page: 'results', query: decodeURIComponent(hash.slice(2 + name.length + 1)) } : { page: 'home' };
  if (name === 'genre' && value) return { page: 'genre', genre: decodeURIComponent(value) };
  if (name === 'detail' && value) return { page: 'detail', id: decodeURIComponent(value) };
  return routes.find(route => route === name) ? { page: name as typeof routes[number] } : { page: 'home' };
}
export function routeHash(route: Route): string {
  if (route.page === 'home') return '#/';
  return '#/' + route.page + ('query' in route ? '/' + encodeURIComponent(route.query).replaceAll('/', '%2F') :
    'id' in route ? '/' + encodeURIComponent(route.id).replaceAll('/', '%2F') : 'genre' in route ? '/' + encodeURIComponent(route.genre) : '');
}
export const detailPath = (item: CatalogItem) => routeHash({ page: 'detail', id: item.id });
export function useRoute(): Route {
  const hash = useSyncExternalStore(close => {
    window.addEventListener('hashchange', close);
    return () => window.removeEventListener('hashchange', close);
  }, () => window.location.hash);
  if (/^#\/search\/(.*)$/.exec(hash)?.[1]) {
    try { return { page: 'results', query: decodeURIComponent(hash.slice(10).replaceAll('%2F', '/')) }; } catch { return { page: 'home' }; }
  }
  try { return parseRoute(hash); } catch { return { page: 'home' }; }
}
