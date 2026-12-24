/**
 * I'm the Boss! (아임 더 보스) — Authoritative Game Rules Engine
 * Pure, deterministic state machine supporting Solo vs AI and Host-Authoritative Multiplayer.
 *
 * Phases:
 * - TURN_CHOICE: Active player chooses to start deal on current space (if open) or roll die.
 * - POST_ROLL: Active player moved Dollar marker and chooses to start deal OR draw 3 cards.
 * - NEGOTIATING: Boss assigns eligible Clan providers & splits money; participants accept/counter;
 *                anyone can play Clan, Boss, Travel, or Recruitment(x3) cards!
 * - CARD_REACTION: A Boss, Travel, or Recruitment(x3) card was played. Other players may play STOP!
 *                  or pass. Once all eligible responders pass (or timer expires), card resolves.
 * - DEAL_COUNTDOWN: All required slots filled & all participants accepted! "3, 2, 1, 거래 성사!"
 *                   Last-second window for anyone to play Boss or Travel before deal closes.
 * - DISCARD_EXCESS: A player holds > 12 cards and must discard down to 12.
 * - END_ROLL: After closing Deal #10..#14, the winning Boss rolls the die to test game end.
 * - GAME_OVER: Game finished; rankings & stats calculated.
 */

import {
  AI_PERSONAS,
  BOARD_SPACES,
  CARD_TYPES,
  CLANS,
  CLAN_IDS,
  DEAL_TILES,
  DRAW_ACTION_COUNT,
  HAND_LIMIT,
  RECRUIT_REQUIRED_COUNT,
  STARTING_HAND_SIZE,
  buildInfluenceDeck,
  shuffle,
} from './constants.js';

export class RuleError extends Error {
  constructor(message, code = 'RULE_ERROR') {
    super(message);
    this.name = 'RuleError';
    this.code = code;
  }
}

function nextOpenSpace(state, startSpaceId, steps) {
  const total = BOARD_SPACES.length;
  let pos = startSpaceId;
  let remaining = steps;
  let guard = 0;
  while (remaining > 0 && guard < 100) {
    pos = (pos + 1) % total;
    guard++;
    if (!state.closedSpaces[pos]) {
      remaining--;
    }
  }
  return pos;
}

function drawCards(state, count) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0) {
      if (state.discard.length === 0) break;
      state.deck = shuffle(state.discard);
      state.discard = [];
      pushLog(state, '🔄 버린 카드 더미를 섞어 새 영향력 덱을 만들었습니다.');
    }
    if (state.deck.length > 0) {
      drawn.push(state.deck.pop());
    }
  }
  return drawn;
}

function pushLog(state, text, tone = 'info') {
  state.logSeq = (state.logSeq || 0) + 1;
  state.logs.unshift({
    id: state.logSeq,
    text,
    tone,
    at: Date.now(),
  });
  if (state.logs.length > 60) {
    state.logs.length = 60;
  }
}

function setSpeech(state, playerId, text, tone = 'neutral') {
  state.speeches[playerId] = {
    text,
    tone,
    at: Date.now(),
    seq: (state.speechSeq = (state.speechSeq || 0) + 1),
  };
}

function getPlayer(state, playerId) {
  const p = state.players.find((pl) => pl.id === playerId);
  if (!p) throw new RuleError('플레이어를 찾을 수 없습니다.', 'PLAYER_NOT_FOUND');
  return p;
}

export function getCurrentDeal(state) {
  if (state.dealIndex >= DEAL_TILES.length) return null;
  return DEAL_TILES[state.dealIndex];
}

export function getSpace(spaceId) {
  return BOARD_SPACES[spaceId];
}

/**
 * Returns every eligible (playerId, clanId, source: 'PLACARD' | 'CLAN_CARD') option
 * that is NOT currently on vacation for the active deal.
 */
export function getEligibleProvidersForClan(state, clanId) {
  const deal = state.activeDeal;
  const onVacation = deal ? deal.vacationingClans : [];
  const vacationingSet = new Set(onVacation);
  const providers = [];

  // 1. Permanent placard owner (if owned & not on vacation)
  const placardOwner = state.players.find((p) => p.placards.includes(clanId));
  if (placardOwner && !vacationingSet.has(`PLACARD:${clanId}`)) {
    providers.push({
      key: `PLACARD:${placardOwner.id}:${clanId}`,
      playerId: placardOwner.id,
      clanId,
      source: 'PLACARD',
    });
  }

  // 2. Active Clan cards committed to this deal (if not on vacation)
  if (deal && deal.tableClanCards) {
    for (const entry of deal.tableClanCards) {
      if (entry.clanId !== clanId) continue;
      if (vacationingSet.has(`CARD:${entry.cardId}`)) continue;
      // Avoid duplicate entry for same player + same clan if they already have placard available
      const alreadyHas = providers.some(
        (pr) => pr.playerId === entry.playerId && pr.clanId === clanId
      );
      if (!alreadyHas) {
        providers.push({
          key: `CARD:${entry.cardId}`,
          playerId: entry.playerId,
          clanId,
          source: 'CLAN_CARD',
          cardId: entry.cardId,
        });
      }
    }
  }

  return providers;
}

/**
 * Get all eligible providers for a specific slot of the current space.
 * Respects uniqueness: a clan already used in another slot cannot be reused.
 */
export function getEligibleProvidersForSlot(state, slotIndex, excludeClans = []) {
  const deal = state.activeDeal;
  if (!deal) return [];
  const space = getSpace(deal.spaceId);
  const allowedClans = space.slots[slotIndex] || [];
  const excluded = new Set(excludeClans);
  const results = [];

  for (const clanId of allowedClans) {
    if (excluded.has(clanId)) continue;
    const list = getEligibleProvidersForClan(state, clanId);
    results.push(...list);
  }
  return results;
}

/**
 * Check if a proposal is structurally valid.
 */
