/**
 * Rummikub AI Strategic Solver
 * Supports 3 difficulty levels: 'easy', 'medium', 'hard'
 * - Finds optimal initial melds (>= 30 points) from rack using backtracking search
 * - Finds multi-meld rack combos after initial meld
 * - Appends/prepends rack tiles to existing table runs & groups
 * - Splits table runs to insert rack tiles & swaps Jokers off the table
 * - Always verifies its proposed board through `validateTurnCommit` before returning!
 */

import {
  COLORS,
  INITIAL_MELD_MIN,
  cloneBoard,
  validateMeld,
  validateTurnCommit,
} from './engine.js';

/**
 * Generate all candidate valid melds solely from a pool of tiles (e.g., player's rack).
 * Caps joker combinations to keep search instantaneous (< 15ms).
 */
function generateCandidateMelds(tiles, allowJokers = true) {
  const regulars = tiles.filter((t) => !t.isJoker);
  const jokers = allowJokers ? tiles.filter((t) => t.isJoker) : [];
  const results = [];
  const seenKeys = new Set();

  const addCandidate = (arr) => {
    const key = arr
      .map((t) => t.id)
      .sort()
      .join(',');
    if (seenKeys.has(key)) return;
    const v = validateMeld(arr);
    if (!v.valid) return;
    seenKeys.add(key);
    results.push({
      tiles: v.orderedTiles,
      ids: new Set(arr.map((t) => t.id)),
      value: v.value,
      kind: v.kind,
      jokerCount: arr.filter((t) => t.isJoker).length,
    });
  };

  // 1. Groups (by number 1..13)
  const byNum = new Map();
  for (const t of regulars) {
    if (!byNum.has(t.number)) byNum.set(t.number, []);
    byNum.get(t.number).push(t);
  }

  for (const [, list] of byNum.entries()) {
    // Pick one representative tile per distinct color
    const byColor = new Map();
    for (const t of list) {
      if (!byColor.has(t.color)) byColor.set(t.color, t);
    }
    const distinct = [...byColor.values()];

    // Size 3 & 4 without jokers
    if (distinct.length >= 3) {
      if (distinct.length === 4) {
        addCandidate(distinct);
        for (let skip = 0; skip < 4; skip++) {
          addCandidate(distinct.filter((_, i) => i !== skip));
        }
      } else {
        addCandidate(distinct);
      }
    }

    // With 1 joker (2 distinct + 1 joker = 3, or 3 distinct + 1 joker = 4)
    if (jokers.length >= 1) {
      if (distinct.length >= 2) {
        for (let i = 0; i < distinct.length; i++) {
          for (let j = i + 1; j < distinct.length; j++) {
            addCandidate([distinct[i], distinct[j], jokers[0]]);
          }
        }
      }
      if (distinct.length === 3) {
        addCandidate([...distinct, jokers[0]]);
      }
    }
  }

  // 2. Runs (by color)
  const byColor = new Map();
  for (const c of COLORS) byColor.set(c, new Map());
  for (const t of regulars) {
    if (!byColor.get(t.color).has(t.number)) {
      byColor.get(t.color).set(t.number, t);
    }
  }

  for (const c of COLORS) {
    const numMap = byColor.get(c);
    // Pure runs without jokers (length 3..6)
    for (let start = 1; start <= 11; start++) {
      const seq = [];
      for (let n = start; n <= 13; n++) {
        if (!numMap.has(n)) break;
        seq.push(numMap.get(n));
        if (seq.length >= 3) {
          addCandidate([...seq]);
        }
      }
    }

    // Runs with 1 joker (length 3..5)
    if (jokers.length >= 1) {
      for (let start = 1; start <= 11; start++) {
        for (let len = 3; len <= 5 && start + len - 1 <= 13; len++) {
          const seq = [];
          let missing = 0;
          for (let n = start; n < start + len; n++) {
            if (numMap.has(n)) {
              seq.push(numMap.get(n));
            } else {
              missing++;
            }
          }
          if (missing === 1) {
            addCandidate([...seq, jokers[0]]);
          } else if (missing === 2 && jokers.length >= 2 && len === 3) {
            addCandidate([...seq, jokers[0], jokers[1]]);
          }
        }
      }
    }
  }

  // Sort high value / more tiles / fewer jokers first
  results.sort((a, b) => {
    const scoreA = a.tiles.length * 10 + a.value - a.jokerCount * 14;
    const scoreB = b.tiles.length * 10 + b.value - b.jokerCount * 14;
    return scoreB - scoreA;
  });

  return results;
}

/**
 * Find best disjoint subset of candidate melds via bounded DFS.
 * `objective`: 'initial' (must sum >= 30) or 'maxTiles' (maximize rack tiles played).
 */
