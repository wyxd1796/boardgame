// Contracts package: schemas, ID rules, canonical hashing, deterministic RNG, error codes
import crypto from 'node:crypto';

export const SCHEMA_VERSION = '1.0.0';
export const ENGINE_VERSION = '1.0.0';

export const ERROR_CODES = Object.freeze({
  STALE_VERSION: 'STALE_VERSION',
  FORBIDDEN: 'FORBIDDEN',
  ILLEGAL_ACTION: 'ILLEGAL_ACTION',
  INVALID_CHOICE: 'INVALID_CHOICE',
  INSUFFICIENT_COST: 'INSUFFICIENT_COST',
  CONTENT_MISMATCH: 'CONTENT_MISMATCH',
  UNSUPPORTED_FEATURE: 'UNSUPPORTED_FEATURE',
  ENGINE_BUDGET_EXCEEDED: 'ENGINE_BUDGET_EXCEEDED',
  RESULT_ID_CONFLICT: 'RESULT_ID_CONFLICT',
  CAMPAIGN_BRANCH_UNRESOLVED: 'CAMPAIGN_BRANCH_UNRESOLVED',
  COMMAND_CONFLICT: 'COMMAND_CONFLICT',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  PACK_HASH_CONFLICT: 'PACK_HASH_CONFLICT',
  LICENSE_BLOCKED: 'LICENSE_BLOCKED',
  PROFILE_MISMATCH: 'PROFILE_MISMATCH',
  INVALID_DECK: 'INVALID_DECK',
  NOT_FOUND: 'NOT_FOUND',
});

export class DomainError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
    };
  }
}

export const DEF_ID_REGEX = /^[a-z0-9_-]+:[a-z0-9_-]+:[a-z0-9_-]+$/;
export const SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

export function isValidDefId(id) {
  return typeof id === 'string' && DEF_ID_REGEX.test(id);
}

export function isValidSemver(ver) {
  return typeof ver === 'string' && SEMVER_REGEX.test(ver);
}

export function refKey(ref) {
  if (!ref || typeof ref.id !== 'string' || typeof ref.revision !== 'string') {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Invalid definition reference', { ref });
  }
  return `${ref.id}@${ref.revision}`;
}

export function canonicalStringify(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Non-finite number in canonical JSON');
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalStringify(v)).join(',') + ']';
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
  }
  throw new DomainError(ERROR_CODES.VALIDATION_ERROR, `Unsupported type in canonical JSON: ${typeof value}`);
}

export function sha256Canonical(value) {
  return crypto.createHash('sha256').update(canonicalStringify(value), 'utf8').digest('hex');
}

export function sha256String(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

// Version-fixed deterministic PRNG: Mulberry32 with serializable 32-bit internal state
export const RNG_ALGORITHM = 'mulberry32-v1';

export function createRngState(seedInput) {
  let seedNum;
  if (typeof seedInput === 'number' && Number.isInteger(seedInput)) {
    seedNum = seedInput >>> 0;
  } else {
    const hash = crypto.createHash('sha256').update(String(seedInput ?? crypto.randomBytes(16).toString('hex'))).digest();
    seedNum = hash.readUInt32BE(0) >>> 0;
  }
  if (seedNum === 0) seedNum = 0x9e3779b9;
  return {
    algorithm: RNG_ALGORITHM,
    internal_state: seedNum >>> 0,
    draws: 0,
  };
}

export function nextRngUint32(rng) {
  if (!rng || rng.algorithm !== RNG_ALGORITHM) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Unsupported RNG state');
  }
  let t = (rng.internal_state + 0x6d2b79f5) >>> 0;
  rng.internal_state = t;
  rng.draws += 1;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0);
}

export function nextRngInt(rng, maxExclusive) {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Invalid RNG range', { maxExclusive });
  }
  return nextRngUint32(rng) % maxExclusive;
}

export function deterministicShuffle(array, rng) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = nextRngInt(rng, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function deepClone(obj) {
  return structuredClone(obj);
}

export const SUPPORTED_ENGINE_FEATURES = new Set([
  'core.actions',
  'core.tests',
  'core.effects',
  'core.enemies',
  'core.locations',
  'core.progress',
  'core.campaign',
]);

export const ALLOWED_DSL_OPS = new Set([
  // card
  'draw',
  'discard',
  'search',
  'shuffle',
  'play',
  'reveal',
  'move_card',
  // action
  'investigate',
  'fight',
  'evade',
  'move',
  'engage',
  'resign',
  // numeric
  'gain_resource',
  'spend_resource',
  'discover_clue',
  'spend_clue',
  'add_doom',
  'remove_doom',
  // damage/horror
  'deal_damage',
  'deal_horror',
  'heal_damage',
  'heal_horror',
  // card state
  'ready',
  'exhaust',
  'add_token',
  'remove_token',
  'attach',
  'detach',
  // enemy
  'spawn',
  'enemy_move',
  'enemy_attack',
  // test
  'start_test',
  'reveal_token',
  'cancel_token',
  'modify_test',
  // timing / modifiers
  'cancel_event',
  'replace_event',
  'schedule_effect',
  'add_modifier',
  // control
  'choose',
  'if',
  'for_each',
  'simultaneous',
  'sequence',
  // progress
  'advance_act',
  'advance_agenda',
  'set_flag',
  'end_scenario',
]);

export const ALLOWED_EXPR_OPS = new Set([
  'eq', 'ne', 'lt', 'lte', 'gt', 'gte',
  'all', 'any', 'not',
  'add', 'sub', 'mul', 'min', 'max',
  'count', 'has_trait', 'in_zone', 'connected', 'contains',
]);

export const ALLOWED_SETUP_OPS = new Set([
  'build_map',
  'add_location',
  'remove_location',
  'place_investigators',
  'build_encounter_deck',
  'set_aside',
  'remove_from_game',
  'spawn_enemy',
  'initialize_progress_stacks',
  'initialize_chaos_bag',
  'initialize_player_decks',
  'draw_opening_hands',
  'mulligan',
  'grant_starting_resources',
  'set_flag',
  'add_doom_to_agenda',
  'enter_first_round',
]);