export function validateProposal(state, assignments, split) {
  const deal = state.activeDeal;
  if (!deal) throw new RuleError('진행 중인 거래가 없습니다.');
  const space = getSpace(deal.spaceId);
  const totalPot = deal.totalPot;

  if (!Array.isArray(assignments) || assignments.length !== space.slots.length) {
    throw new RuleError('모든 필수 투자자 슬롯을 채워야 합니다.');
  }

  const usedClans = new Set();
  const participantIds = new Set([deal.bossId]);

  for (let i = 0; i < space.slots.length; i++) {
    const pick = assignments[i];
    if (!pick || !pick.playerId || !pick.clanId) {
      throw new RuleError(`${i + 1}번 투자자 슬롯이 비어 있습니다.`);
    }
    if (!space.slots[i].includes(pick.clanId)) {
      throw new RuleError(`${i + 1}번 슬롯에 맞지 않는 일족입니다.`);
    }
    if (usedClans.has(pick.clanId)) {
      throw new RuleError('같은 일족은 한 거래에 중복 참여할 수 없습니다.');
    }
    const eligible = getEligibleProvidersForClan(state, pick.clanId);
    const match = eligible.find(
      (e) =>
        e.playerId === pick.playerId &&
        (pick.source ? e.source === pick.source : true)
    );
    if (!match) {
      throw new RuleError(
        `${CLANS[pick.clanId].name}은(는) 현재 거래에 참여할 수 없습니다 (휴가 중이거나 자격 없음).`
      );
    }
    usedClans.add(pick.clanId);
    participantIds.add(pick.playerId);
  }

  // Validate money split
  let sum = 0;
  const cleanSplit = {};
  for (const pid of participantIds) {
    const amount = Number(split?.[pid] ?? 0);
    if (!Number.isInteger(amount) || amount < 0) {
      throw new RuleError('배당 금액은 0 이상의 정수($1M 단위)여야 합니다.');
    }
    cleanSplit[pid] = amount;
    sum += amount;
  }

  // Reject giving money to non-participants
  for (const [pid, amt] of Object.entries(split || {})) {
    if (!participantIds.has(pid) && Number(amt) > 0) {
      throw new RuleError('거래에 참여하지 않은 플레이어에게는 배당할 수 없습니다.');
    }
  }

  if (sum !== totalPot) {
    throw new RuleError(
      `총 배당금($${totalPot}M)을 정확히 나누어 배정해야 합니다. (현재 합계: $${sum}M)`
    );
  }

  return {
    assignments: assignments.map((a, idx) => {
      const eligible = getEligibleProvidersForClan(state, a.clanId);
      const match =
        eligible.find((e) => e.playerId === a.playerId && e.source === a.source) ||
        eligible.find((e) => e.playerId === a.playerId);
      return {
        slotIndex: idx,
        clanId: a.clanId,
        playerId: a.playerId,
        source: match.source,
        cardId: match.cardId || null,
      };
    }),
    split: cleanSplit,
    participantIds: [...participantIds],
  };
}

/**
 * Create a brand new I'm the Boss! game state.
 */
export function createGame(seats, firstPlayerIndex = 0, options = {}) {
  if (!Array.isArray(seats) || seats.length < 2 || seats.length > 6) {
    throw new RuleError('아임 더 보스는 2~6명이 함께 플레이하는 게임입니다.');
  }

  const deck = shuffle(buildInfluenceDeck());
  const shuffledClans = shuffle(CLAN_IDS);
  // In 2-player duels, each player starts with 2 Investor Placards (4 active + 2 unowned)
  // so 3~4 slot corporate deals are immediately playable and tense!
  const placardsPerPlayer = seats.length === 2 ? 2 : 1;

  const players = seats.map((seat, idx) => {
    const persona = seat.isAI
      ? AI_PERSONAS[idx % AI_PERSONAS.length]
      : null;
    const placards = shuffledClans.slice(
      idx * placardsPerPlayer,
      (idx + 1) * placardsPerPlayer
    );
    const hand = [];
    for (let c = 0; c < STARTING_HAND_SIZE; c++) {
      hand.push(deck.pop());
    }
    return {
      id: seat.id,
      name: seat.name,
      isAI: Boolean(seat.isAI),
      aiLevel: seat.aiLevel || 'medium',
      avatar: seat.avatar || (persona ? persona.avatar : ['🎩', '💼', '💎', '🥂', '🏛️', '📈'][idx % 6]),
      persona: seat.persona || persona,
      money: 0,
      placards,
      hand,
      stats: {
        dealsParticipated: 0,
        dealsAsBoss: 0,
        bossHijacks: 0,
        cardsPlayed: 0,
        stopsPlayed: 0,
        travelsPlayed: 0,
        recruitsDone: 0,
      },
    };
  });

  const unownedPlacards = shuffledClans.slice(seats.length * placardsPerPlayer);

  const state = {
    version: 1,
    phase: 'TURN_CHOICE',
    turnNumber: 1,
    turnPlayerIndex: firstPlayerIndex % players.length,
    dollarSpace: 0,
    lastDieRoll: null,
    dealIndex: 0, // 0..14 (corresponds to Deal #1..#15)
    closedSpaces: {}, // spaceId -> { dealNumber, shareValue, totalPot, bossName, bossId }
    unownedPlacards,
    deck,
    discard: [],
    players,
    activeDeal: null,
    pendingReaction: null,
    countdown: null,
    pendingDiscard: null, // { playerId, resumePhase }
    endRoll: null, // { bossId, dealNumber, endRolls, rolled: null | 1..6, ended: boolean }
    winnerIds: [],
    logs: [],
    logSeq: 0,
    speeches: {},
    speechSeq: 0,
    options: {
      showMoney: options.showMoney !== false,
    },
  };

  pushLog(
    state,
    `💼 아임 더 보스 게임 시작! (${players.length}인 · 첫 번째 차례: ${players[state.turnPlayerIndex].name})`,
    'gold'
  );
  if (unownedPlacards.length > 0) {
    const names = unownedPlacards.map((c) => CLANS[c].short).join(', ');
    pushLog(state, `🏛️ 주인 없는 투자자 패: ${names} (고용 카드 3장으로 획득 가능)`);
  }

  return state;
}

function advanceTurn(state, events) {
  state.activeDeal = null;
  state.pendingReaction = null;
  state.countdown = null;
  state.turnPlayerIndex = (state.turnPlayerIndex + 1) % state.players.length;
  state.turnNumber += 1;
  state.phase = 'TURN_CHOICE';

  // If current dollarSpace is closed, the active player MUST roll (handled in TURN_CHOICE validation)
  const nextP = state.players[state.turnPlayerIndex];
  pushLog(state, `👉 ${nextP.name}의 차례입니다.`);
  events.push({ type: 'TURN_CHANGED', playerId: nextP.id });
}

