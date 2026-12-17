// Deck Validator & XP Upgrade Pricing Calculator
import { ERROR_CODES, DomainError, refKey } from '../../contracts/index.js';
import { getRuleProfile } from '../profiles/index.js';

export function validateDeck({ investigatorRef, entries, registry, lock }) {
  const errors = [];
  let investigatorDef;
  try {
    investigatorDef = registry.resolve(lock, investigatorRef);
  } catch (err) {
    return { valid: false, errors: [{ code: ERROR_CODES.NOT_FOUND, message: err.message }] };
  }

  if (investigatorDef.card_type !== 'investigator') {
    return { valid: false, errors: [{ code: ERROR_CODES.INVALID_DECK, message: 'investigatorRef is not an investigator card' }] };
  }

  const rules = investigatorDef.deck_rules;
  const requiredKeys = new Set((rules.required_cards || []).map((r) => refKey(r)));
  const sigWeaknessKeys = new Set((rules.signature_weaknesses || []).map((r) => refKey(r)));
  const taboo = lock.taboo_ref ? registry.resolve(lock, lock.taboo_ref) : null;
  const bannedTitles = new Set(taboo?.banned_titles || []);

  const titleCounts = new Map();
  const entryMap = new Map();
  let countedCards = 0;

  for (const entry of entries || []) {
    const qty = entry.quantity;
    if (!Number.isInteger(qty) || qty <= 0) {
      errors.push({ code: ERROR_CODES.INVALID_DECK, message: `Invalid quantity ${qty} for ${entry.card_ref?.id}` });
      continue;
    }

    let cardDef;
    try {
      cardDef = registry.resolve(lock, entry.card_ref);
    } catch {
      errors.push({ code: ERROR_CODES.NOT_FOUND, message: `Card not found: ${entry.card_ref?.id}@${entry.card_ref?.revision}` });
      continue;
    }

    const ck = refKey(cardDef);
    entryMap.set(ck, (entryMap.get(ck) || 0) + qty);

    const isRequired = requiredKeys.has(ck);
    const isSigWeakness = sigWeaknessKeys.has(ck);
    const isWeakness = (cardDef.subtypes || []).includes('weakness');
    const isSignature = (cardDef.subtypes || []).includes('signature');

    if (bannedTitles.has(cardDef.title_id)) {
      errors.push({ code: ERROR_CODES.INVALID_DECK, message: `Card title ${cardDef.title_id} is banned by active taboo profile` });
    }

    // Track title copies for non-weakness cards (C01, T18)
    const nextTitleCount = (titleCounts.get(cardDef.title_id) || 0) + qty;
    titleCounts.set(cardDef.title_id, nextTitleCount);
    const maxCopies = isSignature || isSigWeakness ? 1 : (rules.max_copies_per_title ?? 2);
    if (nextTitleCount > maxCopies) {
      errors.push({
        code: ERROR_CODES.INVALID_DECK,
        message: `Title ${cardDef.title_id} exceeds max copies (${nextTitleCount} > ${maxCopies})`,
        title_id: cardDef.title_id,
      });
    }

    // Required signature & signature weakness do not count toward deck_size or faction options
    if (isRequired || isSigWeakness) continue;

    if (isSignature) {
      errors.push({ code: ERROR_CODES.INVALID_DECK, message: `Signature card ${cardDef.id} does not belong to ${investigatorDef.id}` });
      continue;
    }

    if (!['asset', 'event', 'skill'].includes(cardDef.card_type) && !isWeakness) {
      errors.push({ code: ERROR_CODES.INVALID_DECK, message: `Card ${cardDef.id} of type ${cardDef.card_type} cannot be in player deck` });
      continue;
    }

    if (!isWeakness) {
      const face = cardDef.faces[0];
      const level = face.level ?? 0;
      const cardFactions = face.factions || [];
      const allowed = (rules.options || []).some((opt) => {
        const factionMatch = cardFactions.some((f) => opt.factions.includes(f));
        const levelMatch = level >= (opt.min_level ?? 0) && level <= (opt.max_level ?? 5);
        return factionMatch && levelMatch;
      });
      if (!allowed) {
        errors.push({
          code: ERROR_CODES.INVALID_DECK,
          message: `Card ${cardDef.id} (factions=${cardFactions.join(',')}, level=${level}) is not permitted for ${investigatorDef.id}`,
          card_id: cardDef.id,
        });
      }
      countedCards += qty;
    }
  }

  // Check required cards (C02)
  for (const rk of requiredKeys) {
    if (!entryMap.has(rk)) {
      errors.push({ code: ERROR_CODES.INVALID_DECK, message: `Missing required signature card: ${rk}` });
    }
  }
  for (const wk of sigWeaknessKeys) {
    if (!entryMap.has(wk)) {
      errors.push({ code: ERROR_CODES.INVALID_DECK, message: `Missing required signature weakness: ${wk}` });
    }
  }

  // Check exact deck size
  if (countedCards !== rules.deck_size) {
    errors.push({
      code: ERROR_CODES.INVALID_DECK,
      message: `Deck size must be ${rules.deck_size}, got ${countedCards}`,
      expected: rules.deck_size,
      actual: countedCards,
    });
  }

  return {
    valid: errors.length === 0,
    countedCards,
    expectedDeckSize: rules.deck_size,
    errors,
  };
}

