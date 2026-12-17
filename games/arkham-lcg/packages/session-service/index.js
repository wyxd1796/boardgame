// Session Service: Authoritative command gateway, idempotency receipts, persistence, multiplayer rooms & cooperative AI
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  ERROR_CODES,
  DomainError,
  sha256Canonical,
  deepClone,
} from '../contracts/index.js';
import { RulesEngine, validateDeck, buildStarterDeckEntries } from '../rules-engine/index.js';
import { CampaignService } from '../campaign-service/index.js';

export class SessionService {
  constructor({ registry, storagePath = null, defaultProfile = 'demo' }) {
    this.registry = registry;
    this.storagePath = storagePath;
    this.defaultLock = registry.createContentLock({ rules_profile: defaultProfile });
    this.campaigns = new Map();
    this.sessions = new Map(); // sessionId -> { state, lockHash }
    this.deckSnapshots = new Map();
    this.commandReceipts = new Map(); // `${sessionId}:${commandId}` -> { actor, payloadHash, response }
    this.scenarioResults = new Map(); // sessionId -> ScenarioResult
    this.rooms = new Map(); // roomCode -> roomObj
    this._listeners = new Set();

    if (this.storagePath && fs.existsSync(this.storagePath)) {
      this.loadFromDisk();
    }
  }