function openDealOnCurrentSpace(state, bossId, events) {
  const space = getSpace(state.dollarSpace);
  if (state.closedSpaces[space.id]) {
    throw new RuleError('이미 완료된 거래 칸입니다. 주사위를 굴려 이동하세요.');
  }
  const dealTile = getCurrentDeal(state);
  if (!dealTile) {
    throw new RuleError('남은 거래 타일이 없습니다.');
  }

  const boss = getPlayer(state, bossId);
  const totalPot = space.shares * dealTile.shareValue;

  state.activeDeal = {
    dealNumber: dealTile.number,
    shareValue: dealTile.shareValue,
    shares: space.shares,
    totalPot,
    spaceId: space.id,
    spaceName: space.name,
    bossId,
    originalBossId: bossId,
    tableClanCards: [], // { cardId, playerId, clanId }
    vacationingClans: [], // 'PLACARD:RED' | 'CARD:c_12'
    proposal: null, // { id, assignments, split, participantIds, responses: { [pid]: { status, demand } } }
    proposalSeq: 0,
    bossHistory: [bossId],
  };

  state.phase = 'NEGOTIATING';
  pushLog(
    state,
    `🤝 거래 #${dealTile.number} [${space.name}] 개시! 보스: ${boss.name} · 총 배당금 $${totalPot}M (${space.shares}지분 × $${dealTile.shareValue}M)`,
    'gold'
  );
  setSpeech(state, bossId, `내가 보스야! 총 $${totalPot}M 거래를 시작하지!`, 'boss');
  events.push({ type: 'DEAL_STARTED', bossId, spaceId: space.id, totalPot });
}

/**
 * Start a CARD_REACTION window where other players can play STOP!
 */
function startCardReaction(state, reaction, events) {
  // Check if ANY other player even holds a STOP card?
  // Wait: to avoid leaking hidden hand info ("who has STOP"), in multiplayer every other player
  // can see a brief reaction window, OR only players who have STOP can click STOP while others pass.
  // Actually, keeping everyone able to click "통과" (and auto-passing players without STOP after a tiny beat
  // or letting players with STOP respond) is super clean!
  // Let's track `pendingResponders`: players other than actor who actually hold a STOP card.
  // Wait — if we only wait for players who hold a STOP card, the game flows super fast with ZERO tedious clicks!
  // And for AI players who hold STOP, the AI immediately decides within ~700ms!
  const responders = state.players
    .filter((p) => p.id !== reaction.actorId && p.hand.some((c) => c.type === CARD_TYPES.STOP))
    .map((p) => p.id);

  reaction.resumePhase = state.phase;
  reaction.pendingResponders = responders;
  reaction.passedBy = [];
  reaction.stoppedBy = null;
  reaction.createdAt = Date.now();

  state.pendingReaction = reaction;

  if (responders.length === 0) {
    // Nobody in the game holds a STOP card -> resolve immediately!
    resolveCardReaction(state, events);
  } else {
    state.phase = 'CARD_REACTION';
    events.push({
      type: 'REACTION_OPENED',
      cardType: reaction.cardType,
      actorId: reaction.actorId,
    });
  }
}

/**
 * Execute the effect of an un-stopped Boss, Travel, or Recruitment card.
 */
function resolveCardReaction(state, events) {
  const rx = state.pendingReaction;
  if (!rx) return;
  const actor = getPlayer(state, rx.actorId);

  state.pendingReaction = null;

  if (rx.stoppedBy) {
    const stopper = getPlayer(state, rx.stoppedBy);
    pushLog(
      state,
      `🛑 ${stopper.name}이(가) [정지(STOP)] 카드로 ${actor.name}의 [${rx.title}]을(를) 무효화했습니다!`,
      'danger'
    );
    setSpeech(state, stopper.id, '정지! 그 계획은 여기서 끝이야!', 'danger');
    events.push({
      type: 'REACTION_STOPPED',
      stopperId: stopper.id,
      actorId: actor.id,
      cardType: rx.cardType,
    });

    // Return to previous phase
    if (rx.resumePhase === 'DEAL_COUNTDOWN' && state.activeDeal?.proposal) {
      state.phase = 'DEAL_COUNTDOWN';
    } else if (state.activeDeal) {
      state.phase = 'NEGOTIATING';
    } else {
      state.phase = rx.resumePhase || 'TURN_CHOICE';
    }
    return;
  }

  // Not stopped -> APPLY EFFECT!
  if (rx.cardType === CARD_TYPES.BOSS) {
    const deal = state.activeDeal;
    if (deal) {
      const prevBoss = getPlayer(state, deal.bossId);
      deal.bossId = actor.id;
      deal.bossHistory.push(actor.id);
      deal.proposal = null; // New Boss must make a fresh proposal
      state.countdown = null;
      actor.stats.bossHijacks += 1;
      state.phase = 'NEGOTIATING';
      pushLog(
        state,
        `👑 ${actor.name}이(가) [아임 더 보스!]로 ${prevBoss.name}에게서 보스 자리를 빼앗았습니다!`,
        'gold'
      );
      setSpeech(state, actor.id, '이제부터 내가 보스다! 판을 새로 짜지!', 'boss');
      events.push({ type: 'BOSS_CHANGED', newBossId: actor.id, prevBossId: prevBoss.id });
    }
  } else if (rx.cardType === CARD_TYPES.TRAVEL) {
    const deal = state.activeDeal;
    if (deal) {
      deal.vacationingClans.push(rx.targetKey);
      actor.stats.travelsPlayed += 1;

      // If active proposal relied on this target, cancel proposal & countdown
      let proposalBroken = false;
      if (deal.proposal) {
        for (const a of deal.proposal.assignments) {
          const k = a.source === 'PLACARD' ? `PLACARD:${a.clanId}` : `CARD:${a.cardId}`;
          if (k === rx.targetKey) {
            proposalBroken = true;
            break;
          }
        }
      }
      if (proposalBroken) {
        deal.proposal = null;
        state.countdown = null;
        state.phase = 'NEGOTIATING';
      } else if (rx.resumePhase === 'DEAL_COUNTDOWN') {
        state.phase = 'DEAL_COUNTDOWN';
      } else {
        state.phase = 'NEGOTIATING';
      }

      pushLog(
        state,
        `✈️ ${actor.name}이(가) ${rx.targetLabel}을(를) 이번 거래 동안 휴가 보냈습니다!`,
        'warn'
      );
      setSpeech(state, actor.id, `${rx.targetLabel}, 이번 거래는 쉬고 오시지!`, 'warn');
      events.push({ type: 'TRAVEL_APPLIED', actorId: actor.id, targetKey: rx.targetKey });
    }
  } else if (rx.cardType === CARD_TYPES.RECRUIT) {
    const targetClan = rx.targetClan;
    actor.stats.recruitsDone += 1;

    if (state.unownedPlacards.includes(targetClan)) {
      state.unownedPlacards = state.unownedPlacards.filter((c) => c !== targetClan);
      actor.placards.push(targetClan);
      pushLog(
        state,
        `🤝 ${actor.name}이(가) 고용 카드 3장으로 주인 없던 [${CLANS[targetClan].name}] 투자자 패를 획득했습니다!`,
        'success'
      );
    } else {
      // Steal from another player (6-player rule or when no unowned placards remain)
      const victim = state.players.find(
        (p) => p.id !== actor.id && p.placards.includes(targetClan)
      );
      if (victim) {
        victim.placards = victim.placards.filter((c) => c !== targetClan);
        actor.placards.push(targetClan);
        pushLog(
          state,
          `🤝 ${actor.name}이(가) 고용 카드 3장으로 ${victim.name}의 [${CLANS[targetClan].name}] 패를 영입했습니다!`,
          'success'
        );
      }
    }

    // If active deal proposal had a placard assigned to the old owner, invalidate proposal
    if (state.activeDeal?.proposal) {
      const affected = state.activeDeal.proposal.assignments.some(
        (a) => a.source === 'PLACARD' && a.clanId === targetClan
      );
      if (affected) {
        state.activeDeal.proposal = null;
        state.countdown = null;
        state.phase = 'NEGOTIATING';
      } else {
        state.phase = rx.resumePhase || 'NEGOTIATING';
      }
    } else {
      state.phase = rx.resumePhase || 'TURN_CHOICE';
    }

    setSpeech(state, actor.id, `${CLANS[targetClan].short} 일족, 이제 내 소속이야!`, 'success');
    events.push({ type: 'RECRUIT_APPLIED', actorId: actor.id, clanId: targetClan });
  }
}

