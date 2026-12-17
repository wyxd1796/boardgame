// Deterministic Arkham-LCG Rules Engine (Pure, IO-free, Serializable Frames & Hidden-Info Projection)
import {
  SCHEMA_VERSION,
  ERROR_CODES,
  DomainError,
  refKey,
  sha256Canonical,
  createRngState,
  nextRngInt,
  deterministicShuffle,
  deepClone,
  ALLOWED_DSL_OPS,
} from '../../contracts/index.js';
import { getRuleProfile } from '../profiles/index.js';
import { createBudget, consumeBudget, evalExpr } from './dsl.js';

function nextId(state, prefix) {
  state._id_seq = (state._id_seq || 0) + 1;
  return `${prefix}_${String(state._id_seq).padStart(4, '0')}`;
}

function getCardDef(state, registry, lock, instanceOrRef) {
  const ref = instanceOrRef.definition_ref || instanceOrRef;
  return registry.resolve(lock, ref);
}

function getActiveFace(cardDef, faceId) {
  return cardDef.faces.find((f) => f.face_id === faceId) || cardDef.faces[0];
}

function emitEvent(state, staged, causationId, txId, type, payload, visibility = 'public', visibleTo = null) {
  state._event_seq = (state._event_seq || 0) + 1;
  const ev = {
    event_id: `ev_${String(state._event_seq).padStart(5, '0')}`,
    sequence: state._event_seq,
    transaction_id: txId,
    causation_id: causationId,
    type,
    payload,
    visibility, // 'public' | 'private'
    visible_to: visibleTo, // array of player IDs if private
    rules_context: { profile: state.profile.id, revision: state.profile.revision },
  };
  staged.push(ev);
  state.event_log.push(ev);
  return ev;
}

function createCardInstance(state, defRef, { face_id = 'front', owner_id = null, controller_id = null, zone_id, location_node_id = null, visibility = 'hidden' } = {}) {
  const id = nextId(state, 'ci');
  const inst = {
    instance_id: id,
    definition_ref: { id: defRef.id, revision: defRef.revision },
    face_id,
    owner_id,
    controller_id: controller_id ?? owner_id,
    zone_id,
    exhausted: false,
    counters: {},
    damage: 0,
    horror: 0,
    attached_to: null,
    engaged_with: null,
    location_node_id,
    visibility,
  };
  state.card_instances[id] = inst;
  if (zone_id) {
    if (!state.zones[zone_id]) state.zones[zone_id] = [];
    state.zones[zone_id].push(id);
  }
  return inst;
}

function moveCardToZone(state, instanceId, targetZoneId, { position = 'top', location_node_id = null, engaged_with = null, attached_to = null, visibility = null } = {}) {
  const inst = state.card_instances[instanceId];
  if (!inst) return;
  const oldZone = inst.zone_id;
  if (oldZone && state.zones[oldZone]) {
    state.zones[oldZone] = state.zones[oldZone].filter((id) => id !== instanceId);
  }
  if (!state.zones[targetZoneId]) state.zones[targetZoneId] = [];
  if (position === 'bottom') {
    state.zones[targetZoneId].push(instanceId);
  } else {
    state.zones[targetZoneId].unshift(instanceId);
  }
  inst.zone_id = targetZoneId;
  inst.location_node_id = location_node_id;
  inst.engaged_with = engaged_with;
  inst.attached_to = attached_to;
  if (visibility !== null) inst.visibility = visibility;
}

function getEffectiveStat(state, registry, lock, invId, stat, actionContext = null) {
  const inv = state.investigators[invId];
  let val = inv.base_stats[stat] ?? 0;

  // Passive modifiers from assets in play & treacheries in threat area
  const zonesToCheck = [`play:${invId}`, `threat:${invId}`];
  for (const zid of zonesToCheck) {
    for (const cid of state.zones[zid] || []) {
      const ci = state.card_instances[cid];
      if (!ci) continue;
      const def = getCardDef(state, registry, lock, ci);
      const face = getActiveFace(def, ci.face_id);
      for (const mod of face.passive_modifiers || []) {
        if (mod.stat !== stat) continue;
        if (mod.when_action && mod.when_action !== actionContext) continue;
        val += mod.delta;
      }
    }
  }

  // Active temporary modifier instances
  for (const mod of Object.values(state.modifier_instances || {})) {
    if (mod.target_id && mod.target_id !== invId) continue;
    if (mod.stat === stat) val += mod.delta;
  }

  return Math.max(0, val);
}

function getLocationEnemies(state, nodeId) {
  return Object.values(state.card_instances).filter(
    (ci) => ci.zone_id === `location:${nodeId}` || (ci.engaged_with && state.investigators[ci.engaged_with]?.location_node_id === nodeId && ci.zone_id?.startsWith('threat:'))
  );
}

function getEngagedEnemies(state, registry, lock, invId, { readyOnly = false } = {}) {
  const threatZone = state.zones[`threat:${invId}`] || [];
  const res = [];
  for (const cid of threatZone) {
    const ci = state.card_instances[cid];
    if (!ci) continue;
    const def = getCardDef(state, registry, lock, ci);
    if (def.card_type !== 'enemy') continue;
    if (readyOnly && ci.exhausted) continue;
    res.push(ci);
  }
  return res;
}

function getConnectedNodes(state, fromNodeId) {
  const result = [];
  for (const edge of state.map_edges || []) {
    if (edge.from === fromNodeId) result.push(edge.to);
    else if (edge.direction === 'both' && edge.to === fromNodeId) result.push(edge.from);
  }
  return [...new Set(result)];
}

function findShortestNextStep(state, startNode, targetNodes) {
  if (targetNodes.includes(startNode)) return null;
  const queue = [[startNode]];
  const visited = new Set([startNode]);
  while (queue.length > 0) {
    const path = queue.shift();
    const last = path[path.length - 1];
    for (const next of getConnectedNodes(state, last)) {
      if (visited.has(next)) continue;
      const newPath = [...path, next];
      if (targetNodes.includes(next)) {
        return newPath[1];
      }
      visited.add(next);
      queue.push(newPath);
    }
  }
  return null;
}

function evaluateDynamicValue(valOrExpr, state, actor = null, budget = createBudget()) {
  if (typeof valOrExpr === 'number') return valOrExpr;
  if (valOrExpr && typeof valOrExpr === 'object') {
    return Number(evalExpr(valOrExpr, { state, actor }, budget));
  }
  return 0;
}

function getTotalDoomInPlay(state) {
  let total = 0;
  for (const ci of Object.values(state.card_instances)) {
    if (
      ci.zone_id === 'agenda_active' ||
      ci.zone_id?.startsWith('play:') ||
      ci.zone_id?.startsWith('threat:') ||
      ci.zone_id?.startsWith('location:')
    ) {
      total += ci.counters?.doom || 0;
    }
  }
  return total;
}

function clearAllDoomInPlay(state) {
  for (const ci of Object.values(state.card_instances)) {
    if (ci.counters?.doom) {
      ci.counters.doom = 0;
    }
  }
}

function getActiveInvestigatorIds(state) {
  return Object.keys(state.investigators).filter((id) => state.investigators[id].status === 'active');
}

function ensureValidLeadInvestigator(state, staged, causationId, txId) {
  const lead = state.investigators[state.lead_investigator_id];
  if (lead && lead.status === 'active') return;
  const active = getActiveInvestigatorIds(state);
  if (active.length > 0) {
    const oldLead = state.lead_investigator_id;
    state.lead_investigator_id = active[0];
    emitEvent(state, staged, causationId, txId, 'LeadInvestigatorChanged', {
      previous_lead_id: oldLead,
      new_lead_id: active[0],
    });
  }
}

function checkResolutionRules(state, registry, lock, staged, causationId, txId, budget) {
  if (state.status === 'completed') return true;
  const scenario = registry.resolve(lock, state.scenario_ref);
  const sortedRules = [...(scenario.resolution_rules || [])].sort((a, b) => a.priority - b.priority);
  for (const rule of sortedRules) {
    if (evalExpr(rule.condition, { state }, budget)) {
      finalizeScenario(state, registry, lock, staged, causationId, txId, rule.resolution_id, rule.xp_bonus ?? 0);
      return true;
    }
  }
  return false;
}

