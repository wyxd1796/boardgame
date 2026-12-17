// LAS VEGAS (Classic Original Rules) — Shared Authoritative Game Engine (Node.js & Browser ESM)

export const TOTAL_ROUNDS = 4;
export const DICE_PER_PLAYER = 8;

export const CASINOS = [
  { id: 1, name: 'GOLDEN NUGGET', ko: '골든 너겟', accent: '#f59e0b' },
  { id: 2, name: 'CAESARS PALACE', ko: '시저스 팰리스', accent: '#38bdf8' },
  { id: 3, name: 'BELLAGIO', ko: '벨라지오', accent: '#c084fc' },
  { id: 4, name: 'THE MIRAGE', ko: '미라지', accent: '#fb7185' },
  { id: 5, name: 'FLAMINGO', ko: '플라밍고', accent: '#f472b6' },
  { id: 6, name: 'LUXOR', ko: '룩소르', accent: '#34d399' },
];

export const PLAYER_COLORS = [
  { id: 'ruby',     name: '루비 레드',   hex: '#ef4444', dark: '#991b1b', pip: '#ffffff', glow: 'rgba(239, 68, 68, 0.5)' },
  { id: 'sapphire', name: '사파이어 블루', hex: '#3b82f6', dark: '#1e40af', pip: '#ffffff', glow: 'rgba(59, 130, 246, 0.5)' },
  { id: 'gold',     name: '로얄 골드',   hex: '#facc15', dark: '#a16207', pip: '#1c1917', glow: 'rgba(250, 204, 21, 0.55)' },
  { id: 'amethyst', name: '아메시스트',   hex: '#a855f7', dark: '#6b21a8', pip: '#ffffff', glow: 'rgba(168, 85, 247, 0.5)' },
  { id: 'emerald',  name: '에메랄드',    hex: '#22c55e', dark: '#166534', pip: '#ffffff', glow: 'rgba(34, 197, 94, 0.5)' },
];

// Official 54-card Las Vegas banknote deck
const DECK_COMPOSITION = [
  { value: 10000, count: 6 },
  { value: 20000, count: 8 },
  { value: 30000, count: 8 },
  { value: 40000, count: 6 },
  { value: 50000, count: 6 },
  { value: 60000, count: 5 },
  { value: 70000, count: 5 },
  { value: 80000, count: 5 },
  { value: 90000, count: 5 },
];

let logSeq = 1;
function nextLogId() {
  return `lv_${Date.now().toString(36)}_${logSeq++}`;
}

