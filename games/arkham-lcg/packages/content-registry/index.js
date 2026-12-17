// Content Registry: pack loading, schema/reference/semantic/graph validation, content_lock, scenario compiler
import fs from 'node:fs';
import path from 'node:path';
import {
  SCHEMA_VERSION,
  ENGINE_VERSION,
  ERROR_CODES,
  DomainError,
  isValidDefId,
  isValidSemver,
  refKey,
  sha256Canonical,
  deepClone,
  SUPPORTED_ENGINE_FEATURES,
  ALLOWED_DSL_OPS,
  ALLOWED_EXPR_OPS,
  ALLOWED_SETUP_OPS,
} from '../contracts/index.js';

function readJsonStrict(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function listFilesRecursive(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(full);
    }
  }
  return results.sort();
}

export function validateExpression(expr, contextLabel = 'expr') {
  if (expr === null || expr === undefined) return;
  if (typeof expr === 'number') {
    if (!Number.isInteger(expr)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Non-integer number in ${contextLabel}`, { expr });
    }
    return;
  }
  if (typeof expr === 'boolean' || typeof expr === 'string') return;
  if (typeof expr !== 'object' || Array.isArray(expr)) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid expression node in ${contextLabel}`, { expr });
  }
  if ('var' in expr) {
    if (typeof expr.var !== 'string' || !/^[a-z0-9_.]+$/i.test(expr.var)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid variable reference in ${contextLabel}`, { expr });
    }
    return;
  }
  if ('all' in expr && Array.isArray(expr.all)) {
    for (const sub of expr.all) validateExpression(sub, contextLabel);
    return;
  }
  if ('any' in expr && Array.isArray(expr.any)) {
    for (const sub of expr.any) validateExpression(sub, contextLabel);
    return;
  }
  if ('op' in expr) {
    if (!ALLOWED_EXPR_OPS.has(expr.op)) {
      throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unsupported expression operator: ${expr.op}`, { contextLabel, op: expr.op });
    }
    if ('left' in expr) validateExpression(expr.left, contextLabel);
    if ('right' in expr) validateExpression(expr.right, contextLabel);
    if ('arg' in expr) validateExpression(expr.arg, contextLabel);
    if (Array.isArray(expr.args)) {
      for (const a of expr.args) validateExpression(a, contextLabel);
    }
    return;
  }
  throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Unrecognized expression object in ${contextLabel}`, { expr });
}

export function validateEffectsList(effects, contextLabel = 'effects') {
  if (!effects) return;
  if (!Array.isArray(effects)) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Effects must be an array in ${contextLabel}`);
  }
  for (let i = 0; i < effects.length; i++) {
    const eff = effects[i];
    if (!eff || typeof eff !== 'object' || typeof eff.op !== 'string') {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Effect missing op in ${contextLabel}[${i}]`);
    }
    if (!ALLOWED_DSL_OPS.has(eff.op)) {
      throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unsupported DSL operator: ${eff.op}`, { contextLabel, op: eff.op });
    }
    if (eff.condition) validateExpression(eff.condition, `${contextLabel}[${i}].condition`);
    if (eff.on_success) validateEffectsList(eff.on_success, `${contextLabel}[${i}].on_success`);
    if (eff.on_failure) validateEffectsList(eff.on_failure, `${contextLabel}[${i}].on_failure`);
    if (eff.then) validateEffectsList(eff.then, `${contextLabel}[${i}].then`);
    if (eff.else) validateEffectsList(eff.else, `${contextLabel}[${i}].else`);
    if (eff.effects) validateEffectsList(eff.effects, `${contextLabel}[${i}].effects`);
    if (Array.isArray(eff.options)) {
      for (const opt of eff.options) {
        if (opt.effects) validateEffectsList(opt.effects, `${contextLabel}[${i}].options`);
      }
    }
  }
}

