/**
 * I'm the Boss! (아임 더 보스) — Personality-Driven Negotiation AI
 * Evaluates deals, negotiates fair/greedy cuts, plays Clan/Boss/Travel/Recruit/Stop cards strategically.
 */

import {
  BOARD_SPACES,
  CARD_TYPES,
  CLAN_IDS,
  HAND_LIMIT,
  RECRUIT_REQUIRED_COUNT,
} from './constants.js';
import {
  getEligibleProvidersForClan,
  getValidRecruitTargets,
  getValidTravelTargets,
} from './engine.js';

function getLeaderId(state) {
  let maxM = -1;
  let leader = null;
  for (const p of state.players) {
    if (p.money > maxM) {
      maxM = p.money;
      leader = p.id;
    }
  }
  return leader;
}

function difficultyScale(level) {
  if (level === 'easy') return 0.7;
  if (level === 'hard') return 1.25;
  return 1.0;
}

/**
 * Evaluate whether a space can currently be filled (using placards + table clan cards + AI's own clan cards).
 * Returns { feasible, bestAssignments, neededFromOwnHand }
 */
function findBestAssignments(state, bossPlayer, spaceId, allowOwnClanCards = true) {
  const space = BOARD_SPACES[spaceId];
  const leaderId = getLeaderId(state);

  // Backtracking search over the 3-4 slots (super tiny search space: <= 16 combos)
  let bestSolution = null;
  let bestScore = -Infinity;

  function search(slotIdx, usedClans, chosen, ownHandCardsUsed) {
    if (slotIdx === space.slots.length) {
      // Score solution: prefer fewer external participants, prefer self, avoid leader
      const uniqueOthers = new Set(
        chosen.filter((c) => c.playerId !== bossPlayer.id).map((c) => c.playerId)
      );
      let score = 100 - uniqueOthers.size * 24 - ownHandCardsUsed.length * 6;
      if (uniqueOthers.has(leaderId) && leaderId !== bossPlayer.id) {
        score -= 12;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSolution = {
          assignments: chosen.map((c) => ({ ...c })),
          ownHandCardsUsed: [...ownHandCardsUsed],
          otherCount: uniqueOthers.size,
        };
      }
      return;
    }

    const allowedClans = space.slots[slotIdx];
    for (const clanId of allowedClans) {
      if (usedClans.has(clanId)) continue;

      const providers = getEligibleProvidersForClan(state, clanId);
      // Sort providers: self first, then non-leaders, then leaders
      providers.sort((a, b) => {
        if (a.playerId === bossPlayer.id) return -1;
        if (b.playerId === bossPlayer.id) return 1;
        if (a.playerId === leaderId) return 1;
        if (b.playerId === leaderId) return -1;
        return 0;
      });

      for (const pr of providers) {
        usedClans.add(clanId);
        chosen.push({
          slotIndex: slotIdx,
          clanId,
          playerId: pr.playerId,
          source: pr.source,
          cardId: pr.cardId || null,
        });
        search(slotIdx + 1, usedClans, chosen, ownHandCardsUsed);
        chosen.pop();
        usedClans.delete(clanId);
      }

      // Also check if AI holds a matching Clan card in hand that isn't on table yet
      if (allowOwnClanCards) {
        const handCard = bossPlayer.hand.find(
          (c) =>
            c.type === CARD_TYPES.CLAN &&
            c.clan === clanId &&
            !ownHandCardsUsed.includes(c.id)
        );
        const alreadySelfEligible = providers.some((pr) => pr.playerId === bossPlayer.id);
        if (handCard && !alreadySelfEligible) {
          usedClans.add(clanId);
          ownHandCardsUsed.push(handCard.id);
          chosen.push({
            slotIndex: slotIdx,
            clanId,
            playerId: bossPlayer.id,
            source: 'HAND_CLAN',
            cardId: handCard.id,
          });
          search(slotIdx + 1, usedClans, chosen, ownHandCardsUsed);
          chosen.pop();
          ownHandCardsUsed.pop();
          usedClans.delete(clanId);
        }
      }
    }
  }

  search(0, new Set(), [], []);
  return bestSolution;
}

