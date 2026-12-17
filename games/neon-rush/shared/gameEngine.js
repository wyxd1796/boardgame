// NEON RUSH - Shared Authoritative Game Engine (Node.js & Browser ESM)

export const AVATARS = [
  { id: 'cyber', name: 'CYBER', color: '#00f5ff', glow: 'rgba(0, 245, 255, 0.55)', bg: 'rgba(0, 245, 255, 0.16)', icon: '⚡' },
  { id: 'nova',  name: 'NOVA',  color: '#ff2a85', glow: 'rgba(255, 42, 133, 0.55)', bg: 'rgba(255, 42, 133, 0.16)', icon: '✦' },
  { id: 'volt',  name: 'VOLT',  color: '#b8ff00', glow: 'rgba(184, 255, 0, 0.55)', bg: 'rgba(184, 255, 0, 0.16)', icon: '◈' },
  { id: 'solar', name: 'SOLAR', color: '#ffae00', glow: 'rgba(255, 174, 0, 0.55)', bg: 'rgba(255, 174, 0, 0.16)', icon: '☀' },
];

export const DICE_MODES = {
  normal: {
    id: 'normal',
    name: '일반 주사위',
    shortName: '일반',
    icon: '🎲',
    cost: 0,
    faces: [1, 2, 3, 4, 5, 6],
    desc: '1~6 안정 이동 (무료)',
  },
  turbo: {
    id: 'turbo',
    name: '터보 주사위',
    shortName: '터보',
    icon: '🔥',
    cost: 2,
    faces: [0, 0, 5, 7, 8, 9],
    desc: '하이리스크! 0 또는 5~9 폭주 (⚡2)',
  },
  precision: {
    id: 'precision',
    name: '정밀 주사위',
    shortName: '정밀',
    icon: '🎯',
    cost: 3,
    faces: [1, 2, 3],
    desc: '1, 2, 3 중 원하는 칸 선택 (⚡3)',
  },
};

export const CARDS = {
  turbo: {
    id: 'turbo',
    name: '터보 부스트',
    icon: '⚡',
    cost: 1,
    target: 'self',
    rarity: 'common',
    color: '#00f5ff',
    desc: '이번 턴 주사위 이동 거리에 +3 추가!',
  },
  shield: {
    id: 'shield',
    name: '네온 실드',
    icon: '🛡️',
    cost: 1,
    target: 'self',
    rarity: 'common',
    color: '#38bdf8',
    desc: '방어막 장착! 방해/지뢰/레이저 1회 차단 + 에너지 +2',
  },
  magnet: {
    id: 'magnet',
    name: '자석 끌어당기기',
    icon: '🧲',
    cost: 2,
    target: 'opponent',
    rarity: 'common',
    color: '#ff2a85',
    desc: '선택한 상대를 뒤로 3칸 끌어당깁니다.',
  },
  mine: {
    id: 'mine',
    name: 'EMP 지뢰',
    icon: '💣',
    cost: 2,
    target: 'tile',
    rarity: 'common',
    color: '#ff5733',
    desc: '트랙에 지뢰 설치! 상대가 밟으면 -3칸 & 감속',
  },
  freeze: {
    id: 'freeze',
    name: '해킹 프리즈',
    icon: '🧊',
    cost: 2,
    target: 'opponent',
    rarity: 'uncommon',
    color: '#67e8f9',
    desc: '상대의 다음 턴 주사위 결과를 절반(올림)으로 제한!',
  },
  gamble: {
    id: 'gamble',
    name: '블러프 룰렛',
    icon: '🎰',
    cost: 1,
    target: 'opponent',
    rarity: 'uncommon',
    color: '#facc15',
    desc: '50% 확률로 내가 +4칸 / 50% 확률로 상대가 -3칸!',
  },
  warp: {
    id: 'warp',
    name: '워프 게이트',
    icon: '🚀',
    cost: 3,
    target: 'self',
    rarity: 'rare',
    color: '#b8ff00',
    desc: '내 앞의 가장 가까운 상대 바로 앞(+1칸)으로 워프! (선두면 +3칸)',
  },
  swap: {
    id: 'swap',
    name: '위치 스왑',
    icon: '🔀',
    cost: 4,
    target: 'opponent',
    rarity: 'epic',
    color: '#c084fc',
    desc: '선택한 상대와 트랙 위치를 맞바꿉니다! (최강 대역전)',
  },
};