  onSessionUpdated(cb) {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _notifySession(sessionId) {
    for (const cb of this._listeners) {
      try {
        cb(sessionId);
      } catch {
        // ignore listener errors
      }
    }
  }

  saveToDisk() {
    if (!this.storagePath) return;
    const dir = path.dirname(this.storagePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const payload = {
      saved_at: new Date().toISOString(),
      campaigns: [...this.campaigns.entries()],
      sessions: [...this.sessions.entries()],
      deckSnapshots: [...this.deckSnapshots.entries()],
      commandReceipts: [...this.commandReceipts.entries()],
      scenarioResults: [...this.scenarioResults.entries()],
    };
    const tmp = `${this.storagePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmp, this.storagePath);
  }

  loadFromDisk() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.storagePath, 'utf8'));
      for (const [k, v] of raw.campaigns || []) this.campaigns.set(k, v);
      for (const [k, v] of raw.sessions || []) this.sessions.set(k, v);
      for (const [k, v] of raw.deckSnapshots || []) this.deckSnapshots.set(k, v);
      for (const [k, v] of raw.commandReceipts || []) this.commandReceipts.set(k, v);
      for (const [k, v] of raw.scenarioResults || []) this.scenarioResults.set(k, v);
    } catch {
      // Ignore corrupt/empty store on boot
    }
  }

  getLockForHash(lockHash) {
    if (!lockHash || lockHash === this.defaultLock.manifest_set_hash) return this.defaultLock;
    return this.registry.getLock(lockHash) || this.defaultLock;
  }

  validateDeckSubmission({ investigator_ref, entries, rules_profile = 'demo', taboo_ref = null }) {
    const lock = this.registry.createContentLock({ rules_profile, taboo_ref });
    return validateDeck({ investigatorRef: investigator_ref, entries, registry: this.registry, lock });
  }

  // ---- Campaigns ----
  createCampaign({ campaign_ref, party, difficulty = 'standard', rules_profile = 'demo' }) {
    const lock = this.registry.createContentLock({ rules_profile });
    const enrichedParty = party.map((p, idx) => {
      const invDef = this.registry.resolve(lock, p.investigator_ref);
      return {
        investigator_id: p.investigator_id || `i_${String(idx + 1).padStart(3, '0')}`,
        investigator_ref: p.investigator_ref,
        owner_player_id: p.owner_player_id || `p_${idx + 1}`,
        is_bot: Boolean(p.is_bot),
        entries: p.entries || buildStarterDeckEntries(invDef),
      };
    });

    const campaign = CampaignService.createCampaign({
      campaignRef: campaign_ref,
      party: enrichedParty,
      difficulty,
      registry: this.registry,
      lock,
      deckStore: this.deckSnapshots,
    });
    this.campaigns.set(campaign.campaign_instance_id, campaign);
    this.saveToDisk();
    return campaign;
  }

  getCampaign(campaignId) {
    const cp = this.campaigns.get(campaignId);
    if (!cp) throw new DomainError(ERROR_CODES.NOT_FOUND, `Campaign ${campaignId} not found`);
    return cp;
  }

  listCampaigns() {
    return [...this.campaigns.values()];
  }

  startCampaignScenario(campaignId, { rngSeed = null, skipMulligan = false } = {}) {
    const cp = this.getCampaign(campaignId);
    const lock = this.getLockForHash(cp.content_lock_hash);
    const startContext = CampaignService.prepare(cp, { registry: this.registry, lock });
    const setupPlan = this.registry.compileScenario(lock, startContext.scenario_ref, startContext);

    const deckSnapshots = startContext.participants.map((p) => {
      const ds = this.deckSnapshots.get(p.deck_snapshot_id);
      if (!ds) throw new DomainError(ERROR_CODES.NOT_FOUND, `Deck snapshot ${p.deck_snapshot_id} missing`);
      return ds;
    });

    const sessionId = `s_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const { state } = RulesEngine.start({
      lock,
      setupPlan,
      deckSnapshots,
      rngSeed: rngSeed ?? crypto.randomBytes(16).toString('hex'),
      sessionId,
      skipMulligan,
      registry: this.registry,
    });

    cp.active_session_id = sessionId;
    cp.status = 'in_scenario';
    this.sessions.set(sessionId, { state, lockHash: lock.manifest_set_hash });
    this.saveToDisk();
    this._runBotStepsIfNeeded(sessionId);
    return { session_id: sessionId, state_version: state.state_version };
  }

  applyCampaignResult(campaignId, sessionId) {
    const cp = this.getCampaign(campaignId);
    const result = this.getOrBuildScenarioResult(sessionId);
    const lock = this.getLockForHash(cp.content_lock_hash);
    const out = CampaignService.applyResult(cp, result, { registry: this.registry, lock });
    this.campaigns.set(campaignId, out.campaign);
    this.saveToDisk();
    return out;
  }

  upgradeCampaignDeck(campaignId, { investigator_id, after_entries }) {
    const cp = this.getCampaign(campaignId);
    const lock = this.getLockForHash(cp.content_lock_hash);
    const out = CampaignService.changeDeck(
      cp,
      { investigator_id, after_entries },
      { registry: this.registry, lock, deckStore: this.deckSnapshots }
    );
    this.campaigns.set(campaignId, out.campaign);
    this.saveToDisk();
    return out;
  }

  advanceCampaignUpgrade(campaignId) {
    const cp = this.getCampaign(campaignId);
    const lock = this.getLockForHash(cp.content_lock_hash);
    const out = CampaignService.advanceUpgradeBreak(cp, { registry: this.registry, lock });
    this.campaigns.set(campaignId, out.campaign);
    this.saveToDisk();
    return out;
  }

  // ---- Standalone Sessions ----
  startStandaloneSession({
    scenario_ref = { id: 'demo:scenario:station', revision: '1.0.0' },
    difficulty = 'standard',
    parameters = {},
    party,
    rules_profile = 'demo',
    rngSeed = null,
    skipMulligan = false,
  }) {
    const lock = this.registry.createContentLock({ rules_profile });
    const setupPlan = this.registry.compileScenario(lock, scenario_ref, { difficulty, parameters });

    const deckSnapshots = party.map((p, idx) => {
      const invId = p.investigator_id || `i_${String(idx + 1).padStart(3, '0')}`;
      const invDef = this.registry.resolve(lock, p.investigator_ref);
      const entries = p.entries || buildStarterDeckEntries(invDef);
      const validation = validateDeck({ investigatorRef: p.investigator_ref, entries, registry: this.registry, lock });
      if (!validation.valid) {
        throw new DomainError(ERROR_CODES.INVALID_DECK, `Invalid deck for ${invId}`, { errors: validation.errors });
      }
      const deckId = `deck_sa_${Date.now().toString(36)}_${idx}`;
      const snap = {
        deck_snapshot_id: deckId,
        investigator_id: invId,
        investigator_ref: p.investigator_ref,
        owner_player_id: p.owner_player_id || `p_${idx + 1}`,
        is_bot: Boolean(p.is_bot),
        entries,
        content_lock_hash: lock.manifest_set_hash,
      };
      this.deckSnapshots.set(deckId, snap);
      return snap;
    });

    const sessionId = `s_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const { state } = RulesEngine.start({
      lock,
      setupPlan,
      deckSnapshots,
      rngSeed: rngSeed ?? crypto.randomBytes(16).toString('hex'),
      sessionId,
      skipMulligan,
      registry: this.registry,
    });

    this.sessions.set(sessionId, { state, lockHash: lock.manifest_set_hash });
    this.saveToDisk();
    this._runBotStepsIfNeeded(sessionId);
    return { session_id: sessionId, state_version: state.state_version };
  }

  getSessionRecord(sessionId) {
    const rec = this.sessions.get(sessionId);
    if (!rec) throw new DomainError(ERROR_CODES.NOT_FOUND, `Session ${sessionId} not found`);
    return rec;
  }

  listSessions() {
    return [...this.sessions.entries()].map(([id, rec]) => ({
      session_id: id,
      scenario_ref: rec.state.scenario_ref,
      campaign_instance_id: rec.state.campaign_instance_id,
      status: rec.state.status,
      round: rec.state.round,
      phase: rec.state.phase,
      difficulty: rec.state.difficulty,
      investigator_count: Object.keys(rec.state.investigators).length,
      state_version: rec.state.state_version,
    }));
  }

  getSessionView(sessionId, { viewerPlayerId = null, revealAll = false } = {}) {
    const rec = this.getSessionRecord(sessionId);
    return RulesEngine.project(rec.state, { viewerPlayerId, revealAll });
  }

  getSessionEvents(sessionId, { viewerPlayerId = null, revealAll = false, after = 0 } = {}) {
    const view = this.getSessionView(sessionId, { viewerPlayerId, revealAll });
    return {
      session_id: sessionId,
      state_version: view.state_version,
      view_cursor: view.view_cursor,
      events: view.events.filter((e) => e.view_cursor > after),
    };
  }

  // Authoritative command gateway (Doc 06 §3: Receipt check BEFORE stale version!)
  submitCommand(sessionId, command, { actorPlayerId = null, forcedToken = null } = {}) {
    const rec = this.getSessionRecord(sessionId);
    const lock = this.getLockForHash(rec.lockHash);

    const cmdId = command.command_id;
    const payloadHash = sha256Canonical({ kind: command.kind, payload: command.payload || {} });
    const receiptKey = cmdId ? `${sessionId}:${cmdId}` : null;

    // 1. Idempotency receipt check BEFORE expected_version check (M02, T22)
    if (receiptKey && this.commandReceipts.has(receiptKey)) {
      const existing = this.commandReceipts.get(receiptKey);
      if (existing.actor !== (actorPlayerId || null) || existing.payloadHash !== payloadHash) {
        throw new DomainError(
          ERROR_CODES.COMMAND_CONFLICT,
          `Command ID ${cmdId} reused with different actor or payload`
        );
      }
      return { ...existing.response, idempotent_replay: true };
    }

    // 2. Execute rules engine atomically
    const { state: nextState, events } = RulesEngine.execute(rec.state, command, {
      registry: this.registry,
      lock,
      actorPlayerId,
      forcedToken,
    });

    rec.state = nextState;

    // Auto-build result if scenario just completed
    let scenarioResult = null;
    if (nextState.status === 'completed') {
      scenarioResult = this.getOrBuildScenarioResult(sessionId);
    }

    const response = {
      ok: true,
      session_id: sessionId,
      state_version: nextState.state_version,
      status: nextState.status,
      events_count: events.length,
      resolution: nextState.resolution,
      scenario_result: scenarioResult,
    };

    if (receiptKey) {
      this.commandReceipts.set(receiptKey, {
        actor: actorPlayerId || null,
        payloadHash,
        response,
      });
    }

    this.saveToDisk();
    this._notifySession(sessionId);

    // Run cooperative AI ally turns automatically after human commands
    if (!forcedToken) {
      this._runBotStepsIfNeeded(sessionId);
    }

    return response;
  }

  getOrBuildScenarioResult(sessionId) {
    if (this.scenarioResults.has(sessionId)) return this.scenarioResults.get(sessionId);
    const rec = this.getSessionRecord(sessionId);
    const lock = this.getLockForHash(rec.lockHash);
    const result = RulesEngine.buildResult(rec.state, { registry: this.registry, lock });
    this.scenarioResults.set(sessionId, result);
    this.saveToDisk();
    return result;
  }

  // ---- Cooperative AI Ally (uses the exact same command API!) ----
  _runBotStepsIfNeeded(sessionId) {
    const rec = this.sessions.get(sessionId);
    if (!rec) return;

    let guard = 0;
    while (guard < 25) {
      guard += 1;
      const st = rec.state;
      if (st.status === 'completed' || st.status === 'halted') break;

      if (st.status === 'awaiting_choice' && st.pending_choice) {
        const pc = st.pending_choice;
        if (pc.kind === 'commit_cards') {
          const testActor = st.investigators[pc.primary_investigator];
          if (!testActor || !testActor.is_bot) break;
          // Bot confirms test (committing 1 matching skill card if available)
          const lock = this.getLockForHash(rec.lockHash);
          const hand = st.zones[`hand:${testActor.investigator_id}`] || [];
          const commits = [];
          for (const cid of hand) {
            const ci = st.card_instances[cid];
            const def = this.registry.resolve(lock, ci.definition_ref);
            const face = def.faces[0];
            if (def.card_type === 'skill' && ((face.skill_icons?.[pc.stat] || 0) + (face.skill_icons?.wild || 0)) > 0) {
              commits.push({ investigator_id: testActor.investigator_id, card_instance_id: cid });
              break;
            }
          }
          this.submitCommand(sessionId, {
            command_id: `bot_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            kind: 'respond_choice',
            payload: { choice_id: pc.choice_id, commits },
          }, { actorPlayerId: testActor.owner_player_id });
          continue;
        }
        if (pc.kind === 'assign_damage') {
          const inv = st.investigators[pc.investigator_id];
          if (!inv || !inv.is_bot) break;
          // Bot soaks onto assets first, remainder to self
          let remD = pc.damage;
          let remH = pc.horror;
          const allocations = [];
          for (const asset of pc.assets) {
            const d = Math.min(remD, asset.remaining_health);
            const h = Math.min(remH, asset.remaining_sanity);
            if (d > 0 || h > 0) {
              allocations.push({ target_id: asset.instance_id, damage: d, horror: h });
              remD -= d;
              remH -= h;
            }
          }
          if (remD > 0 || remH > 0) {
            allocations.push({ target_id: inv.investigator_id, damage: remD, horror: remH });
          }
          this.submitCommand(sessionId, {
            command_id: `bot_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            kind: 'respond_choice',
            payload: { choice_id: pc.choice_id, allocations },
          }, { actorPlayerId: inv.owner_player_id });
          continue;
        }
        if (pc.kind === 'discard_hand') {
          const inv = st.investigators[pc.investigator_id];
          if (!inv || !inv.is_bot) break;
          const hand = st.zones[`hand:${inv.investigator_id}`] || [];
          this.submitCommand(sessionId, {
            command_id: `bot_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            kind: 'respond_choice',
            payload: { choice_id: pc.choice_id, discard_instance_ids: hand.slice(0, pc.min) },
          }, { actorPlayerId: inv.owner_player_id });
          continue;
        }
        if (pc.kind === 'choose_turn') {
          // If ALL remaining eligible investigators are bots, pick the first bot
          const allBots = pc.eligible_investigators.every((id) => st.investigators[id]?.is_bot);
          if (!allBots) break;
          const chosen = pc.eligible_investigators[0];
          this.submitCommand(sessionId, {
            command_id: `bot_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            kind: 'choose_turn',
            payload: { investigator_id: chosen },
          }, { actorPlayerId: st.investigators[chosen].owner_player_id });
          continue;
        }
        break;
      }

      if (st.status === 'running' && st.phase === 'investigation' && st.active_investigator_id) {
        const inv = st.investigators[st.active_investigator_id];
        if (!inv || !inv.is_bot) break;

        if (inv.actions_remaining <= 0) {
          this.submitCommand(sessionId, {
            command_id: `bot_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            kind: 'end_turn',
            payload: { investigator_id: inv.investigator_id },
          }, { actorPlayerId: inv.owner_player_id });
          continue;
        }