/**
 * Compute fair & strategic money split for an AI Boss.
 */
function buildAISplit(state, bossPlayer, assignments, previousDemands = {}) {
  const deal = state.activeDeal;
  const totalPot = deal.totalPot;
  const greed = bossPlayer.persona?.greed || 1.0;

  const participantIds = [...new Set([bossPlayer.id, ...assignments.map((a) => a.playerId)])];
  const others = participantIds.filter((id) => id !== bossPlayer.id);

  if (others.length === 0) {
    return { [bossPlayer.id]: totalPot };
  }

  // Count slots contributed by each other player
  const slotWeight = {};
  for (const oid of others) {
    slotWeight[oid] = assignments.filter((a) => a.playerId === oid).length;
  }

  const totalUnits = participantIds.length;
  // Base boss share: slightly higher than equal share, adjusted by greed
  const baseEqual = totalPot / totalUnits;
  let desiredBossShare = Math.round(baseEqual * (1.1 + (greed - 1) * 0.45));
  desiredBossShare = Math.max(1, Math.min(totalPot - others.length, desiredBossShare));

  const split = {};
  let remaining = totalPot;

  // First try to satisfy reasonable demands or give fair share to others
  const totalOtherWeight = others.reduce((acc, id) => acc + slotWeight[id], 0);
  let assignedToOthers = 0;

  for (const oid of others) {
    const fair = Math.max(
      1,
      Math.round(((totalPot - desiredBossShare) * slotWeight[oid]) / totalOtherWeight)
    );
    const demanded = previousDemands[oid];
    let offer = fair;
    if (typeof demanded === 'number' && demanded > offer) {
      // Meet demand if Boss still gets at least 25% of pot (or >= 1)
      offer = Math.min(demanded, Math.max(fair, Math.floor(totalPot * 0.55)));
    }
    split[oid] = offer;
    assignedToOthers += offer;
  }

  // Ensure boss gets at least $1M (unless pot is tiny and boss must concede $0)
  while (assignedToOthers > totalPot - 1 && totalPot >= others.length + 1) {
    // Trim 1M from highest other offer > 1
    let maxOid = others[0];
    for (const oid of others) {
      if (split[oid] > split[maxOid]) maxOid = oid;
    }
    if (split[maxOid] <= 1) break;
    split[maxOid] -= 1;
    assignedToOthers -= 1;
  }

  // If still over totalPot (very small pot), trim until sum == totalPot
  while (assignedToOthers > totalPot) {
    let maxOid = others[0];
    for (const oid of others) {
      if (split[oid] > split[maxOid]) maxOid = oid;
    }
    if (split[maxOid] <= 0) break;
    split[maxOid] -= 1;
    assignedToOthers -= 1;
  }

  remaining = totalPot - assignedToOthers;
  split[bossPlayer.id] = remaining;

  return split;
}

/**
 * Determine if ANY AI player wants to act right now!
 * Returns a command `{ type, playerId, ... }` or `null` if waiting on human players.
 */