export const TILE_META = {
  start:       { label: 'START',    icon: '🏁', desc: '출발선! 네온 서킷 레이스 시작', color: '#00f5ff' },
  finish:      { label: 'FINISH',   icon: '👑', desc: '결승선! 가장 먼저 통과하면 승리!', color: '#facc15' },
  normal:      { label: '',         icon: '',   desc: '일반 서킷 트랙', color: '#475569' },
  boost:       { label: 'BOOST',    icon: '⚡', desc: '부스트 패드: 앞으로 +3칸 추가 질주!', color: '#00f5ff' },
  item:        { label: 'ITEM',     icon: '🎁', desc: '아이템 박스: 랜덤 아이템 카드 획득 (하위권 역전 확률 UP)', color: '#c084fc' },
  energy:      { label: 'CHARGE',   icon: '🔋', desc: '에너지 셀: ⚡ 에너지 +3 충전', color: '#b8ff00' },
  portal_up:   { label: 'WARP+',    icon: '🌀', desc: '하이퍼 포털: 앞쪽 연결 포털로 순간이동!', color: '#38bdf8' },
  portal_down: { label: 'GLITCH',   icon: '🕳️', desc: '글리치 홀: 뒤쪽 연결 구간으로 미끄러짐! (실드 방어 가능)', color: '#ff2a85' },
  mystery:     { label: 'CHAOS',    icon: '❓', desc: '카오스 이벤트: 예측 불가 파티 이벤트 발생!', color: '#ffae00' },
  laser:       { label: 'LASER',    icon: '🚧', desc: '레이저 함정: 뒤로 -2칸 튕겨남 (실드 방어 가능)', color: '#ff4d6d' },
};

export const MAX_HAND_SIZE = 4;
export const MAX_ENERGY = 10;

let eventSeq = 1;
function nextEventId() {
  return `ev_${Date.now().toString(36)}_${eventSeq++}`;
}

export function createBoard(mode = 'classic') {
  const isSpeed = mode === 'speed';
  const length = isSpeed ? 28 : 40;
  const cols = isSpeed ? 7 : 8;
  const rows = isSpeed ? 4 : 5;

  const tiles = [];
  for (let i = 0; i < length; i++) {
    tiles.push({ index: i, type: 'normal', portalTarget: null });
  }

  tiles[0].type = 'start';
  tiles[length - 1].type = 'finish';

  if (isSpeed) {
    // 28-tile Speed Circuit (0..27)
    const spec = {
      3:  { type: 'item' },
      5:  { type: 'boost' },
      7:  { type: 'energy' },
      9:  { type: 'portal_up', portalTarget: 14 },
      11: { type: 'mystery' },
      13: { type: 'item' },
      15: { type: 'laser' },
      17: { type: 'energy' },
      19: { type: 'boost' },
      20: { type: 'item' },
      22: { type: 'portal_down', portalTarget: 16 },
      23: { type: 'mystery' },
      25: { type: 'laser' },
    };
    for (const [idx, cfg] of Object.entries(spec)) {
      tiles[Number(idx)] = { index: Number(idx), portalTarget: null, ...cfg };
    }
  } else {
    // 40-tile Classic Circuit (0..39)
    const spec = {
      3:  { type: 'item' },
      5:  { type: 'boost' },
      7:  { type: 'energy' },
      9:  { type: 'item' },
      11: { type: 'portal_up', portalTarget: 17 },
      13: { type: 'laser' },
      15: { type: 'mystery' },
      16: { type: 'energy' },
      19: { type: 'item' },
      21: { type: 'boost' },
      23: { type: 'portal_down', portalTarget: 18 },
      25: { type: 'item' },
      27: { type: 'mystery' },
      29: { type: 'energy' },
      30: { type: 'portal_up', portalTarget: 34 },
      32: { type: 'laser' },
      33: { type: 'item' },
      35: { type: 'boost' },
      36: { type: 'portal_down', portalTarget: 31 },
      37: { type: 'mystery' },
      38: { type: 'laser' },
    };
    for (const [idx, cfg] of Object.entries(spec)) {
      tiles[Number(idx)] = { index: Number(idx), portalTarget: null, ...cfg };
    }
  }

  return { tiles, length, cols, rows, finishIndex: length - 1 };
}

export function drawRandomCard(state, player) {
  const sorted = [...state.players].sort((a, b) => b.pos - a.pos);
  const rank = sorted.findIndex((p) => p.id === player.id) + 1;
  const leaderPos = sorted[0]?.pos ?? 0;
  const gap = leaderPos - player.pos;

  // Mario-kart style rubber-banding weights
  let weights;
  if (rank === 1 && gap === 0) {
    weights = {
      shield: 24,
      mine: 22,
      turbo: 16,
      freeze: 14,
      gamble: 14,
      magnet: 8,
      warp: 2,
      swap: 0, // 1st place doesn't draw swap
    };
  } else if (gap >= 6 || rank === state.players.length) {
    weights = {
      swap: 20,
      warp: 22,
      turbo: 16,
      magnet: 16,
      gamble: 10,
      freeze: 8,
      mine: 4,
      shield: 4,
    };
  } else {
    weights = {
      turbo: 18,
      magnet: 16,
      mine: 14,
      shield: 14,
      freeze: 12,
      gamble: 10,
      warp: 10,
      swap: 6,
    };
  }

  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (const [cardId, w] of Object.entries(weights)) {
    r -= w;
    if (r <= 0) return cardId;
  }
  return 'turbo';
}

