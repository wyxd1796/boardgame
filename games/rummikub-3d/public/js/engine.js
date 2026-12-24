/**
 * Authentic Rummikub Rules Engine (Pure ES Module)
 * - 106 tiles: 4 colors (red, blue, orange, black) x 1..13 x 2 copies + 2 Jokers
 * - Full validation for Groups (same number, distinct colors, 3-4 tiles)
 *   and Runs (same color, consecutive 1..13, 3-13 tiles) including 0, 1, or 2 Jokers
 * - Initial meld >= 30 points (using only rack tiles, table untouched)
 * - Full table rearrangement & Joker reuse after initial meld
 * - Stalemate & Rummikub empty-rack scoring (Joker penalty = 30 pts)
 */

export const COLORS = ['red', 'blue', 'orange', 'black'];

export const COLOR_META = {
  red: { name: '빨강', hex: '#d92626', accent: '#f87171', order: 0 },
  blue: { name: '파랑', hex: '#1d63dc', accent: '#60a5fa', order: 1 },
  orange: { name: '노랑', hex: '#d97706', accent: '#fbbf24', order: 2 },
  black: { name: '검정', hex: '#1e242b', accent: '#94a3b8', order: 3 },
  joker: { name: '조커', hex: '#9333ea', accent: '#e879f9', order: 4 },
};

export const INITIAL_HAND_SIZE = 14;
export const INITIAL_MELD_MIN = 30;
export const JOKER_PENALTY = 30;

export class RuleError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RuleError';
    this.code = code;
  }
}

export function createTileDeck() {
  const tiles = [];
  let seq = 1;
  for (let copy = 0; copy < 2; copy++) {
    for (const color of COLORS) {
      for (let number = 1; number <= 13; number++) {
        tiles.push({
          id: `t_${seq++}_${color}_${number}_${copy}`,
          color,
          number,
          isJoker: false,
        });
      }
    }
  }
  tiles.push({
    id: `t_${seq++}_joker_red`,
    color: 'red',
    number: 0,
    isJoker: true,
    jokerVariant: 'red',
  });
  tiles.push({
    id: `t_${seq++}_joker_black`,
    color: 'black',
    number: 0,
    isJoker: true,
    jokerVariant: 'black',
  });
  return tiles;
}

export function shuffle(arr, rng = Math.random) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function cloneTile(t) {
  return { ...t };
}

export function cloneMeld(m) {
  return {
    id: m.id,
    tiles: m.tiles.map(cloneTile),
  };
}

export function cloneBoard(board) {
  return board.map(cloneMeld);
}

/**
 * Evaluate a list of tiles as a Group (3-4 tiles, same number, distinct colors).
 * Returns null if invalid, or { valid: true, kind: 'group', value, orderedTiles, jokerValues }.
 */
function evaluateGroup(tiles) {
  if (tiles.length < 3 || tiles.length > 4) return null;

  const regulars = tiles.filter((t) => !t.isJoker);
  const jokers = tiles.filter((t) => t.isJoker);

  if (regulars.length === 0) {
    // Only jokers cannot form a 3+ group since there are only 2 jokers in deck anyway
    return null;
  }

  const num = regulars[0].number;
  const seenColors = new Set();
  for (const r of regulars) {
    if (r.number !== num) return null;
    if (seenColors.has(r.color)) return null;
    seenColors.add(r.color);
  }

  // Order nicely by canonical color order, jokers placed at the end
  const ordered = [
    ...regulars.slice().sort((a, b) => COLOR_META[a.color].order - COLOR_META[b.color].order),
    ...jokers,
  ];
  const missingColors = COLORS.filter((c) => !seenColors.has(c));
  const jokerValues = {};
  jokers.forEach((j, idx) => {
    jokerValues[j.id] = { number: num, color: missingColors[idx] || 'joker' };
  });

  return {
    valid: true,
    kind: 'group',
    number: num,
    value: num * tiles.length,
    orderedTiles: ordered,
    jokerValues,
  };
}

/**
 * Evaluate a list of tiles as a Run (3-13 tiles, same color, consecutive 1..13).
 * Respects existing Joker placement if the input sequence already forms a valid run in order,
 * otherwise finds the best canonical arrangement (maximizing point value for initial meld).
 */