export function calculateUpgradeCost({ beforeEntries, afterEntries, registry, lock }) {
  const profile = getRuleProfile(lock.rules_profile);
  const taboo = lock.taboo_ref ? registry.resolve(lock, lock.taboo_ref) : null;
  const tabooAdj = taboo?.xp_adjustments || {};

  const beforeMap = new Map();
  const afterMap = new Map();
  for (const e of beforeEntries) {
    const k = refKey(e.card_ref);
    beforeMap.set(k, (beforeMap.get(k) || 0) + e.quantity);
  }
  for (const e of afterEntries) {
    const k = refKey(e.card_ref);
    afterMap.set(k, (afterMap.get(k) || 0) + e.quantity);
  }

  // Compute added & removed lists
  const removed = [];
  const added = [];
  const allKeys = new Set([...beforeMap.keys(), ...afterMap.keys()]);
  for (const k of allKeys) {
    const b = beforeMap.get(k) || 0;
    const a = afterMap.get(k) || 0;
    if (b > a) {
      const [id, revision] = k.split('@');
      const card = registry.resolve(lock, { id, revision });
      for (let i = 0; i < b - a; i++) removed.push(card);
    } else if (a > b) {
      const [id, revision] = k.split('@');
      const card = registry.resolve(lock, { id, revision });
      for (let i = 0; i < a - b; i++) added.push(card);
    }
  }

  let totalCost = 0;
  const lineItems = [];
  const availableRemoved = [...removed];

  for (const card of added) {
    const level = card.faces[0]?.level ?? 0;
    const extraTaboo = tabooAdj[card.id] || 0;
    // Check if upgrading same title from a lower-level removed card
    const matchIdx = availableRemoved.findIndex(
      (r) => r.title_id === card.title_id && (r.faces[0]?.level ?? 0) < level
    );
    let cost;
    let kind;
    if (matchIdx >= 0) {
      const oldCard = availableRemoved.splice(matchIdx, 1)[0];
      const oldLevel = oldCard.faces[0]?.level ?? 0;
      cost = Math.max(profile.min_xp_new_card, (level - oldLevel) + extraTaboo);
      kind = 'upgrade';
    } else {
      cost = Math.max(profile.min_xp_new_card, level + extraTaboo);
      kind = 'purchase';
    }
    totalCost += cost;
    lineItems.push({
      kind,
      card_ref: { id: card.id, revision: card.revision },
      quantity: 1,
      cost,
    });
  }

  return { totalCost, lineItems };
}

export function buildStarterDeckEntries(investigatorDef) {
  return (investigatorDef.starter_deck || []).map((item) => ({
    card_ref: { id: item.id, revision: item.revision },
    quantity: item.quantity,
    acquisition: 'starting_deck',
  }));
}