export function createInitialGameState(playerConfigs, mode = 'classic') {
  const boardInfo = createBoard(mode);
  const players = playerConfigs.map((cfg, idx) => ({
    id: cfg.id || `p_${idx + 1}`,
    name: (cfg.name || `플레이어 ${idx + 1}`).slice(0, 14),
    avatarIndex: cfg.avatarIndex ?? (idx % AVATARS.length),
    isBot: Boolean(cfg.isBot),
    connected: cfg.connected ?? true,
    pos: 0,
    energy: idx === 0 ? 4 : 3,
    maxEnergy: MAX_ENERGY,
    hand: [],
    shield: false,
    frozen: false,
    turboBonus: 0,
    stats: {
      turns: 0,
      cardsUsed: 0,
      trapsHit: 0,
      swaps: 0,
      clashes: 0,
    },
  }));

  const state = {
    mode,
    finishIndex: boardInfo.finishIndex,
    cols: boardInfo.cols,
    rows: boardInfo.rows,
    board: boardInfo.tiles,
    players,
    traps: [],
    turnIndex: 0,
    round: 1,
    phase: 'action',
    winnerId: null,
    lastEvents: [],
    log: [],
  };

  // Deal 1 starter card to each player for instant turn-1 action!
  const starterPool = ['turbo', 'shield', 'magnet', 'mine', 'gamble', 'freeze'];
  for (const p of state.players) {
    const starter = starterPool[Math.floor(Math.random() * starterPool.length)];
    p.hand.push(starter);
  }

  addLog(state, `🏁 NEON RUSH 시작! 목표: ${state.finishIndex}번 FINISH 라인 선착순 돌파!`, 'system');
  addLog(state, `▶ ${state.players[0].name}님의 턴입니다.`, 'turn');

  return state;
}

function addLog(state, text, type = 'info') {
  state.log.unshift({ id: nextEventId(), text, type, ts: Date.now() });
  if (state.log.length > 35) {
    state.log.length = 35;
  }
}

function clampPos(state, pos) {
  return Math.max(0, Math.min(state.finishIndex, pos));
}

function giveEnergy(player, amount) {
  const before = player.energy;
  player.energy = Math.max(0, Math.min(player.maxEnergy, player.energy + amount));
  return player.energy - before;
}

function giveCard(state, player, events) {
  if (player.hand.length >= MAX_HAND_SIZE) {
    const gained = giveEnergy(player, 3);
    events.push({
      type: 'energy',
      playerId: player.id,
      amount: gained,
      tileIndex: player.pos,
      text: `손패 가득! ⚡+${gained}`,
    });
    addLog(state, `🔋 ${player.name}님의 손패가 가득 차 에너지 +${gained} 획득!`, 'info');
    return null;
  }
  const cardId = drawRandomCard(state, player);
  player.hand.push(cardId);
  const card = CARDS[cardId];
  events.push({
    type: 'draw_card',
    playerId: player.id,
    cardId,
    tileIndex: player.pos,
    text: `${card.icon} ${card.name} 획득!`,
  });
  addLog(state, `🎁 ${player.name}님이 [${card.icon} ${card.name}] 카드를 획득했습니다!`, 'item');
  return cardId;
}

function consumeShield(state, player, events, reasonText) {
  player.shield = false;
  const gained = giveEnergy(player, 2);
  events.push({
    type: 'shield_block',
    playerId: player.id,
    tileIndex: player.pos,
    text: `🛡️ 실드 방어! ⚡+${gained}`,
  });
  addLog(state, `🛡️ ${player.name}님의 네온 실드가 ${reasonText}을(를) 차단! (에너지 +${gained})`, 'shield');
}

function checkWinner(state, player, events) {
  if (player.pos >= state.finishIndex) {
    player.pos = state.finishIndex;
    state.phase = 'finished';
    state.winnerId = player.id;
    events.push({
      type: 'victory',
      playerId: player.id,
      tileIndex: state.finishIndex,
      text: `👑 ${player.name} 승리!`,
    });
    addLog(state, `👑 ${player.name}님이 결승선을 돌파하여 우승했습니다!!`, 'victory');
    return true;
  }
  return false;
}

function resolveClash(state, mover, events) {
  if (mover.pos <= 0 || mover.pos >= state.finishIndex) return;
  const victims = state.players.filter((p) => p.id !== mover.id && p.pos === mover.pos);
  for (const victim of victims) {
    mover.stats.clashes++;
    if (victim.shield) {
      consumeShield(state, victim, events, `${mover.name}님의 충돌 밀어내기`);
    } else {
      const oldPos = victim.pos;
      victim.pos = clampPos(state, victim.pos - 2);
      const stolen = victim.energy > 0 ? 1 : 0;
      if (stolen > 0) {
        victim.energy -= stolen;
        giveEnergy(mover, stolen);
      }
      events.push({
        type: 'clash',
        attackerId: mover.id,
        victimId: victim.id,
        from: oldPos,
        to: victim.pos,
        tileIndex: mover.pos,
        text: `💥 충돌! ${victim.name} -2칸`,
      });
      addLog(
        state,
        `💥 충돌! ${mover.name}님이 ${victim.name}님을 -2칸 밀어냈습니다${stolen ? ' (⚡1 강탈)' : ''}!`,
        'combat'
      );
    }
  }
}

