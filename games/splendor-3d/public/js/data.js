/**
 * Splendor Base Edition Static Game Data (v1.0)
 * Exact 90 Development Cards & 10 Noble Tiles from specification.
 */

export const COLORS = ['white', 'blue', 'green', 'red', 'black'];
export const TOKENS = ['white', 'blue', 'green', 'red', 'black', 'gold'];

export const PLAYER_SETUP = {
  2: { normalGem: 4, gold: 5, nobles: 3 },
  3: { normalGem: 5, gold: 5, nobles: 4 },
  4: { normalGem: 7, gold: 5, nobles: 5 },
};

export const GEM_META = {
  white: {
    ko: '다이아몬드',
    short: 'W',
    hex: '#f1f5f9',
    deep: '#94a3b8',
    accent: '#ffffff',
    rim: '#cbd5e1',
    textDark: true,
    threeColor: 0xeef4ff,
    emissive: 0x3b4860,
  },
  blue: {
    ko: '사파이어',
    short: 'U',
    hex: '#2563eb',
    deep: '#1e3a8a',
    accent: '#60a5fa',
    rim: '#93c5fd',
    textDark: false,
    threeColor: 0x1d5ce6,
    emissive: 0x0a2266,
  },
  green: {
    ko: '에메랄드',
    short: 'G',
    hex: '#16a34a',
    deep: '#14532d',
    accent: '#4ade80',
    rim: '#86efac',
    textDark: false,
    threeColor: 0x159947,
    emissive: 0x073b1a,
  },
  red: {
    ko: '루비',
    short: 'R',
    hex: '#dc2626',
    deep: '#7f1d1d',
    accent: '#f87171',
    rim: '#fca5a5',
    textDark: false,
    threeColor: 0xcf1e2e,
    emissive: 0x4d0911,
  },
  black: {
    ko: '오닉스',
    short: 'K',
    hex: '#27272a',
    deep: '#09090b',
    accent: '#a1a1aa',
    rim: '#71717a',
    textDark: false,
    threeColor: 0x242126,
    emissive: 0x161219,
  },
  gold: {
    ko: '황금',
    short: 'Au',
    hex: '#eab308',
    deep: '#854d0e',
    accent: '#fde047',
    rim: '#fef08a',
    textDark: true,
    threeColor: 0xe8b525,
    emissive: 0x5c3f05,
  },
};

export const NOBLE_FLAVOR = {
  N01: { title: '베네치아 총독', subtitle: '다이아몬드·사파이어 길드', palette: ['#cbd5e1', '#1d4ed8'] },
  N02: { title: '피렌체 대공', subtitle: '사파이어·에메랄드 상단', palette: ['#1d4ed8', '#15803d'] },
  N03: { title: '밀라노 공작', subtitle: '에메랄드·루비 동맹', palette: ['#15803d', '#b91c1c'] },
  N04: { title: '카스티야 여왕', subtitle: '루비·오닉스 왕실', palette: ['#b91c1c', '#27272a'] },
  N05: { title: '부르고뉴 후작', subtitle: '다이아몬드·오닉스 회랑', palette: ['#cbd5e1', '#27272a'] },
  N06: { title: '제노바 은행가', subtitle: '해상 보석 3색 연맹', palette: ['#e2e8f0', '#2563eb'] },
  N07: { title: '나폴리 영주', subtitle: '지중해 교역 3색 의회', palette: ['#16a34a', '#dc2626'] },
  N08: { title: '브뤼헤 장인장', subtitle: '북유럽 세공 길드', palette: ['#16a34a', '#3f3f46'] },
  N09: { title: '안트베르펜 대부호', subtitle: '왕관 보석 원로원', palette: ['#dc2626', '#f8fafc'] },
  N10: { title: '아우크스부르크 귀족', subtitle: '황실 광산 협회', palette: ['#1d4ed8', '#3f3f46'] },
};

