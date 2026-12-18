import { describe, expect, it } from 'vitest';
import { getSearchResults } from '../src/domain/catalog';
import { parseRoute, routeHash } from '../src/app/router';
describe('catalog and hash routes', () => {
  it('search', () => {
    expect(getSearchResults('  ')).toEqual([]);
    expect(getSearchResults('gOlDeN hour').map(x => x.id)[0]).toBe('golden-hour');
    expect(getSearchResults('Golden Hour').map(x => x.id)[0]).toBe('golden-hour');
    expect(getSearchResults('完全不存在')).toEqual([]);
    expect(getSearchResults('治愈').length).toBeGreaterThan(0);
  });
  it('roundtrips encoded routes and preserves invalid path errors', () => {
    for (const route of [{ page: 'results', query: 'Golden Hour' }, { page: 'detail', id: 'spring-letter' }, { page: 'genre', genre: '治愈' }]) {
      expect(parseRoute(routeHash(route))).toEqual(route);
    }
    expect(parseRoute('#/search/Golden%20Hour')).toEqual({ page: 'results', query: 'Golden Hour' });
    expect(parseRoute('#/unknown')).toEqual({ page: 'home' });
    expect(() => parseRoute('#/detail/%E0%A4%A')).toThrow();
  });
});
