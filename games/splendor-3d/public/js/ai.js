/**
 * Splendor AI Strategist (Client JS — respects Section 12: uses ONLY public view!)
 * Supports 3 difficulty levels: 'easy' (입문), 'medium' (전략가), 'hard' (마스터)
 */

import { CARDS_BY_ID, COLORS, NOBLES_BY_ID, TOKENS } from './data.js';
import { computeCardNeed, computeDefaultPayment, emptyWallet, getTokenTotal } from './engine.js';

function nobleAffinity(view, bonuses, color) {
  let score = 0;
  for (const nid of view.marketNobles) {
    const req = NOBLES_BY_ID[nid].requirement;
    const rem = Math.max(0, req[color] - bonuses[color]);
    if (rem > 0) {
      const totalRem = COLORS.reduce((s, c) => s + Math.max(0, req[c] - bonuses[c]), 0);
      score += 4.5 / Math.max(1, totalRem);
    }
  }
  return score;
}

function cardMissingCost(player, cardId) {
  const need = computeCardNeed(player, cardId);
  let missing = 0;
  const deficit = {};
  for (const c of COLORS) {
    const d = Math.max(0, need[c] - player.tokens[c]);
    deficit[c] = d;
    missing += d;
  }
  const effectiveMissing = Math.max(0, missing - player.tokens.gold);
  return { need, deficit, missing, effectiveMissing };
}

function scoreCardToBuy(view, player, cardId, level) {
  const card = CARDS_BY_ID[cardId];
  const pay = computeDefaultPayment(player, cardId);
  const totalPaid = getTokenTotal(pay);
  const bonuses = player.bonuses;
  const nextPrestige = player.prestige + card.points;

  let score = 0;
  // Huge boost for reaching/crossing 15 points!
  if (nextPrestige >= 15) score += 80 + nextPrestige * 4;

  // Prestige points value scales up in mid/late game
  const stageWeight = player.prestige >= 8 ? 11 : player.ownedCards.length >= 5 ? 8.5 : 5.5;
  score += card.points * stageWeight;

  // Permanent engine bonus value (higher early game)
  const engineWeight = Math.max(1.5, 7.0 - player.ownedCards.length * 0.45);
  score += engineWeight;

  // Noble progress value
  score += nobleAffinity(view, bonuses, card.bonus) * (level === 'hard' ? 4.2 : 2.6);

  // Check if buying immediately unlocks a noble!
  const nextBonuses = { ...bonuses, [card.bonus]: bonuses[card.bonus] + 1 };
  for (const nid of view.marketNobles) {
    const req = NOBLES_BY_ID[nid].requirement;
    if (COLORS.every((c) => nextBonuses[c] >= req[c])) {
      score += 28;
      if (nextPrestige + 3 >= 15) score += 60;
      break;
    }
  }

  // Cost efficiency (prefer cheaper buys & saving gold)
  score -= totalPaid * 0.75;
  score -= pay.gold * 1.1;

  if (level === 'easy') {
    score += (Math.random() - 0.5) * 14;
  } else if (level === 'medium') {
    score += (Math.random() - 0.5) * 3.5;
  }
  return score;
}

function getAllVisibleTargetCards(view, player) {
  const list = [];
  for (const r of player.reserved) {
    if (r.cardId) list.push({ source: 'reserved', cardId: r.cardId, tier: r.tier, slot: null });
  }
  for (const tier of [1, 2, 3]) {
    const row = view.market[String(tier)];
    row.forEach((cid, slot) => {
      if (cid) list.push({ source: 'market', cardId: cid, tier, slot });
    });
  }
  return list;
}

