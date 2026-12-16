export const WORLD_WIDTH = 3800;
export const groundRows = [560, 600, 620];

export const gaps = [
  [[680, 840], [1560, 1780], [2530, 2680]],
  [[600, 850], [1450, 1660], [2420, 2640]],
  [[740, 820], [1310, 1640], [2300, 2470], [2890, 3080]],
];
export const gapsAt = (levelIndex, left, right) => gaps[levelIndex].some(([a, b]) => right > a && left < b);

const coins = (start, count) => Array.from({ length: count }, (_, i) => ({ x: Math.max(84, start + i * 36), y: 430 - (i % 3) * 25 }));
const enemies = [[405, 560, 1], [950, 560, -1], [1910, 560, 1], [2820, 560, -1]];

export const LEVELS = [
  {
    name: '向阳草原', subtitle: '绿丘 · 晴空', hue: 0,
    sky: ['#4ab5f5', '#c4f0ff'], ground: '#c36b3b', grass: '#3fa65a', accent: '#fff0a6',
    goal: 3400, checkpoints: [70, 1700, 2720],
    platforms: [
      { x: 280, y: 460, w: 120 }, { x: 500, y: 400, w: 90 }, { x: 840, y: 480, w: 150 },
      { x: 1100, y: 440, w: 110 }, { x: 1270, y: 360, w: 90 }, { x: 1790, y: 460, w: 140 },
      { x: 2030, y: 410, w: 115 }, { x: 2250, y: 340, w: 110 }, { x: 2680, y: 450, w: 160 },
      { x: 2910, y: 390, w: 120 }, { x: 3100, y: 330, w: 100 },
    ],
    coins: [...coins(315, 3), ...coins(1150, 4), ...coins(2290, 4), ...coins(3120, 4)],
    enemies: enemies.map(([x, _, direction]) => ({ x, direction })),
    clouds: [260, 900, 1550, 2200, 2900],
    trees: [[200, 560], [1000, 560], [1840, 560], [2870, 560]],
  },
  {
    name: '落日沙丘', subtitle: '遗迹 · 晚霞', hue: 20,
    sky: ['#ffae70', '#ffe7bb'], ground: '#a94f3f', grass: '#e88e42', accent: '#fff2bd',
    goal: 3410, checkpoints: [70, 1760, 2760],
    platforms: [
      { x: 310, y: 410, w: 125 }, { x: 520, y: 345, w: 95 }, { x: 850, y: 465, w: 120 },
      { x: 1110, y: 430, w: 135 }, { x: 1340, y: 360, w: 95 }, { x: 1670, y: 470, w: 130 },
      { x: 1900, y: 410, w: 115 }, { x: 2130, y: 340, w: 105 }, { x: 2640, y: 470, w: 145 },
      { x: 2800, y: 380, w: 95 }, { x: 3000, y: 330, w: 100 }, { x: 3220, y: 430, w: 100 },
    ],
    coins: [...coins(325, 3), ...coins(1140, 4), ...coins(2180, 4), ...coins(3250, 4)],
    enemies: [
      { x: 405, direction: 1 }, { x: 975, direction: -1 }, { x: 1220, direction: 1 },
      { x: 1800, direction: -1 }, { x: 1980, direction: 1 }, { x: 2860, direction: -1 }, { x: 3290, direction: 1 },
    ],
    clouds: [320, 960, 1500, 2150, 3000],
    trees: [[140, 560], [1060, 560], [1850, 560], [2880, 560]],
  },
  {
    name: '星光城堡', subtitle: '月夜 · 尖塔', hue: 45,
    sky: ['#182556', '#6356a5'], ground: '#59456e', grass: '#7b6bbc', accent: '#b2f0ff',
    goal: 3400, checkpoints: [70, 1820, 2700],
    platforms: [
      { x: 275, y: 435, w: 130 }, { x: 445, y: 355, w: 140 }, { x: 820, y: 470, w: 140 },
      { x: 960, y: 395, w: 95 }, { x: 1090, y: 320, w: 100 }, { x: 1640, y: 470, w: 150 },
      { x: 1860, y: 400, w: 130 }, { x: 2030, y: 330, w: 115 }, { x: 2170, y: 255, w: 100 },
      { x: 2470, y: 490, w: 140 }, { x: 2680, y: 415, w: 100 }, { x: 2840, y: 345, w: 100 },
      { x: 3080, y: 390, w: 180 }, { x: 3290, y: 305, w: 100 },
    ],
    coins: [...coins(298, 4), ...coins(1120, 3), ...coins(2180, 4), ...coins(3110, 4), ...coins(3310, 3)],
    enemies: [
      { x: 310, direction: 1 }, { x: 930, direction: 1 }, { x: 1020, direction: -1 },
      { x: 1700, direction: 1 }, { x: 1940, direction: -1 }, { x: 2540, direction: 1 },
      { x: 2770, direction: 1 }, { x: 3160, direction: -1 }, { x: 3370, direction: 1 },
    ],
    clouds: [320, 880, 1550, 2300, 3100],
    trees: [[180, 620], [1040, 620], [1910, 620], [3000, 620]],
  },
].map((level, index) => ({
  ...level, index, gaps: gaps[index], ground: groundRows[index], checkpoints: [...level.checkpoints],
  platforms: level.platforms.map(platform => ({
    ...platform,
    y: Math.min(platform.y, groundRows[index] - 70),
  })),
}));