export function formatMoney(amount) {
  return `$${Number(amount || 0).toLocaleString('en-US')}`;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createMoneyDeck() {
  const deck = [];
  for (const item of DECK_COMPOSITION) {
    for (let i = 0; i < item.count; i++) {
      deck.push(item.value);
    }
  }
  return shuffle(deck);
}

function drawBill(state) {
  if (state.deck.length === 0) {
    state.deck = state.discard.length > 0 ? shuffle(state.discard) : createMoneyDeck();
    state.discard = [];
  }
  return state.deck.pop();
}

function addLog(state, text, type = 'info') {
  state.log.unshift({ id: nextLogId(), text, type, ts: Date.now() });
  if (state.log.length > 40) state.log.length = 40;
}

// Compute live standings & tie cancellation for a single casino
export function evaluateCasino(casino, players) {
  const entries = [];
  for (const [playerId, count] of Object.entries(casino.diceByPlayer)) {
    if (count > 0) {
      const p = players.find((x) => x.id === playerId);
      entries.push({
        playerId,
        name: p ? p.name : playerId,
        colorIndex: p ? p.colorIndex : 0,
        count,
      });
    }
  }

  // Group counts to detect ties (any count shared by 2+ players is CANCELLED!)
  const countFreq = new Map();
  for (const e of entries) {
    countFreq.set(e.count, (countFreq.get(e.count) || 0) + 1);
  }

  const tiedPlayerIds = new Set();
  const survivors = [];
  for (const e of entries) {
    if (countFreq.get(e.count) > 1) {
      tiedPlayerIds.add(e.playerId);
    } else {
      survivors.push(e);
    }
  }

  survivors.sort((a, b) => b.count - a.count);

  const billsSorted = [...casino.bills].sort((a, b) => b - a);
  const payouts = [];
  const winnerMap = {};
  for (let i = 0; i < billsSorted.length; i++) {
    const winner = survivors[i] || null;
    payouts.push({
      bill: billsSorted[i],
      winnerId: winner ? winner.playerId : null,
      winnerName: winner ? winner.name : null,
      winnerColorIndex: winner ? winner.colorIndex : null,
      diceCount: winner ? winner.count : 0,
    });
    if (winner) {
      winnerMap[winner.playerId] = (winnerMap[winner.playerId] || 0) + billsSorted[i];
    }
  }

  return {
    casinoId: casino.id,
    entries: entries.sort((a, b) => b.count - a.count),
    tiedPlayerIds: [...tiedPlayerIds],
    survivors,
    payouts,
    winnerMap,
  };
}

function setupRound(state, roundNum) {
  state.round = roundNum;
  state.phase = 'roll'; // 'roll' | 'choose' | 'round_end' | 'finished'
  state.currentRoll = [];
  state.lastRoundSummary = null;

  // Reset player dice to 8
  for (const p of state.players) {
    p.diceLeft = DICE_PER_PLAYER;
  }

  // Deal banknotes to casinos 1..6 (minimum total $50,000 per casino)
  state.casinos = CASINOS.map((cfg) => {
    const bills = [];
    let total = 0;
    while (total < 50000) {
      const bill = drawBill(state);
      bills.push(bill);
      total += bill;
    }
    bills.sort((a, b) => b - a);
    return {
      id: cfg.id,
      name: cfg.name,
      ko: cfg.ko,
      accent: cfg.accent,
      bills,
      diceByPlayer: {},
    };
  });

  // Start player rotates clockwise each round
  state.startPlayerIndex = (roundNum - 1) % state.players.length;
  state.turnIndex = state.startPlayerIndex;

  const starter = state.players[state.turnIndex];
  addLog(state, `🎰 === ROUND ${roundNum} / ${TOTAL_ROUNDS} 시작! ===`, 'round');
  addLog(state, `▶ 선 플레이어: ${starter.name}님부터 주사위를 굴립니다.`, 'turn');
}

export function createInitialGameState(playerConfigs) {
  const players = playerConfigs.map((cfg, idx) => ({
    id: cfg.id || `p_${idx + 1}`,
    name: (cfg.name || `플레이어 ${idx + 1}`).slice(0, 14),
    colorIndex: cfg.colorIndex ?? (idx % PLAYER_COLORS.length),
    isBot: Boolean(cfg.isBot),
    connected: cfg.connected ?? true,
    diceLeft: DICE_PER_PLAYER,
    money: 0,
    bills: [],
    stats: {
      casinosWon: 0,
      tiesCancelled: 0,
      biggestBill: 0,
    },
  }));

  const state = {
    round: 1,
    totalRounds: TOTAL_ROUNDS,
    deck: createMoneyDeck(),
    discard: [],
    casinos: [],
    players,
    startPlayerIndex: 0,
    turnIndex: 0,
    phase: 'roll',
    currentRoll: [],
    lastAction: null,
    lastRoundSummary: null,
    winnerIds: [],
    log: [],
  };

  setupRound(state, 1);
  return state;
}

export function rollPlayerDice(state, playerId) {
  if (state.phase !== 'roll') {
    return { ok: false, error: '지금은 주사위를 굴릴 수 있는 단계가 아닙니다.' };
  }
  const active = state.players[state.turnIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, error: '내 턴에만 주사위를 굴릴 수 있습니다.' };
  }
  if (active.diceLeft <= 0) {
    return { ok: false, error: '남은 주사위가 없습니다.' };
  }

  const rolled = [];
  for (let i = 0; i < active.diceLeft; i++) {
    rolled.push(1 + Math.floor(Math.random() * 6));
  }
  rolled.sort((a, b) => a - b);

  state.currentRoll = rolled;
  state.phase = 'choose';
  state.lastAction = {
    type: 'roll',
    playerId: active.id,
    rolled,
    ts: Date.now(),
  };

  return { ok: true, rolled };
}