function resolveMystery(state, player, events) {
  const outcomes = [
    'lightning_leader',
    'free_boost',
    'energy_rain',
    'underdog_gift',
    'slip_back',
    'bonus_card',
  ];
  const pick = outcomes[Math.floor(Math.random() * outcomes.length)];

  if (pick === 'lightning_leader') {
    const sorted = [...state.players].sort((a, b) => b.pos - a.pos);
    const leader = sorted[0];
    if (leader && leader.pos > 0) {
      if (leader.shield) {
        consumeShield(state, leader, events, '카오스 번개');
      } else {
        const from = leader.pos;
        leader.pos = clampPos(state, leader.pos - 3);
        events.push({
          type: 'chaos',
          playerId: leader.id,
          from,
          to: leader.pos,
          tileIndex: leader.pos,
          text: `⚡ 1등 번개! ${leader.name} -3칸`,
        });
        addLog(state, `❓ 카오스 이벤트: 1등 ${leader.name}님에게 네온 번개 낙하! (-3칸)`, 'chaos');
      }
      return;
    }
  }

  if (pick === 'free_boost') {
    const from = player.pos;
    player.pos = clampPos(state, player.pos + 3);
    events.push({
      type: 'chaos',
      playerId: player.id,
      from,
      to: player.pos,
      tileIndex: player.pos,
      text: `❓ 오버클럭! +3칸`,
    });
    addLog(state, `❓ 카오스 이벤트: ${player.name}님 오버클럭 발동! 앞으로 +3칸!`, 'chaos');
    return;
  }

  if (pick === 'energy_rain') {
    for (const p of state.players) {
      giveEnergy(p, 2);
    }
    events.push({
      type: 'chaos',
      playerId: player.id,
      tileIndex: player.pos,
      text: `❓ 전원 에너지 +2!`,
    });
    addLog(state, `❓ 카오스 이벤트: 에너지 폭풍! 모든 플레이어 ⚡+2!`, 'chaos');
    return;
  }

  if (pick === 'underdog_gift') {
    const sorted = [...state.players].sort((a, b) => a.pos - b.pos);
    const last = sorted[0];
    const from = last.pos;
    last.pos = clampPos(state, last.pos + 3);
    events.push({
      type: 'chaos',
      playerId: last.id,
      from,
      to: last.pos,
      tileIndex: last.pos,
      text: `❓ 꼴찌 구원! ${last.name} +3칸`,
    });
    addLog(state, `❓ 카오스 이벤트: 하위권 부스트! ${last.name}님 +3칸 전진!`, 'chaos');
    return;
  }

  if (pick === 'slip_back') {
    if (player.shield) {
      consumeShield(state, player, events, '카오스 역풍');
    } else {
      const from = player.pos;
      player.pos = clampPos(state, player.pos - 2);
      events.push({
        type: 'chaos',
        playerId: player.id,
        from,
        to: player.pos,
        tileIndex: player.pos,
        text: `❓ 시스템 역풍! -2칸`,
      });
      addLog(state, `❓ 카오스 이벤트: 네온 역풍! ${player.name}님 -2칸 후퇴!`, 'chaos');
    }
    return;
  }

  // bonus_card
  addLog(state, `❓ 카오스 이벤트: 시크릿 보급 상자 발견!`, 'chaos');
  giveCard(state, player, events);
}

function resolveTileEffect(state, player, events, depth = 0) {
  if (depth > 2) return;
  if (checkWinner(state, player, events)) return;

  const tile = state.board[player.pos];
  if (!tile) return;

  switch (tile.type) {
    case 'boost': {
      const from = player.pos;
      player.pos = clampPos(state, player.pos + 3);
      events.push({
        type: 'boost',
        playerId: player.id,
        from,
        to: player.pos,
        tileIndex: from,
        text: `⚡ 부스트 +3칸!`,
      });
      addLog(state, `⚡ ${player.name}님이 부스트 패드를 밟아 +3칸 질주! (${from} → ${player.pos})`, 'boost');
      if (!checkWinner(state, player, events)) {
        resolveTileEffect(state, player, events, depth + 1);
      }
      break;
    }
    case 'item': {
      giveCard(state, player, events);
      break;
    }
    case 'energy': {
      const gained = giveEnergy(player, 3);
      events.push({
        type: 'energy',
        playerId: player.id,
        amount: gained,
        tileIndex: player.pos,
        text: `🔋 에너지 +${gained}`,
      });
      addLog(state, `🔋 ${player.name}님이 에너지 셀에서 ⚡+${gained} 충전!`, 'info');
      break;
    }
    case 'portal_up': {
      if (tile.portalTarget != null) {
        const from = player.pos;
        player.pos = clampPos(state, tile.portalTarget);
        events.push({
          type: 'portal',
          playerId: player.id,
          from,
          to: player.pos,
          tileIndex: from,
          text: `🌀 하이퍼 워프 → ${player.pos}번!`,
        });
        addLog(state, `🌀 ${player.name}님이 하이퍼 포털로 ${player.pos}번 칸까지 워프!`, 'boost');
        checkWinner(state, player, events);
      }
      break;
    }
    case 'portal_down': {
      if (tile.portalTarget != null) {
        if (player.shield) {
          consumeShield(state, player, events, '글리치 홀');
        } else {
          const from = player.pos;
          player.pos = clampPos(state, tile.portalTarget);
          events.push({
            type: 'portal_down',
            playerId: player.id,
            from,
            to: player.pos,
            tileIndex: from,
            text: `🕳️ 글리치 추락 → ${player.pos}번!`,
          });
          addLog(state, `🕳️ ${player.name}님이 글리치 홀에 빠져 ${player.pos}번 칸으로 후퇴!`, 'hazard');
        }
      }
      break;
    }
    case 'laser': {
      if (player.shield) {
        consumeShield(state, player, events, '레이저 함정');
      } else {
        const from = player.pos;
        player.pos = clampPos(state, player.pos - 2);
        events.push({
          type: 'hazard',
          playerId: player.id,
          from,
          to: player.pos,
          tileIndex: from,
          text: `🚧 레이저 피격! -2칸`,
        });
        addLog(state, `🚧 ${player.name}님이 레이저 함정에 걸려 -2칸 후퇴!`, 'hazard');
      }
      break;
    }
    case 'mystery': {
      resolveMystery(state, player, events);
      checkWinner(state, player, events);
      break;
    }
    default:
      break;
  }
}