export function chooseNextAICommand(state) {
  if (!state || state.phase === 'GAME_OVER') return null;

  // 1. CARD_REACTION: AI holding STOP card decides whether to STOP or PASS
  if (state.phase === 'CARD_REACTION' && state.pendingReaction) {
    const rx = state.pendingReaction;
    for (const pid of rx.pendingResponders) {
      if (rx.passedBy.includes(pid)) continue;
      const ai = state.players.find((p) => p.id === pid);
      if (!ai || !ai.isAI) continue;
      return decideAIStop(state, ai, rx);
    }
    return null;
  }

  // 2. DEAL_COUNTDOWN: AI with Boss or Travel decides to interrupt or confirm
  if (state.phase === 'DEAL_COUNTDOWN' && state.countdown) {
    const cd = state.countdown;
    for (const pid of cd.pendingConfirmers) {
      if (cd.confirmedBy.includes(pid)) continue;
      const ai = state.players.find((p) => p.id === pid);
      if (!ai || !ai.isAI) continue;
      return decideAICountdownAction(state, ai);
    }
    return null;
  }

  // 3. DISCARD_EXCESS
  if (state.phase === 'DISCARD_EXCESS' && state.pendingDiscard) {
    const ai = state.players.find((p) => p.id === state.pendingDiscard.playerId);
    if (ai && ai.isAI) {
      return decideAIDiscard(state, ai);
    }
    return null;
  }

  // 4. END_ROLL
  if (state.phase === 'END_ROLL' && state.endRoll) {
    const ai = state.players.find((p) => p.id === state.endRoll.bossId);
    if (ai && ai.isAI) {
      return { type: 'ROLL_END_DIE', playerId: ai.id };
    }
    return null;
  }

  // 5. TURN_CHOICE & POST_ROLL
  if (state.phase === 'TURN_CHOICE' || state.phase === 'POST_ROLL') {
    const active = state.players[state.turnPlayerIndex];
    if (!active || !active.isAI) return null;

    // First: if AI holds 3 Recruitment cards, play them immediately!
    const recruits = active.hand.filter((c) => c.type === CARD_TYPES.RECRUIT);
    if (recruits.length >= RECRUIT_REQUIRED_COUNT) {
      const targets = getValidRecruitTargets(state, active.id);
      if (targets.length > 0) {
        const leaderId = getLeaderId(state);
        const preferred =
          targets.find((t) => t.ownerId === null) ||
          targets.find((t) => t.ownerId === leaderId) ||
          targets[0];
        return {
          type: 'PLAY_RECRUIT_SET',
          playerId: active.id,
          targetClan: preferred.clanId,
        };
      }
    }

    const spaceClosed = Boolean(state.closedSpaces[state.dollarSpace]);
    const solution = !spaceClosed
      ? findBestAssignments(state, active, state.dollarSpace, true)
      : null;

    if (state.phase === 'TURN_CHOICE') {
      const dealTile = state.dealIndex < 15 ? state.dealIndex : 14;
      const space = BOARD_SPACES[state.dollarSpace];
      const selfInvolved =
        solution &&
        solution.assignments.some((a) => a.playerId === active.id);

      // Start deal right here if open, feasible, and looks attractive (or late game)
      if (
        !spaceClosed &&
        solution &&
        (selfInvolved || space.shares >= 5 || dealTile >= 8) &&
        active.hand.length >= 4
      ) {
        return { type: 'START_DEAL', playerId: active.id };
      }
      return { type: 'ROLL_DIE', playerId: active.id };
    }

    // POST_ROLL
    const space = BOARD_SPACES[state.dollarSpace];
    const wantCards = active.hand.length <= 4 && space.shares <= 4 && state.dealIndex < 9;
    if (!solution || wantCards) {
      return { type: 'DRAW_CARDS', playerId: active.id };
    }
    return { type: 'START_DEAL', playerId: active.id };
  }

  // 6. NEGOTIATING
  if (state.phase === 'NEGOTIATING' && state.activeDeal) {
    const deal = state.activeDeal;
    const boss = state.players.find((p) => p.id === deal.bossId);

    // 6a. First, check if any participating AI needs to respond to an active proposal
    if (deal.proposal) {
      for (const pid of deal.proposal.participantIds) {
        if (pid === deal.bossId) continue;
        const resp = deal.proposal.responses[pid];
        if (!resp || resp.status !== 'PENDING') continue;
        const ai = state.players.find((p) => p.id === pid);
        if (ai && ai.isAI) {
          return decideAIProposalResponse(state, ai, deal);
        }
      }
    }

    // 6b. Check if an excluded AI wants to play a Clan card to jump into the deal!
    if (!deal.proposal || Object.values(deal.proposal.responses).some((r) => r.status === 'REJECTED')) {
      const space = BOARD_SPACES[deal.spaceId];
      const spaceClans = new Set(space.slots.flat());
      for (const ai of state.players) {
        if (!ai.isAI || ai.id === deal.bossId) continue;
        // Only jump in if not already providing a clan on this space
        const alreadyEligible = [...spaceClans].some((cid) =>
          getEligibleProvidersForClan(state, cid).some((pr) => pr.playerId === ai.id)
        );
        if (alreadyEligible) continue;
        const clanCard = ai.hand.find(
          (c) => c.type === CARD_TYPES.CLAN && spaceClans.has(c.clan)
        );
        if (clanCard && deal.totalPot >= 6 && Math.random() < 0.55) {
          return { type: 'PLAY_CLAN_CARD', playerId: ai.id, cardId: clanCard.id };
        }
      }
    }

    // 6c. If Boss is AI and there's no proposal yet, or someone rejected the previous proposal:
    if (boss && boss.isAI) {
      const hasRejection =
        deal.proposal &&
        Object.values(deal.proposal.responses).some((r) => r.status === 'REJECTED');

      if (!deal.proposal || hasRejection) {
        return decideAIBossNextMove(state, boss, deal);
      }
    }

    // 6d. If Boss is human (waiting for proposal), occasionally an AI with 3 Recruits might recruit
    for (const ai of state.players) {
      if (!ai.isAI) continue;
      const recruits = ai.hand.filter((c) => c.type === CARD_TYPES.RECRUIT);
      if (recruits.length >= RECRUIT_REQUIRED_COUNT) {
        const targets = getValidRecruitTargets(state, ai.id);
        if (targets.length > 0) {
          return {
            type: 'PLAY_RECRUIT_SET',
            playerId: ai.id,
            targetClan: targets[0].clanId,
          };
        }
      }
    }
  }

  return null;
}

