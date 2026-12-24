/**
 * I'm the Boss! (아임 더 보스) — Core Game Data & Constants
 * Faithful to Sid Sackson's classic negotiation board game:
 * - 6 Investor Clans
 * - 16 Circular Board Spaces (5x5 perimeter grid)
 * - 15 Sequential Deal Tiles (escalating share values + post-#10 end die rolls)
 * - 98 Influence Cards (48 Clan, 12 Boss, 14 Travel, 12 Recruitment, 12 Stop)
 */

export const CLANS = {
  RED: {
    id: 'RED',
    name: '레드 일족',
    short: '레드',
    company: '루비 금융',
    code: 'R',
    color: '#e5484d',
    bg: 'rgba(229, 72, 77, 0.18)',
    border: '#f26d72',
    text: '#ffd6d8',
  },
  BLUE: {
    id: 'BLUE',
    name: '블루 일족',
    short: '블루',
    company: '사파이어 해운',
    code: 'B',
    color: '#3b82f6',
    bg: 'rgba(59, 130, 246, 0.18)',
    border: '#60a5fa',
    text: '#dbeafe',
  },
  GREEN: {
    id: 'GREEN',
    name: '그린 일족',
    short: '그린',
    company: '에메랄드 에너지',
    code: 'G',
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.18)',
    border: '#4ade80',
    text: '#dcfce7',
  },
  YELLOW: {
    id: 'YELLOW',
    name: '옐로 일족',
    short: '옐로',
    company: '골든 철도',
    code: 'Y',
    color: '#eab308',
    bg: 'rgba(234, 179, 8, 0.2)',
    border: '#facc15',
    text: '#fef9c3',
  },
  PURPLE: {
    id: 'PURPLE',
    name: '퍼플 일족',
    short: '퍼플',
    company: '아메시스트 미디어',
    code: 'P',
    color: '#a855f7',
    bg: 'rgba(168, 85, 247, 0.18)',
    border: '#c084fc',
    text: '#f3e8ff',
  },
  ORANGE: {
    id: 'ORANGE',
    name: '오렌지 일족',
    short: '오렌지',
    company: '선셋 건설',
    code: 'O',
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.2)',
    border: '#fb923c',
    text: '#ffedd5',
  },
};

export const CLAN_IDS = ['RED', 'BLUE', 'GREEN', 'YELLOW', 'PURPLE', 'ORANGE'];

export const HAND_LIMIT = 12;
export const STARTING_HAND_SIZE = 5;
export const DRAW_ACTION_COUNT = 3;
export const RECRUIT_REQUIRED_COUNT = 3;

/**
 * 16 Circular Board Spaces arranged clockwise around a 5x5 grid:
 * Top row:    0(0,0), 1(0,1), 2(0,2), 3(0,3), 4(0,4)
 * Right col:  5(1,4), 6(2,4), 7(3,4)
 * Bottom row: 8(4,4), 9(4,3), 10(4,2), 11(4,1), 12(4,0)
 * Left col:   13(3,0), 14(2,0), 15(1,0)
 *
 * Each space has:
 * - shares: dividend multiplier (total pot = shares * currentDeal.shareValue)
 * - slots: array of requirement groups; each slot is an array of allowed clan IDs.
 *          e.g. ['RED'] = RED mandatory; ['BLUE', 'GREEN'] = either BLUE or GREEN.
 *          A single clan may only fill ONE slot per deal.
 */