export function playCard(state, playerId, cardIndex, payload = {}) {
  if (state.phase !== 'action') {
    return { ok: false, error: '지금은 카드를 사용할 수 없는 상태입니다.' };
  }
  const active = state.players[state.turnIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, error: '내 턴에만 카드를 사용할 수 있습니다.' };
  }
  if (cardIndex < 0 || cardIndex >= active.hand.length) {
    return { ok: false, error: '유효하지 않은 카드입니다.' };
  }

  const cardId = active.hand[cardIndex];
  const card = CARDS[cardId];
  if (!card) {
    return { ok: false, error: '알 수 없는 카드입니다.' };
  }
  if (active.energy < card.cost) {
    return { ok: false, error: `에너지가 부족합니다! (필요: ⚡${card.cost})` };
  }

  // Validate target before deducting cost
  let targetPlayer = null;
  if (card.target === 'opponent') {
    targetPlayer = state.players.find((p) => p.id === payload.targetId && p.id !== active.id);
    if (!targetPlayer) {
      return { ok: false, error: '대상을 선택해 주세요.' };
    }
  }

  let targetTile = null;
  if (card.target === 'tile') {
    targetTile = Number(payload.tileIndex);
    if (
      !Number.isInteger(targetTile) ||
      targetTile <= 0 ||
      targetTile >= state.finishIndex
    ) {
      return { ok: false, error: '출발선과 결승선 사이의 칸을 선택해 주세요.' };
    }
    if (state.traps.some((t) => t.tileIndex === targetTile)) {
      return { ok: false, error: '이미 지뢰가 설치된 칸입니다.' };
    }
    if (state.players.some((p) => p.pos === targetTile)) {
      return { ok: false, error: '플레이어가 서 있는 칸에는 설치할 수 없습니다.' };
    }
  }

  if (cardId === 'shield' && active.shield) {
    return { ok: false, error: '이미 네온 실드가 활성화되어 있습니다.' };
  }

  // Deduct cost and remove card
  active.energy -= card.cost;
  active.hand.splice(cardIndex, 1);
  active.stats.cardsUsed++;

  const events = [];
  events.push({
    type: 'card_used',
    playerId: active.id,
    cardId,
    targetId: targetPlayer?.id ?? null,
    tileIndex: targetTile ?? active.pos,
    text: `${card.icon} ${card.name}!`,
  });

  switch (cardId) {
    case 'turbo': {
      active.turboBonus += 3;
      addLog(state, `⚡ ${active.name}님이 [터보 부스트] 발동! 이번 턴 이동 +3!`, 'boost');
      break;
    }
    case 'shield': {
      active.shield = true;
      addLog(state, `🛡️ ${active.name}님이 [네온 실드]를 전개했습니다!`, 'shield');
      break;
    }
    case 'magnet': {
      if (targetPlayer.shield) {
        consumeShield(state, targetPlayer, events, `${active.name}님의 자석 끌어당기기`);
      } else {
        const from = targetPlayer.pos;
        targetPlayer.pos = clampPos(state, targetPlayer.pos - 3);
        events.push({
          type: 'push',
          playerId: targetPlayer.id,
          from,
          to: targetPlayer.pos,
          tileIndex: targetPlayer.pos,
          text: `🧲 자석! -3칸`,
        });
        addLog(
          state,
          `🧲 ${active.name}님이 ${targetPlayer.name}님을 -3칸 끌어당겼습니다! (${from} → ${targetPlayer.pos})`,
          'combat'
        );
      }
      break;
    }
    case 'mine': {
      state.traps.push({
        id: nextEventId(),
        tileIndex: targetTile,
        ownerId: active.id,
      });
      events.push({
        type: 'trap_placed',
        playerId: active.id,
        tileIndex: targetTile,
        text: `💣 지뢰 설치!`,
      });
      addLog(state, `💣 ${active.name}님이 ${targetTile}번 칸에 비밀 EMP 지뢰를 매설했습니다!`, 'hazard');
      break;
    }
    case 'freeze': {
      if (targetPlayer.shield) {
        consumeShield(state, targetPlayer, events, `${active.name}님의 해킹 프리즈`);
      } else {
        targetPlayer.frozen = true;
        events.push({
          type: 'freeze',
          playerId: targetPlayer.id,
          tileIndex: targetPlayer.pos,
          text: `🧊 해킹 감속!`,
        });
        addLog(state, `🧊 ${active.name}님이 ${targetPlayer.name}님을 해킹! 다음 주사위 이동 절반!`, 'combat');
      }
      break;
    }
    case 'gamble': {
      const selfBoost = Math.random() < 0.5;
      if (selfBoost) {
        const from = active.pos;
        active.pos = clampPos(state, active.pos + 4);
        events.push({
          type: 'gamble_self',
          playerId: active.id,
          from,
          to: active.pos,
          tileIndex: active.pos,
          text: `🎰 잭팟! +4칸!`,
        });
        addLog(state, `🎰 블러프 룰렛 성공! ${active.name}님이 +4칸 대약진!`, 'boost');
        resolveTileEffect(state, active, events);
        if (state.phase !== 'finished') {
          resolveClash(state, active, events);
        }
      } else {
        if (targetPlayer.shield) {
          consumeShield(state, targetPlayer, events, `${active.name}님의 블러프 룰렛`);
        } else {
          const from = targetPlayer.pos;
          targetPlayer.pos = clampPos(state, targetPlayer.pos - 3);
          events.push({
            type: 'gamble_hit',
            playerId: targetPlayer.id,
            from,
            to: targetPlayer.pos,
            tileIndex: targetPlayer.pos,
            text: `🎰 룰렛 저격! -3칸`,
          });
          addLog(state, `🎰 블러프 룰렛 적중! ${targetPlayer.name}님이 -3칸 후퇴!`, 'combat');
        }
      }
      break;
    }
    case 'warp': {
      const ahead = state.players
        .filter((p) => p.id !== active.id && p.pos > active.pos)
        .sort((a, b) => a.pos - b.pos);
      const from = active.pos;
      let dest;
      if (ahead.length > 0) {
        dest = clampPos(state, ahead[0].pos + 1);
        addLog(
          state,
          `🚀 ${active.name}님이 [워프 게이트]로 ${ahead[0].name}님 바로 앞(${dest}번)으로 순간이동!`,
          'boost'
        );
      } else {
        dest = clampPos(state, active.pos + 3);
        addLog(state, `🚀 선두 질주! ${active.name}님이 [워프 게이트]로 +3칸 전진!`, 'boost');
      }
      active.pos = dest;
      events.push({
        type: 'warp',
        playerId: active.id,
        from,
        to: active.pos,
        tileIndex: active.pos,
        text: `🚀 워프 → ${active.pos}번!`,
      });
      if (!checkWinner(state, active, events)) {
        resolveTileEffect(state, active, events);
        if (state.phase !== 'finished') {
          resolveClash(state, active, events);
        }
      }
      break;
    }
    case 'swap': {
      if (targetPlayer.shield) {
        consumeShield(state, targetPlayer, events, `${active.name}님의 위치 스왑`);
      } else {
        const aFrom = active.pos;
        const bFrom = targetPlayer.pos;
        active.pos = bFrom;
        targetPlayer.pos = aFrom;
        active.stats.swaps++;
        events.push({
          type: 'swap',
          playerId: active.id,
          targetId: targetPlayer.id,
          aFrom,
          bFrom,
          tileIndex: active.pos,
          text: `🔀 대역전 위치 스왑!`,
        });
        addLog(
          state,
          `🔀 대역전!! ${active.name}(${aFrom}번) ⇄ ${targetPlayer.name}(${bFrom}번) 위치 맞바꿈!`,
          'swap'
        );
      }
      break;
    }
  }

  state.lastEvents = events;
  return { ok: true, events };
}