function evaluateRun(tiles) {
  if (tiles.length < 3 || tiles.length > 13) return null;

  const regulars = tiles.filter((t) => !t.isJoker);
  const jokers = tiles.filter((t) => t.isJoker);
  if (regulars.length === 0) return null;

  const color = regulars[0].color;
  const seenNums = new Set();
  for (const r of regulars) {
    if (r.color !== color) return null;
    if (seenNums.has(r.number)) return null;
    seenNums.add(r.number);
  }

  // First check if current visual order is ALREADY a valid run (preserving user's explicit Joker end choice!)
  const tryExactOrder = () => {
    const firstRegIdx = tiles.findIndex((t) => !t.isJoker);
    const startNum = tiles[firstRegIdx].number - firstRegIdx;
    if (startNum < 1 || startNum + tiles.length - 1 > 13) return null;
    let sum = 0;
    const jokerValues = {};
    for (let i = 0; i < tiles.length; i++) {
      const expected = startNum + i;
      const t = tiles[i];
      if (!t.isJoker) {
        if (t.number !== expected) return null;
      } else {
        jokerValues[t.id] = { number: expected, color };
      }
      sum += expected;
    }
    return {
      valid: true,
      kind: 'run',
      color,
      startNum,
      endNum: startNum + tiles.length - 1,
      value: sum,
      orderedTiles: [...tiles],
      jokerValues,
    };
  };

  const exact = tryExactOrder();
  if (exact) return exact;

  // Otherwise sort regulars ascending and check if jokers can bridge all internal gaps + ends
  const sortedRegs = regulars.slice().sort((a, b) => a.number - b.number);
  const minNum = sortedRegs[0].number;
  const maxNum = sortedRegs[sortedRegs.length - 1].number;
  const span = maxNum - minNum + 1;

  if (span > tiles.length) return null; // Not enough jokers to fill gaps

  const extraJokers = tiles.length - span; // Jokers left over after filling internal gaps
  // Prefer placing extra jokers at the higher end (maximizes value) as long as <= 13, overflow to lower end
  let highExtra = Math.min(extraJokers, 13 - maxNum);
  let lowExtra = extraJokers - highExtra;
  if (minNum - lowExtra < 1) {
    lowExtra = minNum - 1;
    highExtra = extraJokers - lowExtra;
    if (maxNum + highExtra > 13) return null;
  }

  const startNum = minNum - lowExtra;
  const endNum = maxNum + highExtra;
  if (startNum < 1 || endNum > 13 || endNum - startNum + 1 !== tiles.length) return null;

  const regByNum = new Map(sortedRegs.map((r) => [r.number, r]));
  const ordered = [];
  const jokerQueue = [...jokers];
  const jokerValues = {};
  let sum = 0;

  for (let n = startNum; n <= endNum; n++) {
    sum += n;
    if (regByNum.has(n)) {
      ordered.push(regByNum.get(n));
    } else {
      const j = jokerQueue.shift();
      ordered.push(j);
      jokerValues[j.id] = { number: n, color };
    }
  }

  return {
    valid: true,
    kind: 'run',
    color,
    startNum,
    endNum,
    value: sum,
    orderedTiles: ordered,
    jokerValues,
  };
}

/**
 * Validate a meld (array of tile objects).
 * Returns { valid: boolean, kind?: 'group'|'run', value?: number, orderedTiles?: Tile[], jokerValues?: Object, reason?: string }
 */
export function validateMeld(tiles) {
  if (!Array.isArray(tiles) || tiles.length < 3) {
    return { valid: false, reason: '조합은 최소 3개 이상의 타일이 필요합니다.' };
  }

  const g = evaluateGroup(tiles);
  const r = evaluateRun(tiles);

  if (g && r) {
    // Only happens with 1 regular + 2 jokers; pick higher point value
    return r.value >= g.value ? r : g;
  }
  if (r) return r;
  if (g) return g;

  return {
    valid: false,
    reason: '같은 숫자·다른 색(그룹) 또는 같은 색·연속 숫자(런) 규칙에 맞지 않습니다.',
  };
}

/**
 * Canonicalize a meld if valid (auto-orders tiles cleanly while preserving valid Joker ends).
 */
export function canonicalizeMeldTiles(tiles) {
  const res = validateMeld(tiles);
  return res.valid ? res.orderedTiles : tiles;
}