/**
 * Start the "3, 2, 1, Deal Closed!" countdown once all participants accept.
 */
function startDealCountdown(state, events) {
  const deal = state.activeDeal;
  if (!deal || !deal.proposal) return;

  // Anyone who can legally interrupt (holds Boss or usable Travel) gets a chance to interrupt or pass.
  // In fact, let's let ALL players other than the Boss who hold BOSS or usable TRAVEL respond;
  // if nobody holds a disruptive card, close immediately so gameplay feels snappy!
  const potentialInterrupters = state.players
    .filter((p) => {
      if (p.id === deal.bossId) return false;
      const hasBoss = p.hand.some((c) => c.type === CARD_TYPES.BOSS);
      const hasUsableTravel = p.hand.some((c) => {
        if (c.type !== CARD_TYPES.TRAVEL) return false;
        return getValidTravelTargets(state, c.clan).length > 0;
      });
      return hasBoss || hasUsableTravel;
    })
    .map((p) => p.id);

  if (potentialInterrupters.length === 0) {
    closeActiveDeal(state, events);
    return;
  }

  state.countdown = {
    pendingConfirmers: potentialInterrupters,
    confirmedBy: [],
    startedAt: Date.now(),
  };
  state.phase = 'DEAL_COUNTDOWN';
  const boss = getPlayer(state, deal.bossId);
  pushLog(
    state,
    `🔔 ${boss.name}: "3, 2, 1..." 모든 투자자가 합의했습니다! 막판 개입 기회!`,
    'gold'
  );
  setSpeech(state, boss.id, '3, 2, 1… 이의 없으면 거래 성사!', 'boss');
  events.push({ type: 'COUNTDOWN_STARTED', bossId: deal.bossId });
}

/**
 * Finalize and pay out the active deal!
 */
function closeActiveDeal(state, events) {
  const deal = state.activeDeal;
  if (!deal || !deal.proposal) return;

  const boss = getPlayer(state, deal.bossId);
  const { split, assignments, participantIds } = deal.proposal;

  // Pay out money
  const payoutParts = [];
  for (const pid of participantIds) {
    const amt = split[pid] || 0;
    const pl = getPlayer(state, pid);
    pl.money += amt;
    pl.stats.dealsParticipated += 1;
    if (pid === deal.bossId) pl.stats.dealsAsBoss += 1;
    payoutParts.push(`${pl.name} +$${amt}M`);
  }

  // Discard all Clan cards committed to the table during this deal
  for (const entry of deal.tableClanCards) {
    state.discard.push(entry.card);
  }

  // Stamp closed board space
  state.closedSpaces[deal.spaceId] = {
    dealNumber: deal.dealNumber,
    shareValue: deal.shareValue,
    totalPot: deal.totalPot,
    bossId: boss.id,
    bossName: boss.name,
  };

  pushLog(
    state,
    `💰 거래 #${deal.dealNumber} [${deal.spaceName}] 성사! (${payoutParts.join(' · ')})`,
    'success'
  );
  events.push({
    type: 'DEAL_CLOSED',
    dealNumber: deal.dealNumber,
    spaceId: deal.spaceId,
    bossId: boss.id,
    totalPot: deal.totalPot,
    split,
  });

  const closedTile = DEAL_TILES[state.dealIndex];
  state.dealIndex += 1;
  state.activeDeal = null;
  state.countdown = null;
  state.pendingReaction = null;

  // Check end-of-game conditions (Deal #10..#15)
  if (closedTile.number >= 15) {
    finishGame(state, events, '15번째 마지막 거래가 성사되어 게임이 종료되었습니다!');
    return;
  }

  if (closedTile.endRolls.length > 0) {
    state.phase = 'END_ROLL';
    state.endRoll = {
      bossId: boss.id,
      dealNumber: closedTile.number,
      endRolls: [...closedTile.endRolls],
      rolled: null,
      ended: false,
    };
    pushLog(
      state,
      `🎲 거래 #${closedTile.number} 종료 판정! ${boss.name}이(가) 주사위를 굴려 [${closedTile.endRolls.join(', ')}]이 나오면 게임이 끝납니다.`,
      'gold'
    );
    events.push({ type: 'END_ROLL_REQUIRED', bossId: boss.id, endRolls: closedTile.endRolls });
    return;
  }

  advanceTurn(state, events);
}

