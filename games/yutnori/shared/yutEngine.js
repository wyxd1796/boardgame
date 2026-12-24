// 윷놀이 한마당 (YUTNORI) — Shared Authoritative Game Engine (Node.js & Browser ESM)
// Supports Party Rules (Back-Do, Nak/Out-of-bounds, Special Event Tiles) & Standard Rules, 2~4 Players + Smart AI

export const PLAYER_THEMES = [
  { id: 'crimson', name: '홍팀 (연지)', color: '#c9382b', dark: '#8c1d14', light: '#fde8e6', icon: '紅' },
  { id: 'indigo',  name: '청팀 (쪽빛)', color: '#1f5c99', dark: '#123861', light: '#e4f0fb', icon: '靑' },
  { id: 'ochre',   name: '황팀 (치자)', color: '#c78310', dark: '#855305', light: '#fef6df', icon: '黃' },
  { id: 'jade',    name: '녹팀 (비취)', color: '#1f7a55', dark: '#104f35', light: '#e2f7ee', icon: '綠' },
];

export const YUT_RESULTS = {
  backdo: { id: 'backdo', name: '빽도', steps: -1, bonus: false, badge: '-1칸', color: '#c9382b', flatIndices: [3] },
  do:     { id: 'do',     name: '도',   steps: 1,  bonus: false, badge: '+1칸',   color: '#8b5a2b', flatIndices: [0] },
  gae:    { id: 'gae',    name: '개',   steps: 2,  bonus: false, badge: '+2칸',   color: '#2b6cb0', flatIndices: [0, 1] },
  geol:   { id: 'geol',   name: '걸',   steps: 3,  bonus: false, badge: '+3칸',   color: '#2f855a', flatIndices: [0, 1, 2] },
  yut:    { id: 'yut',    name: '윷',   steps: 4,  bonus: true,  badge: '+4칸 · 한 번 더!', color: '#c78310', flatIndices: [0, 1, 2, 3] },
  mo:     { id: 'mo',     name: '모',   steps: 5,  bonus: true,  badge: '+5칸 · 한 번 더!', color: '#b83280', flatIndices: [] },
  nak:    { id: 'nak',    name: '낙',   steps: 0,  bonus: false, badge: '멍석 밖 (0칸)', color: '#64748b', flatIndices: [0, 2] },
};

// 29 Authentic Yutnori Board Nodes (coordinates in 0..100 SVG space)
export const BOARD_NODES = [
  // Outer loop 0..19 (counter-clockwise from bottom-right 참먹이)
  { id: 0,  x: 88, y: 88, kind: 'start',  label: '참먹이' },
  { id: 1,  x: 88, y: 73, kind: 'normal' },
  { id: 2,  x: 88, y: 58, kind: 'normal' },
  { id: 3,  x: 88, y: 42, kind: 'normal' },
  { id: 4,  x: 88, y: 27, kind: 'normal' },
  { id: 5,  x: 88, y: 12, kind: 'corner' },
  { id: 6,  x: 73, y: 12, kind: 'normal' },
  { id: 7,  x: 58, y: 12, kind: 'normal' },
  { id: 8,  x: 42, y: 12, kind: 'normal' },
  { id: 9,  x: 27, y: 12, kind: 'normal' },
  { id: 10, x: 12, y: 12, kind: 'corner' },
  { id: 11, x: 12, y: 27, kind: 'normal' },
  { id: 12, x: 12, y: 42, kind: 'normal' },
  { id: 13, x: 12, y: 58, kind: 'normal' },
  { id: 14, x: 12, y: 73, kind: 'normal' },
  { id: 15, x: 12, y: 88, kind: 'corner' },
  { id: 16, x: 27, y: 88, kind: 'normal' },
  { id: 17, x: 42, y: 88, kind: 'normal' },
  { id: 18, x: 58, y: 88, kind: 'normal' },
  { id: 19, x: 73, y: 88, kind: 'normal' },
  // Diagonal 1: 5 -> 20 -> 21 -> 22(방) -> 23 -> 24 -> 15
  { id: 20, x: 75, y: 25, kind: 'normal' },
  { id: 21, x: 63, y: 37, kind: 'normal' },
  { id: 22, x: 50, y: 50, kind: 'center' },
  { id: 23, x: 37, y: 63, kind: 'normal' },
  { id: 24, x: 25, y: 75, kind: 'normal' },
  // Diagonal 2: 10 -> 25 -> 26 -> 22(방) -> 27 -> 28 -> 0
  { id: 25, x: 25, y: 25, kind: 'normal' },
  { id: 26, x: 37, y: 37, kind: 'normal' },
  { id: 27, x: 63, y: 63, kind: 'normal' },
  { id: 28, x: 75, y: 75, kind: 'normal' },
];