/**
 * Detect complete valid melds currently inside a rack (for 'smart' auto-cluster sorting & 1-click meld selection).
 * Returns { melds: Array<{ tiles, kind, value }>, leftovers: Tile[] }
 */
export function findRackClusters(tiles) {
  const remaining = tiles.map(cloneTile);
  const melds = [];

  const pullBest = () => {
    const regulars = remaining.filter((t) => !t.isJoker);
    const jokers = remaining.filter((t) => t.isJoker);
    let best = null;

    const consider = (arr) => {
      const v = validateMeld(arr);
      if (!v.valid) return;
      const jokerCnt = arr.filter((t) => t.isJoker).length;
      const score = arr.length * 100 + v.value - jokerCnt * 140;
      if (!best || score > best.score) {
        best = { tiles: v.orderedTiles, kind: v.kind, value: v.value, score };
      }
    };

    // Runs by color
    for (const c of COLORS) {
      const byNum = new Map();
      for (const t of regulars) {
        if (t.color === c && !byNum.has(t.number)) byNum.set(t.number, t);
      }
      for (let start = 1; start <= 11; start++) {
        const seq = [];
        for (let n = start; n <= 13; n++) {
          if (!byNum.has(n)) break;
          seq.push(byNum.get(n));
          if (seq.length >= 3) consider([...seq]);
        }
      }
      if (jokers.length >= 1) {
        for (let start = 1; start <= 11; start++) {
          for (let len = 3; len <= 4 && start + len - 1 <= 13; len++) {
            const seq = [];
            let miss = 0;
            for (let n = start; n < start + len; n++) {
              if (byNum.has(n)) seq.push(byNum.get(n));
              else miss++;
            }
            if (miss === 1) consider([...seq, jokers[0]]);
          }
        }
      }
    }

    // Groups by number
    const byNum = new Map();
    for (const t of regulars) {
      if (!byNum.has(t.number)) byNum.set(t.number, new Map());
      if (!byNum.get(t.number).has(t.color)) byNum.get(t.number).set(t.color, t);
    }
    for (const [, cmap] of byNum.entries()) {
      const distinct = [...cmap.values()];
      if (distinct.length >= 3) consider(distinct);
      if (distinct.length === 2 && jokers.length >= 1) {
        consider([...distinct, jokers[0]]);
      }
    }

    if (!best) return false;
    const used = new Set(best.tiles.map((t) => t.id));
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (used.has(remaining[i].id)) remaining.splice(i, 1);
    }
    melds.push({ tiles: best.tiles, kind: best.kind, value: best.value });
    return true;
  };

  while (pullBest()) {
    // keep clustering
  }

  return {
    melds,
    leftovers: sortRackTiles(remaining, 'run'),
  };
}

/**
 * Sort a player's rack by color & number ('run'), number & color ('group'), or auto-clustered melds ('smart').
 */
export function sortRackTiles(tiles, mode = 'run') {
  if (mode === 'smart') {
    const { melds, leftovers } = findRackClusters(tiles);
    return [...melds.flatMap((m) => m.tiles), ...leftovers];
  }
  const copy = [...tiles];
  if (mode === 'group') {
    copy.sort((a, b) => {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      if (a.number !== b.number) return a.number - b.number;
      if (a.color !== b.color) return COLOR_META[a.color].order - COLOR_META[b.color].order;
      return a.id.localeCompare(b.id);
    });
  } else {
    copy.sort((a, b) => {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      if (a.color !== b.color) return COLOR_META[a.color].order - COLOR_META[b.color].order;
      if (a.number !== b.number) return a.number - b.number;
      return a.id.localeCompare(b.id);
    });
  }
  return copy;
}

/**
 * Check if a single non-joker tile can legally replace a Joker inside an existing valid meld.
 * Returns { canSwap: true, jokerIndex, jokerTile, updatedMeldTiles } or { canSwap: false }.
 */
export function canTileSwapJokerInMeld(meldTiles, replacementTile) {
  if (!replacementTile || replacementTile.isJoker) return { canSwap: false };
  const baseCheck = validateMeld(meldTiles);
  if (!baseCheck.valid) return { canSwap: false };

  for (let i = 0; i < meldTiles.length; i++) {
    if (!meldTiles[i].isJoker) continue;
    const swapped = meldTiles.map((t, idx) => (idx === i ? replacementTile : t));
    const check = validateMeld(swapped);
    if (check.valid) {
      return {
        canSwap: true,
        jokerIndex: i,
        jokerTile: meldTiles[i],
        updatedMeldTiles: check.orderedTiles,
      };
    }
  }
  return { canSwap: false };
}