function finishGame(state, events, reason) {
  state.phase = 'GAME_OVER';
  state.activeDeal = null;
  state.pendingReaction = null;
  state.countdown = null;
  state.endRoll = state.endRoll ? { ...state.endRoll, ended: true } : null;

  const maxMoney = Math.max(...state.players.map((p) => p.money));
  state.winnerIds = state.players.filter((p) => p.money === maxMoney).map((p) => p.id);
  const winnerNames = state.players
    .filter((p) => state.winnerIds.includes(p.id))
    .map((p) => p.name)
    .join(', ');

  pushLog(state, `🏆 ${reason} 최종 우승: ${winnerNames} ($${maxMoney}M)!`, 'gold');
  events.push({ type: 'GAME_OVER', winnerIds: state.winnerIds, maxMoney, reason });
}

/**
 * Helper: valid Travel targets for a Travel card (clan = specific clanId or 'ANY').
 */
export function getValidTravelTargets(state, cardClan) {
  const deal = state.activeDeal;
  if (!deal) return [];
  const space = getSpace(deal.spaceId);
  const spaceClans = new Set(space.slots.flat());
  const vacSet = new Set(deal.vacationingClans);
  const targets = [];

  for (const clanId of CLAN_IDS) {
    if (cardClan !== 'ANY' && cardClan !== clanId) continue;
    // Allow sending any owned placard or active table clan card on vacation (prioritizing space clans)
    const owner = state.players.find((p) => p.placards.includes(clanId));
    if (owner && !vacSet.has(`PLACARD:${clanId}`)) {
      targets.push({
        targetKey: `PLACARD:${clanId}`,
        clanId,
        ownerId: owner.id,
        ownerName: owner.name,
        source: 'PLACARD',
        relevantToDeal: spaceClans.has(clanId),
        label: `${owner.name}의 ${CLANS[clanId].name} 패`,
      });
    }
    for (const entry of deal.tableClanCards) {
      if (entry.clanId !== clanId) continue;
      if (vacSet.has(`CARD:${entry.cardId}`)) continue;
      const ownerP = state.players.find((p) => p.id === entry.playerId);
      targets.push({
        targetKey: `CARD:${entry.cardId}`,
        clanId,
        ownerId: entry.playerId,
        ownerName: ownerP?.name || '플레이어',
        source: 'CLAN_CARD',
        relevantToDeal: spaceClans.has(clanId),
        label: `${ownerP?.name || ''}의 ${CLANS[clanId].short} 일족 카드`,
      });
    }
  }
  return targets;
}

/**
 * Helper: valid Recruitment targets for a player playing 3 Recruitment cards.
 */
export function getValidRecruitTargets(state, playerId) {
  if (state.unownedPlacards.length > 0) {
    return state.unownedPlacards.map((clanId) => ({
      clanId,
      ownerId: null,
      ownerName: '주인 없음',
      label: `${CLANS[clanId].name} (주인 없음)`,
    }));
  }
  // If all 6 placards are owned (e.g. 6-player game or all claimed), can recruit from any opponent!
  const targets = [];
  for (const p of state.players) {
    if (p.id === playerId) continue;
    for (const clanId of p.placards) {
      targets.push({
        clanId,
        ownerId: p.id,
        ownerName: p.name,
        label: `${p.name}의 ${CLANS[clanId].name}`,
      });
    }
  }
  return targets;
}

/**
 * Main Command Dispatcher
 */