// Party mode special event definitions (placed randomly each match!)
export const PARTY_EVENT_POOL = [
  { id: 'makgeolli', icon: '🍶', name: '막걸리 한 잔', desc: '기분 좋게 윷 한 번 더 던지기!' },
  { id: 'wind',      icon: '🌪️', name: '순풍 질주',   desc: '바람을 타고 앞으로 +2칸 추가 전진!' },
  { id: 'pouch',     icon: '🎁', name: '복주머니',    desc: '랜덤 행운! (+1 던지기 / +2칸 추가 이동)' },
  { id: 'frog',      icon: '🐸', name: '미끄덩 진흙', desc: '앗! 미끄러져 뒤로 2칸 후퇴!' },
  { id: 'goblin',    icon: '👹', name: '도깨비 장난', desc: '선두 상대 말 1개를 뒤로 2칸 튕겨냄!' },
  { id: 'lantern',   icon: '🏮', name: '황금 연등',   desc: '행운의 등불! 윷 한 번 더 던지기!' },
];

export const PARTY_TILES = {
  3:  PARTY_EVENT_POOL[0],
  8:  PARTY_EVENT_POOL[1],
  12: PARTY_EVENT_POOL[2],
  17: PARTY_EVENT_POOL[3],
  21: PARTY_EVENT_POOL[4],
  26: PARTY_EVENT_POOL[5],
};