/**
 * Evaluate smart drop of incoming tile(s) onto an existing board meld:
 * 1) Direct valid merge ('merge')
 * 2) Joker replacement ('jokerSwap') when dropping 1 matching tile onto a meld with a Joker
 * 3) Auto-splitting a long run ('split') when 1 tile fits into a split half (e.g. 4-5-6-7-8 + 6 -> 4-5-6 & 6-7-8)
 */
export function evaluateSmartMeldInsert(meldTiles, incomingTiles, side = 'end') {
  if (!Array.isArray(incomingTiles) || incomingTiles.length === 0) {
    return { ok: false };
  }

  // 1. Single-tile Joker swap takes priority so players can cleanly reclaim Jokers in 1 tap/drop!
  if (incomingTiles.length === 1 && !incomingTiles[0].isJoker) {
    const swap = canTileSwapJokerInMeld(meldTiles, incomingTiles[0]);
    if (swap.canSwap) {
      return {
        ok: true,
        kind: 'jokerSwap',
        updatedMeldTiles: swap.updatedMeldTiles,
        freedJoker: swap.jokerTile,
      };
    }
  }

  // 2. Direct merge check (try preferred side first, then opposite)
  const firstAttempt =
    side === 'start'
      ? [...incomingTiles, ...meldTiles]
      : [...meldTiles, ...incomingTiles];
  const v1 = validateMeld(firstAttempt);
  if (v1.valid) {
    return { ok: true, kind: 'merge', melds: [v1.orderedTiles], value: v1.value };
  }
  const secondAttempt =
    side === 'start'
      ? [...meldTiles, ...incomingTiles]
      : [...incomingTiles, ...meldTiles];
  const v2 = validateMeld(secondAttempt);
  if (v2.valid) {
    return { ok: true, kind: 'merge', melds: [v2.orderedTiles], value: v2.value };
  }

  // 3. Auto-split a long run (>= 5 tiles) so incoming single tile joins one half
  if (incomingTiles.length === 1 && !incomingTiles[0].isJoker) {
    const tile = incomingTiles[0];
    const mv = validateMeld(meldTiles);
    if (mv.valid && mv.kind === 'run' && mv.color === tile.color && meldTiles.length >= 5) {
      for (let splitAt = 2; splitAt <= meldTiles.length - 2; splitAt++) {
        const left = meldTiles.slice(0, splitAt);
        const right = meldTiles.slice(splitAt);
        const vL = validateMeld([...left, tile]);
        const vR = validateMeld(right);
        if (vL.valid && vR.valid) {
          return { ok: true, kind: 'split', melds: [vL.orderedTiles, vR.orderedTiles] };
        }
        const vL2 = validateMeld(left);
        const vR2 = validateMeld([tile, ...right]);
        if (vL2.valid && vR2.valid) {
          return { ok: true, kind: 'split', melds: [vL2.orderedTiles, vR2.orderedTiles] };
        }
      }
    }
  }

  return { ok: false };
}

/**
 * Calculate live points of valid brand-new melds placed from rack this turn (for the 30-pt progress gauge).
 */
export function computeDraftInitialMeldPoints(draftBoard, draftNewTileIds) {
  let pts = 0;
  for (const m of draftBoard) {
    if (!m.tiles || m.tiles.length < 3) continue;
    const allNew = m.tiles.every((t) => draftNewTileIds.has(t.id));
    if (!allNew) continue;
    const v = validateMeld(m.tiles);
    if (v.valid) pts += v.value;
  }
  return pts;
}

export function rackPenaltyPoints(rack) {
  return rack.reduce((sum, t) => sum + (t.isJoker ? JOKER_PENALTY : t.number), 0);
}

/**
 * Create a new Rummikub game state.
 */