export function placeDice(state, playerId, faceValue) {
  if (state.phase !== 'choose') {
    return { ok: false, error: '먼저 주사위를 굴려야 합니다.' };
  }
  const active = state.players[state.turnIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, error: '내 턴에만 주사위를 배치할 수 있습니다.' };
  }

  const face = Number(faceValue);
  if (!Number.isInteger(face) || face < 1 || face > 6) {
    return { ok: false, error: '1~6 사이의 카지노를 선택해 주세요.' };
  }

  const count = state.currentRoll.filter((v) => v === face).length;
  if (count <= 0) {
    return { ok: false, error: `굴린 주사위에 [${face}] 눈금이 없습니다.` };
  }

  const casino = state.casinos[face - 1];
  casino.diceByPlayer[active.id] = (casino.diceByPlayer[active.id] || 0) + count;
  active.diceLeft -= count;
  state.currentRoll = [];

  // Check if this placement created a tie on that casino for flavorful log!
  const evalNow = evaluateCasino(casino, state.players);
  const createdTie = evalNow.tiedPlayerIds.includes(active.id);

  addLog(
    state,
    `🎲 ${active.name}님 → [${face}번 ${casino.ko}]에 주사위 ${count}개 배치! (총 ${casino.diceByPlayer[active.id]}개${createdTie ? ' · ⚠️동점 상쇄!' : ''})`,
    createdTie ? 'tie' : 'place'
  );

  state.lastAction = {
    type: 'place',
    playerId: active.id,
    casinoId: face,
    count,
    createdTie,
    ts: Date.now(),
  };

  // Advance to next player who still has dice left
  const totalPlayers = state.players.length;
  let nextIdx = -1;
  for (let offset = 1; offset <= totalPlayers; offset++) {
    const idx = (state.turnIndex + offset) % totalPlayers;
    if (state.players[idx].diceLeft > 0) {
      nextIdx = idx;
      break;
    }
  }

  if (nextIdx === -1) {
    // Everyone is out of dice — resolve the round!
    resolveRound(state);
  } else {
    state.turnIndex = nextIdx;
    state.phase = 'roll';
  }

  return { ok: true };
}

function resolveRound(state) {
  const results = [];
  const roundEarnings = {};
  for (const p of state.players) roundEarnings[p.id] = 0;

  for (const casino of state.casinos) {
    const evalRes = evaluateCasino(casino, state.players);

    // Track tie-cancelled stats
    for (const tiedId of evalRes.tiedPlayerIds) {
      const tp = state.players.find((x) => x.id === tiedId);
      if (tp) tp.stats.tiesCancelled++;
    }

    // Award banknotes to surviving ranked players
    for (const pay of evalRes.payouts) {
      if (pay.winnerId) {
        const winner = state.players.find((x) => x.id === pay.winnerId);
        if (winner) {
          winner.money += pay.bill;
          winner.bills.push(pay.bill);
          winner.stats.casinosWon++;
          if (pay.bill > winner.stats.biggestBill) {
            winner.stats.biggestBill = pay.bill;
          }
          roundEarnings[winner.id] += pay.bill;
        }
      } else {
        // Unclaimed bill goes to discard pile
        state.discard.push(pay.bill);
      }
    }

    results.push({
      casinoId: casino.id,
      casinoName: casino.name,
      casinoKo: casino.ko,
      bills: [...casino.bills],
      entries: evalRes.entries,
      tiedPlayerIds: evalRes.tiedPlayerIds,
      payouts: evalRes.payouts,
    });
  }

  // Log concise round payout highlights
  const earningsLog = state.players
    .map((p) => `${p.name} +${formatMoney(roundEarnings[p.id])}`)
    .join(' / ');
  addLog(state, `💰 ROUND ${state.round} 정산 완료! (${earningsLog})`, 'payout');

  state.lastRoundSummary = {
    round: state.round,
    isFinal: state.round >= state.totalRounds,
    results,
    roundEarnings,
  };

  if (state.round >= state.totalRounds) {
    state.phase = 'finished';
    const ranked = getRankings(state);
    const top = ranked[0];
    state.winnerIds = ranked
      .filter((p) => p.money === top.money && p.bills.length === top.bills.length)
      .map((p) => p.id);
    const winnerNames = ranked
      .filter((p) => state.winnerIds.includes(p.id))
      .map((p) => p.name)
      .join(', ');
    addLog(state, `👑 최종 우승: ${winnerNames} (${formatMoney(top.money)})!!`, 'victory');
  } else {
    state.phase = 'round_end';
  }

  state.lastAction = {
    type: 'round_resolved',
    round: state.round,
    ts: Date.now(),
  };
}

export function startNextRound(state) {
  if (state.phase !== 'round_end') {
    return { ok: false, error: '다음 라운드로 넘어갈 수 없는 상태입니다.' };
  }
  setupRound(state, state.round + 1);
  state.lastAction = { type: 'next_round', round: state.round, ts: Date.now() };
  return { ok: true };
}