function finalizeScenario(state, registry, lock, staged, causationId, txId, resolutionId, xpBonus = null) {
  if (state.status === 'completed') return;
  const scenario = registry.resolve(lock, state.scenario_ref);
  const declared = scenario.result_contract?.outcomes || [];
  if (!declared.includes(resolutionId)) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Undeclared resolution_id: ${resolutionId}`);
  }
  const matchedRule = (scenario.resolution_rules || []).find((r) => r.resolution_id === resolutionId);
  const finalXpBonus = xpBonus !== null ? xpBonus : (matchedRule?.xp_bonus ?? 0);

  // Move cleared Victory locations into victory_display
  for (const loc of Object.values(state.locations)) {
    if (!loc.revealed || loc.clues > 0) continue;
    const locCi = state.card_instances[loc.card_instance_id];
    const def = getCardDef(state, registry, lock, locCi);
    const face = getActiveFace(def, 'revealed');
    if ((face.victory_points || 0) > 0 && !state.zones.victory_display.includes(locCi.instance_id)) {
      state.zones.victory_display.push(locCi.instance_id);
    }
  }

  state.status = 'completed';
  state.pending_choice = null;
  state.active_test = null;
  state.execution_frames = [];
  state.resolution = {
    resolution_id: resolutionId,
    xp_bonus: finalXpBonus,
    completed_round: state.round,
    completed_phase: state.phase,
  };
  emitEvent(state, staged, causationId, txId, 'ScenarioResolved', {
    resolution_id: resolutionId,
    xp_bonus: finalXpBonus,
  });
}

function revealLocation(state, registry, lock, nodeId, staged, causationId, txId, budget) {
  const loc = state.locations[nodeId];
  if (!loc || loc.revealed) return;
  const ci = state.card_instances[loc.card_instance_id];
  const def = getCardDef(state, registry, lock, ci);
  const revFace = getActiveFace(def, 'revealed');
  ci.face_id = 'revealed';
  ci.visibility = 'public';
  loc.revealed = true;
  loc.shroud = revFace.shroud ?? 0;
  const clues = evaluateDynamicValue(revFace.clue_value ?? 0, state, null, budget);
  loc.clues = clues;
  emitEvent(state, staged, causationId, txId, 'LocationRevealed', {
    node_id: nodeId,
    shroud: loc.shroud,
    clues,
  });
}

function drawPlayerCard(state, registry, lock, invId, staged, causationId, txId, budget, { skipWeakness = false } = {}) {
  const inv = state.investigators[invId];
  if (!inv || inv.status !== 'active') return null;

  const deckZone = `deck:${invId}`;
  const discardZone = `discard:${invId}`;
  const handZone = `hand:${invId}`;

  if ((state.zones[deckZone]?.length || 0) === 0) {
    if ((state.zones[discardZone]?.length || 0) === 0) return null;
    // Reshuffle discard into deck and take 1 direct horror (official rule)
    const reshuffled = deterministicShuffle(state.zones[discardZone], state.rng);
    state.zones[deckZone] = reshuffled;
    state.zones[discardZone] = [];
    for (const cid of reshuffled) {
      state.card_instances[cid].zone_id = deckZone;
      state.card_instances[cid].visibility = 'hidden';
    }
    emitEvent(state, staged, causationId, txId, 'DeckReshuffled', { investigator_id: invId });
    applyDamageOrHorror(state, registry, lock, invId, { damage: 0, horror: 1, direct: true }, staged, causationId, txId, budget);
    if (inv.status !== 'active') return null;
  }

  const drawnId = state.zones[deckZone][0];
  if (!drawnId) return null;
  const ci = state.card_instances[drawnId];
  const def = getCardDef(state, registry, lock, ci);
  const isWeakness = (def.subtypes || []).includes('weakness');

  if (isWeakness && skipWeakness) {
    // Opening hand rule: set weakness aside temporarily, draw replacement, shuffle weakness back
    moveCardToZone(state, drawnId, `set_aside_opening:${invId}`, { visibility: 'owner' });
    const replacement = drawPlayerCard(state, registry, lock, invId, staged, causationId, txId, budget, { skipWeakness: true });
    return replacement;
  }

  moveCardToZone(state, drawnId, handZone, { visibility: 'owner' });
  emitEvent(
    state,
    staged,
    causationId,
    txId,
    'CardMoved',
    { investigator_id: invId, instance_id: drawnId, card_id: def.id, from: deckZone, to: handZone },
    'private',
    [inv.owner_player_id]
  );

  // If weakness with revelation_effects, resolve immediately!
  const face = getActiveFace(def, ci.face_id);
  if (isWeakness && face.revelation_effects?.length) {
    moveCardToZone(state, drawnId, discardZone, { visibility: 'public' });
    emitEvent(state, staged, causationId, txId, 'WeaknessRevealed', {
      investigator_id: invId,
      instance_id: drawnId,
      card_id: def.id,
    });
    executeEffects(state, registry, lock, face.revelation_effects, { actor: invId, source_instance_id: drawnId }, staged, causationId, txId, budget);
  }

  return drawnId;
}

function getEligibleSoakAssets(state, registry, lock, invId, { damage = 0, horror = 0 }) {
  const result = [];
  for (const cid of state.zones[`play:${invId}`] || []) {
    const ci = state.card_instances[cid];
    if (!ci) continue;
    const def = getCardDef(state, registry, lock, ci);
    const face = getActiveFace(def, ci.face_id);
    const remHealth = face.health != null ? Math.max(0, face.health - ci.damage) : 0;
    const remSanity = face.sanity != null ? Math.max(0, face.sanity - ci.horror) : 0;
    if ((damage > 0 && remHealth > 0) || (horror > 0 && remSanity > 0)) {
      result.push({
        instance_id: cid,
        card_id: def.id,
        remaining_health: remHealth,
        remaining_sanity: remSanity,
      });
    }
  }
  return result;
}

function eliminateInvestigator(state, registry, lock, invId, reason, staged, causationId, txId, budget) {
  const inv = state.investigators[invId];
  if (!inv || inv.status !== 'active') return;
  inv.status = reason === 'resigned' ? 'resigned' : 'defeated';
  inv.defeat_reason = reason; // 'damage' | 'horror' | 'both' | 'resigned'

  // Drop clues at current location
  if (inv.clues > 0 && state.locations[inv.location_node_id]) {
    state.locations[inv.location_node_id].clues += inv.clues;
    inv.clues = 0;
  }

  // Disengage enemies to location
  const threatCards = [...(state.zones[`threat:${invId}`] || [])];
  for (const cid of threatCards) {
    const ci = state.card_instances[cid];
    const def = getCardDef(state, registry, lock, ci);
    if (def.card_type === 'enemy') {
      moveCardToZone(state, cid, `location:${inv.location_node_id}`, {
        location_node_id: inv.location_node_id,
        engaged_with: null,
        visibility: 'public',
      });
    } else {
      moveCardToZone(state, cid, 'encounter_discard', { visibility: 'public' });
    }
  }

  emitEvent(state, staged, causationId, txId, 'InvestigatorEliminated', {
    investigator_id: invId,
    status: inv.status,
    reason,
  });

  const wasActiveTurn = state.active_investigator_id === invId;
  if (wasActiveTurn) {
    inv.turn_completed = true;
    inv.actions_remaining = 0;
    state.active_investigator_id = null;
  }

  ensureValidLeadInvestigator(state, staged, causationId, txId);
  const ended = checkResolutionRules(state, registry, lock, staged, causationId, txId, budget);
  if (!ended && wasActiveTurn && state.phase === 'investigation' && state.status === 'running') {
    beginNextInvestigationTurn(state, registry, lock, staged, causationId, txId, budget);
  }
}

function applyDirectDamageToInvestigator(state, registry, lock, invId, damage, horror, staged, causationId, txId, budget) {
  const inv = state.investigators[invId];
  if (!inv || inv.status !== 'active') return;
  if (damage > 0) inv.damage += damage;
  if (horror > 0) inv.horror += horror;

  emitEvent(state, staged, causationId, txId, 'DamageApplied', {
    target_type: 'investigator',
    target_id: invId,
    damage,
    horror,
    total_damage: inv.damage,
    total_horror: inv.horror,
  });

  const defeatedByDamage = inv.damage >= inv.max_health;
  const defeatedByHorror = inv.horror >= inv.max_sanity;
  if (defeatedByDamage || defeatedByHorror) {
    const reason = defeatedByDamage && defeatedByHorror ? 'both' : defeatedByDamage ? 'damage' : 'horror';
    eliminateInvestigator(state, registry, lock, invId, reason, staged, causationId, txId, budget);
  }
}

function applyDamageOrHorror(state, registry, lock, invId, { damage = 0, horror = 0, direct = false }, staged, causationId, txId, budget) {
  const inv = state.investigators[invId];
  if (!inv || inv.status !== 'active') return;
  if (damage <= 0 && horror <= 0) return;

  if (direct) {
    applyDirectDamageToInvestigator(state, registry, lock, invId, damage, horror, staged, causationId, txId, budget);
    return;
  }

  const soakAssets = getEligibleSoakAssets(state, registry, lock, invId, { damage, horror });
  if (soakAssets.length === 0) {
    applyDirectDamageToInvestigator(state, registry, lock, invId, damage, horror, staged, causationId, txId, budget);
    return;
  }

  // Push a suspended execution frame & open pending_choice for damage/horror assignment (T15)
  const frameId = nextId(state, 'frame');
  state.execution_frames.push({
    frame_id: frameId,
    kind: 'assign_damage',
    investigator_id: invId,
    damage,
    horror,
    status: 'suspended',
  });
  state.pending_choice = {
    choice_id: nextId(state, 'choice'),
    frame_id: frameId,
    eligible_investigators: [invId],
    kind: 'assign_damage',
    damage,
    horror,
    investigator_id: invId,
    assets: soakAssets,
    visibility: 'public',
  };
  state.status = 'awaiting_choice';
  emitEvent(state, staged, causationId, txId, 'ChoiceRequested', {
    choice_id: state.pending_choice.choice_id,
    kind: 'assign_damage',
    investigator_id: invId,
    damage,
    horror,
  });
}

function dealDamageToEnemy(state, registry, lock, enemyId, amount, staged, causationId, txId) {
  const ci = state.card_instances[enemyId];
  if (!ci) return false;
  const def = getCardDef(state, registry, lock, ci);
  const face = getActiveFace(def, ci.face_id);
  const maxHp = evaluateDynamicValue(face.health, state);
  ci.damage += amount;

  emitEvent(state, staged, causationId, txId, 'DamageApplied', {
    target_type: 'enemy',
    target_id: enemyId,
    card_id: def.id,
    damage: amount,
    total_damage: ci.damage,
    max_health: maxHp,
  });

  if (ci.damage >= maxHp) {
    const dest = (face.victory_points || 0) > 0 ? 'victory_display' : 'encounter_discard';
    moveCardToZone(state, enemyId, dest, { location_node_id: null, engaged_with: null, visibility: 'public' });
    emitEvent(state, staged, causationId, txId, 'EnemyDefeated', {
      enemy_instance_id: enemyId,
      card_id: def.id,
      destination: dest,
      victory_points: face.victory_points || 0,
    });
    return true;
  }
  return false;
}

function autoEngageEnemiesAtLocation(state, registry, lock, nodeId, preferredInvId, staged, causationId, txId) {
  const activeAtLoc = getActiveInvestigatorIds(state).filter(
    (id) => state.investigators[id].location_node_id === nodeId
  );
  if (activeAtLoc.length === 0) return;

  const targetInv = activeAtLoc.includes(preferredInvId) ? preferredInvId : activeAtLoc[0];
  const locCards = [...(state.zones[`location:${nodeId}`] || [])];
  for (const cid of locCards) {
    const ci = state.card_instances[cid];
    if (!ci || ci.exhausted) continue;
    const def = getCardDef(state, registry, lock, ci);
    if (def.card_type !== 'enemy') continue;
    const face = getActiveFace(def, ci.face_id);
    if ((face.keywords || []).includes('aloof')) continue;

    moveCardToZone(state, cid, `threat:${targetInv}`, {
      location_node_id: nodeId,
      engaged_with: targetInv,
      visibility: 'public',
    });
    emitEvent(state, staged, causationId, txId, 'EnemyEngaged', {
      enemy_instance_id: cid,
      card_id: def.id,
      investigator_id: targetInv,
      reason: 'auto_engage',
    });
  }
}

function spawnEnemyCard(state, registry, lock, cardRef, nodeId, preferActorId, staged, causationId, txId) {
  const def = registry.resolve(lock, cardRef);
  const face = getActiveFace(def, 'front');
  const ci = createCardInstance(state, cardRef, {
    face_id: 'front',
    zone_id: `location:${nodeId}`,
    location_node_id: nodeId,
    visibility: 'public',
  });
  emitEvent(state, staged, causationId, txId, 'EnemySpawned', {
    enemy_instance_id: ci.instance_id,
    card_id: def.id,
    node_id: nodeId,
  });
  if (!(face.keywords || []).includes('aloof')) {
    autoEngageEnemiesAtLocation(state, registry, lock, nodeId, preferActorId, staged, causationId, txId);
  }
  return ci;
}

function drawEncounterCard(state, registry, lock, invId, staged, causationId, txId, budget) {
  const inv = state.investigators[invId];
  if (!inv || inv.status !== 'active') return;

  if ((state.zones.encounter_deck?.length || 0) === 0) {
    if ((state.zones.encounter_discard?.length || 0) === 0) return;
    const reshuffled = deterministicShuffle(state.zones.encounter_discard, state.rng);
    state.zones.encounter_deck = reshuffled;
    state.zones.encounter_discard = [];
    for (const cid of reshuffled) {
      state.card_instances[cid].zone_id = 'encounter_deck';
      state.card_instances[cid].visibility = 'hidden';
    }
    emitEvent(state, staged, causationId, txId, 'EncounterDeckReshuffled', {});
  }

  const cid = state.zones.encounter_deck[0];
  if (!cid) return;
  const ci = state.card_instances[cid];
  const def = getCardDef(state, registry, lock, ci);
  const face = getActiveFace(def, ci.face_id);
  const hasSurge = (face.keywords || []).includes('surge');

  emitEvent(state, staged, causationId, txId, 'EncounterDrawn', {
    investigator_id: invId,
    instance_id: cid,
    card_id: def.id,
    card_type: def.card_type,
    surge: hasSurge,
  });

  if (hasSurge) {
    // Queue another encounter draw for this investigator (T17)
    state.pending_encounter_draws = state.pending_encounter_draws || [];
    state.pending_encounter_draws.unshift(invId);
  }

  if (def.card_type === 'enemy') {
    const locId = inv.location_node_id;
    const isAloof = (face.keywords || []).includes('aloof');
    if (isAloof) {
      moveCardToZone(state, cid, `location:${locId}`, {
        location_node_id: locId,
        engaged_with: null,
        visibility: 'public',
      });
    } else {
      moveCardToZone(state, cid, `threat:${invId}`, {
        location_node_id: locId,
        engaged_with: invId,
        visibility: 'public',
      });
      emitEvent(state, staged, causationId, txId, 'EnemyEngaged', {
        enemy_instance_id: cid,
        card_id: def.id,
        investigator_id: invId,
        reason: 'drawn',
      });
    }
  } else if (def.card_type === 'treachery') {
    const attaches = face.attach_to === 'actor_threat';
    if (!attaches) {
      moveCardToZone(state, cid, 'encounter_discard', { visibility: 'public' });
    }
    if (face.revelation_effects?.length) {
      executeEffects(
        state,
        registry,
        lock,
        face.revelation_effects,
        { actor: invId, source_instance_id: cid },
        staged,
        causationId,
        txId,
        budget
      );
    }
  }
}

function advanceAgenda(state, registry, lock, staged, causationId, txId, budget) {
  const activeAgendaId = state.zones.agenda_active?.[0];
  if (!activeAgendaId) return;
  const ci = state.card_instances[activeAgendaId];
  const def = getCardDef(state, registry, lock, ci);

  // Clear all doom in play (T13)
  clearAllDoomInPlay(state);
  ci.face_id = 'back';

  emitEvent(state, staged, causationId, txId, 'AgendaAdvanced', {
    agenda_card_id: def.id,
    agenda_instance_id: activeAgendaId,
  });

  const backFace = getActiveFace(def, 'back');
  if (backFace.reverse_face_effects?.length) {
    executeEffects(
      state,
      registry,
      lock,
      backFace.reverse_face_effects,
      { actor: state.lead_investigator_id, source_instance_id: activeAgendaId },
      staged,
      causationId,
      txId,
      budget
    );
  }

  if (state.status === 'completed') return;

  // Move completed agenda out, promote next agenda from stack
  moveCardToZone(state, activeAgendaId, 'removed_from_game', { visibility: 'public' });
  const nextAgendaId = state.agenda_stack.shift();
  if (nextAgendaId) {
    moveCardToZone(state, nextAgendaId, 'agenda_active', { visibility: 'public' });
    state.card_instances[nextAgendaId].face_id = 'front';
  }
}

function advanceAct(state, registry, lock, actorId, staged, causationId, txId, budget) {
  const activeActId = state.zones.act_active?.[0];
  if (!activeActId) {
    throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'No active act card');
  }
  const ci = state.card_instances[activeActId];
  const def = getCardDef(state, registry, lock, ci);
  const frontFace = getActiveFace(def, 'front');
  const threshold = evaluateDynamicValue(frontFace.threshold ?? 0, state, actorId, budget);
  const activeIds = getActiveInvestigatorIds(state);
  const totalClues = activeIds.reduce((sum, id) => sum + state.investigators[id].clues, 0);

  if (totalClues < threshold) {
    throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, `Need ${threshold} clues to advance act, party has ${totalClues}`);
  }

  // Spend pooled clues starting with actor
  let remaining = threshold;
  const spendOrder = [actorId, ...activeIds.filter((id) => id !== actorId)];
  for (const id of spendOrder) {
    if (remaining <= 0) break;
    const take = Math.min(state.investigators[id].clues, remaining);
    state.investigators[id].clues -= take;
    remaining -= take;
  }

  ci.face_id = 'back';
  emitEvent(state, staged, causationId, txId, 'ActAdvanced', {
    act_card_id: def.id,
    clues_spent: threshold,
  });

  const backFace = getActiveFace(def, 'back');
  if (backFace.reverse_face_effects?.length) {
    executeEffects(
      state,
      registry,
      lock,
      backFace.reverse_face_effects,
      { actor: actorId, source_instance_id: activeActId },
      staged,
      causationId,
      txId,
      budget
    );
  }

  if (state.status === 'completed') return;

  moveCardToZone(state, activeActId, 'removed_from_game', { visibility: 'public' });
  const nextActId = state.act_stack.shift();
  if (nextActId) {
    moveCardToZone(state, nextActId, 'act_active', { visibility: 'public' });
    state.card_instances[nextActId].face_id = 'front';
  }
  checkResolutionRules(state, registry, lock, staged, causationId, txId, budget);
}

function startSkillTest(state, registry, lock, config, staged, causationId, txId) {
  const {
    actor,
    stat,
    difficulty,
    action_kind = 'test',
    modifiers = {},
    target_enemy_id = null,
    target_location_id = null,
    source_instance_id = null,
    on_success = [],
    on_failure = [],
  } = config;

  const inv = state.investigators[actor];
  const baseSkill = getEffectiveStat(state, registry, lock, actor, stat, action_kind);
  const effectiveDifficulty = Math.max(0, difficulty + (modifiers.difficulty_delta || 0));

  const testId = nextId(state, 'test');
  const frameId = nextId(state, 'frame');

  state.active_test = {
    test_id: testId,
    frame_id: frameId,
    actor,
    stat,
    base_skill: baseSkill,
    skill_delta: modifiers.skill_delta || 0,
    base_difficulty: difficulty,
    difficulty: effectiveDifficulty,
    action_kind,
    modifiers,
    target_enemy_id,
    target_location_id,
    source_instance_id,
    committed: [],
    on_success,
    on_failure,
    step: 'commit_window',
  };

  state.execution_frames.push({
    frame_id: frameId,
    kind: 'test',
    test_id: testId,
    status: 'suspended',
  });

  // Determine eligible co-located investigators for card commitment (T05)
  const eligible = getActiveInvestigatorIds(state).filter(
    (id) => state.investigators[id].location_node_id === inv.location_node_id
  );

  state.pending_choice = {
    choice_id: nextId(state, 'choice'),
    frame_id: frameId,
    eligible_investigators: eligible,
    primary_investigator: actor,
    kind: 'commit_cards',
    test_id: testId,
    stat,
    base_skill: baseSkill + (modifiers.skill_delta || 0),
    difficulty: effectiveDifficulty,
    action_kind,
    visibility: 'public',
  };
  state.status = 'awaiting_choice';

  emitEvent(state, staged, causationId, txId, 'TestStarted', {
    test_id: testId,
    actor,
    stat,
    base_skill: baseSkill + (modifiers.skill_delta || 0),
    difficulty: effectiveDifficulty,
    action_kind,
  });
}

function resolveSkillTest(state, registry, lock, staged, causationId, txId, budget, { forcedToken = null } = {}) {
  const test = state.active_test;
  if (!test) return;

  const inv = state.investigators[test.actor];
  const invDef = getCardDef(state, registry, lock, { definition_ref: inv.investigator_ref });
  const invFace = getActiveFace(invDef, 'front');
  const scenario = registry.resolve(lock, state.scenario_ref);
  const diffProfile = scenario.difficulty_profiles[state.difficulty];
  const refDef = scenario.reference_card_ref ? registry.resolve(lock, scenario.reference_card_ref) : null;
  const refFace = refDef ? getActiveFace(refDef, diffProfile?.reference_face || 'standard') : null;

  // ST3: Reveal chaos token via deterministic RNG
  let token;
  if (forcedToken) {
    token = forcedToken;
  } else {
    const idx = nextRngInt(state.rng, state.chaos_bag.length);
    token = state.chaos_bag[idx];
  }

  emitEvent(state, staged, causationId, txId, 'TokenRevealed', {
    test_id: test.test_id,
    token,
  });

  // ST4 & ST5: Compute token modifier, auto_fail, elder_sign, symbol effects
  let tokenMod = 0;
  let isAutoFail = false;
  const extraOnFailEffects = [];
  const extraImmediateEffects = [];

  if (token.kind === 'numeric') {
    tokenMod = token.value;
  } else if (token.kind === 'auto_fail') {
    isAutoFail = true;
  } else if (token.kind === 'elder_sign') {
    tokenMod = invFace.elder_sign?.modifier ?? 1;
    if (invFace.elder_sign?.effects) extraImmediateEffects.push(...invFace.elder_sign.effects);
  } else if (token.kind === 'symbol') {
    const symCfg = refFace?.token_effects?.[token.symbol];
    tokenMod = symCfg?.modifier ?? -1;
    if (symCfg?.effects) extraImmediateEffects.push(...symCfg.effects);
    if (symCfg?.on_fail_effects) extraOnFailEffects.push(...symCfg.on_fail_effects);
  }

  const committedIcons = test.committed.reduce((sum, c) => sum + c.icons, 0);
  const rawSkill = test.base_skill + test.skill_delta + committedIcons + tokenMod;
  const modifiedSkill = isAutoFail ? 0 : Math.max(0, rawSkill);
  const modifiedDifficulty = Math.max(0, test.difficulty);

  // ST6: Success/Failure (T03: tie succeeds, T04: auto_fail fails even vs 0)
  const success = !isAutoFail && modifiedSkill >= modifiedDifficulty;
  const margin = success ? modifiedSkill - modifiedDifficulty : modifiedDifficulty - modifiedSkill;

  state.last_test_report = {
    test_id: test.test_id,
    actor: test.actor,
    stat: test.stat,
    action_kind: test.action_kind,
    base_skill: test.base_skill,
    skill_delta: test.skill_delta,
    committed_icons: committedIcons,
    token,
    token_modifier: isAutoFail ? 'AUTO_FAIL' : tokenMod,
    modified_skill: modifiedSkill,
    difficulty: modifiedDifficulty,
    success,
    margin,
  };

  emitEvent(state, staged, causationId, txId, 'TestResolved', state.last_test_report);

  // Clean up test frame before running outcome effects (so new choices like damage assignment can open cleanly)
  state.execution_frames = state.execution_frames.filter((f) => f.frame_id !== test.frame_id);
  state.active_test = null;
  state.pending_choice = null;
  state.status = 'running';

  // ST8 (partial): Collect committed skill effects & discard committed cards
  const committedSkillEffects = [];
  for (const c of test.committed) {
    const ci = state.card_instances[c.instance_id];
    const def = getCardDef(state, registry, lock, ci);
    const face = getActiveFace(def, ci.face_id);
    if (success && face.test_effects?.on_success) {
      committedSkillEffects.push(...face.test_effects.on_success);
    } else if (!success && face.test_effects?.on_failure) {
      committedSkillEffects.push(...face.test_effects.on_failure);
    }
    moveCardToZone(state, c.instance_id, `discard:${c.owner_id}`, { visibility: 'public' });
  }

  // ST7: Apply action & card outcomes
  if (extraImmediateEffects.length) {
    executeEffects(state, registry, lock, extraImmediateEffects, { actor: test.actor, source_instance_id: test.source_instance_id }, staged, causationId, txId, budget);
  }

  if (success) {
    if (test.action_kind === 'investigate') {
      const loc = state.locations[test.target_location_id || inv.location_node_id];
      const clueGain = Math.min(loc?.clues || 0, 1 + (test.modifiers.clue_delta || 0));
      if (loc && clueGain > 0) {
        loc.clues -= clueGain;
        inv.clues += clueGain;
        emitEvent(state, staged, causationId, txId, 'ClueDiscovered', {
          investigator_id: test.actor,
          node_id: loc.node_id,
          amount: clueGain,
        });
      }
    } else if (test.action_kind === 'fight' && test.target_enemy_id) {
      const dmg = 1 + (test.modifiers.damage_delta || 0);
      dealDamageToEnemy(state, registry, lock, test.target_enemy_id, dmg, staged, causationId, txId);
    } else if (test.action_kind === 'evade' && test.target_enemy_id) {
      // T09: Evade exhausts enemy & disengages to current location
      const enemy = state.card_instances[test.target_enemy_id];
      if (enemy) {
        enemy.exhausted = true;
        moveCardToZone(state, enemy.instance_id, `location:${inv.location_node_id}`, {
          location_node_id: inv.location_node_id,
          engaged_with: null,
          visibility: 'public',
        });
        emitEvent(state, staged, causationId, txId, 'EnemyEvaded', {
          investigator_id: test.actor,
          enemy_instance_id: enemy.instance_id,
        });
      }
    }
    if (committedSkillEffects.length) {
      executeEffects(state, registry, lock, committedSkillEffects, { actor: test.actor, source_instance_id: test.source_instance_id }, staged, causationId, txId, budget);
    }
    if (test.on_success?.length) {
      executeEffects(state, registry, lock, test.on_success, { actor: test.actor, source_instance_id: test.source_instance_id }, staged, causationId, txId, budget);
    }
  } else {
    // Failure consequences
    if (test.action_kind === 'fight' && test.target_enemy_id) {
      const enemy = state.card_instances[test.target_enemy_id];
      if (enemy) {
        const eDef = getCardDef(state, registry, lock, enemy);
        const eFace = getActiveFace(eDef, enemy.face_id);
        // T08: Friendly fire if attacking enemy engaged with another investigator
        if (enemy.engaged_with && enemy.engaged_with !== test.actor) {
          const dmg = 1 + (test.modifiers.damage_delta || 0);
          emitEvent(state, staged, causationId, txId, 'FriendlyFire', {
            attacker_id: test.actor,
            victim_id: enemy.engaged_with,
            damage: dmg,
          });
          applyDamageOrHorror(state, registry, lock, enemy.engaged_with, { damage: dmg, horror: 0, direct: false }, staged, causationId, txId, budget);
        }
        // T10: Retaliate if enemy is ready (does NOT exhaust enemy)
        if (!enemy.exhausted && (eFace.keywords || []).includes('retaliate') && state.status !== 'awaiting_choice') {
          emitEvent(state, staged, causationId, txId, 'EnemyRetaliate', {
            enemy_instance_id: enemy.instance_id,
            target_id: test.actor,
            damage: eFace.damage || 0,
            horror: eFace.horror || 0,
          });
          applyDamageOrHorror(state, registry, lock, test.actor, { damage: eFace.damage || 0, horror: eFace.horror || 0, direct: false }, staged, causationId, txId, budget);
        }
      }
    } else if (test.action_kind === 'evade' && test.target_enemy_id) {
      const enemy = state.card_instances[test.target_enemy_id];
      if (enemy && !enemy.exhausted) {
        const eDef = getCardDef(state, registry, lock, enemy);
        const eFace = getActiveFace(eDef, enemy.face_id);
        if ((eFace.keywords || []).includes('alert')) {
          emitEvent(state, staged, causationId, txId, 'EnemyAlertAttack', {
            enemy_instance_id: enemy.instance_id,
            target_id: test.actor,
            damage: eFace.damage || 0,
            horror: eFace.horror || 0,
          });
          applyDamageOrHorror(state, registry, lock, test.actor, { damage: eFace.damage || 0, horror: eFace.horror || 0, direct: false }, staged, causationId, txId, budget);
        }
      }
    }

    if (extraOnFailEffects.length && state.status !== 'awaiting_choice') {
      executeEffects(state, registry, lock, extraOnFailEffects, { actor: test.actor, source_instance_id: test.source_instance_id }, staged, causationId, txId, budget);
    }
    if (committedSkillEffects.length && state.status !== 'awaiting_choice') {
      executeEffects(state, registry, lock, committedSkillEffects, { actor: test.actor, source_instance_id: test.source_instance_id }, staged, causationId, txId, budget);
    }
    if (test.on_failure?.length && state.status !== 'awaiting_choice') {
      executeEffects(state, registry, lock, test.on_failure, { actor: test.actor, source_instance_id: test.source_instance_id }, staged, causationId, txId, budget);
    }
  }

  if (state.status !== 'completed' && state.status !== 'awaiting_choice') {
    checkResolutionRules(state, registry, lock, staged, causationId, txId, budget);
    if (state.status === 'running') {
      continuePhaseWork(state, registry, lock, staged, causationId, txId, budget);
    }
  }
}

function executeEffects(state, registry, lock, effects, ctx, staged, causationId, txId, budget) {
  for (let idx = 0; idx < effects.length; idx++) {
    if (state.status === 'completed' || state.status === 'awaiting_choice') return;
    const eff = effects[idx];
    consumeBudget(budget, 1);

    if (!ALLOWED_DSL_OPS.has(eff.op)) {
      throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unsupported DSL op at runtime: ${eff.op}`, { op: eff.op });
    }

    const evalCtx = { state, actor: ctx.actor, source_instance_id: ctx.source_instance_id };
    const resolveTarget = (t) => (typeof t === 'object' && t !== null ? evalExpr(t, evalCtx, budget) : (t ?? ctx.actor));

    switch (eff.op) {
      case 'draw': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        for (let i = 0; i < amount; i++) {
          drawPlayerCard(state, registry, lock, targetId, staged, causationId, txId, budget);
        }
        break;
      }
      case 'gain_resource': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        if (state.investigators[targetId]) {
          state.investigators[targetId].resources += amount;
          emitEvent(state, staged, causationId, txId, 'ResourceChanged', { investigator_id: targetId, delta: amount });
        }
        break;
      }
      case 'spend_resource': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        const inv = state.investigators[targetId];
        if (inv) {
          const paid = eff.allow_partial ? Math.min(inv.resources, amount) : amount;
          if (!eff.allow_partial && inv.resources < amount) {
            throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'Insufficient resources');
          }
          inv.resources -= paid;
          emitEvent(state, staged, causationId, txId, 'ResourceChanged', { investigator_id: targetId, delta: -paid });
        }
        break;
      }
      case 'discover_clue': {
        const targetId = resolveTarget(eff.target);
        const inv = state.investigators[targetId];
        const loc = inv ? state.locations[inv.location_node_id] : null;
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        if (inv && loc && loc.clues > 0) {
          const gained = Math.min(loc.clues, amount);
          loc.clues -= gained;
          inv.clues += gained;
          emitEvent(state, staged, causationId, txId, 'ClueDiscovered', {
            investigator_id: targetId,
            node_id: loc.node_id,
            amount: gained,
          });
        }
        break;
      }
      case 'spend_clue': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        const inv = state.investigators[targetId];
        if (inv) {
          const paid = Math.min(inv.clues, amount);
          inv.clues -= paid;
          emitEvent(state, staged, causationId, txId, 'ClueSpent', { investigator_id: targetId, amount: paid });
        }
        break;
      }
      case 'deal_damage': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        if (state.investigators[targetId]) {
          applyDamageOrHorror(state, registry, lock, targetId, { damage: amount, horror: 0, direct: Boolean(eff.direct) }, staged, causationId, txId, budget);
        } else if (state.card_instances[targetId]) {
          dealDamageToEnemy(state, registry, lock, targetId, amount, staged, causationId, txId);
        }
        break;
      }
      case 'deal_horror': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        if (state.investigators[targetId]) {
          applyDamageOrHorror(state, registry, lock, targetId, { damage: 0, horror: amount, direct: Boolean(eff.direct) }, staged, causationId, txId, budget);
        }
        break;
      }
      case 'heal_damage': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        const inv = state.investigators[targetId];
        if (inv && inv.damage > 0) {
          const healed = Math.min(inv.damage, amount);
          inv.damage -= healed;
          emitEvent(state, staged, causationId, txId, 'Healed', { investigator_id: targetId, damage: healed, horror: 0 });
        }
        break;
      }
      case 'heal_horror': {
        const targetId = resolveTarget(eff.target);
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        const inv = state.investigators[targetId];
        if (inv && inv.horror > 0) {
          const healed = Math.min(inv.horror, amount);
          inv.horror -= healed;
          emitEvent(state, staged, causationId, txId, 'Healed', { investigator_id: targetId, damage: 0, horror: healed });
        }
        break;
      }
      case 'investigate': {
        const actorId = resolveTarget(eff.actor);
        const nodeId = resolveTarget(eff.target) || state.investigators[actorId].location_node_id;
        const loc = state.locations[nodeId];
        if (!loc) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Unknown location ${nodeId}`);
        const stat = eff.modifiers?.use_stat || 'intellect';
        startSkillTest(state, registry, lock, {
          actor: actorId,
          stat,
          difficulty: loc.shroud,
          action_kind: 'investigate',
          modifiers: eff.modifiers || {},
          target_location_id: nodeId,
          source_instance_id: ctx.source_instance_id,
        }, staged, causationId, txId);
        break;
      }
      case 'fight': {
        const actorId = resolveTarget(eff.actor);
        const inv = state.investigators[actorId];
        let enemyId = ctx.target_enemy_id;
        if (!enemyId) {
          // Default to first valid enemy at actor's location (prefer engaged)
          const engaged = getEngagedEnemies(state, registry, lock, actorId);
          if (engaged.length > 0) enemyId = engaged[0].instance_id;
          else {
            const locEnemies = getLocationEnemies(state, inv.location_node_id).filter((e) => {
              const d = getCardDef(state, registry, lock, e);
              if (d.card_type !== 'enemy') return false;
              const f = getActiveFace(d, e.face_id);
              return !(f.keywords || []).includes('aloof') || e.engaged_with === actorId;
            });
            enemyId = locEnemies[0]?.instance_id;
          }
        }
        if (!enemyId) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'No valid enemy to fight at current location');
        const enemy = state.card_instances[enemyId];
        const eDef = getCardDef(state, registry, lock, enemy);
        const eFace = getActiveFace(eDef, enemy.face_id);
        if ((eFace.keywords || []).includes('aloof') && enemy.engaged_with !== actorId) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Cannot fight an Aloof enemy without engaging it first');
        }
        const stat = eff.modifiers?.use_stat || 'combat';
        startSkillTest(state, registry, lock, {
          actor: actorId,
          stat,
          difficulty: eFace.fight ?? 2,
          action_kind: 'fight',
          modifiers: eff.modifiers || {},
          target_enemy_id: enemyId,
          source_instance_id: ctx.source_instance_id,
        }, staged, causationId, txId);
        break;
      }
      case 'evade': {
        const actorId = resolveTarget(eff.actor);
        const engaged = getEngagedEnemies(state, registry, lock, actorId);
        const enemyId = ctx.target_enemy_id || engaged[0]?.instance_id;
        if (!enemyId || !engaged.some((e) => e.instance_id === enemyId)) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'No engaged enemy to evade');
        }
        const enemy = state.card_instances[enemyId];
        const eDef = getCardDef(state, registry, lock, enemy);
        const eFace = getActiveFace(eDef, enemy.face_id);
        const stat = eff.modifiers?.use_stat || 'agility';
        startSkillTest(state, registry, lock, {
          actor: actorId,
          stat,
          difficulty: eFace.evade ?? 2,
          action_kind: 'evade',
          modifiers: eff.modifiers || {},
          target_enemy_id: enemyId,
          source_instance_id: ctx.source_instance_id,
        }, staged, causationId, txId);
        break;
      }
      case 'resign': {
        const actorId = resolveTarget(eff.actor);
        eliminateInvestigator(state, registry, lock, actorId, 'resigned', staged, causationId, txId, budget);
        break;
      }
      case 'start_test': {
        const actorId = resolveTarget(eff.actor);
        startSkillTest(state, registry, lock, {
          actor: actorId,
          stat: eff.stat,
          difficulty: evaluateDynamicValue(eff.difficulty, state, actorId, budget),
          action_kind: 'test',
          modifiers: eff.modifiers || {},
          source_instance_id: ctx.source_instance_id,
          on_success: eff.on_success || [],
          on_failure: eff.on_failure || [],
        }, staged, causationId, txId);
        break;
      }
      case 'add_doom': {
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        let targetId = eff.target === 'current_agenda' ? state.zones.agenda_active?.[0] : resolveTarget(eff.target);
        if (targetId && state.card_instances[targetId]) {
          state.card_instances[targetId].counters.doom = (state.card_instances[targetId].counters.doom || 0) + amount;
          emitEvent(state, staged, causationId, txId, 'DoomAdded', { target_id: targetId, amount });
        }
        break;
      }
      case 'remove_doom': {
        const amount = evaluateDynamicValue(eff.amount ?? 1, state, ctx.actor, budget);
        let targetId = eff.target === 'current_agenda' ? state.zones.agenda_active?.[0] : resolveTarget(eff.target);
        if (targetId && state.card_instances[targetId]) {
          state.card_instances[targetId].counters.doom = Math.max(0, (state.card_instances[targetId].counters.doom || 0) - amount);
        }
        break;
      }
      case 'spawn': {
        spawnEnemyCard(state, registry, lock, eff.card_ref, eff.location, ctx.actor, staged, causationId, txId);
        break;
      }
      case 'attach': {
        const targetId = resolveTarget(eff.target);
        if (ctx.source_instance_id && state.investigators[targetId]) {
          moveCardToZone(state, ctx.source_instance_id, `threat:${targetId}`, {
            attached_to: targetId,
            visibility: 'public',
          });
          emitEvent(state, staged, causationId, txId, 'CardAttached', {
            instance_id: ctx.source_instance_id,
            target_id: targetId,
          });
        }
        break;
      }
      case 'discard': {
        const targetId = resolveTarget(eff.target);
        const ci = state.card_instances[targetId];
        if (ci) {
          const dest = ci.owner_id ? `discard:${ci.owner_id}` : 'encounter_discard';
          moveCardToZone(state, targetId, dest, { visibility: 'public' });
          emitEvent(state, staged, causationId, txId, 'CardMoved', { instance_id: targetId, to: dest });
        }
        break;
      }
      case 'set_flag': {
        state.scenario_flags[eff.key] = eff.value;
        emitEvent(state, staged, causationId, txId, 'FlagSet', { key: eff.key, value: eff.value });
        checkResolutionRules(state, registry, lock, staged, causationId, txId, budget);
        break;
      }
      case 'end_scenario': {
        finalizeScenario(state, registry, lock, staged, causationId, txId, eff.resolution_id);
        break;
      }
      case 'if': {
        const cond = evalExpr(eff.condition, evalCtx, budget);
        const branch = cond ? eff.then : eff.else;
        if (branch?.length) {
          executeEffects(state, registry, lock, branch, ctx, staged, causationId, txId, budget);
        }
        break;
      }
      case 'sequence': {
        if (eff.effects?.length) {
          executeEffects(state, registry, lock, eff.effects, ctx, staged, causationId, txId, budget);
        }
        break;
      }
      case 'for_each': {
        const list = evalExpr(eff.items, evalCtx, budget);
        const maxIter = eff.max_iterations ?? 100;
        if (Array.isArray(list)) {
          for (let i = 0; i < list.length; i++) {
            if (i >= maxIter) throw new DomainError(ERROR_CODES.ENGINE_BUDGET_EXCEEDED, 'for_each iteration budget exceeded');
            executeEffects(state, registry, lock, eff.effects || [], { ...ctx, item: list[i] }, staged, causationId, txId, budget);
          }
        }
        break;
      }
      case 'add_modifier': {
        const modId = nextId(state, 'mod');
        state.modifier_instances[modId] = {
          modifier_id: modId,
          target_id: resolveTarget(eff.target),
          stat: eff.stat,
          delta: eff.delta,
          expires: eff.expires || 'end_of_round',
        };
        emitEvent(state, staged, causationId, txId, 'ModifierAdded', state.modifier_instances[modId]);
        break;
      }
      case 'cancel_event':
        // Handled cleanly as explicit no-op marker when invoked directly
        emitEvent(state, staged, causationId, txId, 'EventCancelled', { source: ctx.source_instance_id });
        break;
      default:
        throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `DSL op not yet implemented: ${eff.op}`, { op: eff.op });
    }
  }
}

function triggerOpportunityAttacks(state, registry, lock, invId, staged, causationId, txId, budget) {
  const readyEnemies = getEngagedEnemies(state, registry, lock, invId, { readyOnly: true });
  if (readyEnemies.length === 0) return;

  // Queue AoOs cleanly so damage assignment choices work even with 2+ engaged enemies (T06)
  state.pending_aoo_queue = state.pending_aoo_queue || [];
  for (const e of readyEnemies) {
    state.pending_aoo_queue.push({ enemy_id: e.instance_id, target_id: invId });
  }
  drainOpportunityAttacks(state, registry, lock, staged, causationId, txId, budget);
}

function drainOpportunityAttacks(state, registry, lock, staged, causationId, txId, budget) {
  while ((state.pending_aoo_queue?.length || 0) > 0 && state.status === 'running') {
    const { enemy_id, target_id } = state.pending_aoo_queue.shift();
    const inv = state.investigators[target_id];
    const enemy = state.card_instances[enemy_id];
    if (!inv || inv.status !== 'active' || !enemy || enemy.engaged_with !== target_id) continue;
    const eDef = getCardDef(state, registry, lock, enemy);
    const eFace = getActiveFace(eDef, enemy.face_id);
    emitEvent(state, staged, causationId, txId, 'OpportunityAttack', {
      enemy_instance_id: enemy_id,
      card_id: eDef.id,
      investigator_id: target_id,
      damage: eFace.damage || 0,
      horror: eFace.horror || 0,
    });
    // Note: AoO does NOT exhaust the enemy!
    applyDamageOrHorror(
      state,
      registry,
      lock,
      target_id,
      { damage: eFace.damage || 0, horror: eFace.horror || 0, direct: false },
      staged,
      causationId,
      txId,
      budget
    );
  }
}

function runDeferredActionIfReady(state, registry, lock, staged, causationId, txId, budget) {
  if (state.status !== 'running') return;
  if ((state.pending_aoo_queue?.length || 0) > 0) {
    drainOpportunityAttacks(state, registry, lock, staged, causationId, txId, budget);
    if (state.status !== 'running') return;
  }
  if (!state.deferred_action) return;

  const defAct = state.deferred_action;
  state.deferred_action = null;
  const inv = state.investigators[defAct.actor];
  if (!inv || inv.status !== 'active') return;

  switch (defAct.kind) {
    case 'draw_card':
      drawPlayerCard(state, registry, lock, defAct.actor, staged, causationId, txId, budget);
      break;
    case 'gain_resource':
      inv.resources += 1;
      emitEvent(state, staged, causationId, txId, 'ResourceChanged', { investigator_id: defAct.actor, delta: 1 });
      break;
    case 'move': {
      const prevNode = inv.location_node_id;
      inv.location_node_id = defAct.target_node_id;
      // Engaged enemies move with the investigator!
      for (const e of getEngagedEnemies(state, registry, lock, defAct.actor)) {
        e.location_node_id = defAct.target_node_id;
      }
      emitEvent(state, staged, causationId, txId, 'InvestigatorMoved', {
        investigator_id: defAct.actor,
        from: prevNode,
        to: defAct.target_node_id,
      });
      revealLocation(state, registry, lock, defAct.target_node_id, staged, causationId, txId, budget);
      autoEngageEnemiesAtLocation(state, registry, lock, defAct.target_node_id, defAct.actor, staged, causationId, txId);
      break;
    }
    case 'investigate': {
      const loc = state.locations[inv.location_node_id];
      startSkillTest(state, registry, lock, {
        actor: defAct.actor,
        stat: 'intellect',
        difficulty: loc.shroud,
        action_kind: 'investigate',
        target_location_id: loc.node_id,
      }, staged, causationId, txId);
      break;
    }
    case 'engage': {
      const enemy = state.card_instances[defAct.target_enemy_id];
      if (enemy) {
        moveCardToZone(state, enemy.instance_id, `threat:${defAct.actor}`, {
          location_node_id: inv.location_node_id,
          engaged_with: defAct.actor,
          visibility: 'public',
        });
        emitEvent(state, staged, causationId, txId, 'EnemyEngaged', {
          enemy_instance_id: enemy.instance_id,
          investigator_id: defAct.actor,
          reason: 'engage_action',
        });
      }
      break;
    }
    case 'play_asset': {
      const ci = state.card_instances[defAct.card_instance_id];
      const def = getCardDef(state, registry, lock, ci);
      const face = getActiveFace(def, ci.face_id);
      enforceAssetSlots(state, registry, lock, defAct.actor, face.slots || {}, staged, causationId, txId);
      if (face.starting_uses) {
        ci.counters = { ...ci.counters, ...face.starting_uses };
      }
      moveCardToZone(state, ci.instance_id, `play:${defAct.actor}`, { visibility: 'public' });
      emitEvent(state, staged, causationId, txId, 'AssetPlayed', {
        investigator_id: defAct.actor,
        instance_id: ci.instance_id,
        card_id: def.id,
      });
      break;
    }
    case 'play_event': {
      const ci = state.card_instances[defAct.card_instance_id];
      const def = getCardDef(state, registry, lock, ci);
      const face = getActiveFace(def, ci.face_id);
      moveCardToZone(state, ci.instance_id, `discard:${defAct.actor}`, { visibility: 'public' });
      emitEvent(state, staged, causationId, txId, 'EventPlayed', {
        investigator_id: defAct.actor,
        instance_id: ci.instance_id,
        card_id: def.id,
      });
      if (face.resolution_effects?.length) {
        executeEffects(
          state,
          registry,
          lock,
          face.resolution_effects,
          { actor: defAct.actor, source_instance_id: ci.instance_id, target_enemy_id: defAct.target_enemy_id },
          staged,
          causationId,
          txId,
          budget
        );
      }
      break;
    }
    case 'activate_ability': {
      executeEffects(
        state,
        registry,
        lock,
        defAct.effects,
        { actor: defAct.actor, source_instance_id: defAct.source_instance_id, target_enemy_id: defAct.target_enemy_id },
        staged,
        causationId,
        txId,
        budget
      );
      break;
    }
  }
}

function enforceAssetSlots(state, registry, lock, invId, newSlots, staged, causationId, txId) {
  const profile = getRuleProfile(state.profile.id);
  for (const [slotName, needed] of Object.entries(newSlots || {})) {
    if (!needed || needed <= 0) continue;
    const limit = profile.default_slots[slotName] ?? 99;
    const occupying = [];
    let used = 0;
    for (const cid of state.zones[`play:${invId}`] || []) {
      const ci = state.card_instances[cid];
      const def = getCardDef(state, registry, lock, ci);
      const face = getActiveFace(def, ci.face_id);
      const s = face.slots?.[slotName] || 0;
      if (s > 0) {
        used += s;
        occupying.push({ cid, s });
      }
    }
    while (used + needed > limit && occupying.length > 0) {
      const oldest = occupying.shift();
      moveCardToZone(state, oldest.cid, `discard:${invId}`, { visibility: 'public' });
      used -= oldest.s;
      emitEvent(state, staged, causationId, txId, 'AssetDiscardedForSlot', {
        investigator_id: invId,
        instance_id: oldest.cid,
        slot: slotName,
      });
    }
  }
}

function enterPhase(state, registry, lock, phase, staged, causationId, txId, budget) {
  if (state.status === 'completed') return;
  state.phase = phase;
  state.step = `${phase}_start`;
  emitEvent(state, staged, causationId, txId, 'PhaseChanged', { round: state.round, phase });

  if (phase === 'mythos') {
    // 1. Place 1 doom on current agenda
    const agendaId = state.zones.agenda_active?.[0];
    if (agendaId && state.card_instances[agendaId]) {
      state.card_instances[agendaId].counters.doom = (state.card_instances[agendaId].counters.doom || 0) + 1;
      emitEvent(state, staged, causationId, txId, 'DoomAdded', { target_id: agendaId, amount: 1 });

      // 2. Check total doom in play against agenda threshold (T12)
      const def = getCardDef(state, registry, lock, state.card_instances[agendaId]);
      const front = getActiveFace(def, 'front');
      const threshold = evaluateDynamicValue(front.threshold ?? 99, state, null, budget);
      if (getTotalDoomInPlay(state) >= threshold) {
        advanceAgenda(state, registry, lock, staged, causationId, txId, budget);
        if (state.status === 'completed') return;
      }
    }

    // 3. Queue encounter draws in lead order
    const active = getActiveInvestigatorIds(state);
    const ordered = [
      ...(active.includes(state.lead_investigator_id) ? [state.lead_investigator_id] : []),
      ...active.filter((id) => id !== state.lead_investigator_id),
    ];
    state.pending_encounter_draws = [...ordered];
    continuePhaseWork(state, registry, lock, staged, causationId, txId, budget);
  } else if (phase === 'investigation') {
    for (const inv of Object.values(state.investigators)) {
      inv.turn_completed = inv.status !== 'active';
      inv.actions_remaining = 0;
    }
    state.active_investigator_id = null;
    beginNextInvestigationTurn(state, registry, lock, staged, causationId, txId, budget);
  } else if (phase === 'enemy') {
    // 1. Ready unengaged Hunter enemies move 1 step toward nearest active investigator (T11)
    const activeNodes = [...new Set(getActiveInvestigatorIds(state).map((id) => state.investigators[id].location_node_id))];
    const allEnemies = Object.values(state.card_instances).filter((ci) => {
      if (ci.exhausted || ci.engaged_with) return false;
      if (!ci.zone_id?.startsWith('location:')) return false;
      const d = getCardDef(state, registry, lock, ci);
      if (d.card_type !== 'enemy') return false;
      const f = getActiveFace(d, ci.face_id);
      return (f.keywords || []).includes('hunter');
    });

    for (const enemy of allEnemies) {
      const nextNode = findShortestNextStep(state, enemy.location_node_id, activeNodes);
      if (nextNode) {
        const fromNode = enemy.location_node_id;
        moveCardToZone(state, enemy.instance_id, `location:${nextNode}`, {
          location_node_id: nextNode,
          engaged_with: null,
          visibility: 'public',
        });
        emitEvent(state, staged, causationId, txId, 'EnemyMoved', {
          enemy_instance_id: enemy.instance_id,
          from: fromNode,
          to: nextNode,
        });
        autoEngageEnemiesAtLocation(state, registry, lock, nextNode, state.lead_investigator_id, staged, causationId, txId);
      }
    }

    // 2. Queue attacks from all ready engaged enemies
    state.pending_enemy_attacks = [];
    for (const invId of getActiveInvestigatorIds(state)) {
      for (const e of getEngagedEnemies(state, registry, lock, invId, { readyOnly: true })) {
        state.pending_enemy_attacks.push({ enemy_id: e.instance_id, target_id: invId });
      }
    }
    continuePhaseWork(state, registry, lock, staged, causationId, txId, budget);
  } else if (phase === 'upkeep') {
    // 1. Ready all exhausted cards
    for (const ci of Object.values(state.card_instances)) {
      ci.exhausted = false;
    }
    // 2. Auto-engage ready unengaged non-aloof enemies at locations with investigators
    for (const nodeId of Object.keys(state.locations)) {
      autoEngageEnemiesAtLocation(state, registry, lock, nodeId, state.lead_investigator_id, staged, causationId, txId);
    }
    // 3. Expire end-of-round modifiers & round usage counters
    for (const [mid, mod] of Object.entries(state.modifier_instances)) {
      if (mod.expires === 'end_of_round') delete state.modifier_instances[mid];
    }
    state.usage_counters.per_round = {};

    // 4. Queue upkeep draw + resource + hand limit check per active investigator
    state.pending_upkeep_investigators = getActiveInvestigatorIds(state);
    continuePhaseWork(state, registry, lock, staged, causationId, txId, budget);
  }
}

function beginNextInvestigationTurn(state, registry, lock, staged, causationId, txId, budget) {
  if (state.status === 'completed') return;
  const remaining = getActiveInvestigatorIds(state).filter((id) => !state.investigators[id].turn_completed);
  if (remaining.length === 0) {
    enterPhase(state, registry, lock, 'enemy', staged, causationId, txId, budget);
    return;
  }
  if (remaining.length === 1) {
    startInvestigatorTurn(state, remaining[0], staged, causationId, txId);
    return;
  }
  // Multiplayer/multi-investigator: let players choose who acts next!
  const frameId = nextId(state, 'frame');
  state.execution_frames.push({ frame_id: frameId, kind: 'phase', status: 'suspended' });
  state.pending_choice = {
    choice_id: nextId(state, 'choice'),
    frame_id: frameId,
    eligible_investigators: remaining,
    kind: 'choose_turn',
    options: remaining.map((id) => ({ id, value: id })),
    min: 1,
    max: 1,
    visibility: 'public',
  };
  state.status = 'awaiting_choice';
  emitEvent(state, staged, causationId, txId, 'ChoiceRequested', {
    choice_id: state.pending_choice.choice_id,
    kind: 'choose_turn',
    options: remaining,
  });
}

function startInvestigatorTurn(state, invId, staged, causationId, txId) {
  const profile = getRuleProfile(state.profile.id);
  const inv = state.investigators[invId];
  state.active_investigator_id = invId;
  state.step = 'investigator_turn';
  inv.actions_remaining = profile.base_actions_per_turn; // T01: always fresh 3 actions
  state.usage_counters.per_turn = {};
  emitEvent(state, staged, causationId, txId, 'TurnStarted', {
    investigator_id: invId,
    actions: inv.actions_remaining,
  });
}

function continuePhaseWork(state, registry, lock, staged, causationId, txId, budget) {
  if (state.status !== 'running') return;

  // Finish any deferred action / AoO first
  if ((state.pending_aoo_queue?.length || 0) > 0 || state.deferred_action) {
    runDeferredActionIfReady(state, registry, lock, staged, causationId, txId, budget);
    if (state.status !== 'running') return;
  }

  if (state.phase === 'setup' && (state.pending_mulligan?.length || 0) > 0) {
    const invId = state.pending_mulligan[0];
    const frameId = nextId(state, 'frame');
    state.execution_frames.push({ frame_id: frameId, kind: 'phase', status: 'suspended' });
    state.pending_choice = {
      choice_id: nextId(state, 'choice'),
      frame_id: frameId,
      eligible_investigators: [invId],
      kind: 'mulligan',
      investigator_id: invId,
      visibility: 'eligible_only',
    };
    state.status = 'awaiting_choice';
    return;
  }

  if (state.phase === 'setup' && (state.pending_mulligan?.length || 0) === 0) {
    const profile = getRuleProfile(state.profile.id);
    state.round = 1;
    const firstPhase = profile.skip_first_round_mythos ? 'investigation' : 'mythos'; // T02
    enterPhase(state, registry, lock, firstPhase, staged, causationId, txId, budget);
    return;
  }

  if (state.phase === 'mythos') {
    while ((state.pending_encounter_draws?.length || 0) > 0 && state.status === 'running') {
      const invId = state.pending_encounter_draws.shift();
      drawEncounterCard(state, registry, lock, invId, staged, causationId, txId, budget);
    }
    if (state.status === 'running') {
      enterPhase(state, registry, lock, 'investigation', staged, causationId, txId, budget);
    }
    return;
  }

  if (state.phase === 'enemy') {
    while ((state.pending_enemy_attacks?.length || 0) > 0 && state.status === 'running') {
      const { enemy_id, target_id } = state.pending_enemy_attacks.shift();
      const inv = state.investigators[target_id];
      const enemy = state.card_instances[enemy_id];
      if (!inv || inv.status !== 'active' || !enemy || enemy.exhausted || enemy.engaged_with !== target_id) continue;
      const eDef = getCardDef(state, registry, lock, enemy);
      const eFace = getActiveFace(eDef, enemy.face_id);
      enemy.exhausted = true;
      emitEvent(state, staged, causationId, txId, 'EnemyAttack', {
        enemy_instance_id: enemy_id,
        card_id: eDef.id,
        investigator_id: target_id,
        damage: eFace.damage || 0,
        horror: eFace.horror || 0,
      });
      applyDamageOrHorror(
        state,
        registry,
        lock,
        target_id,
        { damage: eFace.damage || 0, horror: eFace.horror || 0, direct: false },
        staged,
        causationId,
        txId,
        budget
      );
    }
    if (state.status === 'running') {
      enterPhase(state, registry, lock, 'upkeep', staged, causationId, txId, budget);
    }
    return;
  }

  if (state.phase === 'upkeep') {
    const profile = getRuleProfile(state.profile.id);
    while ((state.pending_upkeep_investigators?.length || 0) > 0 && state.status === 'running') {
      const invId = state.pending_upkeep_investigators.shift();
      const inv = state.investigators[invId];
      if (!inv || inv.status !== 'active') continue;
      drawPlayerCard(state, registry, lock, invId, staged, causationId, txId, budget);
      if (state.status !== 'running' || inv.status !== 'active') return;
      inv.resources += 1;
      emitEvent(state, staged, causationId, txId, 'ResourceChanged', { investigator_id: invId, delta: 1 });

      // T16: Hand size limit check (default 8)
      const hand = state.zones[`hand:${invId}`] || [];
      if (hand.length > profile.hand_size_limit) {
        const mustDiscard = hand.length - profile.hand_size_limit;
        const frameId = nextId(state, 'frame');
        state.execution_frames.push({ frame_id: frameId, kind: 'phase', status: 'suspended' });
        state.pending_choice = {
          choice_id: nextId(state, 'choice'),
          frame_id: frameId,
          eligible_investigators: [invId],
          kind: 'discard_hand',
          investigator_id: invId,
          min: mustDiscard,
          max: mustDiscard,
          visibility: 'eligible_only',
        };
        state.status = 'awaiting_choice';
        emitEvent(state, staged, causationId, txId, 'ChoiceRequested', {
          choice_id: state.pending_choice.choice_id,
          kind: 'discard_hand',
          investigator_id: invId,
          count: mustDiscard,
        });
        return;
      }
    }
    if (state.status === 'running') {
      state.round += 1;
      enterPhase(state, registry, lock, 'mythos', staged, causationId, txId, budget);
    }
  }
}

export const RulesEngine = {
  start({ lock, setupPlan, deckSnapshots, rngSeed, sessionId = null, skipMulligan = false, registry }) {
    const profile = getRuleProfile(lock.rules_profile);
    const scenario = registry.resolve(lock, setupPlan.scenario_ref);
    const rng = createRngState(rngSeed);
    const budget = createBudget();
    const staged = [];

    const state = {
      schema_version: SCHEMA_VERSION,
      session_id: sessionId || `s_${Date.now().toString(36)}`,
      campaign_instance_id: setupPlan.campaign_instance_id || null,
      scenario_node_id: setupPlan.scenario_node_id || null,
      visit_index: setupPlan.visit_index || 1,
      content_lock_hash: lock.manifest_set_hash,
      profile: { id: profile.id, revision: profile.revision },
      scenario_ref: setupPlan.scenario_ref,
      difficulty: setupPlan.difficulty,
      parameters: deepClone(setupPlan.parameters),
      status: 'preparing',
      state_version: 0,
      round: 0,
      phase: 'setup',
      step: 'preparing',
      starting_investigator_count: deckSnapshots.length,
      lead_investigator_id: deckSnapshots[0]?.investigator_id || 'i_001',
      active_investigator_id: null,
      turn_order: [],
      investigators: {},
      card_instances: {},
      zones: {
        encounter_deck: [],
        encounter_discard: [],
        act_active: [],
        agenda_active: [],
        victory_display: [],
        removed_from_game: [],
      },
      locations: {},
      map_edges: [],
      chaos_bag: [],
      sealed_tokens: {},
      act_stack: [],
      agenda_stack: [],
      scenario_flags: {},
      modifier_instances: {},
      usage_counters: { per_turn: {}, per_round: {}, per_game: {} },
      execution_frames: [],
      pending_choice: null,
      active_test: null,
      last_test_report: null,
      pending_mulligan: [],
      pending_encounter_draws: [],
      pending_enemy_attacks: [],
      pending_upkeep_investigators: [],
      pending_aoo_queue: [],
      deferred_action: null,
      rng,
      resolution: null,
      event_log: [],
      _id_seq: 0,
      _event_seq: 0,
    };

    // Initialize declared flags
    for (const [fk, decl] of Object.entries(scenario.flags || {})) {
      state.scenario_flags[fk] = decl.default;
    }

    // Create investigator records
    for (let idx = 0; idx < deckSnapshots.length; idx++) {
      const snap = deckSnapshots[idx];
      const invId = snap.investigator_id || `i_${String(idx + 1).padStart(3, '0')}`;
      const invDef = registry.resolve(lock, snap.investigator_ref);
      const face = getActiveFace(invDef, 'front');
      const pInfo = (setupPlan.participants || []).find((p) => p.investigator_id === invId);
      const trauma = pInfo?.trauma || snap.trauma || { physical: 0, mental: 0 };

      state.investigators[invId] = {
        investigator_id: invId,
        investigator_ref: { id: invDef.id, revision: invDef.revision },
        owner_player_id: snap.owner_player_id || invId,
        is_bot: Boolean(snap.is_bot),
        location_node_id: null,
        status: 'active',
        defeat_reason: null,
        resources: 0,
        clues: 0,
        damage: Math.min((face.health || 6) - 1, trauma.physical || 0),
        horror: Math.min((face.sanity || 6) - 1, trauma.mental || 0),
        max_health: face.health,
        max_sanity: face.sanity,
        actions_remaining: 0,
        base_stats: deepClone(face.stats),
        deck_snapshot_id: snap.deck_snapshot_id,
        turn_completed: false,
      };
      state.zones[`deck:${invId}`] = [];
      state.zones[`hand:${invId}`] = [];
      state.zones[`play:${invId}`] = [];
      state.zones[`threat:${invId}`] = [];
      state.zones[`discard:${invId}`] = [];
    }

    // Execute compiled setup steps
    for (const step of setupPlan.steps) {
      switch (step.op) {
        case 'build_map': {
          state.map_edges = deepClone(scenario.map.edges || []);
          for (const node of scenario.map.nodes) {
            const ci = createCardInstance(state, node.card_ref, {
              face_id: node.initial_face,
              zone_id: 'map_locations',
              location_node_id: node.node_id,
              visibility: node.initial_face === 'revealed' ? 'public' : 'hidden',
            });
            const cardDef = registry.resolve(lock, node.card_ref);
            const face = getActiveFace(cardDef, node.initial_face);
            const clues = node.initial_face === 'revealed'
              ? evaluateDynamicValue(face.clue_value ?? 0, state, null, budget)
              : 0;
            state.locations[node.node_id] = {
              node_id: node.node_id,
              card_instance_id: ci.instance_id,
              card_ref: node.card_ref,
              revealed: node.initial_face === 'revealed',
              shroud: face.shroud ?? 0,
              clues,
              layout: node.layout || { x: 50, y: 50 },
            };
            state.zones[`location:${node.node_id}`] = [];
          }
          break;
        }
        case 'place_investigators': {
          for (const inv of Object.values(state.investigators)) {
            inv.location_node_id = step.node;
          }
          break;
        }
        case 'build_encounter_deck': {
          const allEncounterIds = [];
          for (const esRef of scenario.encounter_sets || []) {
            const es = registry.resolve(lock, esRef);
            for (const entry of es.entries || []) {
              for (let q = 0; q < entry.quantity; q++) {
                const ci = createCardInstance(state, entry.card_ref, {
                  face_id: 'front',
                  zone_id: 'encounter_deck',
                  visibility: 'hidden',
                });
                allEncounterIds.push(ci.instance_id);
              }
            }
          }
          state.zones.encounter_deck = deterministicShuffle(allEncounterIds, state.rng);
          break;
        }
        case 'initialize_progress_stacks': {
          for (const ref of scenario.act_stack || []) {
            const ci = createCardInstance(state, ref, { face_id: 'front', zone_id: 'act_stack', visibility: 'public' });
            state.act_stack.push(ci.instance_id);
          }
          const firstAct = state.act_stack.shift();
          if (firstAct) moveCardToZone(state, firstAct, 'act_active', { visibility: 'public' });

          for (const ref of scenario.agenda_stack || []) {
            const ci = createCardInstance(state, ref, { face_id: 'front', zone_id: 'agenda_stack', visibility: 'public' });
            state.agenda_stack.push(ci.instance_id);
          }
          const firstAgenda = state.agenda_stack.shift();
          if (firstAgenda) moveCardToZone(state, firstAgenda, 'agenda_active', { visibility: 'public' });
          break;
        }
        case 'initialize_chaos_bag': {
          const diffProfile = scenario.difficulty_profiles[setupPlan.difficulty];
          const bag = [];
          for (const entry of diffProfile.bag || []) {
            for (let i = 0; i < entry.count; i++) {
              bag.push({
                token_id: nextId(state, 'tok'),
                kind: entry.kind,
                value: entry.value ?? null,
                symbol: entry.symbol ?? null,
              });
            }
          }
          for (const adj of setupPlan.chaos_bag_adjustments || []) {
            if (adj.op === 'add') {
              bag.push({ token_id: nextId(state, 'tok'), kind: adj.kind, value: adj.value ?? null, symbol: adj.symbol ?? null });
            }
          }
          state.chaos_bag = bag;
          break;
        }
        case 'initialize_player_decks': {
          for (let idx = 0; idx < deckSnapshots.length; idx++) {
            const snap = deckSnapshots[idx];
            const invId = snap.investigator_id || `i_${String(idx + 1).padStart(3, '0')}`;
            const ids = [];
            for (const entry of snap.entries || []) {
              for (let q = 0; q < entry.quantity; q++) {
                const ci = createCardInstance(state, entry.card_ref, {
                  face_id: 'front',
                  owner_id: invId,
                  controller_id: invId,
                  zone_id: `deck:${invId}`,
                  visibility: 'hidden',
                });
                ids.push(ci.instance_id);
              }
            }
            state.zones[`deck:${invId}`] = deterministicShuffle(ids, state.rng);
          }
          break;
        }
        case 'draw_opening_hands': {
          for (const invId of Object.keys(state.investigators)) {
            for (let i = 0; i < profile.starting_hand_size; i++) {
              drawPlayerCard(state, registry, lock, invId, staged, 'setup', 'tx_setup', budget, { skipWeakness: true });
            }
            // Shuffle aside weaknesses back into player deck
            const asideZone = `set_aside_opening:${invId}`;
            if (state.zones[asideZone]?.length) {
              const combined = [...state.zones[`deck:${invId}`], ...state.zones[asideZone]];
              state.zones[asideZone] = [];
              state.zones[`deck:${invId}`] = deterministicShuffle(combined, state.rng);
              for (const cid of state.zones[`deck:${invId}`]) {
                state.card_instances[cid].zone_id = `deck:${invId}`;
                state.card_instances[cid].visibility = 'hidden';
              }
            }
          }
          break;
        }
        case 'mulligan': {
          if (!skipMulligan) {
            state.pending_mulligan = Object.keys(state.investigators).filter((id) => !state.investigators[id].is_bot);
          }
          break;
        }
        case 'grant_starting_resources': {
          for (const inv of Object.values(state.investigators)) {
            inv.resources = step.amount ?? 5;
          }
          break;
        }
        case 'spawn_enemy': {
          spawnEnemyCard(state, registry, lock, step.card_ref, step.node, state.lead_investigator_id, staged, 'setup', 'tx_setup');
          break;
        }
        case 'add_doom_to_agenda': {
          const agId = state.zones.agenda_active?.[0];
          if (agId && state.card_instances[agId]) {
            state.card_instances[agId].counters.doom = (state.card_instances[agId].counters.doom || 0) + (step.amount ?? 1);
          }
          break;
        }
        case 'enter_first_round': {
          state.status = 'running';
          continuePhaseWork(state, registry, lock, staged, 'setup', 'tx_setup', budget);
          break;
        }
      }
    }

    state.state_version = 1;
    return { state, events: staged };
  },

  execute(state, command, { registry, lock, actorPlayerId = null, forcedToken = null }) {
    if (state.status === 'completed' || state.status === 'halted') {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Session is ${state.status} and accepts no commands`);
    }
    if (command.expected_version !== undefined && command.expected_version !== state.state_version) {
      throw new DomainError(
        ERROR_CODES.STALE_VERSION,
        `Expected state_version ${command.expected_version}, current is ${state.state_version}`,
        { expected: command.expected_version, current: state.state_version }
      );
    }

    const work = deepClone(state);
    const staged = [];
    const budget = createBudget();
    const causationId = command.command_id || nextId(work, 'cmd');
    const txId = nextId(work, 'tx');
    const profile = getRuleProfile(work.profile.id);
    const p = command.payload || {};

    const verifyOwnership = (invId) => {
      const inv = work.investigators[invId];
      if (!inv) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Unknown investigator ${invId}`);
      if (actorPlayerId && inv.owner_player_id !== actorPlayerId && !inv.is_bot) {
        throw new DomainError(ERROR_CODES.FORBIDDEN, `Player ${actorPlayerId} does not control investigator ${invId}`);
      }
      return inv;
    };

    if (command.kind === 'respond_choice' || command.kind === 'commit_card' || command.kind === 'pass_window') {
      const choice = work.pending_choice;
      if (!choice) {
        throw new DomainError(ERROR_CODES.INVALID_CHOICE, 'No pending choice to respond to');
      }
      if (p.choice_id && p.choice_id !== choice.choice_id) {
        throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Choice ID mismatch (${p.choice_id} != ${choice.choice_id})`);
      }

      if (choice.kind === 'mulligan') {
        const invId = choice.investigator_id;
        verifyOwnership(invId);
        const discardIds = p.discard_instance_ids || [];
        const hand = work.zones[`hand:${invId}`] || [];
        for (const cid of discardIds) {
          if (!hand.includes(cid)) {
            throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Card ${cid} is not in hand for mulligan`);
          }
        }
        // Set aside chosen cards, draw replacements (skipping weaknesses), shuffle discarded back in
        for (const cid of discardIds) {
          moveCardToZone(work, cid, `mulligan_aside:${invId}`, { visibility: 'owner' });
        }
        for (let i = 0; i < discardIds.length; i++) {
          drawPlayerCard(work, registry, lock, invId, staged, causationId, txId, budget, { skipWeakness: true });
        }
        const returnCards = [
          ...(work.zones[`mulligan_aside:${invId}`] || []),
          ...(work.zones[`set_aside_opening:${invId}`] || []),
        ];
        work.zones[`mulligan_aside:${invId}`] = [];
        work.zones[`set_aside_opening:${invId}`] = [];
        if (returnCards.length) {
          const combined = [...work.zones[`deck:${invId}`], ...returnCards];
          work.zones[`deck:${invId}`] = deterministicShuffle(combined, work.rng);
          for (const cid of work.zones[`deck:${invId}`]) {
            work.card_instances[cid].zone_id = `deck:${invId}`;
            work.card_instances[cid].visibility = 'hidden';
          }
        }
        work.pending_mulligan = work.pending_mulligan.filter((id) => id !== invId);
        work.execution_frames = work.execution_frames.filter((f) => f.frame_id !== choice.frame_id);
        work.pending_choice = null;
        work.status = 'running';
        emitEvent(work, staged, causationId, txId, 'ChoiceAnswered', { kind: 'mulligan', investigator_id: invId, replaced_count: discardIds.length });
        continuePhaseWork(work, registry, lock, staged, causationId, txId, budget);
      } else if (choice.kind === 'choose_turn') {
        const chosenId = p.investigator_id || p.value;
        if (!choice.eligible_investigators.includes(chosenId)) {
          throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Investigator ${chosenId} is not eligible to take a turn`);
        }
        work.execution_frames = work.execution_frames.filter((f) => f.frame_id !== choice.frame_id);
        work.pending_choice = null;
        work.status = 'running';
        emitEvent(work, staged, causationId, txId, 'ChoiceAnswered', { kind: 'choose_turn', investigator_id: chosenId });
        startInvestigatorTurn(work, chosenId, staged, causationId, txId);
      } else if (choice.kind === 'commit_cards') {
        const test = work.active_test;
        if (!test) throw new DomainError(ERROR_CODES.INVALID_CHOICE, 'No active skill test');

        if (command.kind === 'commit_card') {
          const invId = p.investigator_id || test.actor;
          verifyOwnership(invId);
          if (!choice.eligible_investigators.includes(invId)) {
            throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Investigator ${invId} is not at the test location`);
          }
          const cid = p.card_instance_id;
          const hand = work.zones[`hand:${invId}`] || [];
          if (!hand.includes(cid)) {
            throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Card ${cid} not in hand`);
          }
          if (invId !== test.actor) {
            const alreadyByAlly = test.committed.filter((c) => c.owner_id === invId).length;
            if (alreadyByAlly >= profile.ally_commit_limit) {
              throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Supporting investigator can commit at most ${profile.ally_commit_limit} card`);
            }
          }
          const ci = work.card_instances[cid];
          const def = getCardDef(work, registry, lock, ci);
          const face = getActiveFace(def, ci.face_id);
          const icons = (face.skill_icons?.[test.stat] || 0) + (face.skill_icons?.wild || 0);
          if (icons <= 0) {
            throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Card ${def.id} has no matching ${test.stat} or wild icons`);
          }
          moveCardToZone(work, cid, 'committed_test', { visibility: 'public' });
          test.committed.push({ instance_id: cid, owner_id: invId, card_id: def.id, icons });
          emitEvent(work, staged, causationId, txId, 'CardCommitted', {
            test_id: test.test_id,
            investigator_id: invId,
            instance_id: cid,
            card_id: def.id,
            icons,
          });
        } else {
          // Confirm commitments & reveal chaos token!
          // Support batch committing in respond_choice payload too
          for (const item of p.commits || []) {
            const invId = item.investigator_id || test.actor;
            verifyOwnership(invId);
            if (!choice.eligible_investigators.includes(invId)) {
              throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Investigator ${invId} cannot support this test`);
            }
            const cid = item.card_instance_id;
            const hand = work.zones[`hand:${invId}`] || [];
            if (!hand.includes(cid)) throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Card ${cid} not in hand`);
            if (invId !== test.actor) {
              const alreadyByAlly = test.committed.filter((c) => c.owner_id === invId).length;
              if (alreadyByAlly >= profile.ally_commit_limit) {
                throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Supporting investigator limit exceeded`);
              }
            }
            const ci = work.card_instances[cid];
            const def = getCardDef(work, registry, lock, ci);
            const face = getActiveFace(def, ci.face_id);
            const icons = (face.skill_icons?.[test.stat] || 0) + (face.skill_icons?.wild || 0);
            if (icons <= 0) throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Card ${def.id} lacks matching skill icons`);
            moveCardToZone(work, cid, 'committed_test', { visibility: 'public' });
            test.committed.push({ instance_id: cid, owner_id: invId, card_id: def.id, icons });
            emitEvent(work, staged, causationId, txId, 'CardCommitted', {
              test_id: test.test_id,
              investigator_id: invId,
              instance_id: cid,
              card_id: def.id,
              icons,
            });
          }
          resolveSkillTest(work, registry, lock, staged, causationId, txId, budget, { forcedToken });
        }
      } else if (choice.kind === 'assign_damage') {
        const invId = choice.investigator_id;
        verifyOwnership(invId);
        const allocations = p.allocations || [];
        let sumDmg = 0;
        let sumHor = 0;
        const assetMap = new Map(choice.assets.map((a) => [a.instance_id, a]));

        for (const al of allocations) {
          const d = al.damage || 0;
          const h = al.horror || 0;
          if (!Number.isInteger(d) || !Number.isInteger(h) || d < 0 || h < 0) {
            throw new DomainError(ERROR_CODES.INVALID_CHOICE, 'Invalid negative/non-integer allocation');
          }
          if (al.target_id !== invId) {
            const info = assetMap.get(al.target_id);
            if (!info) throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Target ${al.target_id} is not an eligible soak asset`);
            if (d > info.remaining_health || h > info.remaining_sanity) {
              throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Allocation exceeds remaining asset capacity`);
            }
          }
          sumDmg += d;
          sumHor += h;
        }
        if (sumDmg !== choice.damage || sumHor !== choice.horror) {
          throw new DomainError(
            ERROR_CODES.INVALID_CHOICE,
            `Allocated (${sumDmg} dmg, ${sumHor} hor) must exactly equal incoming (${choice.damage} dmg, ${choice.horror} hor)`
          );
        }

        work.execution_frames = work.execution_frames.filter((f) => f.frame_id !== choice.frame_id);
        work.pending_choice = null;
        work.status = 'running';

        let invDmg = 0;
        let invHor = 0;
        for (const al of allocations) {
          if (al.target_id === invId) {
            invDmg += al.damage || 0;
            invHor += al.horror || 0;
          } else {
            const ci = work.card_instances[al.target_id];
            const def = getCardDef(work, registry, lock, ci);
            const face = getActiveFace(def, ci.face_id);
            ci.damage += al.damage || 0;
            ci.horror += al.horror || 0;
            emitEvent(work, staged, causationId, txId, 'DamageApplied', {
              target_type: 'asset',
              target_id: ci.instance_id,
              card_id: def.id,
              damage: al.damage || 0,
              horror: al.horror || 0,
            });
            if ((face.health != null && ci.damage >= face.health) || (face.sanity != null && ci.horror >= face.sanity)) {
              moveCardToZone(work, ci.instance_id, `discard:${invId}`, { visibility: 'public' });
              emitEvent(work, staged, causationId, txId, 'AssetDefeated', {
                investigator_id: invId,
                instance_id: ci.instance_id,
                card_id: def.id,
              });
            }
          }
        }
        if (invDmg > 0 || invHor > 0) {
          applyDirectDamageToInvestigator(work, registry, lock, invId, invDmg, invHor, staged, causationId, txId, budget);
        }
        if (work.status === 'running') {
          continuePhaseWork(work, registry, lock, staged, causationId, txId, budget);
        }
      } else if (choice.kind === 'discard_hand') {
        const invId = choice.investigator_id;
        verifyOwnership(invId);
        const ids = p.discard_instance_ids || [];
        const uniqueIds = [...new Set(ids)];
        const hand = work.zones[`hand:${invId}`] || [];
        if (uniqueIds.length !== choice.min) {
          throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Must discard exactly ${choice.min} cards`);
        }
        for (const cid of uniqueIds) {
          if (!hand.includes(cid)) throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Card ${cid} is not in hand`);
        }
        for (const cid of uniqueIds) {
          moveCardToZone(work, cid, `discard:${invId}`, { visibility: 'public' });
          emitEvent(work, staged, causationId, txId, 'CardMoved', { investigator_id: invId, instance_id: cid, to: `discard:${invId}` });
        }
        work.execution_frames = work.execution_frames.filter((f) => f.frame_id !== choice.frame_id);
        work.pending_choice = null;
        work.status = 'running';
        emitEvent(work, staged, causationId, txId, 'ChoiceAnswered', { kind: 'discard_hand', investigator_id: invId, count: uniqueIds.length });
        continuePhaseWork(work, registry, lock, staged, causationId, txId, budget);
      } else {
        throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unsupported choice kind: ${choice.kind}`);
      }
    } else if (command.kind === 'choose_turn') {
      if (!work.pending_choice || work.pending_choice.kind !== 'choose_turn') {
        throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Not currently choosing turn order');
      }
      const chosenId = p.investigator_id;
      if (!work.pending_choice.eligible_investigators.includes(chosenId)) {
        throw new DomainError(ERROR_CODES.INVALID_CHOICE, `Investigator ${chosenId} not eligible`);
      }
      work.execution_frames = work.execution_frames.filter((f) => f.frame_id !== work.pending_choice.frame_id);
      work.pending_choice = null;
      work.status = 'running';
      startInvestigatorTurn(work, chosenId, staged, causationId, txId);
    } else if (command.kind === 'end_turn') {
      if (work.status !== 'running' || work.phase !== 'investigation') {
        throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Can only end turn during investigation phase');
      }
      const invId = p.investigator_id || work.active_investigator_id;
      if (invId !== work.active_investigator_id) {
        throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Not this investigator turn');
      }
      verifyOwnership(invId);
      const inv = work.investigators[invId];
      inv.actions_remaining = 0; // T01: unused actions do not carry over
      inv.turn_completed = true;
      work.active_investigator_id = null;
      emitEvent(work, staged, causationId, txId, 'TurnEnded', { investigator_id: invId });
      beginNextInvestigationTurn(work, registry, lock, staged, causationId, txId, budget);
    } else if (command.kind === 'perform_action') {
      if (work.status !== 'running' || work.phase !== 'investigation') {
        throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Actions can only be performed during investigation phase when no choice is pending');
      }
      const invId = p.investigator_id || work.active_investigator_id;
      if (invId !== work.active_investigator_id) {
        throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `It is currently ${work.active_investigator_id}'s turn`);
      }
      const inv = verifyOwnership(invId);
      const action = p.action;

      if (action === 'advance_act') {
        // Free player window act advancement (no action cost, no AoO)
        advanceAct(work, registry, lock, invId, staged, causationId, txId, budget);
      } else if (action === 'draw_card') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        work.deferred_action = { kind: 'draw_card', actor: invId };
        triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else if (action === 'gain_resource') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        work.deferred_action = { kind: 'gain_resource', actor: invId };
        triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else if (action === 'move') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        const targetNode = p.target_node_id;
        const connected = getConnectedNodes(work, inv.location_node_id);
        if (!connected.includes(targetNode)) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Location ${targetNode} is not connected to ${inv.location_node_id}`);
        }
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        work.deferred_action = { kind: 'move', actor: invId, target_node_id: targetNode };
        triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else if (action === 'investigate') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        work.deferred_action = { kind: 'investigate', actor: invId };
        triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else if (action === 'engage') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        const enemyId = p.target_enemy_id;
        const locEnemies = getLocationEnemies(work, inv.location_node_id);
        const enemy = locEnemies.find((e) => e.instance_id === enemyId && e.engaged_with !== invId);
        if (!enemy) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'No valid unengaged enemy at current location');
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        work.deferred_action = { kind: 'engage', actor: invId, target_enemy_id: enemyId };
        triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else if (action === 'fight') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        const enemyId = p.target_enemy_id;
        const locEnemies = getLocationEnemies(work, inv.location_node_id);
        const enemy = locEnemies.find((e) => e.instance_id === enemyId);
        if (!enemy) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Target enemy not at current location');
        const eDef = getCardDef(work, registry, lock, enemy);
        const eFace = getActiveFace(eDef, enemy.face_id);
        if ((eFace.keywords || []).includes('aloof') && enemy.engaged_with !== invId) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Must engage Aloof enemy before fighting it');
        }
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        // Fight is safe (no AoO)
        startSkillTest(work, registry, lock, {
          actor: invId,
          stat: 'combat',
          difficulty: eFace.fight ?? 2,
          action_kind: 'fight',
          target_enemy_id: enemyId,
        }, staged, causationId, txId);
      } else if (action === 'evade') {
        if (inv.actions_remaining < 1) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'No actions remaining');
        const enemyId = p.target_enemy_id;
        const engaged = getEngagedEnemies(work, registry, lock, invId);
        const enemy = engaged.find((e) => e.instance_id === enemyId);
        if (!enemy) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Can only evade an enemy engaged with you');
        const eDef = getCardDef(work, registry, lock, enemy);
        const eFace = getActiveFace(eDef, enemy.face_id);
        inv.actions_remaining -= 1;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: 1, action });
        // Evade is safe (no AoO)
        startSkillTest(work, registry, lock, {
          actor: invId,
          stat: 'agility',
          difficulty: eFace.evade ?? 2,
          action_kind: 'evade',
          target_enemy_id: enemyId,
        }, staged, causationId, txId);
      } else if (action === 'play_card') {
        const cid = p.card_instance_id;
        const hand = work.zones[`hand:${invId}`] || [];
        if (!hand.includes(cid)) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Card not in hand');
        const ci = work.card_instances[cid];
        const def = getCardDef(work, registry, lock, ci);
        if (def.card_type !== 'asset' && def.card_type !== 'event') {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Cannot play card of type ${def.card_type}`);
        }
        const face = getActiveFace(def, ci.face_id);
        const isFast = (face.keywords || []).includes('fast');
        const actionCost = isFast ? 0 : 1;
        const resCost = face.cost ?? 0;
        if (inv.actions_remaining < actionCost) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'Not enough actions');
        if (inv.resources < resCost) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, `Need ${resCost} resources, have ${inv.resources}`);

        const designators = face.action_designators || [];
        const isSafe = isFast || designators.some((d) => profile.safe_action_designators.includes(d)); // T07

        inv.actions_remaining -= actionCost;
        inv.resources -= resCost;
        emitEvent(work, staged, causationId, txId, 'CostPaid', { investigator_id: invId, actions: actionCost, resources: resCost, card_id: def.id });

        work.deferred_action = {
          kind: def.card_type === 'asset' ? 'play_asset' : 'play_event',
          actor: invId,
          card_instance_id: cid,
          target_enemy_id: p.target_enemy_id || null,
        };
        if (!isSafe) {
          triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        }
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else if (action === 'activate_ability') {
        const sourceId = p.source_instance_id;
        const abilityId = p.ability_id;

        let sourceDef;
        let sourceFace;
        let sourceCi = null;

        if (sourceId === invId) {
          sourceDef = registry.resolve(lock, inv.investigator_ref);
          sourceFace = getActiveFace(sourceDef, 'front');
        } else {
          sourceCi = work.card_instances[sourceId];
          if (!sourceCi) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Unknown source ${sourceId}`);
          // Validate card is accessible: play:<inv>, threat:<inv>, or current location
          const loc = work.locations[inv.location_node_id];
          const validSource =
            sourceCi.zone_id === `play:${invId}` ||
            sourceCi.zone_id === `threat:${invId}` ||
            (loc && loc.card_instance_id === sourceId && loc.revealed);
          if (!validSource) {
            throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Source card ${sourceId} is not accessible`);
          }
          sourceDef = getCardDef(work, registry, lock, sourceCi);
          sourceFace = getActiveFace(sourceDef, sourceCi.face_id);
        }

        const ability = (sourceFace.abilities || []).find((a) => a.ability_id === abilityId);
        if (!ability) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Ability ${abilityId} not found on ${sourceDef.id}`);

        // Check conditions
        if (ability.conditions && !evalExpr(ability.conditions, { state: work, actor: invId, source_instance_id: sourceId }, budget)) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Conditions not met for ability ${abilityId}`);
        }

        // Check usage limits (per_round / per_turn / per_game) — E01 independent per instance!
        const limitKey = `${sourceId}:${abilityId}`;
        if (ability.limits?.per_round && (work.usage_counters.per_round[limitKey] || 0) >= ability.limits.per_round) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Ability ${abilityId} reached per-round limit`);
        }
        if (ability.limits?.per_turn && (work.usage_counters.per_turn[limitKey] || 0) >= ability.limits.per_turn) {
          throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Ability ${abilityId} reached per-turn limit`);
        }

        // Validate costs
        const costs = ability.costs || {};
        const actCost = costs.actions || 0;
        const resCost = costs.resources || 0;
        const clueCost = costs.clues || 0;
        if (inv.actions_remaining < actCost) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'Not enough actions');
        if (inv.resources < resCost) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'Not enough resources');
        if (inv.clues < clueCost) throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'Not enough clues');
        if (costs.exhaust_source && (!sourceCi || sourceCi.exhausted)) {
          throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, 'Source card is already exhausted');
        }
        for (const [tokName, tokQty] of Object.entries(costs.tokens || {})) {
          if (!sourceCi || (sourceCi.counters?.[tokName] || 0) < tokQty) {
            throw new DomainError(ERROR_CODES.INSUFFICIENT_COST, `Not enough ${tokName} tokens (need ${tokQty})`);
          }
        }

        // Pay costs (non-refundable even if later effect cancels/fails — E03, T19)
        inv.actions_remaining -= actCost;
        inv.resources -= resCost;
        inv.clues -= clueCost;
        if (costs.exhaust_source && sourceCi) sourceCi.exhausted = true;
        for (const [tokName, tokQty] of Object.entries(costs.tokens || {})) {
          sourceCi.counters[tokName] -= tokQty;
        }
        if (ability.limits?.per_round) {
          work.usage_counters.per_round[limitKey] = (work.usage_counters.per_round[limitKey] || 0) + 1;
        }
        if (ability.limits?.per_turn) {
          work.usage_counters.per_turn[limitKey] = (work.usage_counters.per_turn[limitKey] || 0) + 1;
        }

        emitEvent(work, staged, causationId, txId, 'CostPaid', {
          investigator_id: invId,
          source_instance_id: sourceId,
          ability_id: abilityId,
          actions: actCost,
          resources: resCost,
          clues: clueCost,
          tokens: costs.tokens || null,
          exhausted: Boolean(costs.exhaust_source),
        });

        const designators = ability.action_designators || [];
        const isSafe = actCost === 0 || designators.some((d) => profile.safe_action_designators.includes(d));

        work.deferred_action = {
          kind: 'activate_ability',
          actor: invId,
          source_instance_id: sourceId,
          target_enemy_id: p.target_enemy_id || null,
          effects: ability.effects || [],
        };
        if (!isSafe) {
          triggerOpportunityAttacks(work, registry, lock, invId, staged, causationId, txId, budget);
        }
        runDeferredActionIfReady(work, registry, lock, staged, causationId, txId, budget);
      } else {
        throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Unknown action: ${action}`);
      }
    } else {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Unknown command kind: ${command.kind}`);
    }

    // Auto-end turn if active investigator used all actions and is running? No — let players still play Fast cards or Advance Act before clicking End Turn!
    work.state_version += 1;
    validateInvariants(work);
    return { state: work, events: staged };
  },

  project(state, { viewerPlayerId = null, revealAll = false } = {}) {
    // M03 & M04: Redact hidden hands, deck orders, and RNG internal state!
    const ownedInvIds = new Set(
      Object.values(state.investigators)
        .filter((inv) => revealAll || inv.owner_player_id === viewerPlayerId)
        .map((inv) => inv.investigator_id)
    );

    const visibleInstances = {};
    for (const [id, ci] of Object.entries(state.card_instances)) {
      const isPublic = ci.visibility === 'public';
      const isOwnedHand = ci.visibility === 'owner' && ownedInvIds.has(ci.owner_id);
      if (isPublic || isOwnedHand) {
        visibleInstances[id] = deepClone(ci);
      }
    }

    const zones = {};
    for (const [zid, arr] of Object.entries(state.zones)) {
      if (zid === 'encounter_deck' || zid.startsWith('deck:')) {
        zones[zid] = { count: arr.length }; // Never leak deck order!
      } else if (zid.startsWith('hand:')) {
        const ownerInv = zid.slice('hand:'.length);
        if (ownedInvIds.has(ownerInv)) {
          zones[zid] = [...arr];
        } else {
          zones[zid] = { count: arr.length, masked: true };
        }
      } else {
        zones[zid] = [...arr];
      }
    }

    // Viewer-specific sequential cursor so hidden events don't leak gaps
    let cursor = 0;
    const recentEvents = [];
    for (const ev of state.event_log) {
      if (ev.visibility === 'public' || revealAll || (ev.visible_to && ev.visible_to.includes(viewerPlayerId))) {
        cursor += 1;
        recentEvents.push({ ...ev, view_cursor: cursor });
      }
    }

    // Redact pending_choice if eligible_only and viewer is not eligible
    let pendingChoice = null;
    if (state.pending_choice) {
      const pc = state.pending_choice;
      const isEligible = revealAll || pc.eligible_investigators?.some((id) => ownedInvIds.has(id));
      if (pc.visibility === 'eligible_only' && !isEligible) {
        pendingChoice = {
          choice_id: pc.choice_id,
          kind: pc.kind,
          waiting_for: pc.eligible_investigators,
          redacted: true,
        };
      } else {
        pendingChoice = deepClone(pc);
      }
    }

    return {
      schema_version: state.schema_version,
      session_id: state.session_id,
      campaign_instance_id: state.campaign_instance_id,
      scenario_node_id: state.scenario_node_id,
      content_lock_hash: state.content_lock_hash,
      profile: state.profile,
      scenario_ref: state.scenario_ref,
      difficulty: state.difficulty,
      parameters: state.parameters,
      status: state.status,
      state_version: state.state_version,
      round: state.round,
      phase: state.phase,
      step: state.step,
      starting_investigator_count: state.starting_investigator_count,
      lead_investigator_id: state.lead_investigator_id,
      active_investigator_id: state.active_investigator_id,
      investigators: deepClone(state.investigators),
      card_instances: visibleInstances,
      zones,
      locations: deepClone(state.locations),
      map_edges: deepClone(state.map_edges),
      chaos_bag_summary: state.chaos_bag.map((t) => ({ kind: t.kind, value: t.value, symbol: t.symbol })),
      total_doom_in_play: getTotalDoomInPlay(state),
      scenario_flags: deepClone(state.scenario_flags),
      pending_choice: pendingChoice,
      active_test: state.active_test ? deepClone(state.active_test) : null,
      last_test_report: state.last_test_report ? deepClone(state.last_test_report) : null,
      resolution: state.resolution ? deepClone(state.resolution) : null,
      rng_draws: state.rng.draws, // Never expose seed or internal_state!
      events: recentEvents.slice(-50),
      view_cursor: cursor,
    };
  },

  buildResult(state, { registry, lock }) {
    if (state.status !== 'completed' || !state.resolution) {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Cannot build ScenarioResult before scenario is completed');
    }
    const scenario = registry.resolve(lock, state.scenario_ref);
    const contract = scenario.result_contract;

    // Validate outcome_fields strictly against result_contract (S05)
    const outcome_fields = {};
    for (const [fk, spec] of Object.entries(contract.fields || {})) {
      const val = state.scenario_flags[fk];
      if (val === undefined && spec.required) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Required outcome field missing: ${fk}`);
      }
      if (val !== undefined) {
        if (spec.type === 'boolean' && typeof val !== 'boolean') {
          throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Outcome field ${fk} must be boolean`);
        }
        outcome_fields[fk] = val;
      }
    }

    // Calculate Victory Points from victory_display
    let victoryXp = 0;
    for (const cid of state.zones.victory_display || []) {
      const ci = state.card_instances[cid];
      if (!ci) continue;
      const def = getCardDef(state, registry, lock, ci);
      const face = getActiveFace(def, def.card_type === 'location' ? 'revealed' : ci.face_id);
      victoryXp += face.victory_points || 0;
    }
    const totalXp = victoryXp + (state.resolution.xp_bonus || 0);

    const participant_results = Object.values(state.investigators).map((inv) => {
      const trauma_delta = { physical: 0, mental: 0 };
      if (inv.status === 'defeated') {
        if (inv.defeat_reason === 'damage' || inv.defeat_reason === 'both') trauma_delta.physical = 1;
        else if (inv.defeat_reason === 'horror') trauma_delta.mental = 1;
      }
      return {
        investigator_id: inv.investigator_id,
        status: inv.status === 'active' ? 'survived' : inv.status,
        trauma_delta,
        xp_award: totalXp,
        reward_requests: [],
      };
    });

    const core = {
      schema_version: SCHEMA_VERSION,
      result_id: `res_${state.session_id}_${state.state_version}`,
      session_id: state.session_id,
      campaign_instance_id: state.campaign_instance_id,
      scenario_node_id: state.scenario_node_id,
      scenario_ref: state.scenario_ref,
      content_lock_hash: state.content_lock_hash,
      resolution_id: state.resolution.resolution_id,
      final_state_version: state.state_version,
      victory_xp: victoryXp,
      resolution_xp_bonus: state.resolution.xp_bonus || 0,
      outcome_fields,
      participant_results,
    };
    const result_digest = sha256Canonical(core);
    return { ...core, result_digest };
  },
};

function validateInvariants(state) {
  for (const inv of Object.values(state.investigators)) {
    if (inv.resources < 0) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invariant violation: negative resources on ${inv.investigator_id}`);
    }
    if (inv.clues < 0) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invariant violation: negative clues on ${inv.investigator_id}`);
    }
  }
  // Ensure every card instance appears in at most one logical zone
  const seen = new Set();
  for (const [zid, arr] of Object.entries(state.zones)) {
    if (!Array.isArray(arr) || zid === 'victory_display') continue;
    for (const cid of arr) {
      if (seen.has(cid)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invariant violation: card ${cid} in multiple zones (${zid})`);
      }
      seen.add(cid);
    }
  }
}