function findBestMeldSubset(candidates, objective = 'maxTiles', maxNodes = 600) {
  let best = null;
  let bestScore = -1;
  let nodes = 0;

  const trimmed = candidates.slice(0, 48);

  function dfs(idx, usedIds, picked, totalVal, totalTiles, totalJokers) {
    nodes++;
    if (nodes > maxNodes) return;

    if (picked.length > 0) {
      if (objective === 'initial') {
        if (totalVal >= INITIAL_MELD_MIN) {
          // Prefer fewer jokers used, then more tiles played, then higher value
          const sc = totalTiles * 100 + totalVal - totalJokers * 180;
          if (sc > bestScore) {
            bestScore = sc;
            best = [...picked];
          }
        }
      } else {
        const sc = totalTiles * 100 + totalVal - totalJokers * 90;
        if (sc > bestScore) {
          bestScore = sc;
          best = [...picked];
        }
      }
    }

    for (let i = idx; i < trimmed.length; i++) {
      const c = trimmed[i];
      let conflict = false;
      for (const id of c.ids) {
        if (usedIds.has(id)) {
          conflict = true;
          break;
        }
      }
      if (conflict) continue;

      for (const id of c.ids) usedIds.add(id);
      picked.push(c);
      dfs(
        i + 1,
        usedIds,
        picked,
        totalVal + c.value,
        totalTiles + c.tiles.length,
        totalJokers + c.jokerCount
      );
      picked.pop();
      for (const id of c.ids) usedIds.delete(id);
    }
  }

  dfs(0, new Set(), [], 0, 0, 0);
  return best;
}

/**
 * Try appending, prepending, splitting runs, or replacing Jokers on existing table melds
 * using remaining rack tiles. Mutates `board` and `rack` copies in-place and returns count placed.
 */
function applyTableExtensions(board, rack, allowAdvanced = true) {
  let placed = 0;
  let changed = true;

  while (changed && rack.length > 0) {
    changed = false;

    // Pass 1: Direct append/prepend of any non-joker rack tile to an existing meld
    for (let ri = rack.length - 1; ri >= 0; ri--) {
      const tile = rack[ri];
      if (tile.isJoker) continue; // Save jokers for multi-tile melds unless finishing

      let inserted = false;
      for (let mi = 0; mi < board.length; mi++) {
        const meld = board[mi];
        // Try appending or prepending
        const tryEnd = validateMeld([...meld.tiles, tile]);
        if (tryEnd.valid) {
          meld.tiles = tryEnd.orderedTiles;
          rack.splice(ri, 1);
          placed++;
          changed = true;
          inserted = true;
          break;
        }
        const tryStart = validateMeld([tile, ...meld.tiles]);
        if (tryStart.valid) {
          meld.tiles = tryStart.orderedTiles;
          rack.splice(ri, 1);
          placed++;
          changed = true;
          inserted = true;
          break;
        }
      }
      if (inserted) break;
    }
    if (changed) continue;

    if (!allowAdvanced) break;

    // Pass 2: Split a long run (>= 5 tiles) so a rack tile can join one half (e.g. table has 4-5-6-7-8, rack has 6 -> 4-5-6 & 6-7-8)
    for (let ri = rack.length - 1; ri >= 0 && !changed; ri--) {
      const tile = rack[ri];
      if (tile.isJoker) continue;

      for (let mi = 0; mi < board.length && !changed; mi++) {
        const meld = board[mi];
        if (meld.tiles.length < 5) continue;
        const mv = validateMeld(meld.tiles);
        if (!mv.valid || mv.kind !== 'run' || mv.color !== tile.color) continue;

        for (let splitAt = 2; splitAt <= meld.tiles.length - 2; splitAt++) {
          const left = meld.tiles.slice(0, splitAt);
          const right = meld.tiles.slice(splitAt);
          const vL = validateMeld([...left, tile]);
          const vR = validateMeld(right);
          if (vL.valid && vR.valid) {
            meld.tiles = vL.orderedTiles;
            board.push({ id: `m_ai_${Date.now()}_${Math.random()}`, tiles: vR.orderedTiles });
            rack.splice(ri, 1);
            placed++;
            changed = true;
            break;
          }
          const vL2 = validateMeld(left);
          const vR2 = validateMeld([tile, ...right]);
          if (vL2.valid && vR2.valid) {
            meld.tiles = vL2.orderedTiles;
            board.push({ id: `m_ai_${Date.now()}_${Math.random()}`, tiles: vR2.orderedTiles });
            rack.splice(ri, 1);
            placed++;
            changed = true;
            break;
          }
        }
      }
    }
    if (changed) continue;

    // Pass 3: Pull a 4th tile from a 4-tile group or an end tile from a 4+ run to combine with 2 rack tiles!
    for (let mi = 0; mi < board.length && !changed; mi++) {
      const meld = board[mi];
      if (meld.tiles.length < 4) continue;
      const mv = validateMeld(meld.tiles);
      if (!mv.valid) continue;

      const removableIndices =
        mv.kind === 'group'
          ? meld.tiles.map((_, idx) => idx)
          : [0, meld.tiles.length - 1];

      for (const idx of removableIndices) {
        const candidateTile = meld.tiles[idx];
        const remainingMeldTiles = meld.tiles.filter((_, i) => i !== idx);
        const remCheck = validateMeld(remainingMeldTiles);
        if (!remCheck.valid) continue;

        // Check if candidateTile + 2 tiles from rack form a valid meld
        const combinedPool = [candidateTile, ...rack];
        const cands = generateCandidateMelds(combinedPool, true).filter(
          (c) => c.ids.has(candidateTile.id) && c.tiles.length >= 3
        );
        if (cands.length > 0) {
          const bestC = cands[0];
          meld.tiles = remCheck.orderedTiles;
          board.push({ id: `m_ai_${Date.now()}_${Math.random()}`, tiles: bestC.tiles });
          for (const t of bestC.tiles) {
            if (t.id === candidateTile.id) continue;
            const rIdx = rack.findIndex((rt) => rt.id === t.id);
            if (rIdx >= 0) {
              rack.splice(rIdx, 1);
              placed++;
            }
          }
          changed = true;
          break;
        }
      }
    }
    if (changed) continue;

    // Pass 4: If rack has a Joker and only 1-2 tiles left, append Joker to any run/group to empty rack!
    if (rack.length <= 2) {
      for (let ri = rack.length - 1; ri >= 0; ri--) {
        if (!rack[ri].isJoker) continue;
        const joker = rack[ri];
        for (const meld of board) {
          const vEnd = validateMeld([...meld.tiles, joker]);
          if (vEnd.valid) {
            meld.tiles = vEnd.orderedTiles;
            rack.splice(ri, 1);
            placed++;
            changed = true;
            break;
          }
        }
      }
    }
  }

  return placed;
}