export const BOARD_SPACES = [
  {
    id: 0,
    row: 0,
    col: 0,
    name: '대륙 철도 합병',
    shares: 3,
    slots: [['RED'], ['BLUE'], ['YELLOW', 'GREEN']],
  },
  {
    id: 1,
    row: 0,
    col: 1,
    name: '태평양 해운 연합',
    shares: 4,
    slots: [['BLUE'], ['GREEN'], ['ORANGE'], ['PURPLE', 'RED']],
  },
  {
    id: 2,
    row: 0,
    col: 2,
    name: '메트로 방송 인수',
    shares: 3,
    slots: [['PURPLE'], ['RED', 'ORANGE'], ['YELLOW']],
  },
  {
    id: 3,
    row: 0,
    col: 3,
    name: '황금 광산 개발',
    shares: 5,
    slots: [['YELLOW'], ['ORANGE'], ['RED'], ['BLUE', 'GREEN']],
  },
  {
    id: 4,
    row: 0,
    col: 4,
    name: '글로벌 은행 신디케이트',
    shares: 6,
    slots: [['RED'], ['BLUE'], ['GREEN'], ['YELLOW', 'PURPLE']],
  },
  {
    id: 5,
    row: 1,
    col: 4,
    name: '스카이라인 타워',
    shares: 4,
    slots: [['ORANGE'], ['PURPLE'], ['YELLOW', 'BLUE']],
  },
  {
    id: 6,
    row: 2,
    col: 4,
    name: '북해 유전 컨소시엄',
    shares: 5,
    slots: [['GREEN'], ['BLUE'], ['ORANGE'], ['RED', 'YELLOW']],
  },
  {
    id: 7,
    row: 3,
    col: 4,
    name: '프리미엄 호텔 체인',
    shares: 3,
    slots: [['PURPLE'], ['ORANGE'], ['GREEN', 'BLUE']],
  },
  {
    id: 8,
    row: 4,
    col: 4,
    name: '우주 통신 위성망',
    shares: 6,
    slots: [['PURPLE'], ['BLUE'], ['YELLOW'], ['ORANGE', 'GREEN']],
  },
  {
    id: 9,
    row: 4,
    col: 3,
    name: '친환경 발전 플랜트',
    shares: 4,
    slots: [['GREEN'], ['YELLOW'], ['RED', 'PURPLE']],
  },
  {
    id: 10,
    row: 4,
    col: 2,
    name: '대서양 항공 동맹',
    shares: 5,
    slots: [['BLUE'], ['RED'], ['PURPLE'], ['ORANGE', 'YELLOW']],
  },
  {
    id: 11,
    row: 4,
    col: 1,
    name: '바이오 제약 합작',
    shares: 3,
    slots: [['GREEN'], ['RED'], ['BLUE', 'PURPLE']],
  },
  {
    id: 12,
    row: 4,
    col: 0,
    name: '메가 항만 물류단지',
    shares: 6,
    slots: [['ORANGE'], ['BLUE'], ['GREEN'], ['RED', 'PURPLE']],
  },
  {
    id: 13,
    row: 3,
    col: 0,
    name: '월스트리트 증권사',
    shares: 4,
    slots: [['RED'], ['YELLOW'], ['PURPLE'], ['ORANGE', 'BLUE']],
  },
  {
    id: 14,
    row: 2,
    col: 0,
    name: '초고속 해저 케이블',
    shares: 5,
    slots: [['BLUE'], ['PURPLE'], ['GREEN'], ['YELLOW', 'ORANGE']],
  },
  {
    id: 15,
    row: 1,
    col: 0,
    name: '도심 재개발 펀드',
    shares: 4,
    slots: [['ORANGE'], ['RED'], ['YELLOW', 'GREEN']],
  },
];

/**
 * 15 Sequential Deal Tiles (#1 to #15).
 * Share value increases steadily over the game.
 * From Deal #10 onward, rolling any die number in `endRolls` ends the game immediately.
 */
export const DEAL_TILES = [
  { number: 1, shareValue: 1, endRolls: [] },
  { number: 2, shareValue: 1, endRolls: [] },
  { number: 3, shareValue: 2, endRolls: [] },
  { number: 4, shareValue: 2, endRolls: [] },
  { number: 5, shareValue: 2, endRolls: [] },
  { number: 6, shareValue: 3, endRolls: [] },
  { number: 7, shareValue: 3, endRolls: [] },
  { number: 8, shareValue: 3, endRolls: [] },
  { number: 9, shareValue: 4, endRolls: [] },
  { number: 10, shareValue: 4, endRolls: [1] },
  { number: 11, shareValue: 4, endRolls: [1, 2] },
  { number: 12, shareValue: 5, endRolls: [1, 2, 3] },
  { number: 13, shareValue: 5, endRolls: [1, 2, 3, 4] },
  { number: 14, shareValue: 5, endRolls: [1, 2, 3, 4, 5] },
  { number: 15, shareValue: 6, endRolls: [1, 2, 3, 4, 5, 6] },
];