function decideAIBossNextMove(state, boss, deal) {
  // Too many failed proposals -> abandon deal so AI doesn't loop forever
  if (deal.proposalSeq >= 5) {
    return { type: 'ABANDON_DEAL', playerId: boss.id };
  }

  // Gather previous demands from rejected responses
  const previousDemands = {};
  if (deal.proposal) {
    for (const [pid, r] of Object.entries(deal.proposal.responses)) {
      if (r.status === 'REJECTED') {
        const prevAmt = deal.proposal.split[pid] || 0;
        previousDemands[pid] = typeof r.demand === 'number' ? r.demand : prevAmt + 1;
      }
    }
  }

  const solution = findBestAssignments(state, boss, deal.spaceId, true);
  if (!solution) {
    return { type: 'ABANDON_DEAL', playerId: boss.id };
  }

  // If the best solution requires playing a Clan card from Boss's own hand first, play it now!
  if (solution.ownHandCardsUsed.length > 0) {
    return {
      type: 'PLAY_CLAN_CARD',
      playerId: boss.id,
      cardId: solution.ownHandCardsUsed[0],
    };
  }

  const cleanAssignments = solution.assignments.map((a) => ({
    slotIndex: a.slotIndex,
    clanId: a.clanId,
    playerId: a.playerId,
    source: a.source,
    cardId: a.cardId,
  }));

  const split = buildAISplit(state, boss, cleanAssignments, previousDemands);

  // If Boss gets $0 on a big deal and has already tried twice, abandon instead of donating everything
  if ((split[boss.id] || 0) <= 0 && deal.totalPot >= 6 && deal.proposalSeq >= 2) {
    return { type: 'ABANDON_DEAL', playerId: boss.id };
  }

  return {
    type: 'PROPOSE_DEAL',
    playerId: boss.id,
    assignments: cleanAssignments,
    split,
  };
}