export function chooseAICommand(view, playerId, level = 'medium') {
  const player = view.players.find((p) => p.id === playerId);
  const base = { playerId, version: view.version, commandId: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` };

  // Phase 1: RETURN excess tokens
  if (view.phase === 'RETURN') {
    const excess = getTokenTotal(player.tokens) - 10;
    const ret = emptyWallet();
    const targets = getAllVisibleTargetCards(view, player)
      .map((t) => ({ ...t, info: cardMissingCost(player, t.cardId) }))
      .sort((a, b) => a.info.effectiveMissing - b.info.effectiveMissing)
      .slice(0, 3);

    const colorPriority = {};
    for (const c of COLORS) {
      colorPriority[c] = targets.reduce((s, t) => s + (t.info.need[c] || 0), 0);
    }

    const tempTokens = { ...player.tokens };
    for (let i = 0; i < excess; i++) {
      // Return least-needed normal token first; only return gold if forced
      const normalCandidates = COLORS.filter((c) => tempTokens[c] > 0);
      if (normalCandidates.length > 0) {
        normalCandidates.sort((a, b) => colorPriority[a] - colorPriority[b] || tempTokens[b] - tempTokens[a]);
        const pick = normalCandidates[0];
        tempTokens[pick] -= 1;
        ret[pick] += 1;
      } else {
        tempTokens.gold -= 1;
        ret.gold += 1;
      }
    }
    return { ...base, type: 'RETURN_TOKENS', tokens: ret };
  }

  // Phase 2: CHOOSE NOBLE
  if (view.phase === 'NOBLE') {
    const pick = view.eligibleNobles[0];
    return { ...base, type: 'CHOOSE_NOBLE', nobleId: pick };
  }

  // Phase 3: ACTION
  const candidates = getAllVisibleTargetCards(view, player);
  const buyable = candidates
    .map((c) => ({ ...c, pay: computeDefaultPayment(player, c.cardId) }))
    .filter((c) => c.pay !== null);

  if (buyable.length > 0) {
    buyable.sort((a, b) => scoreCardToBuy(view, player, b.cardId, level) - scoreCardToBuy(view, player, a.cardId, level));
    const best = buyable[0];
    const bestScore = scoreCardToBuy(view, player, best.cardId, level);
    // In hard mode, sometimes skip a 0-point junk card late game if we can afford a huge card next turn
    const skipJunk = level === 'hard' && CARDS_BY_ID[best.cardId].points === 0 && player.prestige >= 11 && bestScore < 4;
    if (!skipJunk) {
      if (best.source === 'reserved') {
        return { ...base, type: 'BUY_RESERVED', cardId: best.cardId, payment: best.pay };
      }
      return { ...base, type: 'BUY_MARKET', tier: best.tier, slot: best.slot, payment: best.pay };
    }
  }

  // Evaluate desired gem colors based on best reachable cards
  const scoredTargets = candidates
    .map((c) => {
      const card = CARDS_BY_ID[c.cardId];
      const info = cardMissingCost(player, c.cardId);
      const desirability =
        (card.points * 3.8 + 2.8 + nobleAffinity(view, player.bonuses, card.bonus) * 2.5) /
        Math.pow(Math.max(1, info.effectiveMissing), 1.35);
      return { ...c, card, info, desirability };
    })
    .sort((a, b) => b.desirability - a.desirability);

  const topTargets = scoredTargets.slice(0, 4);
  const colorWeights = { white: 0.1, blue: 0.1, green: 0.1, red: 0.1, black: 0.1 };
  topTargets.forEach((t, idx) => {
    const rankFactor = idx === 0 ? 3.2 : idx === 1 ? 1.8 : 1.0;
    for (const c of COLORS) {
      if (t.info.deficit[c] > 0) {
        colorWeights[c] += t.info.deficit[c] * rankFactor * (1 + t.card.points * 0.35);
      }
    }
  });

  // Tactical Reserve (in medium/hard): if a top-priority high-point card is 1-2 gems away and gold is available
  const tokenTotal = getTokenTotal(player.tokens);
  if (
    level !== 'easy' &&
    player.reservedCount < 3 &&
    view.supply.gold > 0 &&
    tokenTotal <= 9 &&
    topTargets.length > 0
  ) {
    const primary = topTargets[0];
    if (
      primary.source === 'market' &&
      primary.card.points >= 2 &&
      primary.info.effectiveMissing <= 2 &&
      (level === 'hard' || Math.random() < 0.45)
    ) {
      return { ...base, type: 'RESERVE_MARKET', tier: primary.tier, slot: primary.slot };
    }
  }

  // Check TAKE_DOUBLE if one color is strongly needed and supply >= 4
  const doubleCandidates = COLORS.filter((c) => view.supply[c] >= 4).sort(
    (a, b) => colorWeights[b] - colorWeights[a]
  );
  const availableColors = COLORS.filter((c) => view.supply[c] > 0).sort(
    (a, b) => colorWeights[b] - colorWeights[a]
  );

  if (doubleCandidates.length > 0 && tokenTotal <= 8) {
    const topC = doubleCandidates[0];
    const primaryDeficit = topTargets[0]?.info.deficit[topC] || 0;
    const distinctSum = availableColors.slice(0, 3).reduce((s, c) => s + colorWeights[c], 0);
    if (primaryDeficit >= 2 && colorWeights[topC] * 1.9 >= distinctSum) {
      return { ...base, type: 'TAKE_DOUBLE', color: topC };
    }
  }

  // Standard TAKE_DISTINCT (up to 3 colors)
  if (availableColors.length > 0) {
    const count = Math.min(3, availableColors.length);
    const chosen = availableColors.slice(0, count);
    if (level === 'easy' && availableColors.length > 3 && Math.random() < 0.35) {
      // Slight randomness for easy AI
      const shuffled = [...availableColors].sort(() => Math.random() - 0.5);
      return { ...base, type: 'TAKE_DISTINCT', colors: shuffled.slice(0, count) };
    }
    return { ...base, type: 'TAKE_DISTINCT', colors: chosen };
  }

  // Fallback: Reserve any available card or deck
  if (player.reservedCount < 3) {
    for (const tier of [1, 2, 3]) {
      const slot = view.market[String(tier)].findIndex((cid) => cid !== null);
      if (slot !== -1) return { ...base, type: 'RESERVE_MARKET', tier, slot };
      if ((view.deckCounts[String(tier)] || 0) > 0) return { ...base, type: 'RESERVE_DECK', tier };
    }
  }

  return { ...base, type: 'FORCE_PASS' };
}