function validateCardDefinition(card) {
  if (!isValidDefId(card.id) || !isValidSemver(card.revision)) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid card id/revision: ${card.id}@${card.revision}`);
  }
  if (!Array.isArray(card.faces) || card.faces.length === 0) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Card ${card.id} must have at least one face`);
  }
  for (const feat of card.requires_features || []) {
    if (!SUPPORTED_ENGINE_FEATURES.has(feat)) {
      throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Card ${card.id} requires unsupported feature: ${feat}`, { feat });
    }
  }
  const faceIds = new Set();
  for (const face of card.faces) {
    if (!face.face_id || faceIds.has(face.face_id)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Duplicate or missing face_id on card ${card.id}`);
    }
    faceIds.add(face.face_id);
    if (typeof face.health === 'object' && face.health !== null) validateExpression(face.health, `${card.id}.health`);
    if (typeof face.clue_value === 'object' && face.clue_value !== null) validateExpression(face.clue_value, `${card.id}.clue_value`);
    if (typeof face.threshold === 'object' && face.threshold !== null) validateExpression(face.threshold, `${card.id}.threshold`);
    if (face.resolution_effects) validateEffectsList(face.resolution_effects, `${card.id}.resolution_effects`);
    if (face.revelation_effects) validateEffectsList(face.revelation_effects, `${card.id}.revelation_effects`);
    if (face.reverse_face_effects) validateEffectsList(face.reverse_face_effects, `${card.id}.reverse_face_effects`);
    if (face.elder_sign?.effects) validateEffectsList(face.elder_sign.effects, `${card.id}.elder_sign`);
    if (face.test_effects?.on_success) validateEffectsList(face.test_effects.on_success, `${card.id}.test_effects.on_success`);
    if (face.test_effects?.on_failure) validateEffectsList(face.test_effects.on_failure, `${card.id}.test_effects.on_failure`);
    if (face.token_effects) {
      for (const [sym, cfg] of Object.entries(face.token_effects)) {
        if (cfg.on_fail_effects) validateEffectsList(cfg.on_fail_effects, `${card.id}.token_effects.${sym}`);
        if (cfg.effects) validateEffectsList(cfg.effects, `${card.id}.token_effects.${sym}`);
      }
    }
    for (const ab of face.abilities || []) {
      if (!ab.ability_id) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Ability missing ability_id on ${card.id}`);
      }
      if (ab.conditions) validateExpression(ab.conditions, `${card.id}.${ab.ability_id}.conditions`);
      if (ab.effects) validateEffectsList(ab.effects, `${card.id}.${ab.ability_id}.effects`);
    }
  }
}

export class ContentRegistry {
  constructor() {
    this.packs = new Map(); // pack_id@revision -> { manifest, sha256, data }
    this.cards = new Map(); // id@revision -> cardDef
    this.encounterSets = new Map(); // id@revision -> encounterSetDef
    this.scenarios = new Map(); // id@revision -> scenarioDef
    this.campaigns = new Map(); // id@revision -> campaignDef
    this.tabooProfiles = new Map(); // id@revision -> tabooDef
    this.errata = [];
    this.locales = new Map(); // localeCode -> { key -> value }
    this.locks = new Map(); // lockHash -> lockObject
  }

  static loadFromDirectory(contentRoot, options = {}) {
    const registry = new ContentRegistry();
    const kinds = ['cards', 'scenarios', 'campaigns', 'locales'];
    const loadedPacks = [];

    for (const kind of kinds) {
      const kindDir = path.join(contentRoot, kind);
      if (!fs.existsSync(kindDir)) continue;
      for (const packSlug of fs.readdirSync(kindDir).sort()) {
        const packDir = path.join(kindDir, packSlug);
        if (!fs.statSync(packDir).isDirectory()) continue;
        for (const revDirName of fs.readdirSync(packDir).sort()) {
          const revDir = path.join(packDir, revDirName);
          if (!fs.statSync(revDir).isDirectory()) continue;
          const manifestPath = path.join(revDir, 'manifest.json');
          if (!fs.existsSync(manifestPath)) continue;

          const manifest = readJsonStrict(manifestPath);
          const files = listFilesRecursive(revDir);
          const filePayload = {};
          for (const f of files) {
            const rel = path.relative(revDir, f).replace(/\\/g, '/');
            filePayload[rel] = readJsonStrict(f);
          }
          loadedPacks.push({ manifest, filePayload, packSlug });
        }
      }
    }

    // Register in dependency order: locales & cards -> scenarios -> campaigns
    const order = { locales: 0, cards: 1, scenarios: 2, campaigns: 3 };
    loadedPacks.sort((a, b) => (order[a.manifest.kind] ?? 9) - (order[b.manifest.kind] ?? 9));

    for (const p of loadedPacks) {
      registry.registerPack(p.manifest, p.filePayload, { ...options, localeHint: p.packSlug });
    }
    return registry;
  }

  registerPack(manifest, filePayload, options = {}) {
    const { allowRestricted = false, localeHint = 'ko' } = options;

    if (!manifest || !isValidDefId(manifest.pack_id) || !isValidSemver(manifest.revision)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Invalid pack manifest id/revision', { manifest });
    }
    if (!allowRestricted && manifest.license_status !== 'verified' && manifest.license_status !== 'original_demo') {
      throw new DomainError(
        ERROR_CODES.LICENSE_BLOCKED,
        `Pack ${manifest.pack_id} has unverified license status: ${manifest.license_status}`,
        { pack_id: manifest.pack_id, license_status: manifest.license_status }
      );
    }
    for (const feat of manifest.requires_features || []) {
      if (!SUPPORTED_ENGINE_FEATURES.has(feat)) {
        throw new DomainError(
          ERROR_CODES.UNSUPPORTED_FEATURE,
          `Pack ${manifest.pack_id} requires unsupported feature: ${feat}`,
          { pack_id: manifest.pack_id, feat }
        );
      }
    }

    // Check dependencies exist
    for (const dep of manifest.dependencies || []) {
      const depKey = `${dep.pack_id}@${dep.revision}`;
      if (!this.packs.has(depKey)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Missing dependency pack: ${depKey}`, { dep });
      }
    }

    const packKey = `${manifest.pack_id}@${manifest.revision}`;
    const sha256 = sha256Canonical({ manifest, filePayload });

    if (this.packs.has(packKey)) {
      const existing = this.packs.get(packKey);
      if (existing.sha256 !== sha256) {
        throw new DomainError(
          ERROR_CODES.PACK_HASH_CONFLICT,
          `Pack ${packKey} already published with different canonical hash`,
          { packKey, existing: existing.sha256, incoming: sha256 }
        );
      }
      return existing;
    }

    // Validate contents before mutating registry
    const stagedCards = [];
    const stagedEncounterSets = [];
    const stagedScenarios = [];
    const stagedCampaigns = [];
    const stagedTaboos = [];
    const stagedErrata = [];

    if (manifest.kind === 'cards') {
      const cardFiles = [
        'investigators.json',
        'player_cards.json',
        'weaknesses.json',
        'enemies.json',
        'treacheries.json',
        'locations.json',
        'acts.json',
        'agendas.json',
        'stories.json',
        'references.json',
      ];
      for (const cf of cardFiles) {
        if (!filePayload[cf]) continue;
        for (const card of filePayload[cf]) {
          validateCardDefinition(card);
          stagedCards.push(card);
        }
      }
      if (filePayload['encounter_sets.json']) {
        for (const es of filePayload['encounter_sets.json']) {
          if (!isValidDefId(es.id) || !isValidSemver(es.revision)) {
            throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid encounter set ${es.id}`);
          }
          stagedEncounterSets.push(es);
        }
      }
      if (filePayload['taboo_profiles.json']) {
        for (const tp of filePayload['taboo_profiles.json']) stagedTaboos.push(tp);
      }
      if (filePayload['errata.json']) {
        for (const er of filePayload['errata.json']) stagedErrata.push(er);
      }

      // Cross-check encounter set card references against existing + staged cards
      const knownCardKeys = new Set([...this.cards.keys(), ...stagedCards.map((c) => refKey(c))]);
      for (const es of stagedEncounterSets) {
        for (const entry of es.entries || []) {
          const ck = refKey(entry.card_ref);
          if (!knownCardKeys.has(ck)) {
            throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Encounter set ${es.id} references missing card ${ck}`);
          }
        }
      }
    } else if (manifest.kind === 'scenarios') {
      for (const [rel, data] of Object.entries(filePayload)) {
        if (rel === 'manifest.json') continue;
        if (rel.startsWith('scenarios/') || data.map) {
          this._validateScenarioDefinition(data);
          stagedScenarios.push(data);
        }
      }
    } else if (manifest.kind === 'campaigns') {
      for (const [rel, data] of Object.entries(filePayload)) {
        if (rel === 'manifest.json') continue;
        if (rel.startsWith('campaigns/') || data.entry_node) {
          this._validateCampaignDefinition(data);
          stagedCampaigns.push(data);
        }
      }
    } else if (manifest.kind === 'locales') {
      const strings = filePayload['strings.json'] || {};
      const existingLoc = this.locales.get(localeHint) || {};
      this.locales.set(localeHint, { ...existingLoc, ...strings });
    }

    // Commit staged items
    for (const c of stagedCards) this.cards.set(refKey(c), Object.freeze(deepClone(c)));
    for (const es of stagedEncounterSets) this.encounterSets.set(refKey(es), Object.freeze(deepClone(es)));
    for (const sc of stagedScenarios) this.scenarios.set(refKey(sc), Object.freeze(deepClone(sc)));
    for (const cp of stagedCampaigns) this.campaigns.set(refKey(cp), Object.freeze(deepClone(cp)));
    for (const tp of stagedTaboos) this.tabooProfiles.set(refKey(tp), Object.freeze(deepClone(tp)));
    for (const er of stagedErrata) this.errata.push(Object.freeze(deepClone(er)));

    const record = Object.freeze({
      manifest: Object.freeze(deepClone(manifest)),
      sha256,
    });
    this.packs.set(packKey, record);
    return record;
  }

  _validateScenarioDefinition(sc) {
    if (!isValidDefId(sc.id) || !isValidSemver(sc.revision)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid scenario id/revision: ${sc?.id}`);
    }
    for (const feat of sc.requires_features || []) {
      if (!SUPPORTED_ENGINE_FEATURES.has(feat)) {
        throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Scenario ${sc.id} requires unsupported feature: ${feat}`);
      }
    }
    // Validate map nodes & card refs & initial_face
    const nodeIds = new Set();
    for (const node of sc.map?.nodes || []) {
      if (!node.node_id || nodeIds.has(node.node_id)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Duplicate/missing map node_id in ${sc.id}`);
      }
      nodeIds.add(node.node_id);
      const card = this.cards.get(refKey(node.card_ref));
      if (!card) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Scenario ${sc.id} references missing location card ${refKey(node.card_ref)}`);
      }
      if (!card.faces.some((f) => f.face_id === node.initial_face)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Location card ${card.id} missing face ${node.initial_face}`);
      }
    }
    for (const edge of sc.map?.edges || []) {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Scenario ${sc.id} has edge to unknown node`, { edge });
      }
    }
    for (const esRef of sc.encounter_sets || []) {
      if (!this.encounterSets.has(refKey(esRef))) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Scenario ${sc.id} references missing encounter set ${refKey(esRef)}`);
      }
    }
    for (const ref of [...(sc.act_stack || []), ...(sc.agenda_stack || [])]) {
      if (!this.cards.has(refKey(ref))) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Scenario ${sc.id} references missing progress card ${refKey(ref)}`);
      }
    }
    if (sc.reference_card_ref && !this.cards.has(refKey(sc.reference_card_ref))) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Scenario ${sc.id} references missing reference card ${refKey(sc.reference_card_ref)}`);
    }
    for (const step of sc.setup_steps || []) {
      if (!ALLOWED_SETUP_OPS.has(step.op)) {
        throw new DomainError(ERROR_CODES.UNSUPPORTED_FEATURE, `Unsupported setup op: ${step.op}`, { scenario: sc.id });
      }
      if (step.op === 'place_investigators' && !nodeIds.has(step.node)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `place_investigators references unknown node ${step.node}`);
      }
      if (step.op === 'spawn_enemy') {
        if (!nodeIds.has(step.node)) {
          throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `spawn_enemy references unknown node ${step.node}`);
        }
        if (!this.cards.has(refKey(step.card_ref))) {
          throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `spawn_enemy references missing card ${refKey(step.card_ref)}`);
        }
      }
    }

    // Validate resolution rules & priority ambiguity (S04)
    const declaredOutcomes = new Set(sc.result_contract?.outcomes || []);
    const seenPriorities = new Set();
    for (const rule of sc.resolution_rules || []) {
      if (!declaredOutcomes.has(rule.resolution_id)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Resolution rule ${rule.resolution_id} not in result_contract.outcomes`);
      }
      if (rule.condition) validateExpression(rule.condition, `${sc.id}.resolution.${rule.resolution_id}`);
      if (rule.priority === undefined || seenPriorities.has(rule.priority)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Ambiguous or missing resolution priority on ${sc.id}:${rule.resolution_id}`);
      }
      seenPriorities.add(rule.priority);
    }
  }

  _validateCampaignDefinition(cp) {
    if (!isValidDefId(cp.id) || !isValidSemver(cp.revision)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid campaign id/revision: ${cp?.id}`);
    }
    const nodesById = new Map();
    for (const node of cp.nodes || []) {
      if (!node.node_id || nodesById.has(node.node_id)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Duplicate/missing campaign node_id in ${cp.id}`);
      }
      if (node.kind === 'scenario') {
        const sc = this.scenarios.get(refKey(node.scenario_ref));
        if (!sc) {
          throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Campaign ${cp.id} references missing scenario ${refKey(node.scenario_ref)}`);
        }
        // Validate start_parameters match scenario declaration
        for (const [pk, pv] of Object.entries(node.start_parameters || {})) {
          const decl = sc.start_parameters?.[pk];
          if (!decl) {
            throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Unknown scenario parameter ${pk} in campaign node ${node.node_id}`);
          }
          if (decl.enum && !decl.enum.includes(pv)) {
            throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid enum value ${pv} for parameter ${pk}`);
          }
        }
      }
      nodesById.set(node.node_id, node);
    }
    if (!nodesById.has(cp.entry_node)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Campaign ${cp.id} entry_node ${cp.entry_node} does not exist`);
    }

    const outgoing = new Map();
    const unconditionalAdj = new Map();
    for (const edge of cp.edges || []) {
      if (!nodesById.has(edge.from) || !nodesById.has(edge.to)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Campaign ${cp.id} edge references unknown node`, { edge });
      }
      const fromNode = nodesById.get(edge.from);
      if (fromNode.kind === 'terminal') {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Terminal node ${edge.from} cannot have outgoing edges`);
      }
      if (typeof edge.when === 'object') validateExpression(edge.when, `${cp.id}.edge.${edge.from}->${edge.to}`);
      if (!outgoing.has(edge.from)) outgoing.set(edge.from, []);
      outgoing.get(edge.from).push(edge);
      if (edge.when === true) {
        if (!unconditionalAdj.has(edge.from)) unconditionalAdj.set(edge.from, []);
        unconditionalAdj.get(edge.from).push(edge.to);
      }
    }

    // Detect unconditional automatic cycles (P07)
    const visiting = new Set();
    const visited = new Set();
    const hasUnconditionalCycle = (u) => {
      visiting.add(u);
      for (const v of unconditionalAdj.get(u) || []) {
        if (visiting.has(v)) return true;
        if (!visited.has(v) && hasUnconditionalCycle(v)) return true;
      }
      visiting.delete(u);
      visited.add(u);
      return false;
    };
    for (const nid of nodesById.keys()) {
      if (!visited.has(nid) && hasUnconditionalCycle(nid)) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Campaign ${cp.id} contains unconditional automatic cycle`, { node: nid });
      }
    }

    // Verify all non-terminal nodes have outgoing edges, and scenario outcomes have matching edges (P06)
    for (const [nid, node] of nodesById.entries()) {
      if (node.kind === 'terminal') continue;
      const outs = outgoing.get(nid) || [];
      if (outs.length === 0) {
        throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Campaign node ${nid} has no outgoing edges`);
      }
      if (node.kind === 'scenario') {
        const sc = this.scenarios.get(refKey(node.scenario_ref));
        for (const outcome of sc.result_contract?.outcomes || []) {
          const covered = outs.some(
            (e) =>
              e.when === true ||
              (e.when?.op === 'eq' && e.when?.left?.var === 'result.resolution_id' && e.when?.right === outcome)
          );
          if (!covered) {
            throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Campaign node ${nid} missing edge for outcome ${outcome}`);
          }
        }
      }
    }
  }

  createContentLock({ rules_profile = 'demo', rules_revision = '1.0.0', pack_refs = null, taboo_ref = null } = {}) {
    const selectedPacks = [];
    const targetPacks = pack_refs
      ? pack_refs.map((r) => {
          const p = this.packs.get(`${r.pack_id}@${r.revision}`);
          if (!p) throw new DomainError(ERROR_CODES.NOT_FOUND, `Pack not found: ${r.pack_id}@${r.revision}`);
          return p;
        })
      : [...this.packs.values()];

    for (const p of targetPacks) {
      if (!p.manifest.compatible_profiles.includes(rules_profile)) {
        throw new DomainError(
          ERROR_CODES.PROFILE_MISMATCH,
          `Pack ${p.manifest.pack_id} is not compatible with profile ${rules_profile}`,
          { pack_id: p.manifest.pack_id, rules_profile }
        );
      }
      selectedPacks.push({
        pack_id: p.manifest.pack_id,
        revision: p.manifest.revision,
        sha256: p.sha256,
      });
    }
    selectedPacks.sort((a, b) => a.pack_id.localeCompare(b.pack_id));

    let tabooHash = null;
    if (taboo_ref) {
      const tp = this.tabooProfiles.get(refKey(taboo_ref));
      if (!tp) throw new DomainError(ERROR_CODES.NOT_FOUND, `Taboo profile not found: ${refKey(taboo_ref)}`);
      tabooHash = sha256Canonical(tp);
    }

    const base = {
      schema_version: SCHEMA_VERSION,
      engine_version: ENGINE_VERSION,
      rules_profile,
      rules_revision,
      taboo_ref: taboo_ref || null,
      taboo_hash: tabooHash,
      packs: selectedPacks,
    };
    const manifest_set_hash = sha256Canonical(base);
    const lock = Object.freeze({ ...base, manifest_set_hash });
    this.locks.set(manifest_set_hash, lock);
    return lock;
  }

  getLock(lockHash) {
    return this.locks.get(lockHash) || null;
  }

  resolve(lock, ref) {
    if (!lock || !lock.manifest_set_hash) {
      throw new DomainError(ERROR_CODES.CONTENT_MISMATCH, 'Valid content lock is required');
    }
    const key = refKey(ref);
    const def =
      this.cards.get(key) ||
      this.encounterSets.get(key) ||
      this.scenarios.get(key) ||
      this.campaigns.get(key) ||
      this.tabooProfiles.get(key);
    if (!def) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, `Definition not found: ${key}`, { ref });
    }
    if (def.compatible_profiles && !def.compatible_profiles.includes(lock.rules_profile)) {
      throw new DomainError(
        ERROR_CODES.PROFILE_MISMATCH,
        `Definition ${key} incompatible with profile ${lock.rules_profile}`
      );
    }
    return def;
  }

  compileScenario(lock, scenarioRef, startContext = {}) {
    const scenario = this.resolve(lock, scenarioRef);
    const mode = startContext.campaign_instance_id ? 'campaign' : 'standalone';
    if (!scenario.supported_modes.includes(mode)) {
      throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, `Scenario ${scenario.id} does not support mode ${mode}`);
    }

    const difficulty = startContext.difficulty || 'standard';
    const diffProfile = scenario.difficulty_profiles?.[difficulty];
    if (!diffProfile) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Unsupported difficulty ${difficulty} for scenario ${scenario.id}`);
    }

    // Resolve and validate start_parameters (S06)
    const resolvedParams = {};
    for (const [pk, decl] of Object.entries(scenario.start_parameters || {})) {
      const provided = startContext.parameters?.[pk];
      if (provided !== undefined) {
        if (decl.enum && !decl.enum.includes(provided)) {
          throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Invalid parameter ${pk}=${provided}`);
        }
        resolvedParams[pk] = provided;
      } else if (decl.default !== undefined) {
        resolvedParams[pk] = decl.default;
      } else {
        throw new DomainError(
          ERROR_CODES.VALIDATION_ERROR,
          `Missing required start parameter ${pk} without default for mode ${mode}`,
          { parameter: pk, mode }
        );
      }
    }

    // Filter conditional setup steps based on resolvedParams
    const compiledSteps = [];
    for (const step of scenario.setup_steps || []) {
      if (step.when_param) {
        const matches = Object.entries(step.when_param).every(([k, v]) => resolvedParams[k] === v);
        if (!matches) continue;
      }
      compiledSteps.push(deepClone(step));
    }

    return Object.freeze({
      schema_version: SCHEMA_VERSION,
      content_lock_hash: lock.manifest_set_hash,
      scenario_ref: { id: scenario.id, revision: scenario.revision },
      mode,
      difficulty,
      parameters: resolvedParams,
      campaign_instance_id: startContext.campaign_instance_id || null,
      scenario_node_id: startContext.scenario_node_id || null,
      visit_index: startContext.visit_index || 1,
      participants: deepClone(startContext.participants || []),
      chaos_bag_adjustments: deepClone(startContext.chaos_bag_adjustments || []),
      steps: compiledSteps,
    });
  }

  listPublicPacks() {
    return [...this.packs.values()].map((p) => ({
      pack_id: p.manifest.pack_id,
      kind: p.manifest.kind,
      revision: p.manifest.revision,
      compatible_profiles: p.manifest.compatible_profiles,
      license_status: p.manifest.license_status,
      source: p.manifest.source,
      sha256: p.sha256,
    }));
  }

  listCards(filter = {}) {
    return [...this.cards.values()].filter((c) => {
      if (filter.card_type && c.card_type !== filter.card_type) return false;
      return true;
    });
  }

  listScenarios() {
    return [...this.scenarios.values()];
  }

  listCampaigns() {
    return [...this.campaigns.values()];
  }

  getLocaleStrings(locale = 'ko') {
    return this.locales.get(locale) || {};
  }
}