export function rollDice(state, playerId, diceMode = 'normal', chosenValue = null) {
  if (state.phase !== 'action') {
    return { ok: false, error: '게임이 이미 종료되었습니다.' };
  }
  const active = state.players[state.turnIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, error: '내 턴에만 주사위를 굴릴 수 있습니다.' };
  }

  const diceCfg = DICE_MODES[diceMode];
  if (!diceCfg) {
    return { ok: false, error: '알 수 없는 주사위 모드입니다.' };
  }
  if (active.energy < diceCfg.cost) {
    return { ok: false, error: `에너지가 부족합니다! (필요: ⚡${diceCfg.cost})` };
  }

  let rawRoll;
  if (diceMode === 'precision') {
    const val = Number(chosenValue);
    if (![1, 2, 3].includes(val)) {
      return { ok: false, error: '정밀 주사위는 1, 2, 3 중 하나를 선택해야 합니다.' };
    }
    rawRoll = val;
  } else {
    rawRoll = diceCfg.faces[Math.floor(Math.random() * diceCfg.faces.length)];
  }

  active.energy -= diceCfg.cost;
  active.stats.turns++;

  const events = [];
  let effectiveRoll = rawRoll;
  const wasFrozen = active.frozen;
  if (wasFrozen) {
    effectiveRoll = rawRoll > 0 ? Math.ceil(rawRoll / 2) : 0;
    active.frozen = false;
  }

  const turboBonus = active.turboBonus;
  active.turboBonus = 0;
  const totalSteps = effectiveRoll + turboBonus;

  events.push({
    type: 'dice',
    playerId: active.id,
    diceMode,
    rawRoll,
    wasFrozen,
    turboBonus,
    totalSteps,
  });

  if (rawRoll === 0 && totalSteps === 0) {
    addLog(state, `💥 ${active.name}님의 터보 주사위 과열! [0] — 제자리 멈춤!`, 'hazard');
  } else {
    const extras = [];
    if (wasFrozen) extras.push('🧊감속');
    if (turboBonus > 0) extras.push(`⚡+${turboBonus}`);
    const extraStr = extras.length ? ` (${extras.join(', ')})` : '';
    addLog(
      state,
      `${diceCfg.icon} ${active.name}님 ${diceCfg.shortName} 주사위 [${rawRoll}]${extraStr} → ${totalSteps}칸 이동!`,
      'roll'
    );
  }

  // Step-by-step movement with opponent EMP mine interception
  const startPos = active.pos;
  let steppedTo = startPos;
  let hitTrap = null;

  for (let step = 1; step <= totalSteps; step++) {
    const nextPos = clampPos(state, steppedTo + 1);
    steppedTo = nextPos;

    if (steppedTo >= state.finishIndex) {
      break;
    }

    // Check for opponent EMP mine on steppedTo
    const trapIdx = state.traps.findIndex(
      (t) => t.tileIndex === steppedTo && t.ownerId !== active.id
    );
    if (trapIdx !== -1) {
      hitTrap = state.traps[trapIdx];
      state.traps.splice(trapIdx, 1); // Mine detonates & clears
      break;
    }
  }

  active.pos = steppedTo;
  if (steppedTo !== startPos) {
    events.push({
      type: 'move',
      playerId: active.id,
      from: startPos,
      to: steppedTo,
    });
  }

  if (hitTrap) {
    active.stats.trapsHit++;
    const owner = state.players.find((p) => p.id === hitTrap.ownerId);
    if (active.shield) {
      consumeShield(state, active, events, `${owner ? owner.name + '님의 ' : ''}EMP 지뢰`);
    } else {
      const blastFrom = active.pos;
      active.pos = clampPos(state, active.pos - 3);
      active.frozen = true;
      events.push({
        type: 'trap_hit',
        playerId: active.id,
        ownerId: hitTrap.ownerId,
        from: blastFrom,
        to: active.pos,
        tileIndex: blastFrom,
        text: `💣 EMP 폭발! -3칸 & 감속`,
      });
      addLog(
        state,
        `💣 콰광!! ${active.name}님이 ${blastFrom}번 칸 EMP 지뢰를 밟았습니다! (-3칸 & 다음 턴 감속)`,
        'hazard'
      );
    }
  }

  // Resolve landing tile & clash if not already won
  if (!checkWinner(state, active, events)) {
    if (!hitTrap) {
      resolveTileEffect(state, active, events);
    }
    if (state.phase !== 'finished') {
      resolveClash(state, active, events);
    }
  }

  // Advance turn if game continues
  if (state.phase !== 'finished') {
    advanceTurn(state, events);
  }

  state.lastEvents = events;
  return { ok: true, events };
}