export const CARD_TYPES = {
  CLAN: 'CLAN',
  BOSS: 'BOSS',
  TRAVEL: 'TRAVEL',
  RECRUIT: 'RECRUIT',
  STOP: 'STOP',
};

export const AI_PERSONAS = [
  {
    id: 'victor',
    name: '빅터',
    title: '기업 사냥꾼',
    avatar: '🦁',
    greed: 1.18,
    aggression: 0.82,
    stopThreshold: 0.6,
    style: '공격적',
  },
  {
    id: 'sophia',
    name: '소피아',
    title: '냉철한 전략가',
    avatar: '🦅',
    greed: 1.0,
    aggression: 0.55,
    stopThreshold: 0.72,
    style: '균형형',
  },
  {
    id: 'marco',
    name: '마르코',
    title: '교활한 브로커',
    avatar: '🦊',
    greed: 1.08,
    aggression: 0.78,
    stopThreshold: 0.55,
    style: '견제형',
  },
  {
    id: 'elena',
    name: '엘레나',
    title: '재벌 상속녀',
    avatar: '👑',
    greed: 0.94,
    aggression: 0.45,
    stopThreshold: 0.65,
    style: '후반형',
  },
  {
    id: 'kai',
    name: '카이',
    title: '월가 승부사',
    avatar: '🦈',
    greed: 1.12,
    aggression: 0.72,
    stopThreshold: 0.5,
    style: '도박형',
  },
];

/**
 * Build the authentic 98-card Influence Deck:
 * - 48 Clan Cards (8 per clan x 6 clans)
 * - 12 Boss Cards ("I'm the Boss!")
 * - 14 Travel Cards (2 per clan x 6 + 2 Wild Travel)
 * - 12 Recruitment Cards (collect 3 to claim/steal an Investor Placard)
 * - 12 Stop Cards (cancels Boss, Travel, or Recruitment)
 * Total = 98 cards
 */
export function buildInfluenceDeck() {
  const cards = [];
  let seq = 1;

  // 48 Clan cards
  for (const clanId of CLAN_IDS) {
    for (let i = 0; i < 8; i++) {
      cards.push({
        id: `c_${seq++}`,
        type: CARD_TYPES.CLAN,
        clan: clanId,
        label: `${CLANS[clanId].short} 일족`,
      });
    }
  }

  // 12 Boss cards
  for (let i = 0; i < 12; i++) {
    cards.push({
      id: `c_${seq++}`,
      type: CARD_TYPES.BOSS,
      clan: null,
      label: '아임 더 보스!',
    });
  }

  // 12 Clan-specific Travel cards (2 each) + 2 Wild Travel cards = 14
  for (const clanId of CLAN_IDS) {
    for (let i = 0; i < 2; i++) {
      cards.push({
        id: `c_${seq++}`,
        type: CARD_TYPES.TRAVEL,
        clan: clanId,
        label: `${CLANS[clanId].short} 여행`,
      });
    }
  }
  for (let i = 0; i < 2; i++) {
    cards.push({
      id: `c_${seq++}`,
      type: CARD_TYPES.TRAVEL,
      clan: 'ANY',
      label: '만능 여행',
    });
  }

  // 12 Recruitment cards
  for (let i = 0; i < 12; i++) {
    cards.push({
      id: `c_${seq++}`,
      type: CARD_TYPES.RECRUIT,
      clan: null,
      label: '투자자 고용',
    });
  }

  // 12 Stop cards
  for (let i = 0; i < 12; i++) {
    cards.push({
      id: `c_${seq++}`,
      type: CARD_TYPES.STOP,
      clan: null,
      label: '정지 (STOP)',
    });
  }

  return cards;
}

export function shuffle(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
