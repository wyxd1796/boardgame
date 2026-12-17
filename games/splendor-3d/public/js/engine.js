/**
 * Splendor Base Edition Rule Engine (JS Client Mirror for Solo & Local Pass-and-Play)
 * Identical logic & invariants to server/engine.py
 */

import { CARDS_BY_ID, CARDS_LIST, COLORS, NOBLES_BY_ID, NOBLES_LIST, PLAYER_SETUP, TOKENS } from './data.js';

export class RuleError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function emptyWallet() {
  return { white: 0, blue: 0, green: 0, red: 0, black: 0, gold: 0 };
}

export function getPlayerBonuses(player) {
  const bonuses = { white: 0, blue: 0, green: 0, red: 0, black: 0 };
  for (const cid of player.ownedCards) {
    bonuses[CARDS_BY_ID[cid].bonus] += 1;
  }
  return bonuses;
}

export function getPlayerPrestige(player) {
  let pts = 3 * player.ownedNobles.length;
  for (const cid of player.ownedCards) {
    pts += CARDS_BY_ID[cid].points;
  }
  return pts;
}

export function getTokenTotal(wallet) {
  let sum = 0;
  for (const t of TOKENS) sum += wallet[t] || 0;
  return sum;
}

export function computeCardNeed(player, cardId) {
  const bonuses = player.bonuses || getPlayerBonuses(player);
  const cost = CARDS_BY_ID[cardId].cost;
  const need = {};
  for (const c of COLORS) {
    need[c] = Math.max(0, cost[c] - bonuses[c]);
  }
  return need;
}

export function computeDefaultPayment(player, cardId) {
  const need = computeCardNeed(player, cardId);
  const pay = emptyWallet();
  let goldNeeded = 0;
  for (const c of COLORS) {
    const useNormal = Math.min(need[c], player.tokens[c]);
    pay[c] = useNormal;
    goldNeeded += need[c] - useNormal;
  }
  if (goldNeeded > player.tokens.gold) return null;
  pay.gold = goldNeeded;
  return pay;
}

export function canAffordCard(player, cardId) {
  return computeDefaultPayment(player, cardId) !== null;
}

export function validatePayment(player, cardId, payment) {
  if (!payment) {
    const def = computeDefaultPayment(player, cardId);
    if (!def) throw new RuleError('INSUFFICIENT_FUNDS', '보석과 황금이 부족하여 구매할 수 없습니다.');
    return def;
  }
  const need = computeCardNeed(player, cardId);
  const normalized = emptyWallet();
  for (const t of TOKENS) {
    const val = payment[t] ?? 0;
    if (!Number.isInteger(val) || val < 0) {
      throw new RuleError('INVALID_PAYMENT', '지불 수량은 0 이상의 정수여야 합니다.');
    }
    normalized[t] = val;
  }
  let goldNeeded = 0;
  for (const c of COLORS) {
    if (normalized[c] > need[c]) {
      throw new RuleError('OVERPAYMENT', '필요량보다 많이 지불할 수 없습니다.');
    }
    if (normalized[c] > player.tokens[c]) {
      throw new RuleError('INSUFFICIENT_TOKENS', '보유 보석이 부족합니다.');
    }
    goldNeeded += need[c] - normalized[c];
  }
  if (normalized.gold !== goldNeeded) {
    throw new RuleError('INVALID_GOLD_PAYMENT', '황금 지불량이 부족분과 일치해야 합니다.');
  }
  if (normalized.gold > player.tokens.gold) {
    throw new RuleError('INSUFFICIENT_GOLD', '보유 황금이 부족합니다.');
  }
  return normalized;
}

