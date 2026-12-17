"""
Splendor Base Edition Static Game Data (v1.0)
Exact 90 Development Cards and 10 Noble Tiles from specification.
"""

from __future__ import annotations
import csv
import io
from typing import Dict, List, TypedDict

COLORS: tuple[str, ...] = ("white", "blue", "green", "red", "black")
TOKENS: tuple[str, ...] = ("white", "blue", "green", "red", "black", "gold")

PLAYER_SETUP: Dict[int, Dict[str, int]] = {
    2: {"normal_gem": 4, "gold": 5, "nobles": 3},
    3: {"normal_gem": 5, "gold": 5, "nobles": 4},
    4: {"normal_gem": 7, "gold": 5, "nobles": 5},
}

CARDS_CSV = """id,tier,bonus,points,white,blue,green,red,black
white-L1-01,1,white,0,0,3,0,0,0
white-L1-02,1,white,1,0,0,4,0,0
white-L1-03,1,white,0,0,0,0,2,1
white-L1-04,1,white,0,0,2,0,0,2
white-L1-05,1,white,0,3,1,0,0,1
white-L1-06,1,white,0,0,2,2,0,1
white-L1-07,1,white,0,0,1,1,1,1
white-L1-08,1,white,0,0,1,2,1,1
blue-L1-01,1,blue,0,0,0,0,0,3
blue-L1-02,1,blue,1,0,0,0,4,0
blue-L1-03,1,blue,0,1,0,0,0,2
blue-L1-04,1,blue,0,0,0,2,0,2
blue-L1-05,1,blue,0,0,1,3,1,0
blue-L1-06,1,blue,0,1,0,2,2,0
blue-L1-07,1,blue,0,1,0,1,1,1
blue-L1-08,1,blue,0,1,0,1,2,1
green-L1-01,1,green,0,0,0,0,3,0
green-L1-02,1,green,1,0,0,0,0,4
green-L1-03,1,green,0,2,1,0,0,0
green-L1-04,1,green,0,0,2,0,2,0
green-L1-05,1,green,0,1,3,1,0,0
green-L1-06,1,green,0,0,1,0,2,2
green-L1-07,1,green,0,1,1,0,1,1
green-L1-08,1,green,0,1,1,0,1,2
red-L1-01,1,red,0,3,0,0,0,0
red-L1-02,1,red,1,4,0,0,0,0
red-L1-03,1,red,0,0,2,1,0,0
red-L1-04,1,red,0,2,0,0,2,0
red-L1-05,1,red,0,1,0,0,1,3
red-L1-06,1,red,0,2,0,1,0,2
red-L1-07,1,red,0,1,1,1,0,1
red-L1-08,1,red,0,2,1,1,0,1
black-L1-01,1,black,0,0,0,3,0,0
black-L1-02,1,black,1,0,4,0,0,0
black-L1-03,1,black,0,0,0,2,1,0
black-L1-04,1,black,0,2,0,2,0,0
black-L1-05,1,black,0,0,0,1,3,1
black-L1-06,1,black,0,2,2,0,1,0
black-L1-07,1,black,0,1,1,1,1,0
black-L1-08,1,black,0,1,2,1,1,0
white-L2-01,2,white,2,0,0,0,5,0
white-L2-02,2,white,3,6,0,0,0,0
white-L2-03,2,white,2,0,0,0,5,3
white-L2-04,2,white,2,0,0,1,4,2
white-L2-05,2,white,1,0,0,3,2,2
white-L2-06,2,white,1,2,3,0,3,0
blue-L2-01,2,blue,2,0,5,0,0,0
blue-L2-02,2,blue,3,0,6,0,0,0
blue-L2-03,2,blue,2,5,3,0,0,0
blue-L2-04,2,blue,2,2,0,0,1,4
blue-L2-05,2,blue,1,0,2,2,3,0
blue-L2-06,2,blue,1,0,2,3,0,3
green-L2-01,2,green,2,0,0,5,0,0
green-L2-02,2,green,3,0,0,6,0,0
green-L2-03,2,green,2,0,5,3,0,0
green-L2-04,2,green,2,4,2,0,0,1
green-L2-05,2,green,1,2,3,0,0,2
green-L2-06,2,green,1,3,0,2,3,0
red-L2-01,2,red,2,0,0,0,0,5
red-L2-02,2,red,3,0,0,0,6,0
red-L2-03,2,red,2,3,0,0,0,5
red-L2-04,2,red,2,1,4,2,0,0
red-L2-05,2,red,1,2,0,0,2,3
red-L2-06,2,red,1,0,3,0,2,3
black-L2-01,2,black,2,5,0,0,0,0
black-L2-02,2,black,3,0,0,0,0,6
black-L2-03,2,black,2,0,0,5,3,0
black-L2-04,2,black,2,0,1,4,2,0
black-L2-05,2,black,1,3,2,2,0,0
black-L2-06,2,black,1,3,0,3,0,2
white-L3-01,3,white,4,0,0,0,0,7
white-L3-02,3,white,4,3,0,0,3,6
white-L3-03,3,white,3,0,3,3,5,3
white-L3-04,3,white,5,3,0,0,0,7
blue-L3-01,3,blue,4,7,0,0,0,0
blue-L3-02,3,blue,4,6,3,0,0,3
blue-L3-03,3,blue,3,3,0,3,3,5
blue-L3-04,3,blue,5,7,3,0,0,0
green-L3-01,3,green,4,0,7,0,0,0
green-L3-02,3,green,4,3,6,3,0,0
green-L3-03,3,green,3,5,3,0,3,3
green-L3-04,3,green,5,0,7,3,0,0
red-L3-01,3,red,4,0,0,7,0,0
red-L3-02,3,red,4,0,3,6,3,0
red-L3-03,3,red,3,3,5,3,0,3
red-L3-04,3,red,5,0,0,7,3,0
black-L3-01,3,black,4,0,0,0,7,0
black-L3-02,3,black,4,0,0,3,6,3
black-L3-03,3,black,3,3,3,5,3,0
black-L3-04,3,black,5,0,0,0,7,3
"""