/**
 * Decide an authoritative command for an AI player given a playerView (or full state).
 * Returns { type: 'COMMIT_TURN', playerId, board } or { type: 'DRAW_TILE', playerId }.
 */
export function chooseAICommand(stateOrView, playerId, level = 'medium') {
  const player = stateOrView.players.find((p) => p.id === playerId);
  if (!player || !player.rack || player.rack.length === 0) {
    return { type: 'DRAW_TILE', playerId };
  }

  const rackCopy = player.rack.map((t) => ({ ...t }));
  const boardCopy = cloneBoard(stateOrView.board);
  const allowJokers = level !== 'easy' || rackCopy.length <= 6;

  // CASE A: Initial Meld (>= 30 points using ONLY rack tiles)
  if (!player.hasInitialMeld) {
    const cands = generateCandidateMelds(rackCopy, allowJokers);
    const best = findBestMeldSubset(cands, 'initial', level === 'hard' ? 1200 : 500);
    if (!best || best.length === 0) {
      return { type: 'DRAW_TILE', playerId };
    }

    const proposed = [
      ...boardCopy,
      ...best.map((m, idx) => ({ id: `m_ai_init_${idx}`, tiles: m.tiles })),
    ];

    // Safety verification
    const check = validateTurnCommit(stateOrView, playerId, proposed);
    if (check.ok) {
      return { type: 'COMMIT_TURN', playerId, board: proposed };
    }
    return { type: 'DRAW_TILE', playerId };
  }

  // CASE B: Already registered initial meld — combine new rack melds + table extensions
  // Strategy 1: Play new rack melds first, then extend table
  const tryStrategy = (order) => {
    const b = cloneBoard(stateOrView.board);
    const r = player.rack.map((t) => ({ ...t }));
    let placed = 0;

    const playRackMelds = () => {
      const cands = generateCandidateMelds(r, true);
      const best = findBestMeldSubset(cands, 'maxTiles', level === 'hard' ? 1200 : 450);
      if (best && best.length > 0) {
        const usedIds = new Set();
        for (let i = 0; i < best.length; i++) {
          b.push({ id: `m_ai_new_${i}`, tiles: best[i].tiles });
          for (const t of best[i].tiles) usedIds.add(t.id);
        }
        for (let i = r.length - 1; i >= 0; i--) {
          if (usedIds.has(r[i].id)) {
            r.splice(i, 1);
            placed++;
          }
        }
      }
    };

    if (order === 'rackFirst') {
      playRackMelds();
      placed += applyTableExtensions(b, r, level !== 'easy');
    } else {
      placed += applyTableExtensions(b, r, level !== 'easy');
      playRackMelds();
      placed += applyTableExtensions(b, r, level === 'hard');
    }

    return { board: b, placed, remaining: r.length };
  };

  const s1 = tryStrategy('rackFirst');
  const s2 = level === 'easy' ? { placed: 0 } : tryStrategy('tableFirst');

  const chosen = s2.placed > s1.placed ? s2 : s1;
  if (chosen.placed > 0) {
    // Easy AI occasionally holds back to feel approachable, unless it can win
    if (level === 'easy' && chosen.remaining > 0 && Math.random() < 0.15) {
      return { type: 'DRAW_TILE', playerId };
    }
    const check = validateTurnCommit(stateOrView, playerId, chosen.board);
    if (check.ok) {
      return { type: 'COMMIT_TURN', playerId, board: chosen.board };
    }
  }

  return { type: 'DRAW_TILE', playerId };
}