function shuffleArr(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Randomly place the 6 party events on non-junction normal spots (4 outer + 2 diagonal)
export function generateRandomPartyTiles() {
  const outerCandidates = [2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19];
  const diagCandidates = [20, 21, 23, 24, 25, 26, 27, 28];

  const pickedNodes = [
    ...shuffleArr(outerCandidates).slice(0, 4),
    ...shuffleArr(diagCandidates).slice(0, 2),
  ];
  const events = shuffleArr(PARTY_EVENT_POOL);

  const map = {};
  pickedNodes.forEach((nodeId, idx) => {
    map[nodeId] = events[idx];
  });
  return map;
}

export const FINISH_POS = 99;
export const OFFBOARD_POS = -1;

let seqId = 1;
function nextId(prefix = 'y') {
  return `${prefix}_${Date.now().toString(36)}_${seqId++}`;
}

function addLog(state, text, type = 'info') {
  state.log.unshift({ id: nextId('log'), text, type, ts: Date.now() });
  if (state.log.length > 40) state.log.length = 40;
}

// Step forward 1 tile, knowing where the move originated and what node we just came from
function stepForwardOne(curNode, prevNode, isFirstStep) {
  if (curNode === OFFBOARD_POS) return 1;
  if (curNode === 0) return FINISH_POS;
  if (curNode === FINISH_POS) return FINISH_POS;

  // Shortcut branches ONLY when starting the move on a junction (5, 10, 22)
  if (isFirstStep) {
    if (curNode === 5) return 20;
    if (curNode === 10) return 25;
    if (curNode === 22) return 27;
  }

  // Passing through center (22) mid-move: continue straight along incoming diagonal
  if (curNode === 22) {
    return prevNode === 26 ? 27 : 23;
  }

  // Diagonal 1 continuation
  if (curNode === 20) return 21;
  if (curNode === 21) return 22;
  if (curNode === 23) return 24;
  if (curNode === 24) return 15;

  // Diagonal 2 continuation
  if (curNode === 25) return 26;
  if (curNode === 26) return 22;
  if (curNode === 27) return 28;
  if (curNode === 28) return 0;

  // Outer loop 1..19
  if (curNode === 19) return 0;
  return curNode + 1;
}

export function computeForwardMove(startPos, steps, initialPrev = OFFBOARD_POS) {
  let cur = startPos;
  let prev = initialPrev;
  const path = [];

  for (let i = 0; i < steps; i++) {
    const nxt = stepForwardOne(cur, prev, i === 0);
    prev = cur;
    cur = nxt;
    path.push(cur);
    if (cur === FINISH_POS) break;
  }
  return { dest: cur, prevNode: prev, path };
}

export function computeBackdoMove(curPos, prevNode = OFFBOARD_POS) {
  if (curPos === OFFBOARD_POS || curPos === FINISH_POS) {
    return null;
  }
  let dest;
  if (curPos === 1) {
    // Classic beloved Korean rule: 1 -> 0 (참먹이), so next forward move scores!
    dest = 0;
  } else if (curPos === 0) {
    dest = prevNode === 28 ? 28 : 19;
  } else if (curPos === 20) {
    dest = 5;
  } else if (curPos === 21) {
    dest = 20;
  } else if (curPos === 22) {
    dest = prevNode === 26 ? 26 : 21;
  } else if (curPos === 23) {
    dest = 22;
  } else if (curPos === 24) {
    dest = 23;
  } else if (curPos === 25) {
    dest = 10;
  } else if (curPos === 26) {
    dest = 25;
  } else if (curPos === 27) {
    dest = 22;
  } else if (curPos === 28) {
    dest = 27;
  } else if (curPos === 15) {
    dest = prevNode === 24 ? 24 : 14;
  } else {
    dest = curPos - 1;
  }

  return { dest, prevNode: curPos, path: [dest] };
}

// Realistic Korean Yut stick probability distribution (with Party Nak ~8%)
function rollYutOutcome(enableNak) {
  // Each stick has ~55% chance of flat side (배) in real wooden Yut
  // With Nak (~8% when enabled), remaining 92% distributed realistically:
  if (enableNak && Math.random() < 0.08) {
    return 'nak';
  }
  const r = Math.random();
  // Cumulative probabilities: Backdo ~7%, Do ~18%, Gae ~35%, Geol ~25%, Yut ~10%, Mo ~5%
  if (r < 0.07) return 'backdo';
  if (r < 0.25) return 'do';
  if (r < 0.60) return 'gae';
  if (r < 0.85) return 'geol';
  if (r < 0.95) return 'yut';
  return 'mo';
}

export function createInitialGameState(playerConfigs, options = {}) {
  const piecesPerPlayer = Number(options.piecesPerPlayer) === 3 ? 3 : 4;
  const partyMode = options.partyMode === true; // default false (정통 룰)
  const enableNak = partyMode ? options.enableNak !== false : false;
  const enableEvents = partyMode ? options.enableEvents !== false : false;

  const players = playerConfigs.map((cfg, idx) => ({
    id: cfg.id || `p_${idx + 1}`,
    name: (cfg.name || `플레이어 ${idx + 1}`).slice(0, 12),
    themeIndex: cfg.themeIndex ?? (idx % PLAYER_THEMES.length),
    isBot: Boolean(cfg.isBot),
    connected: cfg.connected ?? true,
    pieces: Array.from({ length: piecesPerPlayer }, (_, pi) => ({
      id: `${cfg.id || `p_${idx + 1}`}_m${pi + 1}`,
      index: pi,
      pos: OFFBOARD_POS, // -1 offboard, 0..28 on board, 99 finished
      prevNode: OFFBOARD_POS,
    })),
    stats: {
      throws: 0,
      captures: 0,
      yutMo: 0,
      naks: 0,
      events: 0,
    },
  }));

  const state = {
    partyMode,
    enableNak,
    enableEvents,
    partyTiles: enableEvents ? generateRandomPartyTiles() : {},
    piecesPerPlayer,
    players,
    turnIndex: 0,
    round: 1,
    phase: 'throw', // 'throw' | 'move' | 'finished'
    throwsLeft: 1,
    pendingRolls: [], // [{ id, resultId, steps, name }]
    winnerId: null,
    lastAction: null,
    log: [],
  };

  const ruleDesc = !partyMode
    ? '정통 룰'
    : enableNak && enableEvents
      ? '파티 룰: 낙·특수칸 ON'
      : enableNak
        ? '파티 룰: 낙 ON'
        : enableEvents
          ? '파티 룰: 특수칸 ON'
          : '파티 룰: 기본';

  addLog(
    state,
    `윷놀이 한마당 시작! (${ruleDesc} · 말 ${piecesPerPlayer}개 완주 승리)`,
    'system'
  );
  addLog(state, `▶ ${state.players[0].name}님부터 윷을 던집니다!`, 'turn');

  return state;
}

// Return all legal moves for active player given a pendingRollIndex
export function getLegalMoves(state, playerId, rollIndex = 0) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];
  const roll = state.pendingRolls[rollIndex];
  if (!roll) return [];

  const moves = [];
  const seenPositions = new Set();

  for (const piece of player.pieces) {
    if (piece.pos === FINISH_POS) continue;

    // For stacked pieces on the same tile or multiple offboard pieces, expose one representative move per group
    const groupKey = piece.pos === OFFBOARD_POS ? 'OFFBOARD' : `NODE_${piece.pos}`;
    if (seenPositions.has(groupKey)) continue;

    if (roll.steps === -1) {
      // Back-do only works on pieces already on the board
      if (piece.pos === OFFBOARD_POS) continue;
      seenPositions.add(groupKey);
      const res = computeBackdoMove(piece.pos, piece.prevNode);
      if (res) {
        moves.push({
          pieceId: piece.id,
          fromPos: piece.pos,
          dest: res.dest,
          path: res.path,
          prevNode: res.prevNode,
          stackSize: player.pieces.filter((x) => x.pos === piece.pos).length,
        });
      }
    } else if (roll.steps > 0) {
      seenPositions.add(groupKey);
      const res = computeForwardMove(piece.pos, roll.steps, piece.prevNode);
      moves.push({
        pieceId: piece.id,
        fromPos: piece.pos,
        dest: res.dest,
        path: res.path,
        prevNode: res.prevNode,
        stackSize: piece.pos === OFFBOARD_POS ? 1 : player.pieces.filter((x) => x.pos === piece.pos).length,
      });
    }
  }

  return moves;
}