export function createGame(seats, firstPlayerIndex = 0, options = {}) {
  if (!Array.isArray(seats) || seats.length < 2 || seats.length > 4) {
    throw new RuleError('INVALID_PLAYERS', '루미큐브는 2~4명이 플레이할 수 있습니다.');
  }

  const deck = shuffle(createTileDeck());
  const players = seats.map((s) => {
    const rack = sortRackTiles(deck.splice(0, INITIAL_HAND_SIZE), 'run');
    return {
      id: s.id,
      name: s.name,
      isAI: Boolean(s.isAI),
      aiLevel: s.aiLevel || 'medium',
      rack,
      hasInitialMeld: false,
      score: 0,
      lastAction: '',
    };
  });

  const safeFirst = ((firstPlayerIndex % players.length) + players.length) % players.length;

  return {
    phase: 'PLAYING', // 'PLAYING' | 'FINISHED'
    turnNumber: 1,
    currentPlayerIndex: safeFirst,
    players,
    board: [], // Array<{ id: string, tiles: Tile[] }>
    pool: deck, // Remaining draw pile
    consecutivePasses: 0,
    meldCounter: 1,
    turnTimeLimitSec: Number(options.turnTimeLimitSec) || 0, // 0 = unlimited
    winnerIds: [],
    endReason: null,
    lastEvents: [],
  };
}

/**
 * Validate a proposed board commit from the current player without mutating state.
 * `proposedBoard`: Array<{ id?: string, tiles: Array<Tile | string> }>
 * Returns { ok: boolean, error?: string, normalizedBoard?: Array, remainingRack?: Array, placedTileIds?: string[], initialMeldScore?: number }
 */
export function validateTurnCommit(state, playerId, proposedBoard) {
  if (state.phase !== 'PLAYING') {
    return { ok: false, code: 'GAME_FINISHED', error: '이미 종료된 게임입니다.' };
  }
  const active = state.players[state.currentPlayerIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, code: 'NOT_YOUR_TURN', error: '현재 당신의 차례가 아닙니다.' };
  }
  if (!Array.isArray(proposedBoard)) {
    return { ok: false, code: 'INVALID_BOARD', error: '잘못된 보드 데이터입니다.' };
  }

  // Map every tile currently on the board and in the active player's rack
  const boardTileMap = new Map();
  for (const m of state.board) {
    for (const t of m.tiles) {
      boardTileMap.set(t.id, t);
    }
  }
  const rackTileMap = new Map();
  for (const t of active.rack) {
    rackTileMap.set(t.id, t);
  }

  const seenProposedIds = new Set();
  const normalizedBoard = [];

  for (let idx = 0; idx < proposedBoard.length; idx++) {
    const rawMeld = proposedBoard[idx];
    const rawTiles = Array.isArray(rawMeld) ? rawMeld : rawMeld?.tiles;
    if (!Array.isArray(rawTiles) || rawTiles.length === 0) continue;

    const resolvedTiles = [];
    for (const entry of rawTiles) {
      const tid = typeof entry === 'string' ? entry : entry?.id;
      if (!tid) {
        return { ok: false, code: 'INVALID_TILE', error: '알 수 없는 타일이 포함되어 있습니다.' };
      }
      if (seenProposedIds.has(tid)) {
        return { ok: false, code: 'DUPLICATE_TILE', error: '같은 타일이 중복 배치되었습니다.' };
      }
      const realTile = boardTileMap.get(tid) || rackTileMap.get(tid);
      if (!realTile) {
        return { ok: false, code: 'UNAUTHORIZED_TILE', error: '보유하지 않은 타일입니다.' };
      }
      seenProposedIds.add(tid);
      resolvedTiles.push(cloneTile(realTile));
    }

    const v = validateMeld(resolvedTiles);
    if (!v.valid) {
      return {
        ok: false,
        code: 'INVALID_MELD',
        error: `테이블 위 ${normalizedBoard.length + 1}번째 조합이 유효하지 않습니다: ${v.reason}`,
      };
    }

    normalizedBoard.push({
      id: rawMeld?.id || `m_tmp_${idx}`,
      tiles: v.orderedTiles,
      meta: { kind: v.kind, value: v.value, jokerValues: v.jokerValues },
    });
  }

  // Every previous table tile MUST remain on the table
  for (const oldTid of boardTileMap.keys()) {
    if (!seenProposedIds.has(oldTid)) {
      return {
        ok: false,
        code: 'MISSING_TABLE_TILE',
        error: '테이블에 있던 타일은 손패로 가져갈 수 없습니다.',
      };
    }
  }

  // Must place at least 1 tile from rack
  const placedTileIds = [];
  for (const tid of seenProposedIds) {
    if (rackTileMap.has(tid)) placedTileIds.push(tid);
  }
  if (placedTileIds.length === 0) {
    return {
      ok: false,
      code: 'NO_TILE_PLACED',
      error: '손패에서 최소 1개 이상의 타일을 내려놓아야 합니다. 낼 타일이 없다면 타일을 뽑으세요.',
    };
  }

  // Initial Meld Check (>= 30 pts using ONLY rack tiles, existing table melds untouched)
  let initialMeldScore = 0;
  if (!active.hasInitialMeld) {
    // Check that every existing meld on state.board is preserved intact (same exact tile set)
    const oldMeldSignatures = state.board.map((m) =>
      m.tiles
        .map((t) => t.id)
        .sort()
        .join('|')
    );
    const remainingOld = new Map();
    for (const sig of oldMeldSignatures) {
      remainingOld.set(sig, (remainingOld.get(sig) || 0) + 1);
    }

    for (const nm of normalizedBoard) {
      const hasRackTile = nm.tiles.some((t) => rackTileMap.has(t.id));
      const hasOldTile = nm.tiles.some((t) => boardTileMap.has(t.id));

      if (hasRackTile && hasOldTile) {
        return {
          ok: false,
          code: 'INITIAL_MELD_NO_TABLE_TOUCH',
          error: '최초 등록(30점) 전에는 테이블의 기존 조합에 타일을 붙이거나 변형할 수 없습니다.',
        };
      }

      if (hasOldTile) {
        const sig = nm.tiles
          .map((t) => t.id)
          .sort()
          .join('|');
        const cnt = remainingOld.get(sig) || 0;
        if (cnt <= 0) {
          return {
            ok: false,
            code: 'INITIAL_MELD_NO_TABLE_TOUCH',
            error: '최초 등록(30점) 전에는 테이블의 기존 조합을 변경할 수 없습니다.',
          };
        }
        remainingOld.set(sig, cnt - 1);
      } else {
        // Purely new meld from rack
        initialMeldScore += nm.meta.value;
      }
    }

    if (initialMeldScore < INITIAL_MELD_MIN) {
      return {
        ok: false,
        code: 'INITIAL_MELD_UNDER_30',
        error: `최초 등록은 합계 ${INITIAL_MELD_MIN}점 이상이어야 합니다. (현재 ${initialMeldScore}점)`,
      };
    }
  }

  const remainingRack = active.rack.filter((t) => !seenProposedIds.has(t.id));
  return {
    ok: true,
    normalizedBoard,
    remainingRack,
    placedTileIds,
    initialMeldScore,
  };
}

