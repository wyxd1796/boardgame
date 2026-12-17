"""
Automated Verification Suite for Splendor Base Edition (v1.0)
Tests static data integrity (Section 16.1 & 17), ALL 30 test vectors (T01-T30),
state invariants, and full 2/3/4-player simulated AI matches.
"""

import unittest
from collections import Counter

from server.ai import choose_ai_command
from server.data import CARDS_BY_ID, CARDS_LIST, COLORS, NOBLES_BY_ID, NOBLES_LIST, TOKENS
from server.engine import (
    RuleError,
    apply_command,
    assert_invariants,
    create_game,
    empty_wallet,
    get_player_prestige,
    get_player_view,
    get_token_total,
)


def make_players(n: int):
    return [{"id": f"p{i+1}", "name": f"Player {i+1}", "isAI": False} for i in range(n)]


class TestSplendorSpecV1(unittest.TestCase):
    def test_data_integrity_section_16_and_17(self):
        # 90 unique cards
        self.assertEqual(len(CARDS_LIST), 90)
        self.assertEqual(len(CARDS_BY_ID), 90)
        # Tier distribution 40 / 30 / 20
        tier_counts = Counter(c["tier"] for c in CARDS_LIST)
        self.assertEqual(tier_counts, {1: 40, 2: 30, 3: 20})
        # Per-tier per-color 8 / 6 / 4
        for tier, expected in [(1, 8), (2, 6), (3, 4)]:
            for color in COLORS:
                cnt = sum(1 for c in CARDS_LIST if c["tier"] == tier and c["bonus"] == color)
                self.assertEqual(cnt, expected)
        # Points distribution: 0:35, 1:15, 2:15, 3:10, 4:10, 5:5
        pts = Counter(c["points"] for c in CARDS_LIST)
        self.assertEqual(pts, {0: 35, 1: 15, 2: 15, 3: 10, 4: 10, 5: 5})
        # 10 unique nobles, total 30 points, each color appears in 5 nobles
        self.assertEqual(len(NOBLES_LIST), 10)
        self.assertEqual(len(NOBLES_BY_ID), 10)
        self.assertEqual(sum(n["points"] for n in NOBLES_LIST), 30)
        for color in COLORS:
            appearances = sum(1 for n in NOBLES_LIST if n["requirement"][color] > 0)
            self.assertEqual(appearances, 5)

    def test_T01_setup_2_3_4_players(self):
        for n, tot_tokens, noble_cnt in [(2, 25, 3), (3, 30, 4), (4, 40, 5)]:
            st = create_game(make_players(n), seed=42)
            self.assertEqual(get_token_total(st["supply"]), tot_tokens)
            self.assertEqual(len(st["marketNobles"]), noble_cnt)
            self.assertEqual(sum(len(st["market"][t]) for t in (1, 2, 3)), 12)
            self.assertEqual(len(st["decks"][1]), 36)
            self.assertEqual(len(st["decks"][2]), 26)
            self.assertEqual(len(st["decks"][3]), 16)

    def test_T02_take_3_distinct(self):
        st = create_game(make_players(2), seed=1)
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "green"]})
        self.assertEqual(st["players"][0]["tokens"]["white"], 1)
        self.assertEqual(st["supply"]["white"], 3)

    def test_T03_take_only_2_remaining_colors(self):
        st = create_game(make_players(2), seed=1)
        # Distribute 3 depleted colors across p1 (6) and p2 (6) so both stay <= 10 tokens
        for c in ("green", "red", "black"):
            st["players"][0]["tokens"][c] = 2
            st["players"][1]["tokens"][c] = 2
            st["supply"][c] = 0
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue"]})
        self.assertEqual(st["players"][0]["tokens"]["white"], 1)
        self.assertEqual(st["players"][0]["tokens"]["blue"], 1)

    def test_T04_reject_2_distinct_when_3_available(self):
        st = create_game(make_players(2), seed=1)
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue"]})

    def test_T05_take_double_from_4(self):
        st = create_game(make_players(2), seed=1)
        self.assertEqual(st["supply"]["red"], 4)
        apply_command(st, {"type": "TAKE_DOUBLE", "playerId": "p1", "color": "red"})
        self.assertEqual(st["supply"]["red"], 2)
        self.assertEqual(st["players"][0]["tokens"]["red"], 2)

    def test_T06_reject_double_from_3(self):
        st = create_game(make_players(2), seed=1)
        st["supply"]["red"] = 3
        st["players"][1]["tokens"]["red"] = 1
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "TAKE_DOUBLE", "playerId": "p1", "color": "red"})

    def test_T07_reject_gold_in_take(self):
        st = create_game(make_players(2), seed=1)
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "gold"]})
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "TAKE_DOUBLE", "playerId": "p1", "color": "gold"})

    def test_T08_reject_reserve_when_3_reserved(self):
        st = create_game(make_players(2), seed=1)
        for _ in range(3):
            cid = st["decks"][1].pop()
            st["players"][0]["reservedCards"].append(cid)
            st["players"][0]["reservedMeta"].append({"cardId": cid, "tier": 1, "isBlind": True})
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "RESERVE_MARKET", "playerId": "p1", "tier": 1, "slot": 0})
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "RESERVE_DECK", "playerId": "p1", "tier": 1})

    def test_T09_reserve_with_0_gold_succeeds(self):
        st = create_game(make_players(2), seed=1)
        st["players"][1]["tokens"]["gold"] = 5
        st["supply"]["gold"] = 0
        apply_command(st, {"type": "RESERVE_MARKET", "playerId": "p1", "tier": 1, "slot": 0})
        self.assertEqual(len(st["players"][0]["reservedCards"]), 1)
        self.assertEqual(st["players"][0]["tokens"]["gold"], 0)

    def test_T10_reserve_market_refills_same_tier_slot(self):
        st = create_game(make_players(2), seed=1)
        old_card = st["market"][2][1]
        old_deck_len = len(st["decks"][2])
        apply_command(st, {"type": "RESERVE_MARKET", "playerId": "p1", "tier": 2, "slot": 1})
        self.assertIn(old_card, st["players"][0]["reservedCards"])
        self.assertNotEqual(st["market"][2][1], old_card)
        self.assertIsNotNone(st["market"][2][1])
        self.assertEqual(len(st["decks"][2]), old_deck_len - 1)

    def test_T11_reserve_deck_keeps_market_unchanged(self):
        st = create_game(make_players(2), seed=1)
        market_before = {t: list(st["market"][t]) for t in (1, 2, 3)}
        apply_command(st, {"type": "RESERVE_DECK", "playerId": "p1", "tier": 3})
        self.assertEqual(st["market"], market_before)
        self.assertEqual(len(st["players"][0]["reservedCards"]), 1)
        self.assertTrue(st["players"][0]["reservedMeta"][0]["isBlind"])

    def test_T12_and_T13_return_tokens_excess_and_reject_under_10(self):
        st = create_game(make_players(4), seed=1)
        # Give p1 10 tokens from supply
        for c in ("white", "blue", "green", "red", "black"):
            st["players"][0]["tokens"][c] = 2
            st["supply"][c] -= 2
        # T12: take 3 -> 13 tokens -> RETURN phase
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "green"]})
        self.assertEqual(st["phase"], "RETURN")
        self.assertEqual(get_token_total(st["players"][0]["tokens"]), 13)
        # Wrong count rejected
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "RETURN_TOKENS", "playerId": "p1", "tokens": {"white": 2}})
        # Exact 3 accepted
        apply_command(st, {"type": "RETURN_TOKENS", "playerId": "p1", "tokens": {"white": 1, "blue": 1, "green": 1}})
        self.assertEqual(st["phase"], "ACTION")
        self.assertEqual(get_token_total(st["players"][0]["tokens"]), 10)

        # T13: p2 has 9 tokens, cannot return voluntarily
        st["players"][1]["tokens"]["white"] = 4
        st["supply"]["white"] -= 4
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "RETURN_TOKENS", "playerId": "p2", "tokens": {"white": 1}})

    def test_T14_T15_T16_buy_free_exact_gold_and_voluntary_gold(self):
        st = create_game(make_players(4), seed=5)
        # Put white-L1-01 (cost: blue 3) in market[1][0]
        target = "white-L1-01"
        # Relocate target safely
        self._place_in_market(st, target, 1, 0)

        # T14: give p1 4 blue bonus cards -> free buy, no change received
        blue_cards = [c["id"] for c in CARDS_LIST if c["bonus"] == "blue" and c["tier"] == 1][:4]
        for bc in blue_cards:
            self._give_owned_card(st, 0, bc)
        supply_before = dict(st["supply"])
        apply_command(st, {"type": "BUY_MARKET", "playerId": "p1", "tier": 1, "slot": 0})
        self.assertIn(target, st["players"][0]["ownedCards"])
        self.assertEqual(st["supply"], supply_before)

        # T15: p2 buys red-L1-01 (cost white 3) using white 2 + gold 1
        target2 = "red-L1-01"
        self._place_in_market(st, target2, 1, 1)
        st["players"][1]["tokens"]["white"] = 2
        st["supply"]["white"] -= 2
        st["players"][1]["tokens"]["gold"] = 1
        st["supply"]["gold"] -= 1
        apply_command(st, {"type": "BUY_MARKET", "playerId": "p2", "tier": 1, "slot": 1})
        self.assertIn(target2, st["players"][1]["ownedCards"])
        self.assertEqual(st["players"][1]["tokens"]["gold"], 0)

        # T16: p3 has white 3 AND gold 1, chooses to pay white 2 + gold 1 voluntarily!
        target3 = "green-L1-01"  # cost red 3
        self._place_in_market(st, target3, 1, 2)
        st["players"][2]["tokens"]["red"] = 3
        st["supply"]["red"] -= 3
        st["players"][2]["tokens"]["gold"] = 1
        st["supply"]["gold"] -= 1
        apply_command(
            st,
            {
                "type": "BUY_MARKET",
                "playerId": "p3",
                "tier": 1,
                "slot": 2,
                "payment": {"red": 2, "gold": 1},
            },
        )
        self.assertIn(target3, st["players"][2]["ownedCards"])
        self.assertEqual(st["players"][2]["tokens"]["red"], 1)
        self.assertEqual(st["players"][2]["tokens"]["gold"], 0)

    def test_T17_and_T18_buy_reserved_and_empty_deck_slot(self):
        st = create_game(make_players(2), seed=3)
        # T17: reserve market card, then buy reserved without changing market
        st["players"][0]["tokens"]["gold"] = 5
        st["supply"]["gold"] -= 5
        apply_command(st, {"type": "RESERVE_MARKET", "playerId": "p1", "tier": 1, "slot": 0})
        res_id = st["players"][0]["reservedCards"][0]
        # p2 takes distinct
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["white", "blue", "green"]})
        market_before = {t: list(st["market"][t]) for t in (1, 2, 3)}
        apply_command(st, {"type": "BUY_RESERVED", "playerId": "p1", "cardId": res_id})
        self.assertEqual(st["market"], market_before)
        self.assertEqual(len(st["players"][0]["reservedCards"]), 0)
        self.assertIn(res_id, st["players"][0]["ownedCards"])

        # T18: empty tier 1 deck -> buy market slot becomes None
        st["players"][1]["ownedCards"].extend(st["decks"][1])
        st["decks"][1].clear()
        st["players"][1]["tokens"]["gold"] = 4
        st["supply"]["gold"] = 1
        # Give p2 enough gold/bonuses to buy market[1][0]
        apply_command(st, {"type": "BUY_MARKET", "playerId": "p2", "tier": 1, "slot": 0})
        self.assertIsNone(st["market"][1][0])

    def test_T19_T20_T21_nobles(self):
        st = create_game(make_players(2), seed=10)
        # Force N01 (4W,4U) and N02 (4U,4G) into marketNobles
        all_n = st["marketNobles"] + st["unusedNobles"]
        st["marketNobles"] = ["N01", "N02", "N03"]
        st["unusedNobles"] = [n for n in all_n if n not in st["marketNobles"]]

        # T20: Tokens alone do NOT earn a noble
        st["players"][0]["tokens"]["white"] = 4
        st["supply"]["white"] = 0
        st["players"][0]["tokens"]["blue"] = 4
        st["supply"]["blue"] = 0
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["green", "red", "black"]})
        # Return 1 excess token -> still 0 nobles
        apply_command(st, {"type": "RETURN_TOKENS", "playerId": "p1", "tokens": {"green": 1}})
        self.assertEqual(len(st["players"][0]["ownedNobles"]), 0)

        # T19: p2 gets 4W, 4U, 4G bonuses -> qualifies for BOTH N01 and N02 simultaneously!
        for color in ("white", "blue", "green"):
            cs = [c["id"] for c in CARDS_LIST if c["bonus"] == color and c["points"] == 0][:4]
            for cid in cs:
                self._give_owned_card(st, 1, cid)
        # p2 takes distinct (non-buy turn!) -> triggers NOBLE phase (also tests T21!)
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["green", "red", "black"]})
        self.assertEqual(st["phase"], "NOBLE")
        self.assertEqual(set(st["eligibleNobles"]), {"N01", "N02"})
        apply_command(st, {"type": "CHOOSE_NOBLE", "playerId": "p2", "nobleId": "N01"})
        self.assertEqual(st["players"][1]["ownedNobles"], ["N01"])
        self.assertIn("N02", st["marketNobles"])

        # Next turn: p1 passes via take, then p2 takes gems again -> T21: auto-acquires remaining N02 on non-buy turn!
        apply_command(st, {"type": "RESERVE_DECK", "playerId": "p1", "tier": 1})
        apply_command(st, {"type": "RETURN_TOKENS", "playerId": "p1", "tokens": {"gold": 1}})
        apply_command(st, {"type": "RESERVE_DECK", "playerId": "p2", "tier": 1})
        self.assertEqual(st["players"][1]["ownedNobles"], ["N01", "N02"])

    def test_T22_T23_T24_T25_T26_T27_endgame_and_tiebreakers(self):
        # T22 & T24: First player hits 15, last player hits 17 -> last player wins!
        st = create_game(make_players(2), seed=7)
        # Give p1 15 pts in cards, p2 17 pts in cards
        p1_cards = ["white-L3-04", "blue-L3-04", "green-L3-04"]  # 5+5+5 = 15
        p2_cards = ["red-L3-04", "black-L3-04", "white-L3-01", "white-L2-02"]  # 5+5+4+3 = 17
        for cid in p1_cards:
            self._give_owned_card(st, 0, cid)
        for cid in p2_cards:
            self._give_owned_card(st, 1, cid)
        # T27: also give p2 3 reserved cards -> zero penalty
        for _ in range(3):
            rc = st["decks"][1].pop()
            st["players"][1]["reservedCards"].append(rc)
            st["players"][1]["reservedMeta"].append({"cardId": rc, "tier": 1, "isBlind": True})

        # p1 finishes turn -> finalRound=True, NOT finished yet (p2 gets last turn!)
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "green"]})
        self.assertTrue(st["finalRound"])
        self.assertEqual(st["phase"], "ACTION")
        # p2 finishes turn -> FINISHED, p2 wins with 17
        apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["white", "blue", "green"]})
        self.assertEqual(st["phase"], "FINISHED")
        self.assertEqual(st["winners"], ["p2"])

        # T23: Last player reaches 15 -> finishes immediately after their turn
        st2 = create_game(make_players(2), seed=8)
        for cid in ["white-L3-04", "blue-L3-04", "green-L3-04"]:
            self._give_owned_card(st2, 1, cid)
        apply_command(st2, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "green"]})
        self.assertFalse(st2["finalRound"])
        apply_command(st2, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["white", "blue", "green"]})
        self.assertEqual(st2["phase"], "FINISHED")
        self.assertEqual(st2["winners"], ["p2"])

        # T25: Tie on prestige (15 vs 15), fewer purchased cards wins
        st3 = create_game(make_players(2), seed=9)
        for cid in ["white-L3-04", "blue-L3-04", "green-L3-04"]:  # 15 pts, 3 cards
            self._give_owned_card(st3, 0, cid)
        for cid in ["red-L3-01", "black-L3-01", "white-L3-01", "white-L2-02"]:  # 15 pts, 4 cards
            self._give_owned_card(st3, 1, cid)
        apply_command(st3, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "green"]})
        apply_command(st3, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["white", "blue", "green"]})
        self.assertEqual(st3["winners"], ["p1"])

        # T26: Exact tie on prestige AND card count -> Shared Victory!
        st4 = create_game(make_players(2), seed=9)
        for cid in ["white-L3-04", "blue-L3-04", "green-L3-04"]:  # 15 pts, 3 cards
            self._give_owned_card(st4, 0, cid)
        for cid in ["red-L3-04", "black-L3-04", "white-L3-04"]:  # wait white-L3-04 already given! use different:
            pass
        st5 = create_game(make_players(2), seed=9)
        # p1: 5+5+4 = 14 + noble? Or 5+4+4+2 = 15 (4 cards) vs 5+4+4+2 = 15 (4 cards)
        for cid in ["white-L3-04", "blue-L3-01", "green-L3-01", "white-L2-01"]:  # 5+4+4+2=15, 4 cards
            self._give_owned_card(st5, 0, cid)
        for cid in ["red-L3-04", "black-L3-01", "white-L3-01", "blue-L2-01"]:  # 5+4+4+2=15, 4 cards
            self._give_owned_card(st5, 1, cid)
        apply_command(st5, {"type": "TAKE_DISTINCT", "playerId": "p1", "colors": ["white", "blue", "green"]})
        apply_command(st5, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["white", "blue", "green"]})
        self.assertEqual(set(st5["winners"]), {"p1", "p2"})

    def test_T28_T29_T30_dedup_conservation_and_privacy(self):
        st = create_game(make_players(2), seed=12)
        # T28: Wrong player rejected without mutating state
        v_before = st["version"]
        with self.assertRaises(RuleError):
            apply_command(st, {"type": "TAKE_DISTINCT", "playerId": "p2", "colors": ["white", "blue", "green"]})
        self.assertEqual(st["version"], v_before)

        # T28: Duplicate commandId reuses response without mutating state
        cmd = {
            "type": "RESERVE_DECK",
            "playerId": "p1",
            "tier": 2,
            "version": st["version"],
            "commandId": "dup-001",
        }
        r1 = apply_command(st, cmd)
        v_after = st["version"]
        r2 = apply_command(st, cmd)
        self.assertTrue(r2["deduplicated"])
        self.assertEqual(st["version"], v_after)

        # T30: Blind reserved card ID is visible to owner (p1) and hidden from opponent (p2)
        v_p1 = get_player_view(st, "p1")
        v_p2 = get_player_view(st, "p2")
        self.assertIsNotNone(v_p1["players"][0]["reserved"][0]["cardId"])
        self.assertIsNone(v_p2["players"][0]["reserved"][0]["cardId"])
        self.assertNotIn("decks", v_p2)
        self.assertNotIn("unusedNobles", v_p2)

        # T29: Token conservation verified automatically by assert_invariants
        assert_invariants(st)

    def test_full_ai_games_2_3_4_players_invariants(self):
        for n in (2, 3, 4):
            players = [{"id": f"ai-{i}", "name": f"AI {i}", "isAI": True, "aiLevel": "hard"} for i in range(n)]
            st = create_game(players, seed=100 + n)
            steps = 0
            while st["phase"] != "FINISHED" and steps < 500:
                active = st["players"][st["currentPlayerIndex"]]
                view = get_player_view(st, active["id"])
                cmd = choose_ai_command(view, active["id"], active["aiLevel"])
                apply_command(st, cmd)
                steps += 1
            self.assertEqual(st["phase"], "FINISHED", f"{n}-player AI game did not finish in 500 steps")
            self.assertTrue(len(st["winners"]) >= 1)
            self.assertGreaterEqual(st["rankings"][0]["prestige"], 15)
            assert_invariants(st)

    # --- Helpers to move specific cards cleanly while maintaining 90-card conservation ---
    def _remove_card_from_anywhere(self, state, card_id):
        for t in (1, 2, 3):
            if card_id in state["decks"][t]:
                state["decks"][t].remove(card_id)
                return
            for i, cid in enumerate(state["market"][t]):
                if cid == card_id:
                    state["market"][t][i] = state["decks"][t].pop() if state["decks"][t] else None
                    return
        raise ValueError(f"Card {card_id} not in deck or market")

    def _place_in_market(self, state, card_id, tier, slot):
        if state["market"][tier][slot] == card_id:
            return
        self._remove_card_from_anywhere(state, card_id)
        old = state["market"][tier][slot]
        if old is not None:
            state["decks"][tier].insert(0, old)
        state["market"][tier][slot] = card_id

    def _give_owned_card(self, state, player_idx, card_id):
        self._remove_card_from_anywhere(state, card_id)
        state["players"][player_idx]["ownedCards"].append(card_id)


if __name__ == "__main__":
    unittest.main()