function decideAIProposalResponse(state, ai, deal) {
  const prop = deal.proposal;
  const offer = prop.split[ai.id] || 0;
  const bossOffer = prop.split[deal.bossId] || 0;
  const totalPot = deal.totalPot;
  const numParticipants = prop.participantIds.length;
  const greed = ai.persona?.greed || 1.0;
  const scale = difficultyScale(ai.aiLevel);

  // Count how many slots this AI fills & whether they have a monopoly on any of them
  const mySlots = prop.assignments.filter((a) => a.playerId === ai.id);
  const space = BOARD_SPACES[deal.spaceId];
  let hasMonopoly = false;
  for (const s of mySlots) {
    const allowedClans = space.slots[s.slotIndex];
    const alternatives = allowedClans
      .flatMap((cid) => getEligibleProvidersForClan(state, cid))
      .filter((pr) => pr.playerId !== ai.id);
    if (alternatives.length === 0) hasMonopoly = true;
  }

  // Calculate reservation price (minimum acceptable cut)
  const fairShare = totalPot / numParticipants;
  let minAccept = Math.floor(fairShare * (0.72 + (greed - 1) * 0.45 * scale));
  if (hasMonopoly && totalPot >= 6) {
    minAccept = Math.max(minAccept, Math.floor(fairShare * 0.85));
  }
  if (mySlots.length >= 2) {
    minAccept = Math.max(minAccept, Math.ceil(fairShare * 1.15));
  }
  // Never demand more than totalPot - 1 unless pot is tiny
  minAccept = Math.max(1, Math.min(totalPot - 1, minAccept));
  if (totalPot <= numParticipants) {
    minAccept = Math.min(1, offer);
  }

  // If this is already a later counter round, soften demands slightly so deals actually close!
  if (deal.proposalSeq >= 3) {
    minAccept = Math.max(1, minAccept - 1);
  }

  // Don't accept $0 unless totalPot is literally tiny
  if (offer === 0 && totalPot >= numParticipants) {
    return {
      type: 'RESPOND_PROPOSAL',
      playerId: ai.id,
      decision: 'COUNTER',
      demand: Math.max(1, minAccept),
    };
  }

  if (offer >= minAccept || (offer >= bossOffer && offer >= 1)) {
    return { type: 'RESPOND_PROPOSAL', playerId: ai.id, decision: 'ACCEPT' };
  }

  return {
    type: 'RESPOND_PROPOSAL',
    playerId: ai.id,
    decision: 'COUNTER',
    demand: Math.min(totalPot - 1, Math.max(offer + 1, minAccept)),
  };
}

function decideAICountdownAction(state, ai) {
  const deal = state.activeDeal;
  const prop = deal.proposal;
  const myCut = prop.split[ai.id] || 0;
  const bossCut = prop.split[deal.bossId] || 0;
  const leaderId = getLeaderId(state);
  const aggression = (ai.persona?.aggression || 0.6) * difficultyScale(ai.aiLevel);

  // If AI is already getting a great cut, just let it close!
  const fairCut = deal.totalPot / Math.max(1, prop.participantIds.length);
  if (myCut >= fairCut * 0.9 && deal.bossId !== leaderId) {
    return { type: 'PASS_COUNTDOWN', playerId: ai.id };
  }

  // Consider playing BOSS card to hijack big deals when excluded or underpaid!
  const bossCard = ai.hand.find((c) => c.type === CARD_TYPES.BOSS);
  const canHijack =
    bossCard &&
    deal.bossId !== ai.id &&
    deal.bossHistory.length < 3 &&
    deal.totalPot >= 8 &&
    myCut < fairCut * 0.6;

  if (canHijack && Math.random() < Math.min(0.85, aggression * (deal.totalPot / 14))) {
    return { type: 'PLAY_BOSS_CARD', playerId: ai.id, cardId: bossCard.id };
  }

  // Consider playing TRAVEL card to sabotage a deal AI is excluded from (especially if leader profits!)
  if (myCut === 0 && deal.totalPot >= 8) {
    const travelCards = ai.hand.filter((c) => c.type === CARD_TYPES.TRAVEL);
    for (const tc of travelCards) {
      const targets = getValidTravelTargets(state, tc.clan);
      // Prefer targeting someone actually in the proposal (ideally Boss or Leader)
      const activeTarget = targets.find((t) =>
        prop.assignments.some((a) => {
          const k = a.source === 'PLACARD' ? `PLACARD:${a.clanId}` : `CARD:${a.cardId}`;
          return k === t.targetKey && a.playerId !== ai.id;
        })
      );
      if (
        activeTarget &&
        (bossCut >= 5 || prop.participantIds.includes(leaderId)) &&
        Math.random() < Math.min(0.75, aggression * 0.75)
      ) {
        return {
          type: 'PLAY_TRAVEL_CARD',
          playerId: ai.id,
          cardId: tc.id,
          targetKey: activeTarget.targetKey,
        };
      }
    }
  }

  return { type: 'PASS_COUNTDOWN', playerId: ai.id };
}

