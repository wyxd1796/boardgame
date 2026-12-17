// Campaign Service: long-term progression, StartContext, idempotent applyResult, XP ledger & deck upgrades
import {
  SCHEMA_VERSION,
  ERROR_CODES,
  DomainError,
  sha256Canonical,
  deepClone,
} from '../contracts/index.js';
import { evalExpr, validateDeck, calculateUpgradeCost } from '../rules-engine/index.js';

let campaignSeq = 1;
let deckSeq = 1;
let txSeq = 1;

export const CampaignService = {
  createCampaign({ campaignRef, party, difficulty = 'standard', registry, lock, deckStore }) {
    const campaignDef = registry.resolve(lock, campaignRef);
    const id = `cp_${Date.now().toString(36)}_${campaignSeq++}`;

    const log = {};
    for (const [k, spec] of Object.entries(campaignDef.log_schema || {})) {
      log[k] = spec.default;
    }

    const partyState = {};
    for (let i = 0; i < party.length; i++) {
      const p = party[i];
      const invId = p.investigator_id || `i_${String(i + 1).padStart(3, '0')}`;
      const validation = validateDeck({
        investigatorRef: p.investigator_ref,
        entries: p.entries,
        registry,
        lock,
      });
      if (!validation.valid) {
        throw new DomainError(ERROR_CODES.INVALID_DECK, `Invalid starting deck for ${invId}`, { errors: validation.errors });
      }
      const deckId = `deck_${Date.now().toString(36)}_${deckSeq++}`;
      const snapshot = {
        deck_snapshot_id: deckId,
        investigator_id: invId,
        investigator_ref: p.investigator_ref,
        owner_player_id: p.owner_player_id || invId,
        is_bot: Boolean(p.is_bot),
        entries: deepClone(p.entries),
        content_lock_hash: lock.manifest_set_hash,
      };
      deckStore.set(deckId, snapshot);

      partyState[invId] = {
        investigator_id: invId,
        investigator_ref: p.investigator_ref,
        owner_player_id: p.owner_player_id || invId,
        is_bot: Boolean(p.is_bot),
        status: 'active',
        deck_snapshot_id: deckId,
        trauma: { physical: 0, mental: 0 },
        xp_earned: 0,
        xp_spent: 0,
        persistent_counters: {},
        acquired_rewards: [],
      };
    }

    return {
      schema_version: SCHEMA_VERSION,
      campaign_instance_id: id,
      campaign_ref: { id: campaignDef.id, revision: campaignDef.revision },
      content_lock_hash: lock.manifest_set_hash,
      difficulty,
      version: 1,
      status: 'in_progress',
      current_node_id: campaignDef.entry_node,
      active_session_id: null,
      node_visit_counts: {},
      log,
      party: partyState,
      xp_ledger: [],
      applied_results: {}, // result_id -> { digest, resolution_id, applied_at }
      history: [],
      pending_choice: null,
    };
  },

  prepare(campaignState, { registry, lock }) {
    if (campaignState.status === 'completed' || campaignState.status === 'failed') {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Campaign is already ${campaignState.status}`);
    }
    if (campaignState.active_session_id) {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Campaign already has active session ${campaignState.active_session_id}`);
    }
    const campaignDef = registry.resolve(lock, campaignState.campaign_ref);
    const node = campaignDef.nodes.find((n) => n.node_id === campaignState.current_node_id);
    if (!node || node.kind !== 'scenario') {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Current node ${campaignState.current_node_id} is not a scenario node`);
    }

    const visitIndex = (campaignState.node_visit_counts[node.node_id] || 0) + 1;
    const participants = Object.values(campaignState.party)
      .filter((m) => m.status === 'active')
      .map((m) => ({
        investigator_id: m.investigator_id,
        deck_snapshot_id: m.deck_snapshot_id,
        trauma: deepClone(m.trauma),
        persistent_counters: deepClone(m.persistent_counters),
      }));

    return {
      schema_version: SCHEMA_VERSION,
      campaign_instance_id: campaignState.campaign_instance_id,
      scenario_node_id: node.node_id,
      visit_index: visitIndex,
      scenario_ref: node.scenario_ref,
      content_lock_hash: campaignState.content_lock_hash,
      difficulty: campaignState.difficulty,
      parameters: deepClone(node.start_parameters || {}),
      participants,
      chaos_bag_adjustments: [],
    };
  },

  applyResult(campaignState, result, { registry, lock }) {
    // P01 & P02: Idempotent check by result_id + digest
    const existing = campaignState.applied_results[result.result_id];
    if (existing) {
      if (existing.digest === result.result_digest) {
        return { campaign: campaignState, duplicate: true, summary: existing };
      }
      throw new DomainError(
        ERROR_CODES.RESULT_ID_CONFLICT,
        `Result ID ${result.result_id} already applied with different digest`,
        { existing: existing.digest, incoming: result.result_digest }
      );
    }

    // P03: Verify campaign ID, content lock, node, and digest integrity
    if (result.campaign_instance_id !== campaignState.campaign_instance_id) {
      throw new DomainError(ERROR_CODES.FORBIDDEN, 'ScenarioResult belongs to a different campaign');
    }
    if (result.content_lock_hash !== campaignState.content_lock_hash) {
      throw new DomainError(ERROR_CODES.CONTENT_MISMATCH, 'ScenarioResult content_lock_hash mismatch');
    }
    if (result.scenario_node_id !== campaignState.current_node_id) {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Result node ${result.scenario_node_id} does not match current node ${campaignState.current_node_id}`);
    }

    const { result_digest, ...core } = result;
    const expectedDigest = sha256Canonical(core);
    if (expectedDigest !== result_digest) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'ScenarioResult digest verification failed');
    }

    const work = deepClone(campaignState);
    const campaignDef = registry.resolve(lock, work.campaign_ref);
    const node = campaignDef.nodes.find((n) => n.node_id === work.current_node_id);

    // 1. Update typed campaign log via declared result_mapping
    for (const mapRule of node.result_mapping || []) {
      const fromVal = evalExpr({ var: mapRule.from }, { result, log: work.log });
      const targetKey = mapRule.to.replace(/^log\./, '');
      const schemaSpec = campaignDef.log_schema?.[targetKey];
      if (!schemaSpec) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Undeclared campaign log key ${targetKey}`);
      }
      if (mapRule.op === 'set') {
        work.log[targetKey] = fromVal;
      }
    }

    // 2. Apply participant XP and trauma
    for (const pr of result.participant_results || []) {
      const member = work.party[pr.investigator_id];
      if (!member) continue;
      if (pr.xp_award > 0) {
        member.xp_earned += pr.xp_award;
        work.xp_ledger.push({
          transaction_id: `xp_${Date.now().toString(36)}_${txSeq++}`,
          kind: 'award',
          investigator_id: pr.investigator_id,
          xp_delta: pr.xp_award,
          reason: `scenario:${result.scenario_node_id}:${result.resolution_id}`,
          result_id: result.result_id,
        });
      }
      const invDef = registry.resolve(lock, member.investigator_ref);
      const face = invDef.faces[0];
      member.trauma.physical += pr.trauma_delta?.physical || 0;
      member.trauma.mental += pr.trauma_delta?.mental || 0;
      if (member.trauma.physical >= face.health) member.status = 'killed';
      else if (member.trauma.mental >= face.sanity) member.status = 'insane';
    }

    // 3. Evaluate outgoing edges sorted by priority
    const outgoing = (campaignDef.edges || [])
      .filter((e) => e.from === work.current_node_id)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));

    const matchedEdge = outgoing.find((e) => {
      if (e.when === true) return true;
      return Boolean(evalExpr(e.when, { result, log: work.log }));
    });

    if (!matchedEdge) {
      throw new DomainError(
        ERROR_CODES.CAMPAIGN_BRANCH_UNRESOLVED,
        `No outgoing edge matched resolution ${result.resolution_id} from ${work.current_node_id}`
      );
    }

    const nextNode = campaignDef.nodes.find((n) => n.node_id === matchedEdge.to);
    work.node_visit_counts[work.current_node_id] = (work.node_visit_counts[work.current_node_id] || 0) + 1;
    work.current_node_id = nextNode.node_id;
    work.active_session_id = null;

    if (nextNode.kind === 'upgrade') work.status = 'upgrade';
    else if (nextNode.kind === 'terminal') work.status = nextNode.outcome === 'completed' ? 'completed' : 'failed';
    else work.status = 'in_progress';

    const summary = {
      digest: result.result_digest,
      resolution_id: result.resolution_id,
      next_node_id: nextNode.node_id,
      applied_at: new Date().toISOString(),
    };
    work.applied_results[result.result_id] = summary;
    work.history.push({
      node_id: result.scenario_node_id,
      session_id: result.session_id,
      result_id: result.result_id,
      resolution_id: result.resolution_id,
      next_node_id: nextNode.node_id,
    });
    work.version += 1;

    return { campaign: work, duplicate: false, summary };
  },

  changeDeck(campaignState, { investigator_id, after_entries }, { registry, lock, deckStore }) {
    if (campaignState.active_session_id) {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Cannot upgrade deck while a scenario session is active');
    }
    const member = campaignState.party[investigator_id];
    if (!member) throw new DomainError(ERROR_CODES.NOT_FOUND, `Unknown investigator ${investigator_id}`);

    const beforeDeck = deckStore.get(member.deck_snapshot_id);
    if (!beforeDeck) throw new DomainError(ERROR_CODES.NOT_FOUND, `Deck snapshot ${member.deck_snapshot_id} missing`);

    // 1. Validate resulting deck rules (T23, P05)
    const validation = validateDeck({
      investigatorRef: member.investigator_ref,
      entries: after_entries,
      registry,
      lock,
    });
    if (!validation.valid) {
      throw new DomainError(ERROR_CODES.INVALID_DECK, 'Upgraded deck violates deck rules', { errors: validation.errors });
    }

    // 2. Calculate XP cost & verify balance (P05)
    const { totalCost, lineItems } = calculateUpgradeCost({
      beforeEntries: beforeDeck.entries,
      afterEntries: after_entries,
      registry,
      lock,
    });
    const availableXp = member.xp_earned - member.xp_spent;
    if (totalCost > availableXp) {
      throw new DomainError(
        ERROR_CODES.INSUFFICIENT_COST,
        `Upgrade costs ${totalCost} XP, but investigator only has ${availableXp} XP available`,
        { required: totalCost, available: availableXp }
      );
    }

    // 3. Commit atomically
    const work = deepClone(campaignState);
    const workMember = work.party[investigator_id];
    const newDeckId = `deck_${Date.now().toString(36)}_${deckSeq++}`;
    const newSnapshot = {
      ...deepClone(beforeDeck),
      deck_snapshot_id: newDeckId,
      entries: deepClone(after_entries),
    };
    deckStore.set(newDeckId, newSnapshot);

    const tx = {
      transaction_id: `xp_${Date.now().toString(36)}_${txSeq++}`,
      kind: 'upgrade',
      investigator_id,
      before_deck_snapshot_id: beforeDeck.deck_snapshot_id,
      after_deck_snapshot_id: newDeckId,
      xp_delta: -totalCost,
      entries: lineItems,
      reason: 'user_upgrade',
    };
    workMember.deck_snapshot_id = newDeckId;
    workMember.xp_spent += totalCost;
    work.xp_ledger.push(tx);
    work.version += 1;

    return { campaign: work, transaction: tx, deckSnapshot: newSnapshot };
  },

  advanceUpgradeBreak(campaignState, { registry, lock }) {
    const campaignDef = registry.resolve(lock, campaignState.campaign_ref);
    const node = campaignDef.nodes.find((n) => n.node_id === campaignState.current_node_id);
    if (!node || node.kind !== 'upgrade') {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Campaign is not currently at an upgrade break');
    }
    const edge = (campaignDef.edges || []).find((e) => e.from === node.node_id && e.when === true);
    if (!edge) {
      throw new DomainError(ERROR_CODES.CAMPAIGN_BRANCH_UNRESOLVED, 'No outgoing edge from upgrade node');
    }
    const work = deepClone(campaignState);
    work.current_node_id = edge.to;
    work.status = 'in_progress';
    work.version += 1;
    return { campaign: work };
  },

  replaceInvestigator(campaignState, { investigator_id, new_investigator_ref, entries }, { registry, lock, deckStore }) {
    const member = campaignState.party[investigator_id];
    if (!member) throw new DomainError(ERROR_CODES.NOT_FOUND, `Unknown investigator ${investigator_id}`);

    const validation = validateDeck({
      investigatorRef: new_investigator_ref,
      entries,
      registry,
      lock,
    });
    if (!validation.valid) {
      throw new DomainError(ERROR_CODES.INVALID_DECK, 'Replacement deck is invalid', { errors: validation.errors });
    }

    const work = deepClone(campaignState);
    const newDeckId = `deck_${Date.now().toString(36)}_${deckSeq++}`;
    deckStore.set(newDeckId, {
      deck_snapshot_id: newDeckId,
      investigator_id,
      investigator_ref: new_investigator_ref,
      owner_player_id: member.owner_player_id,
      is_bot: member.is_bot,
      entries: deepClone(entries),
      content_lock_hash: lock.manifest_set_hash,
    });

    // Official rule (15.3 / P08): replacement starts fresh with 0 XP and 0 trauma, preserving campaign log!
    work.party[investigator_id] = {
      investigator_id,
      investigator_ref: new_investigator_ref,
      owner_player_id: member.owner_player_id,
      is_bot: member.is_bot,
      status: 'active',
      deck_snapshot_id: newDeckId,
      trauma: { physical: 0, mental: 0 },
      xp_earned: 0,
      xp_spent: 0,
      persistent_counters: {},
      acquired_rewards: [],
    };
    work.version += 1;
    return { campaign: work };
  },
};
