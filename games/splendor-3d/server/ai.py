"""
Splendor AI Strategist (Server Python — uses ONLY sanitized public player view per Section 12).
Supports 3 difficulty levels: 'easy', 'medium', 'hard'.
"""

from __future__ import annotations
import random
import uuid
from typing import Any, Dict, List

from .data import CARDS_BY_ID, COLORS, NOBLES_BY_ID, TOKENS
from .engine import compute_card_need, compute_default_payment, empty_wallet, get_token_total


def _noble_affinity(view: Dict[str, Any], bonuses: Dict[str, int], color: str) -> float:
    score = 0.0
    for nid in view["marketNobles"]:
        req = NOBLES_BY_ID[nid]["requirement"]
        rem = max(0, req[color] - bonuses[color])
        if rem > 0:
            total_rem = sum(max(0, req[c] - bonuses[c]) for c in COLORS)
            score += 4.5 / max(1, total_rem)
    return score


def _card_missing(player: Dict[str, Any], card_id: str) -> Dict[str, Any]:
    need = compute_card_need(player, card_id)
    deficit = {c: max(0, need[c] - player["tokens"][c]) for c in COLORS}
    missing = sum(deficit.values())
    effective_missing = max(0, missing - player["tokens"]["gold"])
    return {"need": need, "deficit": deficit, "missing": missing, "effectiveMissing": effective_missing}


def _score_buy(view: Dict[str, Any], player: Dict[str, Any], card_id: str, level: str) -> float:
    card = CARDS_BY_ID[card_id]
    pay = compute_default_payment(player, card_id)
    assert pay is not None
    total_paid = get_token_total(pay)
    bonuses = player["bonuses"]
    next_prestige = player["prestige"] + card["points"]

    score = 0.0
    if next_prestige >= 15:
        score += 80.0 + next_prestige * 4.0

    stage_weight = 11.0 if player["prestige"] >= 8 else (8.5 if len(player["ownedCards"]) >= 5 else 5.5)
    score += card["points"] * stage_weight

    engine_weight = max(1.5, 7.0 - len(player["ownedCards"]) * 0.45)
    score += engine_weight
    score += _noble_affinity(view, bonuses, card["bonus"]) * (4.2 if level == "hard" else 2.6)

    next_bonuses = dict(bonuses)
    next_bonuses[card["bonus"]] += 1
    for nid in view["marketNobles"]:
        req = NOBLES_BY_ID[nid]["requirement"]
        if all(next_bonuses[c] >= req[c] for c in COLORS):
            score += 28.0
            if next_prestige + 3 >= 15:
                score += 60.0
            break

    score -= total_paid * 0.75
    score -= pay["gold"] * 1.1

    if level == "easy":
        score += (random.random() - 0.5) * 14.0
    elif level == "medium":
        score += (random.random() - 0.5) * 3.5
    return score


def _visible_targets(view: Dict[str, Any], player: Dict[str, Any]) -> List[Dict[str, Any]]:
    out = []
    for r in player["reserved"]:
        if r["cardId"]:
            out.append({"source": "reserved", "cardId": r["cardId"], "tier": r["tier"], "slot": None})
    for tier in (1, 2, 3):
        for slot, cid in enumerate(view["market"][str(tier)]):
            if cid is not None:
                out.append({"source": "market", "cardId": cid, "tier": tier, "slot": slot})
    return out