NOBLES_CSV = """id,points,white,blue,green,red,black
N01,3,4,4,0,0,0
N02,3,0,4,4,0,0
N03,3,0,0,4,4,0
N04,3,0,0,0,4,4
N05,3,4,0,0,0,4
N06,3,3,3,3,0,0
N07,3,0,3,3,3,0
N08,3,0,0,3,3,3
N09,3,3,0,0,3,3
N10,3,3,3,0,0,3
"""


class CardDef(TypedDict):
    id: str
    tier: int
    bonus: str
    points: int
    cost: Dict[str, int]


class NobleDef(TypedDict):
    id: str
    points: int
    requirement: Dict[str, int]


def _load_cards() -> List[CardDef]:
    reader = csv.DictReader(io.StringIO(CARDS_CSV.strip()))
    cards: List[CardDef] = []
    for row in reader:
        cards.append(
            {
                "id": row["id"],
                "tier": int(row["tier"]),
                "bonus": row["bonus"],
                "points": int(row["points"]),
                "cost": {c: int(row[c]) for c in COLORS},
            }
        )
    return cards


def _load_nobles() -> List[NobleDef]:
    reader = csv.DictReader(io.StringIO(NOBLES_CSV.strip()))
    nobles: List[NobleDef] = []
    for row in reader:
        nobles.append(
            {
                "id": row["id"],
                "points": int(row["points"]),
                "requirement": {c: int(row[c]) for c in COLORS},
            }
        )
    return nobles


CARDS_LIST: List[CardDef] = _load_cards()
CARDS_BY_ID: Dict[str, CardDef] = {c["id"]: c for c in CARDS_LIST}

NOBLES_LIST: List[NobleDef] = _load_nobles()
NOBLES_BY_ID: Dict[str, NobleDef] = {n["id"]: n for n in NOBLES_LIST}