function advanceTurn(state) {
  const prevIdx = state.turnIndex;
  state.turnIndex = (state.turnIndex + 1) % state.players.length;
  if (state.turnIndex <= prevIdx) state.round++;
  state.phase = 'throw';
  state.throwsLeft = 1;
  state.pendingRolls = [];
  const nxt = state.players[state.turnIndex];
  addLog(state, `▶ ${nxt.name}님의 차례입니다.`, 'turn');
}

export function throwYut(state, playerId) {
  if (state.phase === 'finished') {
    return { ok: false, error: '이미 종료된 경기입니다.' };
  }
  const active = state.players[state.turnIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, error: '내 차례에만 윷을 던질 수 있습니다.' };
  }
  if (state.throwsLeft <= 0) {
    return { ok: false, error: '더 던질 기회가 없습니다. 말을 이동해 주세요!' };
  }

  state.throwsLeft -= 1;
  active.stats.throws += 1;

  const useNak = typeof state.enableNak === 'boolean' ? state.enableNak : state.partyMode;
  const resultId = rollYutOutcome(useNak);
  const meta = YUT_RESULTS[resultId];

  // Generate 4 stick states (true = flat/배, false = round/등) matching resultId
  const sticks = [false, false, false, false];
  if (resultId === 'backdo') {
    sticks[3] = true; // Stick index 3 is always the marked 빽도 stick!
  } else if (resultId === 'do') {
    const pick = Math.floor(Math.random() * 3); // 0, 1, or 2 (not the 빽도 stick)
    sticks[pick] = true;
  } else if (resultId === 'gae') {
    const idxs = [0, 1, 2, 3].sort(() => Math.random() - 0.5).slice(0, 2);
    idxs.forEach((i) => (sticks[i] = true));
  } else if (resultId === 'geol') {
    const idxs = [0, 1, 2, 3].sort(() => Math.random() - 0.5).slice(0, 3);
    idxs.forEach((i) => (sticks[i] = true));
  } else if (resultId === 'yut') {
    sticks.fill(true);
  } else if (resultId === 'mo') {
    sticks.fill(false);
  } else if (resultId === 'nak') {
    sticks[0] = true;
    sticks[2] = true;
  }

  let autoMessage = null;

  if (resultId === 'nak') {
    active.stats.naks += 1;
    addLog(state, `아이고, 낙!! ${active.name}님의 윷가락이 멍석 밖으로 튕겨 나갔습니다!`, 'nak');
    autoMessage = '낙! (멍석 밖)';
  } else {
    if (meta.bonus) {
      state.throwsLeft += 1;
      active.stats.yutMo += 1;
      addLog(state, `${meta.name}이야!! ${active.name}님 (${meta.badge})`, 'yutmo');
    } else {
      addLog(state, `${active.name}님 → [${meta.name}] (${meta.badge})`, 'throw');
    }

    // Check if backdo has NO on-board pieces right now and no more throws left
    const hasOnBoard = active.pieces.some((p) => p.pos >= 0 && p.pos < FINISH_POS);
    if (resultId === 'backdo' && !hasOnBoard && state.pendingRolls.length === 0) {
      addLog(state, `판 위에 말이 없어 빽도가 무효 처리됩니다!`, 'info');
      autoMessage = '말이 없어 빽도 무효';
    } else {
      state.pendingRolls.push({
        id: nextId('roll'),
        resultId,
        name: meta.name,
        steps: meta.steps,
      });
    }
  }

  state.lastAction = {
    type: 'throw',
    playerId: active.id,
    resultId,
    resultName: meta.name,
    sticks,
    isNak: resultId === 'nak',
    autoMessage,
    ts: Date.now(),
  };

  // Determine next phase
  if (state.throwsLeft > 0) {
    state.phase = 'throw';
  } else if (state.pendingRolls.length > 0) {
    // Check if any pending roll actually has a legal move
    const anyLegal = state.pendingRolls.some((_, i) => getLegalMoves(state, active.id, i).length > 0);
    if (!anyLegal) {
      addLog(state, `이동 가능한 말이 없어 턴이 넘어갑니다.`, 'info');
      advanceTurn(state);
    } else {
      state.phase = 'move';
    }
  } else {
    advanceTurn(state);
  }

  return { ok: true, resultId, sticks };
}