        const cmd = this._chooseBotAction(st, inv);
        try {
          this.submitCommand(sessionId, {
            command_id: `bot_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            ...cmd,
          }, { actorPlayerId: inv.owner_player_id });
        } catch {
          this.submitCommand(sessionId, {
            command_id: `bot_end_${Date.now()}_${guard}`,
            expected_version: st.state_version,
            kind: 'end_turn',
            payload: { investigator_id: inv.investigator_id },
          }, { actorPlayerId: inv.owner_player_id });
        }
        continue;
      }
      break;
    }
  }

  _chooseBotAction(state, inv) {
    const invId = inv.investigator_id;
    const loc = state.locations[inv.location_node_id];
    const lock = this.getLockForHash(state.content_lock_hash);

    // 1. Fight engaged enemy if any
    const engaged = (state.zones[`threat:${invId}`] || [])
      .map((id) => state.card_instances[id])
      .filter((ci) => ci && this.registry.resolve(lock, ci.definition_ref).card_type === 'enemy');
    if (engaged.length > 0) {
      return {
        kind: 'perform_action',
        payload: { investigator_id: invId, action: 'fight', target_enemy_id: engaged[0].instance_id },
      };
    }

    // 2. Play an affordable weapon/tool asset from hand
    const hand = state.zones[`hand:${invId}`] || [];
    for (const cid of hand) {
      const ci = state.card_instances[cid];
      const def = this.registry.resolve(lock, ci.definition_ref);
      const face = def.faces[0];
      if (def.card_type === 'asset' && (face.cost ?? 0) <= inv.resources && (state.zones[`play:${invId}`]?.length || 0) < 3) {
        return {
          kind: 'perform_action',
          payload: { investigator_id: invId, action: 'play_card', card_instance_id: cid },
        };
      }
    }

    // 3. Investigate if current location has clues
    if (loc && loc.clues > 0) {
      return {
        kind: 'perform_action',
        payload: { investigator_id: invId, action: 'investigate' },
      };
    }

    // 4. Move to an unrevealed or clue-bearing connected location
    const connected = [];
    for (const edge of state.map_edges || []) {
      if (edge.from === inv.location_node_id) connected.push(edge.to);
      else if (edge.direction === 'both' && edge.to === inv.location_node_id) connected.push(edge.from);
    }
    const preferred = connected.find((nid) => !state.locations[nid]?.revealed || state.locations[nid]?.clues > 0);
    if (preferred) {
      return {
        kind: 'perform_action',
        payload: { investigator_id: invId, action: 'move', target_node_id: preferred },
      };
    }

    // 5. Fallback: gain resource or draw card
    return {
      kind: 'perform_action',
      payload: { investigator_id: invId, action: inv.resources < 3 ? 'gain_resource' : 'draw_card' },
    };
  }
}