function finalizeScores(state, winnerId, endReason) {
  state.phase = 'FINISHED';
  state.endReason = endReason;

  if (winnerId) {
    let totalPenalty = 0;
    for (const p of state.players) {
      if (p.id === winnerId) continue;
      const pen = rackPenaltyPoints(p.rack);
      p.score = -pen;
      totalPenalty += pen;
    }
    const winner = state.players.find((p) => p.id === winnerId);
    if (winner) winner.score = totalPenalty;
    state.winnerIds = [winnerId];
  } else {
    // Stalemate: lowest remaining rack points wins
    const penalties = state.players.map((p) => ({
      id: p.id,
      pen: rackPenaltyPoints(p.rack),
    }));
    const minPen = Math.min(...penalties.map((x) => x.pen));
    const winners = penalties.filter((x) => x.pen === minPen).map((x) => x.id);
    state.winnerIds = winners;

    let poolPts = 0;
    for (const p of state.players) {
      const pen = rackPenaltyPoints(p.rack);
      if (winners.includes(p.id)) {
        p.score = 0;
      } else {
        p.score = -pen;
        poolPts += pen;
      }
    }
    const share = Math.round(poolPts / winners.length);
    for (const wid of winners) {
      const wp = state.players.find((p) => p.id === wid);
      if (wp) wp.score = share;
    }
  }
}

/**
 * Apply an authoritative game command.
 * Supported commands:
 * - { type: 'COMMIT_TURN', playerId, board: Array<{ id?, tiles }> }
 * - { type: 'DRAW_TILE', playerId }
 */