function checkCapture(state, mover, destPos) {
  if (destPos < 0 || destPos >= FINISH_POS) return [];
  const captured = [];
  for (const opp of state.players) {
    if (opp.id === mover.id) continue;
    const victims = opp.pieces.filter((p) => p.pos === destPos);
    if (victims.length > 0) {
      victims.forEach((v) => {
        v.pos = OFFBOARD_POS;
        v.prevNode = OFFBOARD_POS;
      });
      captured.push({ playerId: opp.id, name: opp.name, count: victims.length });
    }
  }
  return captured;
}

function resolvePartyEvent(state, mover, movedGroup, destPos) {
  const useEvents = typeof state.enableEvents === 'boolean' ? state.enableEvents : state.partyMode;
  if (!useEvents) return null;
  const partyMap = state.partyTiles || PARTY_TILES;
  const tileEvent = partyMap[destPos];
  if (!tileEvent) return null;

  mover.stats.events += 1;
  let eventSummary = `${tileEvent.name}!`;

  if (tileEvent.id === 'makgeolli' || tileEvent.id === 'lantern') {
    state.throwsLeft += 1;
    addLog(state, `[${tileEvent.name}] ${mover.name}님 윷 한 번 더 던지기 획득!`, 'event');
    return { ...tileEvent, extraThrow: true, summary: `${tileEvent.name}! 한 번 더!` };
  }

  if (tileEvent.id === 'wind') {
    const rep = movedGroup[0];
    const fwd = computeForwardMove(rep.pos, 2, rep.prevNode);
    movedGroup.forEach((p) => {
      p.pos = fwd.dest;
      p.prevNode = fwd.prevNode;
    });
    addLog(state, `[순풍 질주] ${mover.name}님의 말이 +2칸 추가 전진!`, 'event');
    const cap = checkCapture(state, mover, fwd.dest);
    if (cap.length > 0) {
      mover.stats.captures += cap.reduce((a, b) => a + b.count, 0);
      state.throwsLeft += 1;
      addLog(state, `순풍 돌진으로 상대 말 잡기 성공! 한 번 더!`, 'capture');
    }
    return { ...tileEvent, newDest: fwd.dest, extraPath: fwd.path, summary: '순풍 +2칸!' };
  }

  if (tileEvent.id === 'frog') {
    const rep = movedGroup[0];
    let cur = rep.pos;
    let prev = rep.prevNode;
    const extraPath = [];
    for (let i = 0; i < 2; i++) {
      const b = computeBackdoMove(cur, prev);
      if (b) {
        cur = b.dest;
        prev = b.prevNode;
        extraPath.push(cur);
      }
    }
    movedGroup.forEach((p) => {
      p.pos = cur;
      p.prevNode = prev;
    });
    addLog(state, `[미끄덩 진흙] 앗! ${mover.name}님의 말이 -2칸 미끄러졌습니다!`, 'nak');
    return { ...tileEvent, newDest: cur, extraPath, summary: '미끄덩 -2칸!' };
  }

  if (tileEvent.id === 'goblin') {
    // Knock a leading opponent piece back 2 spaces
    const oppPieces = [];
    for (const opp of state.players) {
      if (opp.id === mover.id) continue;
      for (const pc of opp.pieces) {
        if (pc.pos >= 1 && pc.pos < FINISH_POS) {
          oppPieces.push({ opp, pc });
        }
      }
    }
    if (oppPieces.length > 0) {
      // Pick opponent piece closest to finish (highest pos heuristic)
      oppPieces.sort((a, b) => b.pc.pos - a.pc.pos);
      const target = oppPieces[0];
      const sameStack = target.opp.pieces.filter((p) => p.pos === target.pc.pos);
      let cur = target.pc.pos;
      let prev = target.pc.prevNode;
      for (let i = 0; i < 2; i++) {
        const b = computeBackdoMove(cur, prev);
        if (b) {
          cur = b.dest;
          prev = b.prevNode;
        }
      }
      sameStack.forEach((p) => {
        p.pos = cur;
        p.prevNode = prev;
      });
      addLog(state, `[도깨비 장난] ${target.opp.name}님의 말을 뒤로 2칸 튕겨냈습니다!`, 'event');
      return { ...tileEvent, summary: `도깨비! ${target.opp.name} -2칸!` };
    } else {
      state.throwsLeft += 1;
      addLog(state, `[도깨비 장난] 판에 상대 말이 없어 대신 윷 한 번 더!`, 'event');
      return { ...tileEvent, extraThrow: true, summary: '도깨비! 한 번 더!' };
    }
  }

  if (tileEvent.id === 'pouch') {
    const r = Math.random();
    if (r < 0.5) {
      state.throwsLeft += 1;
      addLog(state, `[복주머니] 대박! 윷 한 번 더 던지기 획득!`, 'event');
      return { ...tileEvent, extraThrow: true, summary: '복주머니! 한 번 더!' };
    } else {
      const rep = movedGroup[0];
      const fwd = computeForwardMove(rep.pos, 2, rep.prevNode);
      movedGroup.forEach((p) => {
        p.pos = fwd.dest;
        p.prevNode = fwd.prevNode;
      });
      addLog(state, `[복주머니] 행운의 +2칸 추가 이동!`, 'event');
      checkCapture(state, mover, fwd.dest);
      return { ...tileEvent, newDest: fwd.dest, extraPath: fwd.path, summary: '복주머니! +2칸!' };
    }
  }

  return null;
}