export function applyCommand(state, cmd) {
  if (!state || state.phase === 'GAME_OVER') {
    throw new RuleError('이미 종료된 게임입니다.');
  }
  if (!cmd || !cmd.type) {
    throw new RuleError('유효하지 않은 명령입니다.');
  }

  const events = [];
  const player = cmd.playerId ? getPlayer(state, cmd.playerId) : null;
  const activeTurnPlayer = state.players[state.turnPlayerIndex];

  switch (cmd.type) {
    case 'ROLL_DIE': {
      if (state.phase !== 'TURN_CHOICE') {
        throw new RuleError('지금은 주사위를 굴릴 수 없는 단계입니다.');
      }
      if (player.id !== activeTurnPlayer.id) {
        throw new RuleError('자신의 차례에만 주사위를 굴릴 수 있습니다.');
      }
      const roll =
        cmd.forcedRoll >= 1 && cmd.forcedRoll <= 6
          ? cmd.forcedRoll
          : Math.floor(Math.random() * 6) + 1;
      const fromSpace = state.dollarSpace;
      const toSpace = nextOpenSpace(state, fromSpace, roll);
      state.lastDieRoll = roll;
      state.dollarSpace = toSpace;
      state.phase = 'POST_ROLL';

      const targetSpace = getSpace(toSpace);
      pushLog(
        state,
        `🎲 ${player.name}이(가) 주사위 [${roll}]을 굴려 #${toSpace + 1} [${targetSpace.name}] 칸으로 이동했습니다.`
      );
      events.push({ type: 'DIE_ROLLED', playerId: player.id, roll, fromSpace, toSpace });
      break;
    }

    case 'START_DEAL': {
      if (state.phase !== 'TURN_CHOICE' && state.phase !== 'POST_ROLL') {
        throw new RuleError('지금은 거래를 시작할 수 없습니다.');
      }
      if (player.id !== activeTurnPlayer.id) {
        throw new RuleError('자신의 차례에만 거래를 시작할 수 있습니다.');
      }
      openDealOnCurrentSpace(state, player.id, events);
      break;
    }

    case 'DRAW_CARDS': {
      if (state.phase !== 'POST_ROLL') {
        throw new RuleError('주사위를 굴려 이동한 뒤에만 카드 3장을 뽑을 수 있습니다.');
      }
      if (player.id !== activeTurnPlayer.id) {
        throw new RuleError('자신의 차례에만 카드를 뽑을 수 있습니다.');
      }
      const drawn = drawCards(state, DRAW_ACTION_COUNT);
      player.hand.push(...drawn);
      pushLog(state, `🃏 ${player.name}이(가) 거래 대신 영향력 카드 ${drawn.length}장을 뽑았습니다.`);
      setSpeech(state, player.id, '이번엔 카드를 보충하고 기회를 노리지.', 'neutral');
      events.push({ type: 'CARDS_DRAWN', playerId: player.id, count: drawn.length });

      if (player.hand.length > HAND_LIMIT) {
        state.pendingDiscard = {
          playerId: player.id,
          excess: player.hand.length - HAND_LIMIT,
        };
        state.phase = 'DISCARD_EXCESS';
      } else {
        advanceTurn(state, events);
      }
      break;
    }

    case 'DISCARD_CARDS': {
      if (state.phase !== 'DISCARD_EXCESS' || !state.pendingDiscard) {
        throw new RuleError('카드를 버려야 하는 단계가 아닙니다.');
      }
      if (player.id !== state.pendingDiscard.playerId) {
        throw new RuleError('카드를 버릴 차례가 아닙니다.');
      }
      const cardIds = Array.isArray(cmd.cardIds) ? [...new Set(cmd.cardIds)] : [];
      const needed = player.hand.length - HAND_LIMIT;
      if (cardIds.length !== needed) {
        throw new RuleError(`손패 한도(${HAND_LIMIT}장)에 맞춰 정확히 ${needed}장을 버려야 합니다.`);
      }
      for (const cid of cardIds) {
        const idx = player.hand.findIndex((c) => c.id === cid);
        if (idx === -1) throw new RuleError('보유하지 않은 카드입니다.');
        const [removed] = player.hand.splice(idx, 1);
        state.discard.push(removed);
      }
      state.pendingDiscard = null;
      pushLog(state, `🗑️ ${player.name}이(가) 초과 카드 ${cardIds.length}장을 버렸습니다.`);
      events.push({ type: 'CARDS_DISCARDED', playerId: player.id, count: cardIds.length });
      advanceTurn(state, events);
      break;
    }

    case 'PROPOSE_DEAL': {
      if (state.phase !== 'NEGOTIATING' || !state.activeDeal) {
        throw new RuleError('현재 협상 중인 거래가 없습니다.');
      }
      if (player.id !== state.activeDeal.bossId) {
        throw new RuleError('현재 보스만 거래안을 제안할 수 있습니다.');
      }

      const validated = validateProposal(state, cmd.assignments, cmd.split);
      state.activeDeal.proposalSeq += 1;
      const responses = {};
      for (const pid of validated.participantIds) {
        responses[pid] =
          pid === player.id
            ? { status: 'ACCEPTED', demand: null }
            : { status: 'PENDING', demand: null };
      }

      state.activeDeal.proposal = {
        id: state.activeDeal.proposalSeq,
        assignments: validated.assignments,
        split: validated.split,
        participantIds: validated.participantIds,
        responses,
      };

      const splitSummary = validated.participantIds
        .map((pid) => `${getPlayer(state, pid).name} $${validated.split[pid]}M`)
        .join(', ');
      pushLog(state, `📋 보스 ${player.name}의 제안: ${splitSummary}`);
      setSpeech(state, player.id, `이렇게 나누자: ${splitSummary}`, 'boss');
      events.push({ type: 'PROPOSAL_SENT', bossId: player.id, proposalId: state.activeDeal.proposalSeq });

      // If Boss fulfills all slots alone, jump straight to countdown!
      const allAccepted = Object.values(responses).every((r) => r.status === 'ACCEPTED');
      if (allAccepted) {
        startDealCountdown(state, events);
      }
      break;
    }

    case 'RESPOND_PROPOSAL': {
      if (state.phase !== 'NEGOTIATING' || !state.activeDeal?.proposal) {
        throw new RuleError('응답할 거래 제안이 없습니다.');
      }
      const prop = state.activeDeal.proposal;
      if (!prop.participantIds.includes(player.id) || player.id === state.activeDeal.bossId) {
        throw new RuleError('이 제안의 응답 대상 투자자가 아닙니다.');
      }

      const decision = cmd.decision; // 'ACCEPT' | 'REJECT' | 'COUNTER'
      if (decision === 'ACCEPT') {
        prop.responses[player.id] = { status: 'ACCEPTED', demand: null };
        pushLog(state, `✅ ${player.name}이(가) $${prop.split[player.id]}M 제안을 수락했습니다!`, 'success');
        setSpeech(state, player.id, `$${prop.split[player.id]}M 좋소! 거래에 동의해!`, 'success');
        events.push({ type: 'PROPOSAL_ACCEPTED', playerId: player.id });

        const allAccepted = Object.values(prop.responses).every((r) => r.status === 'ACCEPTED');
        if (allAccepted) {
          startDealCountdown(state, events);
        }
      } else if (decision === 'COUNTER' || decision === 'REJECT') {
        const demand =
          decision === 'COUNTER' && Number.isInteger(Number(cmd.demand))
            ? Math.max(0, Math.min(state.activeDeal.totalPot, Number(cmd.demand)))
            : null;
        prop.responses[player.id] = { status: 'REJECTED', demand };
        const msg =
          demand !== null
            ? `$${prop.split[player.id]}M는 부족해! 최소 $${demand}M은 줘야지!`
            : '이 조건으론 절대 사인 못 해!';
        pushLog(state, `❌ ${player.name}: "${msg}"`, 'warn');
        setSpeech(state, player.id, msg, 'warn');
        events.push({ type: 'PROPOSAL_REJECTED', playerId: player.id, demand });
      } else {
        throw new RuleError('올바른 응답 유형이 아닙니다.');
      }
      break;
    }

    case 'ABANDON_DEAL': {
      if (state.phase !== 'NEGOTIATING' || !state.activeDeal) {
        throw new RuleError('포기할 거래가 없습니다.');
      }
      if (player.id !== state.activeDeal.bossId) {
        throw new RuleError('현재 보스만 거래를 포기할 수 있습니다.');
      }
      const deal = state.activeDeal;
      // Return unused table clan cards to discard? In I'm the Boss, played Clan cards are discarded!
      for (const entry of deal.tableClanCards) {
        state.discard.push(entry.card);
      }
      pushLog(
        state,
        `💨 보스 ${player.name}이(가) 거래 #${deal.dealNumber} [${deal.spaceName}] 협상을 포기했습니다.`,
        'warn'
      );
      setSpeech(state, player.id, '안 되겠군… 이번 거래는 접는다.', 'neutral');
      events.push({ type: 'DEAL_ABANDONED', bossId: player.id });
      advanceTurn(state, events);
      break;
    }

    case 'PLAY_CLAN_CARD': {
      if (state.phase !== 'NEGOTIATING' || !state.activeDeal) {
        throw new RuleError('거래 협상 중에만 일족 카드를 낼 수 있습니다.');
      }
      const idx = player.hand.findIndex((c) => c.id === cmd.cardId && c.type === CARD_TYPES.CLAN);
      if (idx === -1) throw new RuleError('해당 일족 카드를 보유하고 있지 않습니다.');
      const card = player.hand[idx];
      const space = getSpace(state.activeDeal.spaceId);
      const validClans = new Set(space.slots.flat());
      if (!validClans.has(card.clan)) {
        throw new RuleError(`이번 거래에는 [${CLANS[card.clan].name}]이(가) 필요하지 않습니다.`);
      }

      player.hand.splice(idx, 1);
      player.stats.cardsPlayed += 1;
      state.activeDeal.tableClanCards.push({
        cardId: card.id,
        playerId: player.id,
        clanId: card.clan,
        card,
      });

      pushLog(
        state,
        `🏛️ ${player.name}이(가) [${CLANS[card.clan].name}] 일족 카드를 테이블에 내려놓았습니다!`,
        'info'
      );
      setSpeech(state, player.id, `${CLANS[card.clan].short} 일족 대리인 여기 있어! 날 써줘!`, 'info');
      events.push({ type: 'CLAN_CARD_PLAYED', playerId: player.id, clanId: card.clan });
      break;
    }

    case 'PLAY_BOSS_CARD': {
      if (
        (state.phase !== 'NEGOTIATING' && state.phase !== 'DEAL_COUNTDOWN') ||
        !state.activeDeal
      ) {
        throw new RuleError('거래 협상 중에만 보스 카드를 사용할 수 있습니다.');
      }
      if (player.id === state.activeDeal.bossId) {
        throw new RuleError('이미 현재 거래의 보스입니다.');
      }
      const idx = player.hand.findIndex((c) => c.id === cmd.cardId && c.type === CARD_TYPES.BOSS);
      if (idx === -1) throw new RuleError('보스 카드를 보유하고 있지 않습니다.');

      const [card] = player.hand.splice(idx, 1);
      state.discard.push(card);
      player.stats.cardsPlayed += 1;

      pushLog(state, `👑 ${player.name}: "아임 더 보스!" 보스 자리 탈취를 시도합니다!`, 'gold');
      setSpeech(state, player.id, '아임 더 보스!! 비켜, 내가 지휘한다!', 'boss');

      startCardReaction(
        state,
        {
          cardType: CARD_TYPES.BOSS,
          actorId: player.id,
          actorName: player.name,
          title: '아임 더 보스!',
          description: `${player.name}이(가) 보스 자리를 빼앗으려 합니다!`,
        },
        events
      );
      break;
    }

    case 'PLAY_TRAVEL_CARD': {
      if (
        (state.phase !== 'NEGOTIATING' && state.phase !== 'DEAL_COUNTDOWN') ||
        !state.activeDeal
      ) {
        throw new RuleError('거래 협상 중에만 여행 카드를 사용할 수 있습니다.');
      }
      const idx = player.hand.findIndex(
        (c) => c.id === cmd.cardId && c.type === CARD_TYPES.TRAVEL
      );
      if (idx === -1) throw new RuleError('해당 여행 카드를 보유하고 있지 않습니다.');
      const card = player.hand[idx];

      const validTargets = getValidTravelTargets(state, card.clan);
      const target = validTargets.find((t) => t.targetKey === cmd.targetKey);
      if (!target) {
        throw new RuleError('여행을 보낼 수 없는 대상입니다.');
      }

      player.hand.splice(idx, 1);
      state.discard.push(card);
      player.stats.cardsPlayed += 1;

      pushLog(
        state,
        `✈️ ${player.name}이(가) ${target.label}에게 [여행 카드]를 발동했습니다!`,
        'warn'
      );
      setSpeech(state, player.id, `${target.label}, 휴가나 다녀오시지!`, 'warn');

      startCardReaction(
        state,
        {
          cardType: CARD_TYPES.TRAVEL,
          actorId: player.id,
          actorName: player.name,
          targetKey: target.targetKey,
          targetClan: target.clanId,
          targetOwnerId: target.ownerId,
          targetLabel: target.label,
          title: `여행 (${CLANS[target.clanId].short})`,
          description: `${player.name}이(가) ${target.label}을(를) 이번 거래에서 제외하려 합니다!`,
        },
        events
      );
      break;
    }

    case 'PLAY_RECRUIT_SET': {
      if (
        state.phase !== 'TURN_CHOICE' &&
        state.phase !== 'POST_ROLL' &&
        state.phase !== 'NEGOTIATING' &&
        state.phase !== 'DEAL_COUNTDOWN'
      ) {
        throw new RuleError('지금은 고용 카드를 사용할 수 없습니다.');
      }
      const recruitCards = player.hand.filter((c) => c.type === CARD_TYPES.RECRUIT);
      if (recruitCards.length < RECRUIT_REQUIRED_COUNT) {
        throw new RuleError(`고용 카드 ${RECRUIT_REQUIRED_COUNT}장이 필요합니다.`);
      }
      const validTargets = getValidRecruitTargets(state, player.id);
      const target = validTargets.find((t) => t.clanId === cmd.targetClan);
      if (!target) {
        throw new RuleError('영입할 수 없는 투자자 일족입니다.');
      }

      // Consume 3 Recruitment cards
      const usedIds = new Set(recruitCards.slice(0, RECRUIT_REQUIRED_COUNT).map((c) => c.id));
      for (let i = player.hand.length - 1; i >= 0; i--) {
        if (usedIds.has(player.hand[i].id)) {
          const [removed] = player.hand.splice(i, 1);
          state.discard.push(removed);
        }
      }
      player.stats.cardsPlayed += RECRUIT_REQUIRED_COUNT;

      pushLog(
        state,
        `💼 ${player.name}이(가) 고용 카드 3장으로 [${target.label}] 영입을 시도합니다!`,
        'info'
      );
      setSpeech(state, player.id, `${CLANS[target.clanId].short} 일족을 스카우트하겠다!`, 'info');

      startCardReaction(
        state,
        {
          cardType: CARD_TYPES.RECRUIT,
          actorId: player.id,
          actorName: player.name,
          targetClan: target.clanId,
          targetOwnerId: target.ownerId,
          targetLabel: target.label,
          title: `투자자 고용 (${CLANS[target.clanId].short})`,
          description: `${player.name}이(가) [${target.label}] 투자자 패를 영구 획득하려 합니다!`,
        },
        events
      );
      break;
    }

    case 'PLAY_STOP_CARD': {
      if (state.phase !== 'CARD_REACTION' || !state.pendingReaction) {
        throw new RuleError('정지 카드를 사용할 수 있는 반응 창이 열려 있지 않습니다.');
      }
      if (player.id === state.pendingReaction.actorId) {
        throw new RuleError('자신의 카드를 스스로 정지할 수 없습니다.');
      }
      const idx = player.hand.findIndex((c) => c.type === CARD_TYPES.STOP);
      if (idx === -1) throw new RuleError('정지(STOP) 카드를 보유하고 있지 않습니다.');

      const [card] = player.hand.splice(idx, 1);
      state.discard.push(card);
      player.stats.cardsPlayed += 1;
      player.stats.stopsPlayed += 1;

      state.pendingReaction.stoppedBy = player.id;
      resolveCardReaction(state, events);
      break;
    }

    case 'PASS_REACTION': {
      if (state.phase !== 'CARD_REACTION' || !state.pendingReaction) {
        throw new RuleError('진행 중인 카드 반응 창이 없습니다.');
      }
      const rx = state.pendingReaction;
      if (cmd.forceResolve) {
        resolveCardReaction(state, events);
        break;
      }
      if (!rx.passedBy.includes(player.id)) {
        rx.passedBy.push(player.id);
      }
      const allPassed = rx.pendingResponders.every((pid) => rx.passedBy.includes(pid));
      if (allPassed) {
        resolveCardReaction(state, events);
      }
      break;
    }

    case 'PASS_COUNTDOWN': {
      if (state.phase !== 'DEAL_COUNTDOWN' || !state.countdown) {
        throw new RuleError('진행 중인 거래 성사 카운트다운이 없습니다.');
      }
      if (cmd.forceResolve) {
        closeActiveDeal(state, events);
        break;
      }
      if (!state.countdown.confirmedBy.includes(player.id)) {
        state.countdown.confirmedBy.push(player.id);
      }
      const allConfirmed = state.countdown.pendingConfirmers.every((pid) =>
        state.countdown.confirmedBy.includes(pid)
      );
      if (allConfirmed) {
        closeActiveDeal(state, events);
      }
      break;
    }

    case 'ROLL_END_DIE': {
      if (state.phase !== 'END_ROLL' || !state.endRoll) {
        throw new RuleError('종료 판정 주사위 단계가 아닙니다.');
      }
      if (player.id !== state.endRoll.bossId) {
        throw new RuleError('거래를 성사시킨 보스만 종료 주사위를 굴릴 수 있습니다.');
      }
      const roll =
        cmd.forcedRoll >= 1 && cmd.forcedRoll <= 6
          ? cmd.forcedRoll
          : Math.floor(Math.random() * 6) + 1;
      state.lastDieRoll = roll;
      state.endRoll.rolled = roll;

      const ended = state.endRoll.endRolls.includes(roll);
      events.push({ type: 'END_DIE_ROLLED', playerId: player.id, roll, ended });

      if (ended) {
        finishGame(
          state,
          events,
          `종료 주사위 [${roll}] 출현! (종료 조건: ${state.endRoll.endRolls.join(', ')})`
        );
      } else {
        pushLog(
          state,
          `🎲 종료 주사위 [${roll}]! 게임이 계속 진행됩니다! (다음 거래 #${state.dealIndex + 1})`,
          'info'
        );
        state.endRoll = null;
        advanceTurn(state, events);
      }
      break;
    }

    default:
      throw new RuleError(`알 수 없는 명령입니다: ${cmd.type}`);
  }

  return { state, events };
}