function advanceTurn(state, events) {
  const prevIndex = state.turnIndex;
  state.turnIndex = (state.turnIndex + 1) % state.players.length;
  if (state.turnIndex <= prevIndex) {
    state.round++;
  }
  const nextPlayer = state.players[state.turnIndex];
  const gained = giveEnergy(nextPlayer, 2);
  events.push({
    type: 'turn_change',
    playerId: nextPlayer.id,
    round: state.round,
    energyGained: gained,
  });
  addLog(state, `▶ ${nextPlayer.name}님의 턴 (⚡+${gained} 충전)`, 'turn');
}

export function getRankings(state) {
  return [...state.players].sort((a, b) => {
    if (state.winnerId === a.id) return -1;
    if (state.winnerId === b.id) return 1;
    if (b.pos !== a.pos) return b.pos - a.pos;
    return b.energy - a.energy;
  });
}

// Sanitize state for online multiplayer so opponents can't peek at your hand or who set traps
export function sanitizeStateForPlayer(state, viewerId) {
  return {
    ...state,
    players: state.players.map((p) => {
      if (p.id === viewerId || state.phase === 'finished') {
        return { ...p, handCount: p.hand.length };
      }
      return {
        ...p,
        hand: [],
        handCount: p.hand.length,
      };
    }),
    traps: state.traps.map((t) => ({
      id: t.id,
      tileIndex: t.tileIndex,
      isMine: t.ownerId === viewerId,
    })),
  };
}