export function movePiece(state, playerId, rollIndex, pieceId) {
  if (state.phase === 'finished') {
    return { ok: false, error: '이미 종료된 경기입니다.' };
  }
  const active = state.players[state.turnIndex];
  if (!active || active.id !== playerId) {
    return { ok: false, error: '내 차례에만 말을 이동할 수 있습니다.' };
  }
  if (rollIndex < 0 || rollIndex >= state.pendingRolls.length) {
    return { ok: false, error: '유효하지 않은 윷 결과입니다.' };
  }

  const legal = getLegalMoves(state, playerId, rollIndex);
  const chosen = legal.find((m) => m.pieceId === pieceId);
  if (!chosen) {
    return { ok: false, error: '해당 말로 이동할 수 없습니다.' };
  }

  const roll = state.pendingRolls.splice(rollIndex, 1)[0];

  // Collect all pieces in this stack (if already on board, move entire stack together!)
  let movingGroup;
  if (chosen.fromPos === OFFBOARD_POS) {
    movingGroup = [active.pieces.find((p) => p.id === chosen.pieceId)];
  } else {
    movingGroup = active.pieces.filter((p) => p.pos === chosen.fromPos);
  }

  const existingAlliesAtDest =
    chosen.dest >= 0 && chosen.dest < FINISH_POS
      ? active.pieces.filter((p) => p.pos === chosen.dest).length
      : 0;

  // Move group to destination
  movingGroup.forEach((p) => {
    p.pos = chosen.dest;
    p.prevNode = chosen.prevNode;
  });

  let stacked = false;
  if (existingAlliesAtDest > 0) {
    stacked = true;
    const newCount = existingAlliesAtDest + movingGroup.length;
    addLog(state, `업기 성공! ${active.name}님의 말 ${newCount}개가 합체했습니다!`, 'stack');
  }

  // Check capture
  const captured = checkCapture(state, active, chosen.dest);
  let capturedBonus = false;
  if (captured.length > 0) {
    const totalCap = captured.reduce((a, b) => a + b.count, 0);
    active.stats.captures += totalCap;
    const capNames = captured.map((c) => `${c.name}(${c.count}개)`).join(', ');
    // Capture grants bonus throw!
    state.throwsLeft += 1;
    capturedBonus = true;
    addLog(state, `잡았다!! ${active.name}님이 ${capNames} 말을 잡았습니다! (+1번 더 던지기!)`, 'capture');
  }

  if (chosen.dest === FINISH_POS) {
    const scored = movingGroup.length;
    const totalDone = active.pieces.filter((p) => p.pos === FINISH_POS).length;
    addLog(
      state,
      `골인! ${active.name}님의 말 ${scored}개 완주! (${totalDone}/${state.piecesPerPlayer})`,
      'goal'
    );
  }

  // Check victory BEFORE triggering tile event
  let partyEvent = null;
  const allFinished = active.pieces.every((p) => p.pos === FINISH_POS);
  if (allFinished) {
    state.phase = 'finished';
    state.winnerId = active.id;
    addLog(state, `경축!! ${active.name}님이 모든 말을 완주시켜 우승했습니다!!`, 'victory');
  } else if (chosen.dest >= 0 && chosen.dest < FINISH_POS) {
    partyEvent = resolvePartyEvent(state, active, movingGroup, chosen.dest);
    // Check if party event pushed the last piece over the finish line!
    if (active.pieces.every((p) => p.pos === FINISH_POS)) {
      state.phase = 'finished';
      state.winnerId = active.id;
      addLog(state, `경축!! ${active.name}님이 특수 칸 보너스로 완주 우승했습니다!!`, 'victory');
    }
  }

  state.lastAction = {
    type: 'move',
    playerId: active.id,
    themeIndex: active.themeIndex,
    rollName: roll.name,
    fromPos: chosen.fromPos,
    path: chosen.path,
    dest: movingGroup[0].pos,
    stackSize: movingGroup.length,
    stacked,
    captured,
    capturedBonus,
    partyEvent,
    ts: Date.now(),
  };

  if (state.phase === 'finished') {
    return { ok: true };
  }

  // Clean out unusable back-do rolls if no pieces remain on board and no throws left
  if (state.throwsLeft > 0) {
    state.phase = 'throw';
  } else if (state.pendingRolls.length > 0) {
    const anyLegal = state.pendingRolls.some((_, i) => getLegalMoves(state, active.id, i).length > 0);
    if (!anyLegal) {
      addLog(state, `남은 빽도로 움직일 말이 없어 턴을 마칩니다.`, 'info');
      advanceTurn(state);
    } else {
      state.phase = 'move';
    }
  } else {
    advanceTurn(state);
  }

  return { ok: true };
}

