export type Kind = 'song' | 'playlist' | 'album' | 'artist';
export interface CatalogItem {
  readonly id: string;
  readonly kind: Kind;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly genre: string;
  readonly duration: number;
  readonly art: string;
  readonly description: string;
  readonly accent: string;
  readonly tracks: readonly string[];
}

/** This is the playable catalog. Demo responses never masquerade as a search provider. */
export const catalog: readonly CatalogItem[] = [
  {
    id: 'golden-hour', kind: 'song', title: 'Golden Hour', artist: 'Echo Studio',
    album: 'Golden Hour', genre: '流行', duration: 36, art: 'ember', accent: '#e0a26e',
    description: '沿着温暖的和弦散步，把黄昏留在耳机里。',
    tracks: ['golden-hour'],
  },
  {
    id: 'blue-hour', kind: 'song', title: 'Blue Hour', artist: 'Velvet Waves',
    album: 'Somewhere Near the Sea', genre: '治愈', duration: 36, art: 'shore', accent: '#8ba3b5',
    description: '海浪退去之后，一段留给自己的蓝色时刻。',
    tracks: ['blue-hour'],
  },
  {
    id: 'night-drive', kind: 'song', title: 'Night Drive', artist: 'Afterglow Club',
    album: 'Midnight Arcade', genre: '电子', duration: 36, art: 'grid', accent: '#ceb665',
    description: '掠过城市灯带，在复古合成器里兜一圈风。',
    tracks: ['night-drive'],
  },
  {
    id: 'spring-letter', kind: 'song', title: '春日来信', artist: '青柠',
    album: '一杯轻音乐', genre: '治愈', duration: 36, art: 'blossom', accent: '#bbb9d7',
    description: '像撕开一封有花香的信，慢一点，没有关系。',
    tracks: ['spring-letter'],
  },
  {
    id: 'slow-dance', kind: 'song', title: 'Slow Dance', artist: 'Soft Focus',
    album: 'After the Rain', genre: 'R&B', duration: 36, art: 'satin', accent: '#cc7798',
    description: '雨后的舞池，只留一束聚光和慢慢转的节拍。',
    tracks: ['slow-dance'],
  },
  {
    id: 'city-pop', kind: 'song', title: 'City Pop', artist: 'Cloudline',
    album: 'Open Window', genre: '电子', duration: 36, art: 'window', accent: '#5e9eb6',
    description: '打开朝南的窗，和最轻快的鼓点一起呼吸。',
    tracks: ['city-pop'],
  },
  {
    id: 'mint-breeze', kind: 'song', title: 'Mint Breeze', artist: 'Foret',
    album: 'Mint Breeze', genre: '治愈', duration: 36, art: 'mint', accent: '#83b1a3',
    description: '一小杯薄荷色微风，清爽，也有余韵。',
    tracks: ['mint-breeze'],
  },
  {
    id: 'paper-moon', kind: 'song', title: 'Paper Moon', artist: 'June Atelier',
    album: 'Paper Moon', genre: '流行', duration: 36, art: 'moon', accent: '#b79973',
    description: '纸张会折，月亮会圆。轻轻哼唱一首晚安曲。',
    tracks: ['paper-moon'],
  },
  {
    id: 'weekend', kind: 'song', title: '周末漫游', artist: '周末计划', genre: '流行',
    album: '不赶时间', duration: 36, art: 'picnic', accent: '#c8a049',
    description: '没有目的地的出发，才会遇见整座城市的彩蛋。',
    tracks: ['weekend'],
  },
  {
    id: 'first-light', kind: 'song', title: 'First Light', artist: 'Mira Blume',
    album: 'First Light', genre: '治愈', duration: 36, art: 'dawn', accent: '#d2959c',
    description: '天刚亮。把昨夜的疲惫交给音乐。',
    tracks: ['first-light'],
  },
  {
    id: 'lo-fi-rain', kind: 'song', title: 'Lo-Fi Rain', artist: 'Soft Focus',
    album: 'After the Rain', genre: 'R&B', duration: 36, art: 'rain', accent: '#829bd0',
    description: '窗外滴答作响，窗外的一盏灯亮到深夜。',
    tracks: ['lo-fi-rain'],
  },
  {
    id: 'echoes', kind: 'song', title: 'Echoes', artist: 'Echo Studio',
    album: 'Golden Hour', genre: '电子', duration: 36, art: 'echo', accent: '#9980cf',
    description: '远山有自己的回音，一颗心的声音也能被听见。',
    tracks: ['echoes'],
  },
  {
    id: 'daily', kind: 'playlist', title: '每日 30 首', artist: '回声音乐', album: '为你精选',
    genre: '流行', duration: 108, art: 'daily', accent: '#be5b50', description: '每天一点新鲜感，给耳朵换个好天气。',
    tracks: ['golden-hour', 'spring-letter', 'city-pop'],
  },
  {
    id: 'weekend-mix', kind: 'playlist', title: '周末松弛指南', artist: '回声编辑部', album: '放空时间',
    genre: '治愈', duration: 108, art: 'coast', accent: '#d49075', description: '离开日程表，从第一拍开始就放轻松。',
    tracks: ['mint-breeze', 'weekend', 'slow-dance'],
  },
  {
    id: 'drive-mix', kind: 'playlist', title: '公路电影原声', artist: '回声编辑部', album: '沿途风景',
    genre: '电子', duration: 108, art: 'route', accent: '#99824e', description: '车向前开，故事在倒带。',
    tracks: ['night-drive', 'echoes', 'first-light'],
  },
  {
    id: 'album-afterglow', kind: 'album', title: 'Midnight Arcade', artist: 'Afterglow Club', album: 'Midnight Arcade',
    genre: '电子', duration: 108, art: 'grid', accent: '#ceb665', description: '霓虹、合成器与永不落幕的夜晚。',
    tracks: ['night-drive', 'city-pop', 'echoes'],
  },
  {
    id: 'album-soft', kind: 'album', title: 'After the Rain', artist: 'Soft Focus', album: 'After the Rain',
    genre: 'R&B', duration: 108, art: 'satin', accent: '#cc7798', description: '等风穿过城市，再听一整张慢拍唱片。',
    tracks: ['slow-dance', 'lo-fi-rain', 'paper-moon'],
  },
  {
    id: 'afterglow', kind: 'artist', title: 'Afterglow Club', artist: 'Afterglow Club', album: '独立电子双人组',
    genre: '电子', duration: 108, art: 'afterglow', accent: '#cf6c4e', description: '把派对的最后一盏灯，做成一首歌。',
    tracks: ['night-drive', 'city-pop', 'echoes'],
  },
  {
    id: 'studio', kind: 'artist', title: 'Echo Studio', artist: 'Echo Studio', album: '独立流行制作人',
    genre: '流行', duration: 108, art: 'studio', accent: '#7687ad', description: '用干净的木吉他、呼吸声和一些小实验，记录当下。',
    tracks: ['golden-hour', 'paper-moon', 'weekend'],
  },
  {
    id: 'wave', kind: 'artist', title: 'Velvet Waves', artist: 'Velvet Waves', album: '卧室迷幻乐队',
    genre: '治愈', duration: 108, art: 'velvet', accent: '#778a91', description: '海底信号、沙丘、缓慢漂浮的吉他声。',
    tracks: ['blue-hour', 'mint-breeze', 'first-light'],
  },
];

export type Genre = '流行' | '治愈' | '电子' | 'R&B';
export const genres: readonly Genre[] = ['流行', '治愈', '电子', 'R&B'];
export const byId = (id: string): CatalogItem | undefined => catalog.find(item => item.id === id);
export function getSearchResults(query: string): readonly CatalogItem[] {
  const needle = query.trim().normalize('NFKC').toLocaleLowerCase();
  if (!needle) return [];
  const fields = (item: CatalogItem) => [item.title, item.artist, item.album, item.genre].map(s => s.normalize('NFKC').toLocaleLowerCase());
  return [...catalog].sort((a, b) => Number(fields(b).some(value => value === needle)) - Number(fields(a).some(value => value === needle))).filter(item => {
    const values = fields(item);
    return needle.split(/\s+/).every(word => values.some(field => field.split(/[^a-z0-9\u4e00-\u9fff]+/).some(term => term === word || (term.startsWith(word) && /^[0-9a-z]/.test(word)))));
  });
}