// Smart AI Bot Decision Maker (returns one action at a time so UI can animate each step!)
export function decideBotAction(state, botId) {
  const bot = state.players[state.turnIndex];
  if (!bot || bot.id !== botId || state.phase !== 'action') return null;

  const opponents = state.players.filter((p) => p.id !== bot.id);
  const leader = [...opponents].sort((a, b) => b.pos - a.pos)[0];
  const unshieldedLeader = [...opponents]
    .filter((p) => !p.shield)
    .sort((a, b) => b.pos - a.pos)[0];
  const distToFinish = state.finishIndex - bot.pos;

  // 1. Check if bot wants to play a card first
  for (let i = 0; i < bot.hand.length; i++) {
    const cardId = bot.hand[i];
    const card = CARDS[cardId];
    if (!card || bot.energy < card.cost) continue;

    if (cardId === 'swap' && leader && leader.pos - bot.pos >= 5) {
      const target = unshieldedLeader && unshieldedLeader.pos - bot.pos >= 5 ? unshieldedLeader : leader;
      return { action: 'card', cardIndex: i, payload: { targetId: target.id } };
    }

    if (cardId === 'warp') {
      const ahead = opponents.filter((p) => p.pos > bot.pos).sort((a, b) => a.pos - b.pos)[0];
      if ((ahead && ahead.pos - bot.pos >= 3) || distToFinish <= 3) {
        return { action: 'card', cardIndex: i, payload: {} };
      }
    }

    if (cardId === 'shield' && !bot.shield) {
      const trapAhead = state.traps.some(
        (t) => t.ownerId !== bot.id && t.tileIndex > bot.pos && t.tileIndex <= bot.pos + 7
      );
      const isLeading = !leader || bot.pos >= leader.pos;
      if (trapAhead || isLeading || distToFinish <= 10) {
        return { action: 'card', cardIndex: i, payload: {} };
      }
    }

    if (cardId === 'magnet' && leader && leader.pos >= 3) {
      const target = unshieldedLeader && unshieldedLeader.pos >= 3 ? unshieldedLeader : leader;
      if (target.pos >= bot.pos - 2) {
        return { action: 'card', cardIndex: i, payload: { targetId: target.id } };
      }
    }

    if (cardId === 'freeze' && leader && !leader.frozen && leader.pos >= bot.pos - 3) {
      const target = unshieldedLeader && !unshieldedLeader.frozen ? unshieldedLeader : leader;
      return { action: 'card', cardIndex: i, payload: { targetId: target.id } };
    }

    if (cardId === 'mine' && leader) {
      // Try planting 2..5 tiles ahead of the leading opponent
      for (const offset of [3, 4, 2, 5, 1]) {
        const candidate = leader.pos + offset;
        if (
          candidate > 0 &&
          candidate < state.finishIndex &&
          !state.traps.some((t) => t.tileIndex === candidate) &&
          !state.players.some((p) => p.pos === candidate)
        ) {
          return { action: 'card', cardIndex: i, payload: { tileIndex: candidate } };
        }
      }
    }

    if (cardId === 'turbo' && bot.turboBonus === 0) {
      if (distToFinish <= 9 || bot.energy >= 3) {
        return { action: 'card', cardIndex: i, payload: {} };
      }
    }

    if (cardId === 'gamble' && leader && bot.energy >= 2) {
      return { action: 'card', cardIndex: i, payload: { targetId: leader.id } };
    }
  }

  // 2. Choose Dice Mode
  // Precision finish!
  if (distToFinish >= 1 && distToFinish <= 3 && bot.energy >= DICE_MODES.precision.cost && !bot.frozen) {
    return { action: 'roll', diceMode: 'precision', chosenValue: distToFinish };
  }

  // Precision to hit a Boost or Portal Up if safe from traps
  if (bot.energy >= 6 && !bot.frozen && bot.turboBonus === 0) {
    for (const step of [3, 2, 1]) {
      const landing = bot.pos + step;
      if (landing < state.finishIndex) {
        const tile = state.board[landing];
        const hasTrap = state.traps.some(
          (t) => t.ownerId !== bot.id && t.tileIndex > bot.pos && t.tileIndex <= landing
        );
        if (!hasTrap && (tile.type === 'boost' || tile.type === 'portal_up')) {
          return { action: 'roll', diceMode: 'precision', chosenValue: step };
        }
      }
    }
  }

  // Turbo dice if trailing or flush with energy
  if (
    bot.energy >= DICE_MODES.turbo.cost &&
    ((leader && leader.pos - bot.pos >= 4) || bot.energy >= 6) &&
    distToFinish >= 5
  ) {
    if (Math.random() < 0.65) {
      return { action: 'roll', diceMode: 'turbo', chosenValue: null };
    }
  }

  return { action: 'roll', diceMode: 'normal', chosenValue: null };
}