export function applyCommand(state, cmd) {
  if (!cmd || !cmd.type) {
    throw new RuleError('INVALID_COMMAND', '유효하지 않은 명령입니다.');
  }
  if (state.phase !== 'PLAYING') {
    throw new RuleError('GAME_FINISHED', '이미 종료된 게임입니다.');
  }

  const active = state.players[state.currentPlayerIndex];
  if (!active || active.id !== cmd.playerId) {
    throw new RuleError('NOT_YOUR_TURN', '당신의 차례가 아닙니다.');
  }

  const events = [];

  if (cmd.type === 'COMMIT_TURN') {
    const check = validateTurnCommit(state, cmd.playerId, cmd.board);
    if (!check.ok) {
      throw new RuleError(check.code || 'INVALID_MOVE', check.error);
    }

    const wasInitial = !active.hasInitialMeld;
    active.rack = check.remainingRack;
    active.hasInitialMeld = true;
    active.lastAction = wasInitial
      ? `최초 등록 (${check.initialMeldScore}점, ${check.placedTileIds.length}개)`
      : `타일 ${check.placedTileIds.length}개 등록`;

    // Assign clean stable IDs to melds
    state.board = check.normalizedBoard.map((nm) => ({
      id: nm.id.startsWith('m_') && !nm.id.startsWith('m_tmp_')
        ? nm.id
        : `m_${state.meldCounter++}`,
      tiles: nm.tiles,
    }));

    state.consecutivePasses = 0;

    events.push({
      type: 'TILES_PLACED',
      playerId: active.id,
      playerName: active.name,
      placedTileIds: check.placedTileIds,
      count: check.placedTileIds.length,
      wasInitial,
      initialMeldScore: check.initialMeldScore,
    });

    if (active.rack.length === 0) {
      finalizeScores(state, active.id, 'RUMMIKUB');
      events.push({
        type: 'GAME_OVER',
        reason: 'RUMMIKUB',
        winnerIds: state.winnerIds,
        winnerName: active.name,
      });
    } else {
      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      state.turnNumber += 1;
    }

    state.lastEvents = events;
    return { state, events };
  }

  if (cmd.type === 'DRAW_TILE') {
    let drawnTile = null;
    if (state.pool.length > 0) {
      drawnTile = state.pool.pop();
      active.rack.push(drawnTile);
      active.lastAction = '타일 1개 뽑음';
      state.consecutivePasses = 0;

      events.push({
        type: 'TILE_DRAWN',
        playerId: active.id,
        playerName: active.name,
        tileId: drawnTile.id,
        poolRemaining: state.pool.length,
      });
    } else {
      active.lastAction = '패스 (더미 소진)';
      state.consecutivePasses += 1;

      events.push({
        type: 'TURN_PASSED',
        playerId: active.id,
        playerName: active.name,
      });
    }

    if (state.pool.length === 0 && state.consecutivePasses >= state.players.length) {
      finalizeScores(state, null, 'STALEMATE');
      events.push({
        type: 'GAME_OVER',
        reason: 'STALEMATE',
        winnerIds: state.winnerIds,
      });
    } else {
      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      state.turnNumber += 1;
    }

    state.lastEvents = events;
    return { state, events };
  }

  throw new RuleError('UNKNOWN_COMMAND', `알 수 없는 명령입니다: ${cmd.type}`);
}

/**
 * Produce a sanitized per-player view (other players' racks are hidden until FINISHED).
 */
export function getPlayerView(state, viewerId) {
  const finished = state.phase === 'FINISHED';
  return {
    phase: state.phase,
    turnNumber: state.turnNumber,
    currentPlayerIndex: state.currentPlayerIndex,
    currentPlayerId: state.players[state.currentPlayerIndex]?.id || null,
    poolCount: state.pool.length,
    consecutivePasses: state.consecutivePasses,
    turnTimeLimitSec: state.turnTimeLimitSec,
    winnerIds: [...state.winnerIds],
    endReason: state.endReason,
    board: cloneBoard(state.board),
    players: state.players.map((p) => {
      const reveal = finished || p.id === viewerId;
      return {
        id: p.id,
        name: p.name,
        isAI: p.isAI,
        aiLevel: p.aiLevel,
        hasInitialMeld: p.hasInitialMeld,
        tileCount: p.rack.length,
        penaltyPoints: reveal ? rackPenaltyPoints(p.rack) : null,
        score: p.score,
        lastAction: p.lastAction,
        rack: reveal ? p.rack.map(cloneTile) : null,
      };
    }),
  };
}