const CARDS_CSV = `id,tier,bonus,points,white,blue,green,red,black
white-L1-01,1,white,0,0,3,0,0,0
white-L1-02,1,white,1,0,0,4,0,0
white-L1-03,1,white,0,0,0,0,2,1
white-L1-04,1,white,0,0,2,0,0,2
white-L1-05,1,white,0,3,1,0,0,1
white-L1-06,1,white,0,0,2,2,0,1
white-L1-07,1,white,0,0,1,1,1,1
white-L1-08,1,white,0,0,1,2,1,1
blue-L1-01,1,blue,0,0,0,0,0,3
blue-L1-02,1,blue,1,0,0,0,4,0
blue-L1-03,1,blue,0,1,0,0,0,2
blue-L1-04,1,blue,0,0,0,2,0,2
blue-L1-05,1,blue,0,0,1,3,1,0
blue-L1-06,1,blue,0,1,0,2,2,0
blue-L1-07,1,blue,0,1,0,1,1,1
blue-L1-08,1,blue,0,1,0,1,2,1
green-L1-01,1,green,0,0,0,0,3,0
green-L1-02,1,green,1,0,0,0,0,4
green-L1-03,1,green,0,2,1,0,0,0
green-L1-04,1,green,0,0,2,0,2,0
green-L1-05,1,green,0,1,3,1,0,0
green-L1-06,1,green,0,0,1,0,2,2
green-L1-07,1,green,0,1,1,0,1,1
green-L1-08,1,green,0,1,1,0,1,2
red-L1-01,1,red,0,3,0,0,0,0
red-L1-02,1,red,1,4,0,0,0,0
red-L1-03,1,red,0,0,2,1,0,0
red-L1-04,1,red,0,2,0,0,2,0
red-L1-05,1,red,0,1,0,0,1,3
red-L1-06,1,red,0,2,0,1,0,2
red-L1-07,1,red,0,1,1,1,0,1
red-L1-08,1,red,0,2,1,1,0,1
black-L1-01,1,black,0,0,0,3,0,0
black-L1-02,1,black,1,0,4,0,0,0
black-L1-03,1,black,0,0,0,2,1,0
black-L1-04,1,black,0,2,0,2,0,0
black-L1-05,1,black,0,0,0,1,3,1
black-L1-06,1,black,0,2,2,0,1,0
black-L1-07,1,black,0,1,1,1,1,0
black-L1-08,1,black,0,1,2,1,1,0
white-L2-01,2,white,2,0,0,0,5,0
white-L2-02,2,white,3,6,0,0,0,0
white-L2-03,2,white,2,0,0,0,5,3
white-L2-04,2,white,2,0,0,1,4,2
white-L2-05,2,white,1,0,0,3,2,2
white-L2-06,2,white,1,2,3,0,3,0
blue-L2-01,2,blue,2,0,5,0,0,0
blue-L2-02,2,blue,3,0,6,0,0,0
blue-L2-03,2,blue,2,5,3,0,0,0
blue-L2-04,2,blue,2,2,0,0,1,4
blue-L2-05,2,blue,1,0,2,2,3,0
blue-L2-06,2,blue,1,0,2,3,0,3
green-L2-01,2,green,2,0,0,5,0,0
green-L2-02,2,green,3,0,0,6,0,0
green-L2-03,2,green,2,0,5,3,0,0
green-L2-04,2,green,2,4,2,0,0,1
green-L2-05,2,green,1,2,3,0,0,2
green-L2-06,2,green,1,3,0,2,3,0
red-L2-01,2,red,2,0,0,0,0,5
red-L2-02,2,red,3,0,0,0,6,0
red-L2-03,2,red,2,3,0,0,0,5
red-L2-04,2,red,2,1,4,2,0,0
red-L2-05,2,red,1,2,0,0,2,3
red-L2-06,2,red,1,0,3,0,2,3
black-L2-01,2,black,2,5,0,0,0,0
black-L2-02,2,black,3,0,0,0,0,6
black-L2-03,2,black,2,0,0,5,3,0
black-L2-04,2,black,2,0,1,4,2,0
black-L2-05,2,black,1,3,2,2,0,0
black-L2-06,2,black,1,3,0,3,0,2
white-L3-01,3,white,4,0,0,0,0,7
white-L3-02,3,white,4,3,0,0,3,6
white-L3-03,3,white,3,0,3,3,5,3
white-L3-04,3,white,5,3,0,0,0,7
blue-L3-01,3,blue,4,7,0,0,0,0
blue-L3-02,3,blue,4,6,3,0,0,3
blue-L3-03,3,blue,3,3,0,3,3,5
blue-L3-04,3,blue,5,7,3,0,0,0
green-L3-01,3,green,4,0,7,0,0,0
green-L3-02,3,green,4,3,6,3,0,0
green-L3-03,3,green,3,5,3,0,3,3
green-L3-04,3,green,5,0,7,3,0,0
red-L3-01,3,red,4,0,0,7,0,0
red-L3-02,3,red,4,0,3,6,3,0
red-L3-03,3,red,3,3,5,3,0,3
red-L3-04,3,red,5,0,0,7,3,0
black-L3-01,3,black,4,0,0,0,7,0
black-L3-02,3,black,4,0,0,3,6,3
black-L3-03,3,black,3,3,3,5,3,0
black-L3-04,3,black,5,0,0,0,7,3`;

const NOBLES_CSV = `id,points,white,blue,green,red,black
N01,3,4,4,0,0,0
N02,3,0,4,4,0,0
N03,3,0,0,4,4,0
N04,3,0,0,0,4,4
N05,3,4,0,0,0,4
N06,3,3,3,3,0,0
N07,3,0,3,3,3,0
N08,3,0,0,3,3,3
N09,3,3,0,0,3,3
N10,3,3,3,0,0,3`;

function parseCards(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const [id, tier, bonus, points, white, blue, green, red, black] = lines[i].split(',');
    out.push({
      id,
      tier: Number(tier),
      bonus,
      points: Number(points),
      cost: {
        white: Number(white),
        blue: Number(blue),
        green: Number(green),
        red: Number(red),
        black: Number(black),
      },
    });
  }
  return out;
}

function parseNobles(csvText) {
  const lines = csvText.trim().split(/\r?\n/);
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const [id, points, white, blue, green, red, black] = lines[i].split(',');
    out.push({
      id,
      points: Number(points),
      requirement: {
        white: Number(white),
        blue: Number(blue),
        green: Number(green),
        red: Number(red),
        black: Number(black),
      },
    });
  }
  return out;
}

export const CARDS_LIST = parseCards(CARDS_CSV);
export const CARDS_BY_ID = Object.fromEntries(CARDS_LIST.map((c) => [c.id, c]));

export const NOBLES_LIST = parseNobles(NOBLES_CSV);
export const NOBLES_BY_ID = Object.fromEntries(NOBLES_LIST.map((n) => [n.id, n]));
