"""
Splendor Base Edition Authoritative Rule Engine (v1.0)
Strictly implements all rules, invariants, private views, and T01-T30 test vectors.
"""

from __future__ import annotations
import copy
import random
from typing import Any, Dict, List, Optional, Tuple

from .data import CARDS_BY_ID, CARDS_LIST, COLORS, NOBLES_BY_ID, NOBLES_LIST, PLAYER_SETUP, TOKENS


class RuleError(Exception):
    """Raised when an action violates Splendor base rules."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def empty_wallet() -> Dict[str, int]:
    return {t: 0 for t in TOKENS}


def get_player_bonuses(player: Dict[str, Any]) -> Dict[str, int]:
    bonuses = {c: 0 for c in COLORS}
    for cid in player["ownedCards"]:
        bonuses[CARDS_BY_ID[cid]["bonus"]] += 1
    return bonuses


def get_player_prestige(player: Dict[str, Any]) -> int:
    card_pts = sum(CARDS_BY_ID[cid]["points"] for cid in player["ownedCards"])
    noble_pts = 3 * len(player["ownedNobles"])
    return card_pts + noble_pts


def get_token_total(wallet: Dict[str, int]) -> int:
    return sum(wallet[t] for t in TOKENS)


def compute_card_need(player: Dict[str, Any], card_id: str) -> Dict[str, int]:
    bonuses = get_player_bonuses(player)
    cost = CARDS_BY_ID[card_id]["cost"]
    return {c: max(0, cost[c] - bonuses[c]) for c in COLORS}


def compute_default_payment(player: Dict[str, Any], card_id: str) -> Optional[Dict[str, int]]:
    """Returns the minimum-gold legal payment for buying card_id, or None if unaffordable."""
    need = compute_card_need(player, card_id)
    pay = empty_wallet()
    gold_needed = 0
    for c in COLORS:
        use_normal = min(need[c], player["tokens"][c])
        pay[c] = use_normal
        gold_needed += need[c] - use_normal
    if gold_needed > player["tokens"]["gold"]:
        return None
    pay["gold"] = gold_needed
    return pay


def can_afford_card(player: Dict[str, Any], card_id: str) -> bool:
    return compute_default_payment(player, card_id) is not None


def validate_payment(player: Dict[str, Any], card_id: str, payment: Optional[Dict[str, Any]]) -> Dict[str, int]:
    if payment is None:
        default_pay = compute_default_payment(player, card_id)
        if default_pay is None:
            raise RuleError("INSUFFICIENT_FUNDS", "보석과 황금이 부족하여 이 카드를 구매할 수 없습니다.")
        return default_pay

    need = compute_card_need(player, card_id)
    normalized = empty_wallet()
    for t in TOKENS:
        val = payment.get(t, 0)
        if not isinstance(val, int) or isinstance(val, bool) or val < 0:
            raise RuleError("INVALID_PAYMENT", "지불 수량은 0 이상의 정수여야 합니다.")
        normalized[t] = val

    # Reject unknown token keys with non-zero values
    for k, v in payment.items():
        if k not in TOKENS and v:
            raise RuleError("INVALID_PAYMENT", f"알 수 없는 토큰 종류: {k}")

    gold_needed = 0
    for c in COLORS:
        if normalized[c] > need[c]:
            raise RuleError("OVERPAYMENT", f"{c} 보석을 필요량보다 많이 지불할 수 없습니다.")
        if normalized[c] > player["tokens"][c]:
            raise RuleError("INSUFFICIENT_TOKENS", f"보유한 {c} 보석이 부족합니다.")
        gold_needed += need[c] - normalized[c]

    if normalized["gold"] != gold_needed:
        raise RuleError("INVALID_GOLD_PAYMENT", "황금 지불량이 부족한 일반 보석 합계와 일치해야 합니다.")
    if normalized["gold"] > player["tokens"]["gold"]:
        raise RuleError("INSUFFICIENT_GOLD", "보유한 황금이 부족합니다.")

    return normalized


def get_eligible_nobles(state: Dict[str, Any], player: Dict[str, Any]) -> List[str]:
    bonuses = get_player_bonuses(player)
    eligible: List[str] = []
    for nid in state["marketNobles"]:
        req = NOBLES_BY_ID[nid]["requirement"]
        if all(bonuses[c] >= req[c] for c in COLORS):
            eligible.append(nid)
    return eligible


def create_game(
    player_configs: List[Dict[str, Any]],
    first_player_index: int = 0,
    seed: Optional[int] = None,
) -> Dict[str, Any]:
    n = len(player_configs)
    if n not in PLAYER_SETUP:
        raise RuleError("INVALID_PLAYER_COUNT", "스플렌더 기본판은 2~4인 플레이만 지원합니다.")
    if not (0 <= first_player_index < n):
        raise RuleError("INVALID_FIRST_PLAYER", "선 플레이어 인덱스가 올바르지 않습니다.")

    rng = random.Random(seed)
    setup = PLAYER_SETUP[n]

    decks: Dict[int, List[str]] = {1: [], 2: [], 3: []}
    for card in CARDS_LIST:
        decks[card["tier"]].append(card["id"])
    for tier in (1, 2, 3):
        rng.shuffle(decks[tier])

    market: Dict[int, List[Optional[str]]] = {1: [], 2: [], 3: []}
    for tier in (1, 2, 3):
        for _ in range(4):
            market[tier].append(decks[tier].pop())

    all_nobles = [nb["id"] for nb in NOBLES_LIST]
    rng.shuffle(all_nobles)
    market_nobles = all_nobles[: setup["nobles"]]
    unused_nobles = all_nobles[setup["nobles"] :]

    supply = {c: setup["normal_gem"] for c in COLORS}
    supply["gold"] = setup["gold"]

    players: List[Dict[str, Any]] = []
    seen_ids = set()
    for idx, cfg in enumerate(player_configs):
        pid = str(cfg.get("id") or f"p{idx + 1}")
        if pid in seen_ids:
            raise RuleError("DUPLICATE_PLAYER_ID", f"중복된 플레이어 ID: {pid}")
        seen_ids.add(pid)
        players.append(
            {
                "id": pid,
                "name": str(cfg.get("name") or f"플레이어 {idx + 1}"),
                "isAI": bool(cfg.get("isAI", False)),
                "aiLevel": str(cfg.get("aiLevel", "medium")),
                "seatIndex": idx,
                "tokens": empty_wallet(),
                "ownedCards": [],
                "reservedCards": [],  # list of cardIds (exact spec field)
                "reservedMeta": [],   # list of {cardId, tier, isBlind} for privacy rules
                "ownedNobles": [],
                "turns": 0,
            }
        )

    state: Dict[str, Any] = {
        "players": players,
        "firstPlayerIndex": first_player_index,
        "currentPlayerIndex": first_player_index,
        "supply": supply,
        "initialSupply": copy.deepcopy(supply),
        "decks": decks,
        "market": market,
        "marketNobles": market_nobles,
        "unusedNobles": unused_nobles,
        "round": 1,
        "finalRound": False,
        "version": 1,
        "phase": "ACTION",  # 'ACTION' | 'RETURN' | 'NOBLE' | 'FINISHED'
        "eligibleNobles": [],
        "rankings": [],
        "winners": [],
        "consecutivePasses": 0,
        "processedCommands": {},
        "lastEvents": [],
        "log": [],
    }
    assert_invariants(state)
    return state


def has_any_legal_action(state: Dict[str, Any], player_idx: int) -> bool:
    player = state["players"][player_idx]
    # 1. Any normal gem available -> TAKE_DISTINCT is legal
    if any(state["supply"][c] > 0 for c in COLORS):
        return True
    # 2. Reserve market or deck
    if len(player["reservedCards"]) < 3:
        for tier in (1, 2, 3):
            if any(cid is not None for cid in state["market"][tier]) or len(state["decks"][tier]) > 0:
                return True
    # 3. Buy market or reserved
    for tier in (1, 2, 3):
        for cid in state["market"][tier]:
            if cid is not None and can_afford_card(player, cid):
                return True
    for cid in player["reservedCards"]:
        if can_afford_card(player, cid):
            return True
    return False


def _finish_turn(state: Dict[str, Any], events: List[Dict[str, Any]]) -> None:
    player = state["players"][state["currentPlayerIndex"]]
    player["turns"] += 1
    score = get_player_prestige(player)

    if score >= 15 and not state["finalRound"]:
        state["finalRound"] = True
        events.append(
            {
                "type": "FINAL_ROUND_TRIGGERED",
                "playerId": player["id"],
                "score": score,
            }
        )

    n = len(state["players"])
    next_idx = (state["currentPlayerIndex"] + 1) % n

    if next_idx == state["firstPlayerIndex"] and state["finalRound"]:
        state["phase"] = "FINISHED"
        state["eligibleNobles"] = []
        rankings = []
        for p in state["players"]:
            prestige = get_player_prestige(p)
            card_count = len(p["ownedCards"])
            rankings.append(
                {
                    "playerId": p["id"],
                    "name": p["name"],
                    "prestige": prestige,
                    "cardCount": card_count,
                    "nobleCount": len(p["ownedNobles"]),
                    "rankKey": (-prestige, card_count),
                }
            )
        rankings.sort(key=lambda r: r["rankKey"])
        best_key = rankings[0]["rankKey"]
        winners = [r["playerId"] for r in rankings if r["rankKey"] == best_key]
        # Strip tuple rankKey for JSON serialization cleanliness
        for r in rankings:
            r["isWinner"] = r["playerId"] in winners
            del r["rankKey"]
        state["rankings"] = rankings
        state["winners"] = winners
        events.append({"type": "GAME_FINISHED", "winners": winners, "rankings": rankings})
    else:
        if next_idx == state["firstPlayerIndex"]:
            state["round"] += 1
        state["currentPlayerIndex"] = next_idx
        state["phase"] = "ACTION"
        state["eligibleNobles"] = []


def _after_tokens_settled(state: Dict[str, Any], events: List[Dict[str, Any]]) -> None:
    player = state["players"][state["currentPlayerIndex"]]
    eligible = get_eligible_nobles(state, player)
    if len(eligible) == 0:
        _finish_turn(state, events)
    elif len(eligible) == 1:
        nid = eligible[0]
        state["marketNobles"].remove(nid)
        player["ownedNobles"].append(nid)
        events.append({"type": "NOBLE_ACQUIRED", "playerId": player["id"], "nobleId": nid, "auto": True})
        _finish_turn(state, events)
    else:
        state["phase"] = "NOBLE"
        state["eligibleNobles"] = eligible
        events.append({"type": "NOBLE_CHOICE_REQUIRED", "playerId": player["id"], "eligibleNobles": eligible})


def apply_command(state: Dict[str, Any], command: Dict[str, Any]) -> Dict[str, Any]:
    """
    Atomically validates and applies a command to the game state.
    Returns {ok, state, events, deduplicated} or raises RuleError without mutating state.
    """
    cmd_id = command.get("commandId")
    if cmd_id is not None and cmd_id in state["processedCommands"]:
        cached = copy.deepcopy(state["processedCommands"][cmd_id])
        cached["deduplicated"] = True
        return cached

    if state["phase"] == "FINISHED":
        raise RuleError("GAME_FINISHED", "게임이 이미 종료되었습니다.")

    expected_version = command.get("version")
    if expected_version is not None and expected_version != state["version"]:
        raise RuleError("VERSION_MISMATCH", f"상태 버전 불일치 (기대: {state['version']}, 요청: {expected_version})")

    player_id = command.get("playerId")
    current_player = state["players"][state["currentPlayerIndex"]]
    if player_id != current_player["id"]:
        raise RuleError("NOT_YOUR_TURN", "현재 차례인 플레이어가 아닙니다.")

    action_type = command.get("type")

    # Work on a clone so invalid actions NEVER mutate state
    next_state = copy.deepcopy(state)
    player = next_state["players"][next_state["currentPlayerIndex"]]
    events: List[Dict[str, Any]] = []

    if next_state["phase"] == "ACTION":
        if action_type == "TAKE_DISTINCT":
            colors = command.get("colors")
            if not isinstance(colors, list):
                raise RuleError("INVALID_COLORS", "색상 목록이 올바르지 않습니다.")
            if any(c not in COLORS for c in colors):
                raise RuleError("INVALID_COLOR", "황금은 일반 보석 획득으로 가져올 수 없습니다.")
            if len(set(colors)) != len(colors):
                raise RuleError("DUPLICATE_COLORS", "서로 다른 색상의 보석만 선택할 수 있습니다.")
            available = [c for c in COLORS if next_state["supply"][c] > 0]
            required = min(3, len(available))
            if required == 0:
                raise RuleError("SUPPLY_EMPTY", "공급처에 남은 일반 보석이 없습니다.")
            if len(colors) != required:
                raise RuleError(
                    "INVALID_COLOR_COUNT",
                    f"현재 공급처에서는 서로 다른 {required}색을 선택해야 합니다.",
                )
            for c in colors:
                if next_state["supply"][c] < 1:
                    raise RuleError("COLOR_EMPTY", f"{c} 보석이 공급처에 남아있지 않습니다.")
            taken = empty_wallet()
            for c in colors:
                next_state["supply"][c] -= 1
                player["tokens"][c] += 1
                taken[c] = 1
            next_state["consecutivePasses"] = 0
            events.append({"type": "TOKENS_TAKEN", "playerId": player["id"], "tokens": taken, "mode": "distinct"})

        elif action_type == "TAKE_DOUBLE":
            color = command.get("color")
            if color not in COLORS:
                raise RuleError("INVALID_COLOR", "동일 색 2개 획득은 일반 보석 5색만 가능합니다.")
            if next_state["supply"][color] < 4:
                raise RuleError("INSUFFICIENT_SUPPLY_FOR_DOUBLE", "같은 색 보석 2개를 가져오려면 공급처에 4개 이상 남아 있어야 합니다.")
            next_state["supply"][color] -= 2
            player["tokens"][color] += 2
            taken = empty_wallet()
            taken[color] = 2
            next_state["consecutivePasses"] = 0
            events.append({"type": "TOKENS_TAKEN", "playerId": player["id"], "tokens": taken, "mode": "double"})

        elif action_type == "RESERVE_MARKET":
            tier = command.get("tier")
            slot = command.get("slot")
            if len(player["reservedCards"]) >= 3:
                raise RuleError("RESERVE_LIMIT", "예약 카드는 최대 3장까지만 보유할 수 있습니다.")
            if tier not in (1, 2, 3) or not isinstance(slot, int) or not (0 <= slot < 4):
                raise RuleError("INVALID_SLOT", "유효하지 않은 시장 카드 위치입니다.")
            card_id = next_state["market"][tier][slot]
            if card_id is None:
                raise RuleError("EMPTY_SLOT", "해당 슬롯에 카드가 없습니다.")

            player["reservedCards"].append(card_id)
            player["reservedMeta"].append({"cardId": card_id, "tier": tier, "isBlind": False})

            refill_id = next_state["decks"][tier].pop() if next_state["decks"][tier] else None
            next_state["market"][tier][slot] = refill_id

            gold_gained = 0
            if next_state["supply"]["gold"] > 0:
                next_state["supply"]["gold"] -= 1
                player["tokens"]["gold"] += 1
                gold_gained = 1

            next_state["consecutivePasses"] = 0
            events.append(
                {
                    "type": "CARD_RESERVED",
                    "playerId": player["id"],
                    "source": "market",
                    "tier": tier,
                    "slot": slot,
                    "cardId": card_id,
                    "goldGained": gold_gained,
                    "isBlind": False,
                }
            )
            if refill_id is not None:
                events.append({"type": "CARD_DEALT", "tier": tier, "slot": slot, "cardId": refill_id})

        elif action_type == "RESERVE_DECK":
            tier = command.get("tier")
            if len(player["reservedCards"]) >= 3:
                raise RuleError("RESERVE_LIMIT", "예약 카드는 최대 3장까지만 보유할 수 있습니다.")
            if tier not in (1, 2, 3):
                raise RuleError("INVALID_TIER", "유효하지 않은 더미 단계입니다.")
            if not next_state["decks"][tier]:
                raise RuleError("EMPTY_DECK", f"{tier}단계 더미에 남은 카드가 없습니다.")

            card_id = next_state["decks"][tier].pop()
            player["reservedCards"].append(card_id)
            player["reservedMeta"].append({"cardId": card_id, "tier": tier, "isBlind": True})

            gold_gained = 0
            if next_state["supply"]["gold"] > 0:
                next_state["supply"]["gold"] -= 1
                player["tokens"]["gold"] += 1
                gold_gained = 1

            next_state["consecutivePasses"] = 0
            events.append(
                {
                    "type": "CARD_RESERVED",
                    "playerId": player["id"],
                    "source": "deck",
                    "tier": tier,
                    "slot": None,
                    "cardId": card_id,
                    "goldGained": gold_gained,
                    "isBlind": True,
                }
            )

        elif action_type == "BUY_MARKET":
            tier = command.get("tier")
            slot = command.get("slot")
            if tier not in (1, 2, 3) or not isinstance(slot, int) or not (0 <= slot < 4):
                raise RuleError("INVALID_SLOT", "유효하지 않은 시장 카드 위치입니다.")
            card_id = next_state["market"][tier][slot]
            if card_id is None:
                raise RuleError("EMPTY_SLOT", "해당 슬롯에 카드가 없습니다.")

            pay = validate_payment(player, card_id, command.get("payment"))
            for t in TOKENS:
                player["tokens"][t] -= pay[t]
                next_state["supply"][t] += pay[t]

            player["ownedCards"].append(card_id)
            refill_id = next_state["decks"][tier].pop() if next_state["decks"][tier] else None
            next_state["market"][tier][slot] = refill_id

            next_state["consecutivePasses"] = 0
            events.append(
                {
                    "type": "CARD_BOUGHT",
                    "playerId": player["id"],
                    "source": "market",
                    "tier": tier,
                    "slot": slot,
                    "cardId": card_id,
                    "payment": pay,
                }
            )
            if refill_id is not None:
                events.append({"type": "CARD_DEALT", "tier": tier, "slot": slot, "cardId": refill_id})

        elif action_type == "BUY_RESERVED":
            card_id = command.get("cardId")
            if card_id not in player["reservedCards"]:
                raise RuleError("NOT_RESERVED", "해당 카드는 플레이어의 예약 목록에 없습니다.")

            pay = validate_payment(player, card_id, command.get("payment"))
            for t in TOKENS:
                player["tokens"][t] -= pay[t]
                next_state["supply"][t] += pay[t]

            idx = player["reservedCards"].index(card_id)
            player["reservedCards"].pop(idx)
            player["reservedMeta"].pop(idx)
            player["ownedCards"].append(card_id)

            next_state["consecutivePasses"] = 0
            events.append(
                {
                    "type": "CARD_BOUGHT",
                    "playerId": player["id"],
                    "source": "reserved",
                    "tier": CARDS_BY_ID[card_id]["tier"],
                    "slot": idx,
                    "cardId": card_id,
                    "payment": pay,
                }
            )

        elif action_type == "FORCE_PASS":
            if has_any_legal_action(next_state, next_state["currentPlayerIndex"]):
                raise RuleError("PASS_NOT_ALLOWED", "수행 가능한 합법 행동이 존재하므로 패스할 수 없습니다.")
            next_state["consecutivePasses"] += 1
            events.append({"type": "FORCED_PASS", "playerId": player["id"]})

        else:
            raise RuleError("INVALID_ACTION", f"ACTION 단계에서 허용되지 않는 명령입니다: {action_type}")

        # After primary action: check >10 tokens
        excess = get_token_total(player["tokens"]) - 10
        if excess > 0:
            next_state["phase"] = "RETURN"
            events.append({"type": "RETURN_REQUIRED", "playerId": player["id"], "excess": excess})
        else:
            _after_tokens_settled(next_state, events)

    elif next_state["phase"] == "RETURN":
        if action_type != "RETURN_TOKENS":
            raise RuleError("RETURN_REQUIRED", "초과한 보석 토큰을 먼저 반납해야 합니다.")
        ret_raw = command.get("tokens")
        if not isinstance(ret_raw, dict):
            raise RuleError("INVALID_RETURN", "반납할 토큰 정보가 올바르지 않습니다.")
        excess = get_token_total(player["tokens"]) - 10
        if excess <= 0:
            raise RuleError("NO_EXCESS_TOKENS", "반납해야 할 초과 토큰이 없습니다.")

        ret = empty_wallet()
        for t in TOKENS:
            val = ret_raw.get(t, 0)
            if not isinstance(val, int) or isinstance(val, bool) or val < 0:
                raise RuleError("INVALID_RETURN", "반납 수량은 0 이상의 정수여야 합니다.")
            if val > player["tokens"][t]:
                raise RuleError("INSUFFICIENT_TOKENS", f"보유한 {t} 토큰보다 많이 반납할 수 없습니다.")
            ret[t] = val

        for k, v in ret_raw.items():
            if k not in TOKENS and v:
                raise RuleError("INVALID_RETURN", f"알 수 없는 토큰 종류: {k}")

        if get_token_total(ret) != excess:
            raise RuleError("EXACT_EXCESS_REQUIRED", f"정확히 {excess}개의 토큰을 반납해야 합니다.")

        for t in TOKENS:
            player["tokens"][t] -= ret[t]
            next_state["supply"][t] += ret[t]

        events.append({"type": "TOKENS_RETURNED", "playerId": player["id"], "tokens": ret})
        _after_tokens_settled(next_state, events)

    elif next_state["phase"] == "NOBLE":
        if action_type != "CHOOSE_NOBLE":
            raise RuleError("NOBLE_REQUIRED", "획득할 귀족 타일을 먼저 선택해야 합니다.")
        noble_id = command.get("nobleId")
        eligible = get_eligible_nobles(next_state, player)
        if noble_id not in eligible:
            raise RuleError("INVALID_NOBLE", "선택할 수 없는 귀족 타일입니다.")
        next_state["marketNobles"].remove(noble_id)
        player["ownedNobles"].append(noble_id)
        events.append({"type": "NOBLE_ACQUIRED", "playerId": player["id"], "nobleId": noble_id, "auto": False})
        _finish_turn(next_state, events)

    else:
        raise RuleError("INVALID_PHASE", f"알 수 없는 단계: {next_state['phase']}")

    next_state["version"] += 1
    next_state["lastEvents"] = events
    next_state["log"].extend(events)
    if len(next_state["log"]) > 200:
        next_state["log"] = next_state["log"][-200:]

    assert_invariants(next_state)

    result = {
        "ok": True,
        "version": next_state["version"],
        "events": events,
        "deduplicated": False,
    }
    if cmd_id is not None:
        next_state["processedCommands"][cmd_id] = copy.deepcopy(result)
        # Keep map bounded
        if len(next_state["processedCommands"]) > 300:
            oldest_key = next(iter(next_state["processedCommands"]))
            del next_state["processedCommands"][oldest_key]

    # Commit atomically back into state
    state.clear()
    state.update(next_state)
    result["state"] = state
    return result


def get_player_view(state: Dict[str, Any], viewer_id: Optional[str]) -> Dict[str, Any]:
    """
    Produces a sanitized view of the game state for a specific viewer (Section 12, T30).
    - Hides deck card orders (only deckCounts sent)
    - Hides unusedNobles
    - Hides blind reserved card IDs of OTHER players (reveals cardId only to owner or if reserved publicly)
    """
    view_players = []
    for p in state["players"]:
        is_self = viewer_id is not None and p["id"] == viewer_id
        sanitized_reserved = []
        for meta in p["reservedMeta"]:
            if is_self or not meta["isBlind"]:
                sanitized_reserved.append(
                    {
                        "cardId": meta["cardId"],
                        "tier": meta["tier"],
                        "isBlind": meta["isBlind"],
                    }
                )
            else:
                sanitized_reserved.append(
                    {
                        "cardId": None,
                        "tier": meta["tier"],
                        "isBlind": True,
                    }
                )
        view_players.append(
            {
                "id": p["id"],
                "name": p["name"],
                "isAI": p["isAI"],
                "aiLevel": p["aiLevel"],
                "seatIndex": p["seatIndex"],
                "tokens": dict(p["tokens"]),
                "ownedCards": list(p["ownedCards"]),
                "reserved": sanitized_reserved,
                "reservedCount": len(p["reservedCards"]),
                "ownedNobles": list(p["ownedNobles"]),
                "bonuses": get_player_bonuses(p),
                "prestige": get_player_prestige(p),
                "turns": p["turns"],
            }
        )

    # Also sanitize blind cardId inside lastEvents for non-owners
    sanitized_events = []
    for ev in state["lastEvents"]:
        ev_copy = copy.deepcopy(ev)
        if ev_copy.get("type") == "CARD_RESERVED" and ev_copy.get("isBlind"):
            if viewer_id != ev_copy.get("playerId"):
                ev_copy["cardId"] = None
        sanitized_events.append(ev_copy)

    return {
        "players": view_players,
        "firstPlayerIndex": state["firstPlayerIndex"],
        "currentPlayerIndex": state["currentPlayerIndex"],
        "supply": dict(state["supply"]),
        "deckCounts": {str(t): len(state["decks"][t]) for t in (1, 2, 3)},
        "market": {str(t): list(state["market"][t]) for t in (1, 2, 3)},
        "marketNobles": list(state["marketNobles"]),
        "round": state["round"],
        "finalRound": state["finalRound"],
        "version": state["version"],
        "phase": state["phase"],
        "eligibleNobles": list(state["eligibleNobles"]),
        "rankings": copy.deepcopy(state["rankings"]),
        "winners": list(state["winners"]),
        "lastEvents": sanitized_events,
        "viewerId": viewer_id,
    }


def assert_invariants(state: Dict[str, Any]) -> None:
    """Verifies all Section 14 state invariants."""
    # 1. Token conservation & non-negativity (T29)
    for t in TOKENS:
        if state["supply"][t] < 0:
            raise AssertionError(f"Negative supply for {t}")
        total = state["supply"][t]
        for p in state["players"]:
            if p["tokens"][t] < 0:
                raise AssertionError(f"Negative player token for {p['id']} {t}")
            total += p["tokens"][t]
        if total != state["initialSupply"][t]:
            raise AssertionError(f"Token conservation violated for {t}: {total} != {state['initialSupply'][t]}")

    # 2. All 90 cards exist in exactly one location
    seen_cards: List[str] = []
    for tier in (1, 2, 3):
        seen_cards.extend(state["decks"][tier])
        for cid in state["market"][tier]:
            if cid is not None:
                seen_cards.append(cid)
    for p in state["players"]:
        seen_cards.extend(p["ownedCards"])
        seen_cards.extend(p["reservedCards"])
        if len(p["reservedCards"]) > 3:
            raise AssertionError(f"Player {p['id']} has >3 reserved cards")
        if len(p["reservedCards"]) != len(p["reservedMeta"]):
            raise AssertionError("reservedCards/reservedMeta mismatch")
    if len(seen_cards) != 90 or len(set(seen_cards)) != 90:
        raise AssertionError(f"Card conservation violated: {len(seen_cards)} total, {len(set(seen_cards))} unique")

    # 3. All 10 nobles exist in exactly one location
    seen_nobles: List[str] = list(state["marketNobles"]) + list(state["unusedNobles"])
    for p in state["players"]:
        seen_nobles.extend(p["ownedNobles"])
    if len(seen_nobles) != 10 or len(set(seen_nobles)) != 10:
        raise AssertionError(f"Noble conservation violated: {len(seen_nobles)} total")

    # 4. At turn boundary (ACTION or FINISHED), all players hold <= 10 tokens
    if state["phase"] in ("ACTION", "FINISHED"):
        for p in state["players"]:
            if get_token_total(p["tokens"]) > 10:
                raise AssertionError(f"Player {p['id']} holds >10 tokens at phase {state['phase']}")

    # 5. At FINISHED, all players have equal turn counts
    if state["phase"] == "FINISHED":
        turns = {p["turns"] for p in state["players"]}
        if len(turns) != 1:
            raise AssertionError(f"Unequal turn counts at FINISHED: {turns}")