export function getEligibleNobles(state, player) {
  const bonuses = getPlayerBonuses(player);
  return state.marketNobles.filter((nid) => {
    const req = NOBLES_BY_ID[nid].requirement;
    return COLORS.every((c) => bonuses[c] >= req[c]);
  });
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createGame(playerConfigs, firstPlayerIndex = 0) {
  const n = playerConfigs.length;
  const setup = PLAYER_SETUP[n];
  if (!setup) throw new RuleError('INVALID_PLAYER_COUNT', '2~4인 플레이만 지원합니다.');

  const decks = { 1: [], 2: [], 3: [] };
  for (const card of CARDS_LIST) decks[card.tier].push(card.id);
  for (const tier of [1, 2, 3]) shuffleArray(decks[tier]);

  const market = { 1: [], 2: [], 3: [] };
  for (const tier of [1, 2, 3]) {
    for (let s = 0; s < 4; s++) market[tier].push(decks[tier].pop());
  }

  const allNobles = shuffleArray(NOBLES_LIST.map((nb) => nb.id));
  const marketNobles = allNobles.slice(0, setup.nobles);
  const unusedNobles = allNobles.slice(setup.nobles);

  const supply = emptyWallet();
  for (const c of COLORS) supply[c] = setup.normalGem;
  supply.gold = setup.gold;

  const players = playerConfigs.map((cfg, idx) => ({
    id: String(cfg.id || `p${idx + 1}`),
    name: String(cfg.name || `플레이어 ${idx + 1}`),
    isAI: Boolean(cfg.isAI),
    aiLevel: cfg.aiLevel || 'medium',
    seatIndex: idx,
    tokens: emptyWallet(),
    ownedCards: [],
    reservedCards: [],
    reservedMeta: [],
    ownedNobles: [],
    turns: 0,
  }));

  return {
    players,
    firstPlayerIndex,
    currentPlayerIndex: firstPlayerIndex,
    supply,
    initialSupply: structuredClone(supply),
    decks,
    market,
    marketNobles,
    unusedNobles,
    round: 1,
    finalRound: false,
    version: 1,
    phase: 'ACTION',
    eligibleNobles: [],
    rankings: [],
    winners: [],
    consecutivePasses: 0,
    processedCommands: {},
    lastEvents: [],
    log: [],
  };
}

export function hasAnyLegalAction(state, playerIdx) {
  const player = state.players[playerIdx];
  if (COLORS.some((c) => state.supply[c] > 0)) return true;
  if (player.reservedCards.length < 3) {
    for (const tier of [1, 2, 3]) {
      if (state.market[tier].some((cid) => cid !== null) || state.decks[tier].length > 0) return true;
    }
  }
  for (const tier of [1, 2, 3]) {
    for (const cid of state.market[tier]) {
      if (cid !== null && canAffordCard(player, cid)) return true;
    }
  }
  for (const cid of player.reservedCards) {
    if (canAffordCard(player, cid)) return true;
  }
  return false;
}

function finishTurn(state, events) {
  const player = state.players[state.currentPlayerIndex];
  player.turns += 1;
  const score = getPlayerPrestige(player);

  if (score >= 15 && !state.finalRound) {
    state.finalRound = true;
    events.push({ type: 'FINAL_ROUND_TRIGGERED', playerId: player.id, score });
  }

  const n = state.players.length;
  const nextIdx = (state.currentPlayerIndex + 1) % n;

  if (nextIdx === state.firstPlayerIndex && state.finalRound) {
    state.phase = 'FINISHED';
    state.eligibleNobles = [];
    const rankings = state.players.map((p) => ({
      playerId: p.id,
      name: p.name,
      prestige: getPlayerPrestige(p),
      cardCount: p.ownedCards.length,
      nobleCount: p.ownedNobles.length,
    }));
    rankings.sort((a, b) => b.prestige - a.prestige || a.cardCount - b.cardCount);
    const top = rankings[0];
    const winners = rankings
      .filter((r) => r.prestige === top.prestige && r.cardCount === top.cardCount)
      .map((r) => r.playerId);
    for (const r of rankings) r.isWinner = winners.includes(r.playerId);
    state.rankings = rankings;
    state.winners = winners;
    events.push({ type: 'GAME_FINISHED', winners, rankings });
  } else {
    if (nextIdx === state.firstPlayerIndex) state.round += 1;
    state.currentPlayerIndex = nextIdx;
    state.phase = 'ACTION';
    state.eligibleNobles = [];
  }
}

function afterTokensSettled(state, events) {
  const player = state.players[state.currentPlayerIndex];
  const eligible = getEligibleNobles(state, player);
  if (eligible.length === 0) {
    finishTurn(state, events);
  } else if (eligible.length === 1) {
    const nid = eligible[0];
    state.marketNobles = state.marketNobles.filter((x) => x !== nid);
    player.ownedNobles.push(nid);
    events.push({ type: 'NOBLE_ACQUIRED', playerId: player.id, nobleId: nid, auto: true });
    finishTurn(state, events);
  } else {
    state.phase = 'NOBLE';
    state.eligibleNobles = eligible;
    events.push({ type: 'NOBLE_CHOICE_REQUIRED', playerId: player.id, eligibleNobles: eligible });
  }
}

export function applyCommand(state, command) {
  const cmdId = command.commandId;
  if (cmdId && state.processedCommands[cmdId]) {
    return { ...structuredClone(state.processedCommands[cmdId]), state, deduplicated: true };
  }
  if (state.phase === 'FINISHED') {
    throw new RuleError('GAME_FINISHED', '게임이 이미 종료되었습니다.');
  }
  if (command.version != null && command.version !== state.version) {
    throw new RuleError('VERSION_MISMATCH', '상태 버전이 일치하지 않습니다.');
  }
  const currentPlayer = state.players[state.currentPlayerIndex];
  if (command.playerId !== currentPlayer.id) {
    throw new RuleError('NOT_YOUR_TURN', '현재 차례가 아닙니다.');
  }

  const next = structuredClone(state);
  const player = next.players[next.currentPlayerIndex];
  const events = [];
  const type = command.type;

  if (next.phase === 'ACTION') {
    if (type === 'TAKE_DISTINCT') {
      const colors = command.colors;
      if (!Array.isArray(colors)) throw new RuleError('INVALID_COLORS', '색상 목록 오류');
      if (colors.some((c) => !COLORS.includes(c))) {
        throw new RuleError('INVALID_COLOR', '황금은 일반 보석 획득 대상이 아닙니다.');
      }
      if (new Set(colors).size !== colors.length) {
        throw new RuleError('DUPLICATE_COLORS', '서로 다른 색상만 선택해야 합니다.');
      }
      const available = COLORS.filter((c) => next.supply[c] > 0);
      const required = Math.min(3, available.length);
      if (required === 0) throw new RuleError('SUPPLY_EMPTY', '남은 일반 보석이 없습니다.');
      if (colors.length !== required) {
        throw new RuleError('INVALID_COLOR_COUNT', `서로 다른 ${required}색을 선택해야 합니다.`);
      }
      for (const c of colors) {
        if (next.supply[c] < 1) throw new RuleError('COLOR_EMPTY', '해당 보석이 부족합니다.');
      }
      const taken = emptyWallet();
      for (const c of colors) {
        next.supply[c] -= 1;
        player.tokens[c] += 1;
        taken[c] = 1;
      }
      next.consecutivePasses = 0;
      events.push({ type: 'TOKENS_TAKEN', playerId: player.id, tokens: taken, mode: 'distinct' });
    } else if (type === 'TAKE_DOUBLE') {
      const color = command.color;
      if (!COLORS.includes(color)) throw new RuleError('INVALID_COLOR', '일반 보석 5색만 가능합니다.');
      if (next.supply[color] < 4) {
        throw new RuleError('INSUFFICIENT_SUPPLY_FOR_DOUBLE', '같은 색 2개 획득은 공급 4개 이상일 때만 가능합니다.');
      }
      next.supply[color] -= 2;
      player.tokens[color] += 2;
      const taken = emptyWallet();
      taken[color] = 2;
      next.consecutivePasses = 0;
      events.push({ type: 'TOKENS_TAKEN', playerId: player.id, tokens: taken, mode: 'double' });
    } else if (type === 'RESERVE_MARKET') {
      const { tier, slot } = command;
      if (player.reservedCards.length >= 3) {
        throw new RuleError('RESERVE_LIMIT', '예약은 최대 3장까지만 가능합니다.');
      }
      const cardId = next.market[tier]?.[slot];
      if (!cardId) throw new RuleError('EMPTY_SLOT', '선택한 슬롯에 카드가 없습니다.');

      player.reservedCards.push(cardId);
      player.reservedMeta.push({ cardId, tier, isBlind: false });

      const refillId = next.decks[tier].length > 0 ? next.decks[tier].pop() : null;
      next.market[tier][slot] = refillId;

      let goldGained = 0;
      if (next.supply.gold > 0) {
        next.supply.gold -= 1;
        player.tokens.gold += 1;
        goldGained = 1;
      }
      next.consecutivePasses = 0;
      events.push({
        type: 'CARD_RESERVED',
        playerId: player.id,
        source: 'market',
        tier,
        slot,
        cardId,
        goldGained,
        isBlind: false,
      });
      if (refillId) events.push({ type: 'CARD_DEALT', tier, slot, cardId: refillId });
    } else if (type === 'RESERVE_DECK') {
      const { tier } = command;
      if (player.reservedCards.length >= 3) {
        throw new RuleError('RESERVE_LIMIT', '예약은 최대 3장까지만 가능합니다.');
      }
      if (!next.decks[tier] || next.decks[tier].length === 0) {
        throw new RuleError('EMPTY_DECK', '해당 단계 더미가 비어 있습니다.');
      }
      const cardId = next.decks[tier].pop();
      player.reservedCards.push(cardId);
      player.reservedMeta.push({ cardId, tier, isBlind: true });

      let goldGained = 0;
      if (next.supply.gold > 0) {
        next.supply.gold -= 1;
        player.tokens.gold += 1;
        goldGained = 1;
      }
      next.consecutivePasses = 0;
      events.push({
        type: 'CARD_RESERVED',
        playerId: player.id,
        source: 'deck',
        tier,
        slot: null,
        cardId,
        goldGained,
        isBlind: true,
      });
    } else if (type === 'BUY_MARKET') {
      const { tier, slot, payment } = command;
      const cardId = next.market[tier]?.[slot];
      if (!cardId) throw new RuleError('EMPTY_SLOT', '선택한 슬롯에 카드가 없습니다.');
      const pay = validatePayment(player, cardId, payment);
      for (const t of TOKENS) {
        player.tokens[t] -= pay[t];
        next.supply[t] += pay[t];
      }
      player.ownedCards.push(cardId);
      const refillId = next.decks[tier].length > 0 ? next.decks[tier].pop() : null;
      next.market[tier][slot] = refillId;
      next.consecutivePasses = 0;
      events.push({
        type: 'CARD_BOUGHT',
        playerId: player.id,
        source: 'market',
        tier,
        slot,
        cardId,
        payment: pay,
      });
      if (refillId) events.push({ type: 'CARD_DEALT', tier, slot, cardId: refillId });
    } else if (type === 'BUY_RESERVED') {
      const { cardId, payment } = command;
      const idx = player.reservedCards.indexOf(cardId);
      if (idx === -1) throw new RuleError('NOT_RESERVED', '예약 목록에 없는 카드입니다.');
      const pay = validatePayment(player, cardId, payment);
      for (const t of TOKENS) {
        player.tokens[t] -= pay[t];
        next.supply[t] += pay[t];
      }
      player.reservedCards.splice(idx, 1);
      player.reservedMeta.splice(idx, 1);
      player.ownedCards.push(cardId);
      next.consecutivePasses = 0;
      events.push({
        type: 'CARD_BOUGHT',
        playerId: player.id,
        source: 'reserved',
        tier: CARDS_BY_ID[cardId].tier,
        slot: idx,
        cardId,
        payment: pay,
      });
    } else if (type === 'FORCE_PASS') {
      if (hasAnyLegalAction(next, next.currentPlayerIndex)) {
        throw new RuleError('PASS_NOT_ALLOWED', '합법 행동이 존재하여 패스할 수 없습니다.');
      }
      next.consecutivePasses += 1;
      events.push({ type: 'FORCED_PASS', playerId: player.id });
    } else {
      throw new RuleError('INVALID_ACTION', `허용되지 않는 행동: ${type}`);
    }

    const excess = getTokenTotal(player.tokens) - 10;
    if (excess > 0) {
      next.phase = 'RETURN';
      events.push({ type: 'RETURN_REQUIRED', playerId: player.id, excess });
    } else {
      afterTokensSettled(next, events);
    }
  } else if (next.phase === 'RETURN') {
    if (type !== 'RETURN_TOKENS') throw new RuleError('RETURN_REQUIRED', '초과 토큰을 먼저 반납해야 합니다.');
    const excess = getTokenTotal(player.tokens) - 10;
    const ret = emptyWallet();
    for (const t of TOKENS) {
      const val = command.tokens?.[t] ?? 0;
      if (!Number.isInteger(val) || val < 0 || val > player.tokens[t]) {
        throw new RuleError('INVALID_RETURN', '반납 토큰 수량이 올바르지 않습니다.');
      }
      ret[t] = val;
    }
    if (getTokenTotal(ret) !== excess) {
      throw new RuleError('EXACT_EXCESS_REQUIRED', `정확히 ${excess}개의 토큰을 반납해야 합니다.`);
    }
    for (const t of TOKENS) {
      player.tokens[t] -= ret[t];
      next.supply[t] += ret[t];
    }
    events.push({ type: 'TOKENS_RETURNED', playerId: player.id, tokens: ret });
    afterTokensSettled(next, events);
  } else if (next.phase === 'NOBLE') {
    if (type !== 'CHOOSE_NOBLE') throw new RuleError('NOBLE_REQUIRED', '귀족을 선택해야 합니다.');
    const eligible = getEligibleNobles(next, player);
    if (!eligible.includes(command.nobleId)) {
      throw new RuleError('INVALID_NOBLE', '획득 자격이 없는 귀족입니다.');
    }
    next.marketNobles = next.marketNobles.filter((x) => x !== command.nobleId);
    player.ownedNobles.push(command.nobleId);
    events.push({ type: 'NOBLE_ACQUIRED', playerId: player.id, nobleId: command.nobleId, auto: false });
    finishTurn(next, events);
  }

  next.version += 1;
  next.lastEvents = events;
  next.log.push(...events);
  if (next.log.length > 200) next.log = next.log.slice(-200);

  const result = { ok: true, version: next.version, events, deduplicated: false };
  if (cmdId) next.processedCommands[cmdId] = structuredClone(result);

  Object.assign(state, next);
  return { ...result, state };
}

export function getPlayerView(state, viewerId) {
  return {
    players: state.players.map((p) => {
      const isSelf = viewerId != null && p.id === viewerId;
      return {
        id: p.id,
        name: p.name,
        isAI: p.isAI,
        aiLevel: p.aiLevel,
        seatIndex: p.seatIndex,
        tokens: { ...p.tokens },
        ownedCards: [...p.ownedCards],
        reserved: p.reservedMeta.map((m) =>
          isSelf || !m.isBlind
            ? { cardId: m.cardId, tier: m.tier, isBlind: m.isBlind }
            : { cardId: null, tier: m.tier, isBlind: true }
        ),
        reservedCount: p.reservedCards.length,
        ownedNobles: [...p.ownedNobles],
        bonuses: getPlayerBonuses(p),
        prestige: getPlayerPrestige(p),
        turns: p.turns,
      };
    }),
    firstPlayerIndex: state.firstPlayerIndex,
    currentPlayerIndex: state.currentPlayerIndex,
    supply: { ...state.supply },
    deckCounts: { '1': state.decks[1].length, '2': state.decks[2].length, '3': state.decks[3].length },
    market: { '1': [...state.market[1]], '2': [...state.market[2]], '3': [...state.market[3]] },
    marketNobles: [...state.marketNobles],
    round: state.round,
    finalRound: state.finalRound,
    version: state.version,
    phase: state.phase,
    eligibleNobles: [...state.eligibleNobles],
    rankings: structuredClone(state.rankings),
    winners: [...state.winners],
    lastEvents: state.lastEvents.map((ev) => {
      if (ev.type === 'CARD_RESERVED' && ev.isBlind && viewerId !== ev.playerId) {
        return { ...ev, cardId: null };
      }
      return structuredClone(ev);
    }),
    viewerId,
  };
}