def choose_ai_command(view: Dict[str, Any], player_id: str, level: str = "medium") -> Dict[str, Any]:
    player = next(p for p in view["players"] if p["id"] == player_id)
    base = {
        "playerId": player_id,
        "version": view["version"],
        "commandId": f"ai-{uuid.uuid4().hex[:10]}",
    }

    if view["phase"] == "RETURN":
        excess = get_token_total(player["tokens"]) - 10
        ret = empty_wallet()
        targets = _visible_targets(view, player)
        targets.sort(key=lambda t: _card_missing(player, t["cardId"])["effectiveMissing"])
        top3 = targets[:3]
        priority = {c: sum(_card_missing(player, t["cardId"])["need"][c] for t in top3) for c in COLORS}
        temp = dict(player["tokens"])
        for _ in range(excess):
            normals = [c for c in COLORS if temp[c] > 0]
            if normals:
                normals.sort(key=lambda c: (priority[c], -temp[c]))
                pick = normals[0]
                temp[pick] -= 1
                ret[pick] += 1
            else:
                temp["gold"] -= 1
                ret["gold"] += 1
        return {**base, "type": "RETURN_TOKENS", "tokens": ret}

    if view["phase"] == "NOBLE":
        return {**base, "type": "CHOOSE_NOBLE", "nobleId": view["eligibleNobles"][0]}

    candidates = _visible_targets(view, player)
    buyable = []
    for c in candidates:
        pay = compute_default_payment(player, c["cardId"])
        if pay is not None:
            buyable.append({**c, "pay": pay})

    if buyable:
        buyable.sort(key=lambda c: _score_buy(view, player, c["cardId"], level), reverse=True)
        best = buyable[0]
        best_score = _score_buy(view, player, best["cardId"], level)
        skip_junk = level == "hard" and CARDS_BY_ID[best["cardId"]]["points"] == 0 and player["prestige"] >= 11 and best_score < 4
        if not skip_junk:
            if best["source"] == "reserved":
                return {**base, "type": "BUY_RESERVED", "cardId": best["cardId"], "payment": best["pay"]}
            return {
                **base,
                "type": "BUY_MARKET",
                "tier": best["tier"],
                "slot": best["slot"],
                "payment": best["pay"],
            }

    scored_targets = []
    for c in candidates:
        card = CARDS_BY_ID[c["cardId"]]
        info = _card_missing(player, c["cardId"])
        desirability = (
            card["points"] * 3.8 + 2.8 + _noble_affinity(view, player["bonuses"], card["bonus"]) * 2.5
        ) / (max(1, info["effectiveMissing"]) ** 1.35)
        scored_targets.append({**c, "card": card, "info": info, "desirability": desirability})
    scored_targets.sort(key=lambda x: x["desirability"], reverse=True)

    top_targets = scored_targets[:4]
    color_weights = {c: 0.1 for c in COLORS}
    for idx, t in enumerate(top_targets):
        rf = 3.2 if idx == 0 else (1.8 if idx == 1 else 1.0)
        for c in COLORS:
            if t["info"]["deficit"][c] > 0:
                color_weights[c] += t["info"]["deficit"][c] * rf * (1.0 + t["card"]["points"] * 0.35)

    token_total = get_token_total(player["tokens"])
    if (
        level != "easy"
        and player["reservedCount"] < 3
        and view["supply"]["gold"] > 0
        and token_total <= 9
        and top_targets
    ):
        primary = top_targets[0]
        if (
            primary["source"] == "market"
            and primary["card"]["points"] >= 2
            and primary["info"]["effectiveMissing"] <= 2
            and (level == "hard" or random.random() < 0.45)
        ):
            return {**base, "type": "RESERVE_MARKET", "tier": primary["tier"], "slot": primary["slot"]}

    double_candidates = sorted([c for c in COLORS if view["supply"][c] >= 4], key=lambda c: color_weights[c], reverse=True)
    avail_colors = sorted([c for c in COLORS if view["supply"][c] > 0], key=lambda c: color_weights[c], reverse=True)

    if double_candidates and token_total <= 8:
        top_c = double_candidates[0]
        primary_def = top_targets[0]["info"]["deficit"][top_c] if top_targets else 0
        distinct_sum = sum(color_weights[c] for c in avail_colors[:3])
        if primary_def >= 2 and color_weights[top_c] * 1.9 >= distinct_sum:
            return {**base, "type": "TAKE_DOUBLE", "color": top_c}

    if avail_colors:
        count = min(3, len(avail_colors))
        if level == "easy" and len(avail_colors) > 3 and random.random() < 0.35:
            shuffled = list(avail_colors)
            random.shuffle(shuffled)
            return {**base, "type": "TAKE_DISTINCT", "colors": shuffled[:count]}
        return {**base, "type": "TAKE_DISTINCT", "colors": avail_colors[:count]}

    if player["reservedCount"] < 3:
        for tier in (1, 2, 3):
            for slot, cid in enumerate(view["market"][str(tier)]):
                if cid is not None:
                    return {**base, "type": "RESERVE_MARKET", "tier": tier, "slot": slot}
            if view["deckCounts"][str(tier)] > 0:
                return {**base, "type": "RESERVE_DECK", "tier": tier}

    return {**base, "type": "FORCE_PASS"}
