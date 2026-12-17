// Rule Profiles: demo, legacy (Chapter 1), chapter2 (2026 Revised)
import { ERROR_CODES, DomainError } from '../../contracts/index.js';

export const RULE_PROFILES = Object.freeze({
  demo: Object.freeze({
    id: 'demo',
    revision: '1.0.0',
    label: '데모 프로필 (자정의 신호)',
    skip_first_round_mythos: true,
    base_actions_per_turn: 3,
    starting_hand_size: 5,
    hand_size_limit: 8,
    ally_commit_limit: 1,
    auto_fail_overrides_auto_success: true,
    default_slots: Object.freeze({
      hand: 2,
      arcane: 2,
      ally: 1,
      body: 1,
      accessory: 1,
    }),
    safe_action_designators: Object.freeze(['fight', 'evade', 'parley', 'resign']),
    min_xp_new_card: 1,
    reward_eligibility_scope: 'investigator',
  }),
  legacy: Object.freeze({
    id: 'legacy',
    revision: '2.5.0',
    label: 'Chapter 1 (기존판 / FAQ v2.5)',
    skip_first_round_mythos: true,
    base_actions_per_turn: 3,
    starting_hand_size: 5,
    hand_size_limit: 8,
    ally_commit_limit: 1,
    auto_fail_overrides_auto_success: true,
    default_slots: Object.freeze({
      hand: 2,
      arcane: 2,
      ally: 1,
      body: 1,
      accessory: 1,
    }),
    safe_action_designators: Object.freeze(['fight', 'evade', 'parley', 'resign']),
    min_xp_new_card: 1,
    reward_eligibility_scope: 'investigator',
  }),
  chapter2: Object.freeze({
    id: 'chapter2',
    revision: '1.2.0',
    label: 'Chapter 2 (2026 신판 / Grimoire v1.2)',
    skip_first_round_mythos: true,
    base_actions_per_turn: 3,
    starting_hand_size: 5,
    hand_size_limit: 8,
    ally_commit_limit: 1,
    auto_fail_overrides_auto_success: true,
    default_slots: Object.freeze({
      hand: 2,
      arcane: 2,
      ally: 1,
      body: 1,
      accessory: 1,
    }),
    safe_action_designators: Object.freeze(['fight', 'evade', 'parley', 'resign']),
    min_xp_new_card: 1,
    reward_eligibility_scope: 'player',
  }),
});

export function getRuleProfile(profileId = 'demo') {
  const profile = RULE_PROFILES[profileId];
  if (!profile) {
    throw new DomainError(ERROR_CODES.PROFILE_MISMATCH, `Unknown rules profile: ${profileId}`);
  }
  return profile;
}