// Heuristic distance-to-finish for AI evaluation
function approxStepsToFinish(pos) {
  if (pos === FINISH_POS) return 0;
  if (pos === 0) return 1;
  if (pos === OFFBOARD_POS) return 21;
  if (pos === 28) return 2;
  if (pos === 27) return 3;
  if (pos === 22) return 4;
  if (pos === 26) return 5;
  if (pos === 25) return 6;
  if (pos === 24) return 7;
  if (pos === 23) return 8;
  if (pos === 21) return 6;
  if (pos === 20) return 7;
  return 21 - pos;
}

// Smart AI Bot Move Selector
export function decideBotMove(state, botId) {
  if (state.phase !== 'move') return null;
  const bot = state.players[state.turnIndex];
  if (!bot || bot.id !== botId) return null;

  let best = null;
  let bestScore = -Infinity;

  state.pendingRolls.forEach((roll, rIdx) => {
    const legal = getLegalMoves(state, botId, rIdx);
    for (const m of legal) {
      let score = 0;

      // 1. Finishing a piece (especially a stack!) is top priority
      if (m.dest === FINISH_POS) {
        score += 120 * m.stackSize;
      }

      // 2. Capturing opponent pieces (huge priority + extra throw!)
      let capCount = 0;
      if (m.dest >= 0 && m.dest < FINISH_POS) {
        for (const opp of state.players) {
          if (opp.id === botId) continue;
          capCount += opp.pieces.filter((p) => p.pos === m.dest).length;
        }
      }
      score += capCount * 85;

      // 3. Landing on shortcut junctions (5, 10, 22)
      if (m.dest === 22) score += 38;
      if (m.dest === 5 || m.dest === 10) score += 28;
      if (m.dest === 0) score += 45; // 1 step from finish!

      // 4. Stacking own pieces (good, though risky if opponents are right behind)
      const alliesHere =
        m.dest >= 0 && m.dest < FINISH_POS
          ? bot.pieces.filter((p) => p.pos === m.dest).length
          : 0;
      if (alliesHere > 0 && m.fromPos !== m.dest) {
        score += 24;
      }

      // 5. Party event tile awareness
      const partyMap = state.partyTiles || PARTY_TILES;
      const useEvents = typeof state.enableEvents === 'boolean' ? state.enableEvents : state.partyMode;
      if (useEvents && partyMap[m.dest]) {
        const ev = partyMap[m.dest].id;
        if (ev === 'frog') score -= 28;
        else score += 26;
      }

      // 6. Progress toward finish
      const beforeDist = approxStepsToFinish(m.fromPos);
      const afterDist = approxStepsToFinish(m.dest);
      score += (beforeDist - afterDist) * 5;

      // Slight preference to bring a 2nd piece onto the board if only 0-1 on board
      const onBoard = bot.pieces.filter((p) => p.pos >= 0 && p.pos < FINISH_POS).length;
      if (m.fromPos === OFFBOARD_POS && onBoard < 2) score += 10;

      score += Math.random() * 4;
      if (score > bestScore) {
        bestScore = score;
        best = { rollIndex: rIdx, pieceId: m.pieceId };
      }
    }
  });

  return best;
}