/**
 * Create a sanitized per-player view (hides other players' hands & deck contents).
 */
export function getPlayerView(state, viewerId) {
  const currentDealTile = getCurrentDeal(state);
  const currentSpace = getSpace(state.dollarSpace);
  const viewer = state.players.find((p) => p.id === viewerId) || null;

  return {
    phase: state.phase,
    turnNumber: state.turnNumber,
    turnPlayerIndex: state.turnPlayerIndex,
    turnPlayerId: state.players[state.turnPlayerIndex]?.id || null,
    dollarSpace: state.dollarSpace,
    lastDieRoll: state.lastDieRoll,
    dealIndex: state.dealIndex,
    currentDealTile,
    currentSpace,
    closedSpaces: { ...state.closedSpaces },
    unownedPlacards: [...state.unownedPlacards],
    deckCount: state.deck.length,
    discardCount: state.discard.length,
    viewerId,
    myHand: viewer ? [...viewer.hand] : [],
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      isAI: p.isAI,
      aiLevel: p.aiLevel,
      avatar: p.avatar,
      personaTitle: p.persona?.title || null,
      personaStyle: p.persona?.style || null,
      money: p.money,
      placards: [...p.placards],
      handCount: p.hand.length,
      stats: { ...p.stats },
    })),
    activeDeal: state.activeDeal
      ? {
          ...state.activeDeal,
          tableClanCards: state.activeDeal.tableClanCards.map((e) => ({
            cardId: e.cardId,
            playerId: e.playerId,
            clanId: e.clanId,
          })),
          vacationingClans: [...state.activeDeal.vacationingClans],
          proposal: state.activeDeal.proposal
            ? {
                ...state.activeDeal.proposal,
                assignments: state.activeDeal.proposal.assignments.map((a) => ({ ...a })),
                split: { ...state.activeDeal.proposal.split },
                participantIds: [...state.activeDeal.proposal.participantIds],
                responses: Object.fromEntries(
                  Object.entries(state.activeDeal.proposal.responses).map(([k, v]) => [k, { ...v }])
                ),
              }
            : null,
        }
      : null,
    pendingReaction: state.pendingReaction
      ? {
          ...state.pendingReaction,
          pendingResponders: [...state.pendingReaction.pendingResponders],
          passedBy: [...state.pendingReaction.passedBy],
        }
      : null,
    countdown: state.countdown
      ? {
          ...state.countdown,
          pendingConfirmers: [...state.countdown.pendingConfirmers],
          confirmedBy: [...state.countdown.confirmedBy],
        }
      : null,
    pendingDiscard: state.pendingDiscard ? { ...state.pendingDiscard } : null,
    endRoll: state.endRoll ? { ...state.endRoll } : null,
    winnerIds: [...state.winnerIds],
    logs: state.logs.slice(0, 35),
    speeches: { ...state.speeches },
  };
}