export function getRankings(state) {
  return [...state.players].sort((a, b) => {
    if (b.money !== a.money) return b.money - a.money;
    // Official Las Vegas tiebreaker: more banknote cards wins!
    if (b.bills.length !== a.bills.length) return b.bills.length - a.bills.length;
    return b.stats.biggestBill - a.stats.biggestBill;
  });
}

// Simulate what happens if playerId places `addCount` dice on `casinoId`
export function previewPlacement(state, playerId, casinoId, addCount) {
  const casino = state.casinos[casinoId - 1];
  if (!casino) return null;
  const before = evaluateCasino(casino, state.players);
  const simCasino = {
    ...casino,
    diceByPlayer: {
      ...casino.diceByPlayer,
      [playerId]: (casino.diceByPlayer[playerId] || 0) + addCount,
    },
  };
  const after = evaluateCasino(simCasino, state.players);

  const myNewCount = simCasino.diceByPlayer[playerId];
  const isTied = after.tiedPlayerIds.includes(playerId);
  const expectedPayout = after.winnerMap[playerId] || 0;
  const beforePayout = before.winnerMap[playerId] || 0;

  // Did we just knock an opponent out via tie?
  const knockedOutNames = after.tiedPlayerIds
    .filter((id) => id !== playerId && !before.tiedPlayerIds.includes(id))
    .map((id) => state.players.find((p) => p.id === id)?.name || '');

  return {
    casinoId,
    addCount,
    myNewCount,
    isTied,
    expectedPayout,
    payoutDelta: expectedPayout - beforePayout,
    knockedOutNames,
    before,
    after,
  };
}

// Smart AI Bot Decision Maker (understands tie cancellation, sniping, and dice conservation!)
export function decideBotFace(state, botId) {
  if (state.phase !== 'choose' || !state.currentRoll.length) return null;
  const bot = state.players[state.turnIndex];
  if (!bot || bot.id !== botId) return null;

  const counts = new Map();
  for (const v of state.currentRoll) {
    counts.set(v, (counts.get(v) || 0) + 1);
  }

  let bestFace = [...counts.keys()][0];
  let bestScore = -Infinity;

  for (const [face, count] of counts.entries()) {
    const sim = previewPlacement(state, botId, face, count);
    let score = 0;

    // 1. Direct expected money gain from this move
    score += sim.payoutDelta * 1.1;

    // 2. If we become sole 1st/2nd for big money, bonus for strong lead
    if (!sim.isTied && sim.expectedPayout > 0) {
      score += sim.expectedPayout * 0.35;
      // Extra safety bonus if we have >= 2 dice lead
      const others = sim.after.entries.filter((e) => e.playerId !== botId);
      const maxOther = others.length ? others[0].count : 0;
      if (sim.myNewCount > maxOther) {
        score += (sim.myNewCount - maxOther) * 4500;
      }
    }

    // 3. Sabotage bonus! Tying & knocking out the leader who was about to win huge money
    if (sim.isTied && sim.knockedOutNames.length > 0) {
      let disruptedMoney = 0;
      for (const oppId of sim.after.tiedPlayerIds) {
        if (oppId !== botId) {
          disruptedMoney += sim.before.winnerMap[oppId] || 0;
        }
      }
      // Great sabotage if it only costs 1~2 dice and destroys $60k+
      if (disruptedMoney >= 50000 && count <= 2) {
        score += disruptedMoney * 0.48;
      } else {
        score -= 12000; // Usually avoid self-tying unless it's a huge block
      }
    } else if (sim.isTied) {
      score -= 18000;
    }

    // 4. Dice conservation (holding extra turns in Las Vegas is huge!)
    const totalOtherDiceLeft = state.players
      .filter((p) => p.id !== botId)
      .reduce((acc, p) => acc + p.diceLeft, 0);
    if (totalOtherDiceLeft > 0) {
      score -= (count - 1) * 3200;
    }

    // 5. Small tiebreaker favoring richer casinos + slight randomness for fun variety
    const casinoPot = state.casinos[face - 1].bills[0] || 0;
    score += casinoPot * 0.08 + Math.random() * 2200;

    if (score > bestScore) {
      bestScore = score;
      bestFace = face;
    }
  }

  return bestFace;
}