function decideAIStop(state, ai, rx) {
  const deal = state.activeDeal;
  const leaderId = getLeaderId(state);
  const stopBias = (ai.persona?.stopThreshold || 0.6) * difficultyScale(ai.aiLevel);

  let shouldStop = false;

  if (rx.cardType === CARD_TYPES.BOSS) {
    // Always strongly defend own Boss seat or a deal where AI gets a nice payout
    if (deal && deal.bossId === ai.id && deal.totalPot >= 8) {
      shouldStop = Math.random() < Math.min(0.92, stopBias + 0.25);
    } else if (
      deal?.proposal &&
      (deal.proposal.split[ai.id] || 0) >= 4 &&
      rx.actorId === leaderId
    ) {
      shouldStop = Math.random() < stopBias;
    }
  } else if (rx.cardType === CARD_TYPES.TRAVEL) {
    // Defend own investor being sent on vacation!
    if (rx.targetOwnerId === ai.id && deal && deal.totalPot >= 6) {
      shouldStop = Math.random() < Math.min(0.9, stopBias + 0.2);
    } else if (deal && deal.bossId === ai.id && deal.totalPot >= 10) {
      shouldStop = Math.random() < stopBias;
    }
  } else if (rx.cardType === CARD_TYPES.RECRUIT) {
    // Definitely stop if someone tries to steal AI's own placard!
    if (rx.targetOwnerId === ai.id) {
      shouldStop = true;
    } else if (rx.actorId === leaderId && Math.random() < stopBias * 0.7) {
      shouldStop = true;
    }
  }

  if (shouldStop) {
    return { type: 'PLAY_STOP_CARD', playerId: ai.id };
  }
  return { type: 'PASS_REACTION', playerId: ai.id };
}

function decideAIDiscard(state, ai) {
  const needed = ai.hand.length - HAND_LIMIT;
  // Rank cards by value (keep STOP > BOSS > RECRUIT(if >=2) > TRAVEL(ANY) > TRAVEL > CLAN)
  const recruitCount = ai.hand.filter((c) => c.type === CARD_TYPES.RECRUIT).length;

  const scored = ai.hand.map((card) => {
    let val = 10;
    if (card.type === CARD_TYPES.STOP) val = 95;
    else if (card.type === CARD_TYPES.BOSS) val = 85;
    else if (card.type === CARD_TYPES.RECRUIT) val = recruitCount >= 2 ? 80 : 35;
    else if (card.type === CARD_TYPES.TRAVEL) val = card.clan === 'ANY' ? 75 : 55;
    else if (card.type === CARD_TYPES.CLAN) {
      // Clan cards for clans AI already owns as placard are much less useful
      val = ai.placards.includes(card.clan) ? 12 : 42;
    }
    return { id: card.id, val };
  });

  scored.sort((a, b) => a.val - b.val);
  return {
    type: 'DISCARD_CARDS',
    playerId: ai.id,
    cardIds: scored.slice(0, needed).map((s) => s.id),
  };
}
