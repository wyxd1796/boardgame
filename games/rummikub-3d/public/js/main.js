/**
 * Rummikub 3D Main Controller (Enhanced UX Edition)
 * Connects Lobby (Solo / Local / Online), Three.js 3D tabletop, transactional turn drafting,
 * fluid drag-and-drop (Rack -> 3D board & rack reordering), auto-cluster meld sorting,
 * smart 3D drop/Joker-swap highlights, 1-click hint apply, 30pt progress gauge, and hotkeys.
 */

import {
  COLOR_META,
  INITIAL_MELD_MIN,
  RuleError,
  applyCommand,
  canonicalizeMeldTiles,
  cloneBoard,
  computeDraftInitialMeldPoints,
  createGame,
  evaluateSmartMeldInsert,
  findRackClusters,
  getPlayerView,
  sortRackTiles,
  validateMeld,
  validateTurnCommit,
} from './engine.js';
import { chooseAICommand } from './ai.js';
import { RummikubScene3D } from './scene3d.js';
import { MultiplayerClient } from './network.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);

const app = {
  mode: 'solo', // 'solo' | 'local' | 'online'
  scene: null,
  net: null,

  // Local / Solo authoritative state
  localState: null,
  localPrivacy: true,
  lastSoloConfig: null,
  lastLocalConfig: null,
  aiTimer: null,

  // Current rendered player view
  view: null,
  viewerId: null,
  lastTurnKey: null,

  // Transactional Turn Draft State (for current active human player)
  draftBoard: [],
  draftRack: [],
  draftNewTileIds: new Set(),
  undoStack: [],
  sortMode: 'smart', // 'smart' | 'run' | 'group' | 'manual'

  // Selection & Smart Assist State
  selectedRackIds: [],
  selectedBoardTile: null, // { meldIndex, tileIndex, tileId }
  lastDrawnTileId: null,
  chatOpen: false,

  // Pointer Drag-and-Drop State
  drag: null, // { tileIds, tiles, startX, startY, active, hoverHit, reorderTargetId }

  // Turn Timer
  turnTimerInterval: null,
  turnRemainingSec: 0,
  turnTotalSec: 0,

  // Toast timer
  toastTimer: null,

  // Online Room info
  onlineRoom: null,
};

// ==================== INIT ====================

function init() {
  app.scene = new RummikubScene3D($('canvas-container'), {
    onBoardTileClick: handleBoardTileClick,
    onMeldSlotClick: handleMeldSlotClick,
    onEmptyFeltClick: handleEmptyFeltClick,
    onDrawPoolClick: handleDrawPoolClick,
    onHoverChange: handleHoverChange,
  });

  renderLobbyBackdropDemo();
  setupLobbyUI();
  setupHUDControls();
  setupKeyboardShortcuts();
  setupGlobalDragListeners();
  setupOnlineNetwork();
}

function renderLobbyBackdropDemo() {
  const demoBoard = [
    {
      id: 'demo_1',
      tiles: [
        { id: 'd1', color: 'red', number: 10, isJoker: false },
        { id: 'd2', color: 'red', number: 11, isJoker: false },
        { id: 'd3', color: 'red', number: 12, isJoker: false },
        { id: 'd4', color: 'red', number: 13, isJoker: false },
      ],
    },
    {
      id: 'demo_2',
      tiles: [
        { id: 'd5', color: 'blue', number: 7, isJoker: false },
        { id: 'd6', color: 'orange', number: 7, isJoker: false },
        { id: 'd7', color: 'black', number: 7, isJoker: false },
        { id: 'd8', color: 'red', number: 0, isJoker: true, jokerVariant: 'red' },
      ],
    },
    {
      id: 'demo_3',
      tiles: [
        { id: 'd9', color: 'blue', number: 3, isJoker: false },
        { id: 'd10', color: 'blue', number: 4, isJoker: false },
        { id: 'd11', color: 'blue', number: 5, isJoker: false },
      ],
    },
  ];
  app.scene.syncState({
    board: demoBoard,
    poolCount: 54,
    players: [
      { id: 'p0', name: '나', tileCount: 14, hasInitialMeld: true },
      { id: 'p1', name: '에프라임 AI', tileCount: 11, hasInitialMeld: true },
      { id: 'p2', name: '마스터 루미 AI', tileCount: 9, hasInitialMeld: true },
    ],
    viewerId: 'p0',
    currentPlayerId: 'p0',
    canInteractBoard: false,
  });
}

// ==================== LOBBY UI ====================

function setupLobbyUI() {
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const m = btn.dataset.mode;
      app.mode = m;
      $('panel-solo').classList.toggle('hidden', m !== 'solo');
      $('panel-local').classList.toggle('hidden', m !== 'local');
      $('panel-online').classList.toggle('hidden', m !== 'online');
    });
  });

  const wirePills = (containerId, onChange) => {
    const group = $(containerId);
    if (!group) return;
    group.querySelectorAll('.pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        group.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        onChange?.(btn.dataset.val);
      });
    });
  };

  wirePills('solo-count-pills');
  wirePills('solo-diff-pills');
  wirePills('local-count-pills', (val) => renderLocalNameInputs(Number(val)));
  renderLocalNameInputs(2);

  $('btn-start-solo').addEventListener('click', () => {
    const name = $('solo-name').value.trim() || '나 (타일 마스터)';
    const count = Number(document.querySelector('#solo-count-pills .pill-btn.active')?.dataset.val || 3);
    const diff = document.querySelector('#solo-diff-pills .pill-btn.active')?.dataset.val || 'medium';
    const timer = Number($('solo-timer').value) || 0;
    startSoloGame({ name, count, diff, timer });
  });

  $('btn-start-local').addEventListener('click', () => {
    const count = Number(document.querySelector('#local-count-pills .pill-btn.active')?.dataset.val || 2);
    const privacy = $('local-privacy').value === 'on';
    const names = [];
    for (let i = 0; i < count; i++) {
      const inp = $(`local-pname-${i}`);
      names.push((inp?.value || '').trim() || `플레이어 ${i + 1}`);
    }
    startLocalGame({ names, privacy });
  });

  $('btn-create-room').addEventListener('click', async () => {
    const name = $('online-name').value.trim() || '방장';
    const maxP = Number($('online-max-players').value) || 4;
    const timer = Number($('online-timer').value) || 0;
    showToast('온라인 방을 생성하는 중...');
    await app.net.createRoom(name, maxP, timer);
  });

  $('btn-join-room').addEventListener('click', async () => {
    const code = $('join-code-input').value.trim().toUpperCase();
    const name = $('online-name').value.trim() || '참가자';
    if (code.length < 4) {
      showToast('4자리 방 코드를 입력해주세요.');
      return;
    }
    showToast(`방 [${code}]에 입장하는 중...`);
    await app.net.joinRoom(code, name);
  });

  $('btn-copy-code').addEventListener('click', () => {
    if (!app.onlineRoom?.code) return;
    navigator.clipboard?.writeText(app.onlineRoom.code).catch(() => {});
    showToast(`방 코드 [${app.onlineRoom.code}]가 복사되었습니다!`);
  });

  $('btn-leave-room').addEventListener('click', async () => {
    await app.net.leaveRoom();
    app.onlineRoom = null;
    $('online-room-view').classList.add('hidden');
    $('online-connect-view').classList.remove('hidden');
  });

  $('btn-add-ai').addEventListener('click', () => {
    const lvl = $('room-ai-level').value || 'medium';
    app.net.addAI(lvl);
  });

  $('btn-start-online').addEventListener('click', () => {
    app.net.startGame();
  });
}

function renderLocalNameInputs(count) {
  const box = $('local-names-box');
  box.innerHTML = '';
  const grid = document.createElement('div');
  grid.style.display = 'grid';
  grid.style.gridTemplateColumns = '1fr 1fr';
  grid.style.gap = '8px';
  for (let i = 0; i < count; i++) {
    const inp = document.createElement('input');
    inp.id = `local-pname-${i}`;
    inp.type = 'text';
    inp.maxLength = 14;
    inp.value = `플레이어 ${i + 1}`;
    inp.placeholder = `플레이어 ${i + 1} 이름`;
    grid.appendChild(inp);
  }
  box.appendChild(grid);
}

// ==================== ONLINE NETWORK ====================

function setupOnlineNetwork() {
  app.net = new MultiplayerClient({
    onRoomUpdate: (room, myId) => {
      app.onlineRoom = room;
      app.viewerId = myId;
      $('online-connect-view').classList.add('hidden');
      $('online-room-view').classList.remove('hidden');
      $('room-code-display').textContent = room.code;

      const list = $('room-seat-list');
      list.innerHTML = '';
      const isHost = room.hostId === myId;
      room.seats.forEach((s) => {
        const row = document.createElement('div');
        row.className = 'seat-row';
        const tag = s.id === room.hostId ? '👑 방장' : s.isAI ? `🤖 AI (${s.aiLevel})` : '👤 참가자';
        row.innerHTML = `<span>${escapeHtml(s.name)}</span><span style="color:var(--muted); font-size:12px;">${tag}</span>`;
        if (isHost && s.isAI) {
          const rmBtn = document.createElement('button');
          rmBtn.className = 'btn btn-sm btn-danger';
          rmBtn.textContent = '제거';
          rmBtn.onclick = () => app.net.removeAI(s.id);
          row.appendChild(rmBtn);
        }
        list.appendChild(row);
      });

      $('room-host-controls').classList.toggle('hidden', !isHost);
    },

    onGameState: (view, events) => {
      app.mode = 'online';
      enterGameUI();
      applyIncomingView(view, events, app.net.playerId);
    },

    onError: (msg) => {
      sfx.invalidBuzz();
      showToast(msg);
    },

    onChat: (msg) => appendChatMessage(msg.senderName, msg.text),
    onEmoji: (msg) => spawnFloatingEmoji(msg.emoji, msg.senderName),

    onClose: () => {
      app.onlineRoom = null;
      $('online-room-view').classList.add('hidden');
      $('online-connect-view').classList.remove('hidden');
    },
  });
}

// ==================== GAME LIFECYCLE ====================

function startSoloGame(cfg) {
  clearTimers();
  app.mode = 'solo';
  app.lastSoloConfig = cfg;
  const aiNames = ['에프라임 AI', '마스터 루미 AI', '타일 장인 AI'];
  const seats = [{ id: 'human_0', name: cfg.name, isAI: false }];
  for (let i = 1; i < cfg.count; i++) {
    seats.push({
      id: `ai_${i}`,
      name: aiNames[(i - 1) % aiNames.length],
      isAI: true,
      aiLevel: cfg.diff,
    });
  }
  app.localState = createGame(seats, 0, { turnTimeLimitSec: cfg.timer });
  app.viewerId = 'human_0';
  clearChat();
  appendSystemMessage(`솔로 루미큐브 3D 시작! (${cfg.count}인 · AI ${cfg.diff})`);
  enterGameUI();
  applyIncomingView(getPlayerView(app.localState, app.viewerId), [], app.viewerId);
  scheduleLocalAIIfNeeded();
}

function startLocalGame(cfg) {
  clearTimers();
  app.mode = 'local';
  app.lastLocalConfig = cfg;
  app.localPrivacy = cfg.privacy;
  const seats = cfg.names.map((n, idx) => ({ id: `local_${idx}`, name: n, isAI: false }));
  app.localState = createGame(seats, 0);
  app.viewerId = seats[0].id;
  clearChat();
  appendSystemMessage(`로컬 멀티 루미큐브 3D 시작! (${seats.length}인)`);
  enterGameUI();
  applyIncomingView(getPlayerView(app.localState, app.viewerId), [], app.viewerId);
}

function enterGameUI() {
  $('lobby-overlay').classList.add('hidden');
  $('victory-modal').classList.add('hidden');
  $('hud-layer').classList.remove('hidden');

  // Keep screen clean: show chat toggle only in Online mode
  const isOnline = app.mode === 'online';
  $('btn-toggle-chat').classList.toggle('hidden', !isOnline);
  app.chatOpen = false;
  $('chat-panel').classList.add('hidden');

  app.scene.setCameraPreset('tabletop');
}

async function returnToLobby() {
  clearTimers();
  cancelDrag();
  if (app.mode === 'online' && app.net) {
    await app.net.leaveRoom();
    app.onlineRoom = null;
    $('online-room-view').classList.add('hidden');
    $('online-connect-view').classList.remove('hidden');
  }
  app.localState = null;
  app.view = null;
  $('hud-layer').classList.add('hidden');
  $('victory-modal').classList.add('hidden');
  $('privacy-curtain').classList.add('hidden');
  $('board-tile-toolbar').classList.add('hidden');
  $('turn-timer-bar-wrap').classList.add('hidden');
  $('lobby-overlay').classList.remove('hidden');
  renderLobbyBackdropDemo();
}

function clearTimers() {
  if (app.aiTimer) {
    clearTimeout(app.aiTimer);
    app.aiTimer = null;
  }
  if (app.turnTimerInterval) {
    clearInterval(app.turnTimerInterval);
    app.turnTimerInterval = null;
  }
}

function scheduleLocalAIIfNeeded() {
  if (app.mode !== 'solo' || !app.localState || app.localState.phase !== 'PLAYING') return;
  const active = app.localState.players[app.localState.currentPlayerIndex];
  if (!active || !active.isAI) return;

  if (app.aiTimer) clearTimeout(app.aiTimer);
  app.aiTimer = setTimeout(() => {
    app.aiTimer = null;
    if (!app.localState || app.localState.phase !== 'PLAYING') return;
    const cur = app.localState.players[app.localState.currentPlayerIndex];
    if (!cur || !cur.isAI) return;

    try {
      const aiView = getPlayerView(app.localState, cur.id);
      const cmd = chooseAICommand(aiView, cur.id, cur.aiLevel || 'medium');
      const res = applyCommand(app.localState, cmd);
      applyIncomingView(getPlayerView(app.localState, app.viewerId), res.events, app.viewerId);
      scheduleLocalAIIfNeeded();
    } catch (err) {
      console.error('[Local AI Error]', err);
      const fb = applyCommand(app.localState, { type: 'DRAW_TILE', playerId: cur.id });
      applyIncomingView(getPlayerView(app.localState, app.viewerId), fb.events, app.viewerId);
      scheduleLocalAIIfNeeded();
    }
  }, 950);
}

// ==================== STATE SYNC & DRAFT INITIALIZATION ====================

function applyIncomingView(view, events, viewerId) {
  app.view = view;
  app.viewerId = viewerId;
  cancelDrag();

  app.lastDrawnTileId = null;
  for (const ev of events || []) {
    if (ev.type === 'TILES_PLACED') {
      sfx.turnCommit();
      const extra = ev.wasInitial ? ` (최초 등록 ${ev.initialMeldScore}점!)` : '';
      appendSystemMessage(`${ev.playerName}님이 타일 ${ev.count}개를 등록했습니다${extra}`);
      if (ev.playerId !== viewerId) {
        showToast(`${ev.playerName}: 타일 ${ev.count}개 배치${extra}`);
      }
    } else if (ev.type === 'TILE_DRAWN') {
      sfx.tileDraw();
      appendSystemMessage(`${ev.playerName}님이 타일 1장을 뽑았습니다.`);
      if (ev.playerId === viewerId && ev.tileId) {
        app.lastDrawnTileId = ev.tileId;
      }
    } else if (ev.type === 'TURN_PASSED') {
      appendSystemMessage(`${ev.playerName}님이 패스했습니다. (더미 소진)`);
    } else if (ev.type === 'GAME_OVER') {
      sfx.victoryFanfare();
    }
  }

  app.scene.animateEvents(events, view.players, viewerId);

  const turnKey = `${view.turnNumber}_${view.currentPlayerId}_${view.phase}`;
  const isNewTurn = turnKey !== app.lastTurnKey;
  app.lastTurnKey = turnKey;

  resetDraftFromView();

  if (isNewTurn && view.phase === 'PLAYING' && view.currentPlayerId === viewerId) {
    sfx.turnChime();
  }

  setupTurnTimer(view, isNewTurn);
  renderAll();

  if (view.phase === 'FINISHED') {
    clearTimers();
    showVictoryModal(view);
  }
}

function resetDraftFromView() {
  if (!app.view) return;
  app.draftBoard = cloneBoard(app.view.board);
  const me = app.view.players.find((p) => p.id === app.viewerId);
  const mode = app.sortMode === 'manual' ? 'smart' : app.sortMode;
  app.draftRack = me && me.rack ? sortRackTiles(me.rack, mode) : [];
  app.draftNewTileIds = new Set();
  app.undoStack = [];
  app.selectedRackIds = [];
  app.selectedBoardTile = null;
}

function pushUndoSnapshot() {
  app.undoStack.push({
    board: cloneBoard(app.draftBoard),
    rack: app.draftRack.map((t) => ({ ...t })),
    newIds: new Set(app.draftNewTileIds),
  });
  if (app.undoStack.length > 50) app.undoStack.shift();
}

function isMyTurn() {
  return (
    app.view &&
    app.view.phase === 'PLAYING' &&
    app.view.currentPlayerId === app.viewerId
  );
}

function getMe() {
  return app.view?.players?.find((p) => p.id === app.viewerId) || null;
}

function setupTurnTimer(view, isNewTurn) {
  const pill = $('hud-timer-pill');
  const barWrap = $('turn-timer-bar-wrap');
  const barFill = $('turn-timer-bar-fill');

  if (app.turnTimerInterval) {
    clearInterval(app.turnTimerInterval);
    app.turnTimerInterval = null;
  }
  const limit = view.turnTimeLimitSec || 0;
  if (!limit || view.phase !== 'PLAYING') {
    pill.classList.add('hidden');
    barWrap.classList.add('hidden');
    return;
  }

  if (isNewTurn) {
    app.turnRemainingSec = limit;
    app.turnTotalSec = limit;
  }
  pill.classList.remove('hidden');
  barWrap.classList.remove('hidden');

  const updateVisuals = () => {
    const pct = Math.max(0, Math.min(100, (app.turnRemainingSec / (app.turnTotalSec || 1)) * 100));
    const urgent = app.turnRemainingSec <= 15;
    pill.textContent = `⏱ ${app.turnRemainingSec}s`;
    pill.classList.toggle('urgent', urgent);
    barFill.style.width = `${pct}%`;
    barFill.classList.toggle('urgent', urgent);
  };
  updateVisuals();

  app.turnTimerInterval = setInterval(() => {
    app.turnRemainingSec = Math.max(0, app.turnRemainingSec - 1);
    updateVisuals();
    if (app.turnRemainingSec === 0) {
      clearInterval(app.turnTimerInterval);
      app.turnTimerInterval = null;
      if (isMyTurn()) {
        showToast('시간 초과! 타일을 1장 뽑고 차례를 넘깁니다.');
        submitCommand({ type: 'DRAW_TILE' });
      }
    }
  }, 1000);
}

// ==================== SMART TARGET ANALYSIS ====================

/**
 * Compute which existing 3D melds can legally accept the currently selected/dragged tiles
 * (via direct merge, auto run-split, or one-tap Joker swap!).
 */
function computeSmartTargetMap(incomingTiles, ignoreMeldIndex = -1) {
  const map = new Map();
  if (!isMyTurn() || !incomingTiles || incomingTiles.length === 0) return map;

  const me = getMe();
  const mustProtectOld = me && !me.hasInitialMeld;

  app.draftBoard.forEach((meld, mIdx) => {
    if (mIdx === ignoreMeldIndex) return;
    if (mustProtectOld && meld.tiles.some((t) => !app.draftNewTileIds.has(t.id))) {
      return;
    }
    const res = evaluateSmartMeldInsert(meld.tiles, incomingTiles, 'end');
    if (res.ok) {
      map.set(mIdx, res.kind); // 'merge' | 'split' | 'jokerSwap'
    }
  });
  return map;
}

// ==================== DRAFT INTERACTIONS (CLICK + DRAG-DROP + JOKER SWAP) ====================

function handleRackTileClick(tileId) {
  if (!isMyTurn()) {
    showToast('내 차례가 되면 타일을 놓을 수 있어요.');
    return;
  }

  app.selectedBoardTile = null;

  const idx = app.selectedRackIds.indexOf(tileId);
  if (idx >= 0) {
    app.selectedRackIds.splice(idx, 1);
    sfx.hoverTick();
  } else {
    app.selectedRackIds.push(tileId);
    sfx.tilePickup();
  }
  renderAll();
}

/**
 * Double-clicking a rack tile performs instant 1-tap smart play:
 * 1) If it fits directly into an existing 3D meld (or swaps a Joker), snaps it right in!
 * 2) Otherwise if it belongs to a complete cluster meld in your hand, drops that whole meld onto the 3D table!
 */
function handleRackTileDblClick(tileId) {
  if (!isMyTurn()) return;
  const tile = app.draftRack.find((t) => t.id === tileId);
  if (!tile) return;

  // 1. Try instant snap onto an existing 3D meld
  const targets = computeSmartTargetMap([tile]);
  if (targets.size > 0) {
    const [targetMeldIdx] = targets.keys();
    insertRackTileIdsIntoMeld([tileId], targetMeldIdx, 'end');
    return;
  }

  // 2. Try instant drop of its full valid cluster meld from rack
  const { melds } = findRackClusters(app.draftRack);
  const found = melds.find((m) => m.tiles.some((t) => t.id === tileId));
  if (found) {
    placeTileIdsAsNewMeld(found.tiles.map((t) => t.id));
    showToast(`✨ ${found.kind === 'run' ? '런' : '그룹'} (${found.value}점) 바로 배치 완료!`);
  }
}

function placeTileIdsAsNewMeld(tileIds) {
  if (!isMyTurn() || !tileIds || tileIds.length === 0) return;

  pushUndoSnapshot();
  const pickedTiles = [];
  for (const id of tileIds) {
    const idx = app.draftRack.findIndex((t) => t.id === id);
    if (idx >= 0) {
      pickedTiles.push(app.draftRack.splice(idx, 1)[0]);
      app.draftNewTileIds.add(id);
    }
  }
  if (pickedTiles.length === 0) return;

  const ordered = canonicalizeMeldTiles(pickedTiles);
  app.draftBoard.push({
    id: `m_draft_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    tiles: ordered,
  });

  app.selectedRackIds = [];
  app.selectedBoardTile = null;
  sfx.tileClack();
  renderAll();
}

function placeSelectedRackAsNewMeld() {
  placeTileIdsAsNewMeld([...app.selectedRackIds]);
}

function handleEmptyFeltClick() {
  if (!isMyTurn()) return;

  if (app.selectedRackIds.length > 0) {
    placeSelectedRackAsNewMeld();
    return;
  }

  if (app.selectedBoardTile) {
    moveSelectedBoardTileToNewMeld();
  }
}

/**
 * Drop/insert a list of rack tileIds into a specific 3D meld with smart Joker swap & auto run-splitting!
 */
function insertRackTileIdsIntoMeld(tileIds, meldIndex, side = 'end') {
  if (!isMyTurn() || !tileIds || tileIds.length === 0) return false;
  const targetMeld = app.draftBoard[meldIndex];
  if (!targetMeld) return false;

  const me = getMe();
  const targetHasOldTile = targetMeld.tiles.some((t) => !app.draftNewTileIds.has(t.id));
  if (me && !me.hasInitialMeld && targetHasOldTile) {
    sfx.invalidBuzz();
    showToast('최초 등록(30점) 전에는 기존 테이블 조합에 타일을 붙일 수 없습니다. 빈 펠트에 새 조합을 놓으세요.');
    return false;
  }

  const incoming = tileIds
    .map((id) => app.draftRack.find((t) => t.id === id))
    .filter(Boolean);
  if (incoming.length === 0) return false;

  pushUndoSnapshot();
  for (const t of incoming) {
    const idx = app.draftRack.findIndex((r) => r.id === t.id);
    if (idx >= 0) app.draftRack.splice(idx, 1);
    app.draftNewTileIds.add(t.id);
  }

  const smart = evaluateSmartMeldInsert(targetMeld.tiles, incoming, side);

  if (smart.ok && smart.kind === 'jokerSwap') {
    // Replace Joker in targetMeld and place freed Joker onto table already lifted for immediate reuse!
    targetMeld.tiles = smart.updatedMeldTiles;
    const newMeldIdx = app.draftBoard.length;
    app.draftBoard.push({
      id: `m_draft_joker_${Date.now()}`,
      tiles: [smart.freedJoker],
    });
    app.selectedRackIds = [];
    app.selectedBoardTile = {
      meldIndex: newMeldIdx,
      tileIndex: 0,
      tileId: smart.freedJoker.id,
    };
    sfx.turnCommit();
    showToast('🃏 조커 교체 완료! 회수된 조커를 합칠 3D 조합을 클릭하세요.');
    renderAll();
    return true;
  }

  if (smart.ok && smart.kind === 'split') {
    targetMeld.tiles = smart.melds[0];
    app.draftBoard.splice(meldIndex + 1, 0, {
      id: `m_draft_split_${Date.now()}`,
      tiles: smart.melds[1],
    });
    app.selectedRackIds = [];
    app.selectedBoardTile = null;
    sfx.turnCommit();
    showToast('✂️ 긴 런을 자동으로 분리해 삽입했습니다!');
    renderAll();
    return true;
  }

  // Standard merge (or manual staging append)
  const merged =
    smart.ok && smart.kind === 'merge'
      ? smart.melds[0]
      : side === 'start'
        ? [...incoming, ...targetMeld.tiles]
        : [...targetMeld.tiles, ...incoming];
  targetMeld.tiles = canonicalizeMeldTiles(merged);
  app.selectedRackIds = [];
  app.selectedBoardTile = null;
  sfx.tileClack();
  renderAll();
  return true;
}

function handleMeldSlotClick(meldIndex, side = 'end') {
  if (!isMyTurn()) return;
  const targetMeld = app.draftBoard[meldIndex];
  if (!targetMeld) return;

  if (app.selectedRackIds.length > 0) {
    insertRackTileIdsIntoMeld([...app.selectedRackIds], meldIndex, side);
    return;
  }

  if (app.selectedBoardTile) {
    const src = app.selectedBoardTile;
    if (src.meldIndex === meldIndex) {
      app.selectedBoardTile = null;
      renderAll();
      return;
    }

    const srcMeld = app.draftBoard[src.meldIndex];
    if (!srcMeld || !srcMeld.tiles[src.tileIndex]) {
      app.selectedBoardTile = null;
      renderAll();
      return;
    }

    const movedTile = srcMeld.tiles[src.tileIndex];
    const smart = evaluateSmartMeldInsert(targetMeld.tiles, [movedTile], side);

    pushUndoSnapshot();
    srcMeld.tiles.splice(src.tileIndex, 1);

    if (smart.ok && smart.kind === 'jokerSwap') {
      targetMeld.tiles = smart.updatedMeldTiles;
      if (srcMeld.tiles.length === 0) {
        app.draftBoard.splice(src.meldIndex, 1);
      } else {
        srcMeld.tiles = canonicalizeMeldTiles(srcMeld.tiles);
      }
      const jMeldIdx = app.draftBoard.length;
      app.draftBoard.push({ id: `m_draft_joker_${Date.now()}`, tiles: [smart.freedJoker] });
      app.selectedBoardTile = { meldIndex: jMeldIdx, tileIndex: 0, tileId: smart.freedJoker.id };
      sfx.turnCommit();
      showToast('🃏 조커 교체 완료! 회수된 조커를 배치할 조합을 클릭하세요.');
      renderAll();
      return;
    }

    if (smart.ok && smart.kind === 'split') {
      targetMeld.tiles = smart.melds[0];
      app.draftBoard.splice(meldIndex + 1, 0, {
        id: `m_draft_split_${Date.now()}`,
        tiles: smart.melds[1],
      });
    } else {
      const merged =
        smart.ok && smart.kind === 'merge'
          ? smart.melds[0]
          : side === 'start'
            ? [movedTile, ...targetMeld.tiles]
            : [...targetMeld.tiles, movedTile];
      targetMeld.tiles = canonicalizeMeldTiles(merged);
    }

    if (srcMeld.tiles.length === 0) {
      const rmIdx = app.draftBoard.indexOf(srcMeld);
      if (rmIdx >= 0) app.draftBoard.splice(rmIdx, 1);
    } else {
      srcMeld.tiles = canonicalizeMeldTiles(srcMeld.tiles);
    }

    app.selectedBoardTile = null;
    sfx.tileClack();
    renderAll();
  }
}

function handleBoardTileClick(meldIndex, tileIndex, tileId) {
  if (!isMyTurn()) return;

  if (app.selectedRackIds.length > 0) {
    const meld = app.draftBoard[meldIndex];
    const side = meld && tileIndex < meld.tiles.length / 2 ? 'start' : 'end';
    handleMeldSlotClick(meldIndex, side);
    return;
  }

  if (app.selectedBoardTile) {
    if (app.selectedBoardTile.meldIndex === meldIndex && app.selectedBoardTile.tileIndex === tileIndex) {
      if (app.draftNewTileIds.has(tileId)) {
        returnSelectedBoardTileToRack();
      } else {
        app.selectedBoardTile = null;
        sfx.hoverTick();
        renderAll();
      }
      return;
    }
    if (app.selectedBoardTile.meldIndex !== meldIndex) {
      const meld = app.draftBoard[meldIndex];
      const side = meld && tileIndex < meld.tiles.length / 2 ? 'start' : 'end';
      handleMeldSlotClick(meldIndex, side);
      return;
    }
  }

  // Clicking a tile you placed THIS turn immediately returns it straight back to your rack (1-click undo!)
  const isNew = app.draftNewTileIds.has(tileId);
  if (isNew) {
    app.selectedBoardTile = { meldIndex, tileIndex, tileId };
    returnSelectedBoardTileToRack();
    return;
  }

  const me = getMe();
  if (me && !me.hasInitialMeld) {
    sfx.invalidBuzz();
    showToast('최초 등록(30점) 완료 후부터 테이블의 기존 타일을 옮길 수 있습니다.');
    return;
  }

  app.selectedBoardTile = { meldIndex, tileIndex, tileId };
  sfx.tilePickup();
  renderAll();
}

function moveSelectedBoardTileToNewMeld() {
  if (!app.selectedBoardTile) return;
  const { meldIndex, tileIndex } = app.selectedBoardTile;
  const srcMeld = app.draftBoard[meldIndex];
  if (!srcMeld || !srcMeld.tiles[tileIndex]) return;

  if (srcMeld.tiles.length === 1) {
    app.selectedBoardTile = null;
    renderAll();
    return;
  }

  pushUndoSnapshot();
  const [tile] = srcMeld.tiles.splice(tileIndex, 1);
  srcMeld.tiles = canonicalizeMeldTiles(srcMeld.tiles);
  app.draftBoard.push({
    id: `m_draft_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    tiles: [tile],
  });
  app.selectedBoardTile = null;
  sfx.tileClack();
  renderAll();
}

function splitMeldAtSelectedBoardTile() {
  if (!app.selectedBoardTile) return;
  const { meldIndex, tileIndex } = app.selectedBoardTile;
  const meld = app.draftBoard[meldIndex];
  if (!meld || meld.tiles.length < 2) return;

  const splitIdx = tileIndex === 0 ? 1 : tileIndex;
  const left = meld.tiles.slice(0, splitIdx);
  const right = meld.tiles.slice(splitIdx);
  if (left.length === 0 || right.length === 0) return;

  pushUndoSnapshot();
  meld.tiles = canonicalizeMeldTiles(left);
  app.draftBoard.splice(meldIndex + 1, 0, {
    id: `m_draft_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    tiles: canonicalizeMeldTiles(right),
  });
  app.selectedBoardTile = null;
  sfx.tileClack();
  renderAll();
}

function returnSelectedBoardTileToRack() {
  if (!app.selectedBoardTile) return;
  const { meldIndex, tileIndex, tileId } = app.selectedBoardTile;
  if (!app.draftNewTileIds.has(tileId)) {
    sfx.invalidBuzz();
    showToast('이미 테이블에 있던 타일은 손패로 가져올 수 없습니다.');
    return;
  }
  const meld = app.draftBoard[meldIndex];
  if (!meld || !meld.tiles[tileIndex]) return;

  pushUndoSnapshot();
  const [tile] = meld.tiles.splice(tileIndex, 1);
  if (meld.tiles.length === 0) {
    app.draftBoard.splice(meldIndex, 1);
  } else {
    meld.tiles = canonicalizeMeldTiles(meld.tiles);
  }
  app.draftNewTileIds.delete(tileId);
  app.draftRack =
    app.sortMode === 'manual'
      ? [...app.draftRack, tile]
      : sortRackTiles([...app.draftRack, tile], app.sortMode);
  app.selectedBoardTile = null;
  sfx.tilePickup();
  renderAll();
}

// ==================== POINTER DRAG-AND-DROP (RACK -> 3D BOARD & REORDER) ====================

function startRackPointerDown(e, tileId) {
  if (e.button !== 0 && e.pointerType === 'mouse') return;

  // If the grabbed tile is already in selectedRackIds, drag the whole selected stack!
  const tileIds =
    app.selectedRackIds.includes(tileId) && app.selectedRackIds.length > 1
      ? [...app.selectedRackIds]
      : [tileId];
  const tiles = tileIds
    .map((id) => app.draftRack.find((t) => t.id === id))
    .filter(Boolean);
  if (tiles.length === 0) return;

  app.drag = {
    primaryId: tileId,
    tileIds,
    tiles,
    startX: e.clientX,
    startY: e.clientY,
    active: false,
    hoverHit: null,
    reorderTargetId: null,
  };
}

function setupGlobalDragListeners() {
  window.addEventListener('pointermove', (e) => {
    if (!app.drag) return;
    const dx = e.clientX - app.drag.startX;
    const dy = e.clientY - app.drag.startY;

    if (!app.drag.active) {
      if (Math.hypot(dx, dy) < 9) return;
      app.drag.active = true;
      app.selectedBoardTile = null;
      sfx.tilePickup();

      // Build floating ghost preview
      buildDragGhost(app.drag.tiles);

      // Update 3D smart highlight map for the dragged tile(s)
      if (isMyTurn()) {
        const smartMap = computeSmartTargetMap(app.drag.tiles);
        app.scene.syncState({
          board: app.draftBoard,
          poolCount: app.view?.poolCount || 0,
          players: (app.view?.players || []).map((p) =>
            p.id === app.viewerId ? { ...p, tileCount: app.draftRack.length } : p
          ),
          viewerId: app.viewerId,
          currentPlayerId: app.view?.currentPlayerId,
          draftNewTileIds: app.draftNewTileIds,
          selectedBoardTile: null,
          hasSelectionToDrop: true,
          canInteractBoard: true,
          smartTargetMap: smartMap,
        });
      }
      document.querySelectorAll('.rack-tile').forEach((el) => {
        if (app.drag.tileIds.includes(el.dataset.tileId)) el.classList.add('dragging');
      });
    }

    const ghost = $('drag-ghost');
    ghost.style.left = `${e.clientX}px`;
    ghost.style.top = `${e.clientY}px`;
    ghost.classList.remove('hidden');

    // Check if pointer is inside bottom rack (manual reorder) or over 3D tabletop
    const rackRect = $('player-rack').getBoundingClientRect();
    const inRack =
      e.clientY >= rackRect.top - 10 &&
      e.clientY <= rackRect.bottom + 20 &&
      e.clientX >= rackRect.left - 10 &&
      e.clientX <= rackRect.right + 10;

    document.querySelectorAll('.rack-tile.drop-reorder-target').forEach((el) =>
      el.classList.remove('drop-reorder-target')
    );

    const badge = ghost.querySelector('.drag-ghost-badge');
    if (inRack && app.drag.tileIds.length === 1) {
      app.drag.hoverHit = null;
      app.scene.setDragHoverMeld(null);
      const targetEl = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.rack-tile');
      if (targetEl && targetEl.dataset.tileId !== app.drag.primaryId) {
        app.drag.reorderTargetId = targetEl.dataset.tileId;
        targetEl.classList.add('drop-reorder-target');
        badge.className = 'drag-ghost-badge';
        badge.textContent = '↔️ 손패 위치 이동';
      } else {
        app.drag.reorderTargetId = null;
        badge.className = 'drag-ghost-badge';
        badge.textContent = '위로 끌어 3D 테이블에 놓으세요';
      }
      return;
    }

    app.drag.reorderTargetId = null;
    if (!isMyTurn()) {
      badge.className = 'drag-ghost-badge';
      badge.textContent = '내 차례에 테이블로 놓을 수 있습니다';
      return;
    }

    const hit = app.scene.pickAtScreenPoint(e.clientX, e.clientY);
    app.drag.hoverHit = hit;

    if (hit && hit.kind === 'meld') {
      app.scene.setDragHoverMeld(hit.meldIndex);
      const meld = app.draftBoard[hit.meldIndex];
      const smart = meld ? evaluateSmartMeldInsert(meld.tiles, app.drag.tiles, hit.side) : { ok: false };
      if (smart.ok && smart.kind === 'jokerSwap') {
        badge.className = 'drag-ghost-badge joker';
        badge.textContent = '🃏 놓아서 조커 즉시 교체!';
      } else if (smart.ok && smart.kind === 'split') {
        badge.className = 'drag-ghost-badge valid';
        badge.textContent = '✂️ 놓아서 런 자동 분리 삽입!';
      } else if (smart.ok) {
        badge.className = 'drag-ghost-badge valid';
        badge.textContent = `✨ 이 조합에 합치기 (${smart.value}점)`;
      } else {
        badge.className = 'drag-ghost-badge';
        badge.textContent = '📥 이 조합에 임시 배치';
      }
    } else if (hit && hit.kind === 'emptyFelt') {
      app.scene.setDragHoverMeld(null);
      const v = validateMeld(app.drag.tiles);
      badge.className = v.valid ? 'drag-ghost-badge valid' : 'drag-ghost-badge';
      badge.textContent = v.valid
        ? `✨ 새 ${v.kind === 'run' ? '런' : '그룹'} 놓기 (${v.value}점)`
        : '📥 빈 펠트에 새 조합 시작';
    } else {
      app.scene.setDragHoverMeld(null);
      badge.className = 'drag-ghost-badge';
      badge.textContent = '3D 테이블 위로 드래그하세요';
    }
  });

  window.addEventListener('pointerup', () => {
    if (!app.drag) return;
    const d = app.drag;
    app.drag = null;

    $('drag-ghost').classList.add('hidden');
    app.scene.setDragHoverMeld(null);
    document.querySelectorAll('.rack-tile.dragging, .rack-tile.drop-reorder-target').forEach((el) => {
      el.classList.remove('dragging', 'drop-reorder-target');
    });

    if (!d.active) {
      // Short tap/click -> standard select toggle
      handleRackTileClick(d.primaryId);
      return;
    }

    // Manual rack reorder
    if (d.reorderTargetId && d.tileIds.length === 1) {
      const fromIdx = app.draftRack.findIndex((t) => t.id === d.primaryId);
      const toIdx = app.draftRack.findIndex((t) => t.id === d.reorderTargetId);
      if (fromIdx >= 0 && toIdx >= 0 && fromIdx !== toIdx) {
        const [moved] = app.draftRack.splice(fromIdx, 1);
        app.draftRack.splice(toIdx, 0, moved);
        app.sortMode = 'manual';
        sfx.hoverTick();
      }
      renderAll();
      return;
    }

    // Drop onto 3D tabletop
    if (isMyTurn() && d.hoverHit) {
      if (d.hoverHit.kind === 'meld') {
        insertRackTileIdsIntoMeld(d.tileIds, d.hoverHit.meldIndex, d.hoverHit.side);
        return;
      }
      if (d.hoverHit.kind === 'emptyFelt') {
        placeTileIdsAsNewMeld(d.tileIds);
        return;
      }
    }

    renderAll();
  });
}

function cancelDrag() {
  app.drag = null;
  $('drag-ghost')?.classList.add('hidden');
  app.scene?.setDragHoverMeld?.(null);
}

function buildDragGhost(tiles) {
  const ghost = $('drag-ghost');
  ghost.innerHTML = '';
  const row = document.createElement('div');
  row.className = 'drag-ghost-tiles';
  tiles.slice(0, 5).forEach((t) => {
    const mini = document.createElement('div');
    const colorClass = t.isJoker
      ? t.jokerVariant === 'red'
        ? 'c-red'
        : 'c-black'
      : `c-${t.color}`;
    mini.className = `rack-tile ${colorClass}`;
    mini.style.pointerEvents = 'none';
    mini.innerHTML = t.isJoker
      ? `<span class="tile-joker-face">🃏</span><span class="tile-joker-sub">JOKER</span>`
      : `<span class="tile-num${t.number === 6 || t.number === 9 ? ' underlined' : ''}">${t.number}</span><span class="tile-pip"></span>`;
    row.appendChild(mini);
  });
  const badge = document.createElement('div');
  badge.className = 'drag-ghost-badge';
  badge.textContent = '3D 테이블에 놓기';
  ghost.append(row, badge);
}

// ==================== DRAW, HOVER, SMART HINT & APPLY ====================

function handleDrawPoolClick() {
  if (!isMyTurn()) return;
  if (app.draftNewTileIds.size > 0) {
    showToast('이번 턴의 미확정 배치를 초기화하고 타일을 1장 뽑습니다.');
  }
  submitCommand({ type: 'DRAW_TILE' });
}

function handleHoverChange(ud, clientX, clientY) {
  const tip = $('hover-tooltip');
  if (app.drag?.active || !ud || ud.kind === 'emptyFelt') {
    tip.classList.add('hidden');
    return;
  }

  let text = '';
  if (ud.kind === 'drawPool') {
    text = ud.poolCount > 0 ? `🃏 타일 더미 (${ud.poolCount}장) · 클릭해 1장 뽑기` : '🃏 더미 소진 · 클릭해 패스';
  } else if (ud.kind === 'boardTile' && ud.tile) {
    const t = ud.tile;
    const label = t.isJoker
      ? `★ 조커 (${t.jokerVariant === 'red' ? '빨강' : '검정'})`
      : `${COLOR_META[t.color]?.name || ''} ${t.number}`;
    text = isMyTurn()
      ? `${label}${ud.isNew ? ' (이번 턴 배치 · 다시 클릭 시 회수)' : ' · 클릭해 이동/분리'}`
      : label;
  } else if (ud.kind === 'meldTray') {
    if (ud.smartKind === 'jokerSwap') {
      text = '🃏 클릭해 조커 즉시 교체하기!';
    } else if (ud.smartKind === 'split') {
      text = '✂️ 클릭해 자동 분리하여 삽입하기!';
    } else if (ud.smartKind === 'merge') {
      text = '✨ 클릭해 이 조합에 합치기!';
    } else {
      text = ud.valid
        ? isMyTurn() && (app.selectedRackIds.length > 0 || app.selectedBoardTile)
          ? '📥 클릭해 이 조합에 타일 합치기'
          : '✓ 유효한 조합'
        : '⚠️ 유효하지 않은 조합 (3장 이상 규칙 확인)';
    }
  }

  if (!text) {
    tip.classList.add('hidden');
    return;
  }
  tip.textContent = text;
  tip.style.left = `${Math.min(window.innerWidth - 230, clientX + 14)}px`;
  tip.style.top = `${Math.max(12, clientY - 36)}px`;
  tip.classList.remove('hidden');
}

/**
 * 1-Click Smart Auto-Assist: immediately previews the optimal legal play on the 3D draft board.
 * User simply clicks [✅ 턴 완료] to confirm, or [↩️ 취소] to revert!
 */
function triggerOneClickSmartAuto() {
  if (!isMyTurn() || !app.view) return;
  const cmd = chooseAICommand(app.view, app.viewerId, 'hard');
  if (cmd.type === 'DRAW_TILE') {
    sfx.invalidBuzz();
    showToast('💡 지금은 낼 수 있는 조합이 없어요. [🃏 타일 뽑기]를 눌러주세요!');
    return;
  }

  pushUndoSnapshot();
  const oldBoardIds = new Set();
  for (const m of app.view.board) {
    for (const t of m.tiles) oldBoardIds.add(t.id);
  }

  const placedIds = new Set();
  const nextBoard = cmd.board.map((m, idx) => {
    const tiles = m.tiles.map((t) => {
      if (!oldBoardIds.has(t.id)) placedIds.add(t.id);
      return { ...t };
    });
    return { id: m.id || `m_auto_${idx}`, tiles };
  });

  const me = getMe();
  app.draftBoard = nextBoard;
  app.draftNewTileIds = placedIds;
  app.draftRack = (me?.rack || []).filter((t) => !placedIds.has(t.id));
  if (app.sortMode !== 'manual') {
    app.draftRack = sortRackTiles(app.draftRack, app.sortMode);
  }
  app.selectedRackIds = [];
  app.selectedBoardTile = null;

  sfx.turnCommit();
  showToast(`💡 추천 조합 (${placedIds.size}장)을 놓아보았어요! 마음에 들면 [✅ 턴 완료]를 누르세요.`);
  renderAll();
}

// ==================== KEYBOARD SHORTCUTS ====================

function setupKeyboardShortcuts() {
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ($('hud-layer').classList.contains('hidden')) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (!$('btn-undo').classList.contains('hidden')) $('btn-undo').click();
      return;
    }

    if (e.key === 'Escape') {
      app.selectedRackIds = [];
      app.selectedBoardTile = null;
      renderAll();
      return;
    }

    if (e.key === ' ' && isMyTurn() && app.selectedRackIds.length > 0) {
      e.preventDefault();
      $('btn-place-selected').click();
      return;
    }

    if (e.key === 'Enter' && !$('btn-primary-turn').disabled) {
      e.preventDefault();
      $('btn-primary-turn').click();
      return;
    }
  });
}

// ==================== COMMAND DISPATCH ====================

function submitCommand(command) {
  if (!app.view || app.view.phase !== 'PLAYING') return;

  if (app.mode === 'online') {
    app.net.sendCommand(command);
    return;
  }

  if (!app.localState) return;
  const fullCmd = { ...command, playerId: app.viewerId };
  try {
    const res = applyCommand(app.localState, fullCmd);

    if (app.mode === 'local' && app.localState.phase === 'PLAYING') {
      const nextPlayer = app.localState.players[app.localState.currentPlayerIndex];
      app.viewerId = nextPlayer.id;
      if (app.localPrivacy) {
        showPrivacyCurtain(nextPlayer.name, () => {
          applyIncomingView(getPlayerView(app.localState, app.viewerId), res.events, app.viewerId);
        });
        return;
      }
    }

    applyIncomingView(getPlayerView(app.localState, app.viewerId), res.events, app.viewerId);
    scheduleLocalAIIfNeeded();
  } catch (err) {
    sfx.invalidBuzz();
    showToast(err instanceof RuleError ? err.message : err?.message || '실행할 수 없습니다.');
  }
}

function showPrivacyCurtain(nextName, onReady) {
  $('privacy-next-name').textContent = `${nextName}님의 차례입니다`;
  $('privacy-curtain').classList.remove('hidden');
  const btn = $('btn-privacy-ready');
  const handler = () => {
    btn.removeEventListener('click', handler);
    $('privacy-curtain').classList.add('hidden');
    onReady?.();
  };
  btn.addEventListener('click', handler);
}

// ==================== RENDER ALL UI + 3D ====================

function renderAll() {
  if (!app.view) return;
  const view = app.view;
  const myTurn = isMyTurn();
  const me = getMe();
  const activePlayer = view.players[view.currentPlayerIndex];

  // 1. Top status bar
  $('hud-turn-num').textContent = `턴 ${view.turnNumber}`;
  $('hud-turn-text').textContent =
    view.phase === 'FINISHED'
      ? '게임 종료'
      : myTurn
        ? '내 차례입니다!'
        : `${activePlayer?.name || ''} 생각 중...`;
  $('hud-pool-pill').textContent = `더미 ${view.poolCount}장`;

  // 2. Players rail & mobile strip
  renderPlayersList(view);

  // 3. Validate current draft commit status
  let commitCheck = { ok: false };
  if (myTurn) {
    commitCheck = validateTurnCommit(
      {
        ...view,
        players: view.players.map((p) =>
          p.id === app.viewerId ? { ...p, rack: me?.rack || [] } : p
        ),
      },
      app.viewerId,
      app.draftBoard
    );
  }

  // 30-Point Initial Meld Progress Gauge
  const gaugeEl = $('initial-gauge');
  const draftPts = computeDraftInitialMeldPoints(app.draftBoard, app.draftNewTileIds);
  if (myTurn && me && !me.hasInitialMeld) {
    gaugeEl.classList.remove('hidden');
    gaugeEl.classList.toggle('complete', draftPts >= INITIAL_MELD_MIN);
    $('initial-gauge-text').textContent = `${draftPts} / ${INITIAL_MELD_MIN}점`;
    $('initial-gauge-fill').style.width = `${Math.min(100, (draftPts / INITIAL_MELD_MIN) * 100)}%`;
  } else {
    gaugeEl.classList.add('hidden');
  }

  // Compute smart 3D highlight targets for currently selected rack tiles or lifted board tile
  let smartTargetMap = new Map();
  if (myTurn) {
    if (app.selectedRackIds.length > 0) {
      const selTiles = app.selectedRackIds
        .map((id) => app.draftRack.find((t) => t.id === id))
        .filter(Boolean);
      smartTargetMap = computeSmartTargetMap(selTiles);
    } else if (app.selectedBoardTile) {
      const srcM = app.draftBoard[app.selectedBoardTile.meldIndex];
      const srcT = srcM?.tiles[app.selectedBoardTile.tileIndex];
      if (srcT) smartTargetMap = computeSmartTargetMap([srcT], app.selectedBoardTile.meldIndex);
    }
  }

  // Simple 1-line guidance banner
  const badge = $('meld-status-badge');
  badge.className = 'meld-status-badge';
  if (!myTurn) {
    badge.textContent =
      view.phase === 'FINISHED'
        ? '🏆 대국 종료!'
        : `${activePlayer?.name || '상대'}의 차례입니다...`;
  } else if (commitCheck.ok) {
    badge.classList.add('ok');
    badge.textContent =
      me && !me.hasInitialMeld
        ? `✓ 최초 등록 완료! (${commitCheck.initialMeldScore}점) · [턴 완료]를 누르세요`
        : `✓ 타일 ${commitCheck.placedTileIds.length}장 배치됨 · 더 놓거나 [턴 완료]`;
  } else if (app.draftNewTileIds.size === 0) {
    const { melds } = findRackClusters(app.draftRack);
    badge.classList.add('warn');
    if (me && !me.hasInitialMeld) {
      badge.textContent =
        melds.length > 0
          ? '초록 묶음의 [놓기]를 눌러 30점 이상 채우세요!'
          : '30점 이상 조합을 만들거나 [🃏 타일 뽑기]를 누르세요';
    } else {
      badge.textContent =
        melds.length > 0
          ? '초록 묶음 [놓기] · 타일 드래그 · 또는 [🃏 타일 뽑기]'
          : '타일을 드래그/더블클릭해 붙이거나 [🃏 타일 뽑기]';
    }
  } else {
    badge.classList.add('err');
    badge.textContent = `⚠️ ${commitCheck.error || '조합을 완성해주세요'}`;
  }

  // 4. Contextual Board Tile Toolbar (only for pre-existing board tiles lifted for rearranging)
  const btBar = $('board-tile-toolbar');
  if (myTurn && app.selectedBoardTile) {
    const meld = app.draftBoard[app.selectedBoardTile.meldIndex];
    const tile = meld?.tiles[app.selectedBoardTile.tileIndex];
    if (tile) {
      btBar.classList.remove('hidden');
      const nameStr = tile.isJoker
        ? '★ 조커'
        : `${COLOR_META[tile.color]?.name || ''} ${tile.number}`;
      $('board-tile-label').textContent = `[${nameStr}] → 옮길 3D 조합 클릭`;
      $('btn-bt-new-meld').disabled = meld.tiles.length <= 1;
      $('btn-bt-split').disabled = meld.tiles.length < 2;
    } else {
      btBar.classList.add('hidden');
    }
  } else {
    btBar.classList.add('hidden');
  }

  // 5. Ultra-Simple Dock Controls:
  const sortLabels = {
    smart: '🔀 조합순',
    run: '🔀 색순',
    group: '🔀 숫자순',
    manual: '🔀 수동정렬',
  };
  $('btn-cycle-sort').textContent = sortLabels[app.sortMode] || '🔀 조합순';
  $('btn-smart-auto').disabled = !myTurn;

  // Contextual Place Selected Button (only visible when rack tiles are selected!)
  const placeBtn = $('btn-place-selected');
  if (myTurn && app.selectedRackIds.length > 0) {
    placeBtn.classList.remove('hidden');
    const selTiles = app.selectedRackIds
      .map((id) => app.draftRack.find((t) => t.id === id))
      .filter(Boolean);
    const v = validateMeld(selTiles);
    if (smartTargetMap.size > 0) {
      const hasJoker = [...smartTargetMap.values()].includes('jokerSwap');
      placeBtn.textContent = hasJoker ? '🃏 조커 교체' : '✨ 바로 붙이기';
    } else if (v.valid) {
      placeBtn.textContent = `📥 놓기 (${v.value}점)`;
    } else {
      placeBtn.textContent = `📥 테이블에 놓기 (${selTiles.length})`;
    }
  } else {
    placeBtn.classList.add('hidden');
  }

  // Undo / Reset buttons (only visible when you actually placed/edited something this turn!)
  const hasDraftEdits = myTurn && app.undoStack.length > 0;
  $('btn-undo').classList.toggle('hidden', !hasDraftEdits);
  $('btn-reset-turn').classList.toggle('hidden', !(myTurn && app.undoStack.length >= 2));

  // Single Morphing Primary Turn Button (Draw <-> Commit)
  const primaryBtn = $('btn-primary-turn');
  if (!myTurn) {
    primaryBtn.disabled = true;
    primaryBtn.className = 'btn';
    primaryBtn.textContent = view.phase === 'FINISHED' ? '🏆 종료' : '대기 중...';
    primaryBtn.dataset.action = 'none';
  } else if (app.draftNewTileIds.size === 0 && app.undoStack.length === 0) {
    primaryBtn.disabled = false;
    primaryBtn.className = 'btn btn-gold';
    primaryBtn.textContent = view.poolCount > 0 ? '🃏 타일 뽑기' : '⏭️ 패스';
    primaryBtn.dataset.action = 'draw';
  } else if (commitCheck.ok) {
    primaryBtn.disabled = false;
    primaryBtn.className = 'btn btn-gold';
    primaryBtn.textContent = '✅ 턴 완료';
    primaryBtn.dataset.action = 'commit';
  } else {
    primaryBtn.disabled = true;
    primaryBtn.className = 'btn';
    primaryBtn.textContent =
      me && !me.hasInitialMeld
        ? `30점 필요 (${draftPts}/30)`
        : '조합 맞추는 중...';
    primaryBtn.dataset.action = 'none';
  }

  // 6. Render Tactile Player Rack
  renderPlayerRack();

  // 7. Sync 3D Tabletop Scene
  app.scene.syncState({
    board: app.draftBoard,
    poolCount: view.poolCount,
    players: view.players.map((p) =>
      p.id === app.viewerId ? { ...p, tileCount: app.draftRack.length } : p
    ),
    viewerId: app.viewerId,
    currentPlayerId: view.currentPlayerId,
    draftNewTileIds: app.draftNewTileIds,
    selectedBoardTile: app.selectedBoardTile,
    hasSelectionToDrop: app.selectedRackIds.length > 0 || Boolean(app.selectedBoardTile),
    canInteractBoard: myTurn,
    smartTargetMap,
  });
}

function renderPlayersList(view) {
  const rail = $('players-rail');
  const mobStrip = $('mobile-score-strip');
  const mobDrawer = $('mobile-drawer-players');
  rail.innerHTML = '';
  mobStrip.innerHTML = '';
  mobDrawer.innerHTML = '';

  view.players.forEach((p, idx) => {
    const active = idx === view.currentPlayerIndex && view.phase === 'PLAYING';
    const isMe = p.id === app.viewerId;
    const count = isMe ? app.draftRack.length : p.tileCount;

    const card = document.createElement('div');
    card.className = `player-card${active ? ' active-turn' : ''}`;
    card.innerHTML = `
      <div class="pc-head">
        <span class="pc-name">${active ? '▶ ' : ''}${escapeHtml(p.name)}${isMe ? ' (나)' : ''}</span>
        <span class="pc-count">${count}장</span>
      </div>
      <div class="pc-meta">
        <span class="meld-tag ${p.hasInitialMeld ? 'done' : 'wait'}">${p.hasInitialMeld ? '30점 등록 ✓' : '최초 등록 대기'}</span>
        <span>${escapeHtml(p.lastAction || '')}</span>
      </div>
    `;
    rail.appendChild(card);
    mobDrawer.appendChild(card.cloneNode(true));

    const chip = document.createElement('div');
    chip.className = `m-chip${active ? ' active' : ''}`;
    const shortName = isMe ? '나' : p.name;
    chip.innerHTML = `<span class="m-chip-name">${escapeHtml(shortName)}</span><span class="m-chip-cnt">${count}장</span>`;
    mobStrip.appendChild(chip);
  });
}

function createRackTileElement(tile) {
  const btn = document.createElement('button');
  const selOrder = app.selectedRackIds.indexOf(tile.id);
  const isSel = selOrder >= 0;
  const isJustDrawn = app.lastDrawnTileId === tile.id;
  const colorClass = tile.isJoker
    ? tile.jokerVariant === 'red'
      ? 'c-red'
      : 'c-black'
    : `c-${tile.color}`;

  btn.className = `rack-tile ${colorClass}${isSel ? ' selected' : ''}${isJustDrawn ? ' just-drawn' : ''}`;
  btn.type = 'button';
  btn.dataset.tileId = tile.id;

  if (tile.isJoker) {
    btn.innerHTML = `
      <span class="tile-joker-face">🃏</span>
      <span class="tile-joker-sub">JOKER</span>
    `;
  } else {
    const underline = tile.number === 6 || tile.number === 9 ? ' underlined' : '';
    btn.innerHTML = `
      <span class="tile-num${underline}">${tile.number}</span>
      <span class="tile-pip"></span>
    `;
  }

  if (isSel) {
    const ord = document.createElement('span');
    ord.className = 'sel-order-badge';
    ord.textContent = String(selOrder + 1);
    btn.appendChild(ord);
  }

  btn.addEventListener('pointerdown', (e) => startRackPointerDown(e, tile.id));
  btn.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    handleRackTileDblClick(tile.id);
  });
  return btn;
}

function renderPlayerRack() {
  const rackEl = $('player-rack');
  rackEl.innerHTML = '';

  if (app.draftRack.length === 0) {
    const empty = document.createElement('div');
    empty.style.color = 'var(--gold-bright)';
    empty.style.fontSize = '13px';
    empty.style.fontWeight = '800';
    empty.textContent = '✨ 받침대가 비었습니다! [✅ 턴 완료]를 눌러 루미큐브를 완성하세요!';
    rackEl.appendChild(empty);
    return;
  }

  // In 'smart' auto-cluster mode, visually wrap each valid detected meld in a crisp emerald bracket with 1-click Drop!
  if (app.sortMode === 'smart') {
    const { melds, leftovers } = findRackClusters(app.draftRack);
    const myTurn = isMyTurn();

    melds.forEach((m) => {
      const box = document.createElement('div');
      box.className = 'rack-cluster';

      const header = document.createElement('div');
      header.className = 'rack-cluster-header';
      header.innerHTML = `<span>${m.kind === 'run' ? '런' : '그룹'} ${m.value}점</span>`;

      if (myTurn) {
        const dropBtn = document.createElement('button');
        dropBtn.type = 'button';
        dropBtn.className = 'cluster-drop-btn';
        dropBtn.textContent = '놓기';
        dropBtn.title = '이 완성 조합을 3D 테이블에 바로 배치';
        dropBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          placeTileIdsAsNewMeld(m.tiles.map((t) => t.id));
        });
        header.appendChild(dropBtn);
      }

      box.appendChild(header);
      m.tiles.forEach((tile) => box.appendChild(createRackTileElement(tile)));
      rackEl.appendChild(box);
    });

    leftovers.forEach((tile) => rackEl.appendChild(createRackTileElement(tile)));
    return;
  }

  app.draftRack.forEach((tile) => rackEl.appendChild(createRackTileElement(tile)));
}

// ==================== HUD CONTROLS & MODALS ====================

function setupHUDControls() {
  document.querySelectorAll('.cam-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cam-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      app.scene.setCameraPreset(btn.dataset.cam);
    });
  });

  $('btn-sound').addEventListener('click', () => {
    const muted = sfx.toggleMute();
    $('btn-sound').textContent = muted ? '🔇' : '🔊';
  });

  $('btn-rules').addEventListener('click', () => $('rules-modal').classList.remove('hidden'));
  $('btn-close-rules').addEventListener('click', () => $('rules-modal').classList.add('hidden'));

  $('btn-toggle-chat').addEventListener('click', () => {
    app.chatOpen = !app.chatOpen;
    $('chat-panel').classList.toggle('hidden', !app.chatOpen);
    $('btn-toggle-chat').classList.toggle('active', app.chatOpen);
  });

  $('btn-back-lobby').addEventListener('click', () => {
    if (confirm('현재 게임을 종료하고 로비로 돌아가시겠습니까?')) {
      returnToLobby();
    }
  });

  // Single Sort Cycle Button (smart -> run -> group -> smart)
  $('btn-cycle-sort').addEventListener('click', () => {
    const order = ['smart', 'run', 'group'];
    const curIdx = order.indexOf(app.sortMode);
    app.sortMode = order[(curIdx + 1) % order.length];
    app.draftRack = sortRackTiles(app.draftRack, app.sortMode);
    sfx.rackShuffle();
    renderAll();
  });

  // 1-Click Smart Auto-Assist
  $('btn-smart-auto').addEventListener('click', triggerOneClickSmartAuto);

  // Contextual Place / Snap Selected Button
  $('btn-place-selected').addEventListener('click', () => {
    if (!isMyTurn() || app.selectedRackIds.length === 0) return;
    const selTiles = app.selectedRackIds
      .map((id) => app.draftRack.find((t) => t.id === id))
      .filter(Boolean);
    const targets = computeSmartTargetMap(selTiles);
    if (targets.size > 0) {
      const [firstMeldIdx] = targets.keys();
      insertRackTileIdsIntoMeld([...app.selectedRackIds], firstMeldIdx, 'end');
    } else {
      placeSelectedRackAsNewMeld();
    }
  });

  $('btn-undo').addEventListener('click', () => {
    if (app.undoStack.length === 0) return;
    const snap = app.undoStack.pop();
    app.draftBoard = snap.board;
    app.draftRack =
      app.sortMode === 'manual' ? snap.rack : sortRackTiles(snap.rack, app.sortMode);
    app.draftNewTileIds = snap.newIds;
    app.selectedRackIds = [];
    app.selectedBoardTile = null;
    sfx.hoverTick();
    renderAll();
  });

  $('btn-reset-turn').addEventListener('click', () => {
    resetDraftFromView();
    sfx.rackShuffle();
    renderAll();
  });

  // Single Morphing Primary Turn Button (Draw <-> Commit)
  $('btn-primary-turn').addEventListener('click', () => {
    const action = $('btn-primary-turn').dataset.action;
    if (action === 'draw') {
      handleDrawPoolClick();
    } else if (action === 'commit') {
      submitCommand({
        type: 'COMMIT_TURN',
        board: app.draftBoard.map((m) => ({
          id: m.id,
          tiles: m.tiles.map((t) => t.id),
        })),
      });
    }
  });

  // Contextual board tile toolbar buttons
  $('btn-bt-new-meld').addEventListener('click', moveSelectedBoardTileToNewMeld);
  $('btn-bt-split').addEventListener('click', splitMeldAtSelectedBoardTile);
  $('btn-bt-cancel').addEventListener('click', () => {
    app.selectedBoardTile = null;
    renderAll();
  });

  // Mobile drawer
  $('btn-mobile-drawer').addEventListener('click', () => {
    $('mobile-drawer-modal').classList.remove('hidden');
  });
  $('btn-close-drawer').addEventListener('click', () => {
    $('mobile-drawer-modal').classList.add('hidden');
  });
  $('tab-sheet-players').addEventListener('click', () => {
    $('tab-sheet-players').classList.add('btn-gold');
    $('tab-sheet-chat').classList.remove('btn-gold');
    $('mobile-drawer-players').classList.remove('hidden');
    $('mobile-drawer-chat').classList.add('hidden');
  });
  $('tab-sheet-chat').addEventListener('click', () => {
    $('tab-sheet-chat').classList.add('btn-gold');
    $('tab-sheet-players').classList.remove('btn-gold');
    $('mobile-drawer-chat').classList.remove('hidden');
    $('mobile-drawer-players').classList.add('hidden');
  });

  // Chat & Emoji
  const bindChatForm = (formId, inputId) => {
    $(formId).addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $(inputId);
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      if (app.mode === 'online') {
        app.net.sendChat(txt);
      } else {
        const me = getMe();
        appendChatMessage(me?.name || '나', txt);
      }
    });
  };
  bindChatForm('chat-form-desktop', 'chat-input-desktop');
  bindChatForm('chat-form-mobile', 'chat-input-mobile');

  document.querySelectorAll('.emoji-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const em = btn.dataset.emoji;
      if (app.mode === 'online') {
        app.net.sendEmoji(em);
      } else {
        const me = getMe();
        spawnFloatingEmoji(em, me?.name || '나');
      }
    });
  });

  // Victory actions
  $('btn-victory-lobby').addEventListener('click', returnToLobby);
  $('btn-rematch').addEventListener('click', () => {
    $('victory-modal').classList.add('hidden');
    if (app.mode === 'solo' && app.lastSoloConfig) {
      startSoloGame(app.lastSoloConfig);
    } else if (app.mode === 'local' && app.lastLocalConfig) {
      startLocalGame(app.lastLocalConfig);
    } else if (app.mode === 'online') {
      if (app.onlineRoom && app.onlineRoom.hostId === app.viewerId) {
        app.net.startGame();
      } else {
        showToast('방장이 새 게임을 시작할 때까지 기다려주세요.');
      }
    }
  });
}

function showVictoryModal(view) {
  const winners = view.players.filter((p) => view.winnerIds.includes(p.id));
  const winnerNames = winners.map((w) => w.name).join(', ');
  $('victory-headline').textContent =
    view.endReason === 'RUMMIKUB' ? `🏆 루미큐브! ${winnerNames} 승리` : `🏆 대국 종료 · ${winnerNames} 승리`;
  $('victory-sub').textContent =
    view.endReason === 'RUMMIKUB'
      ? '모든 타일을 가장 먼저 내려놓아 승리했습니다! (남은 조커 = -30점)'
      : '타일 더미가 소진되어 남은 타일 합계가 가장 적은 플레이어가 승리했습니다.';

  const box = $('victory-rankings');
  box.innerHTML = '';
  const sorted = [...view.players].sort((a, b) => b.score - a.score);
  sorted.forEach((p, idx) => {
    const isWin = view.winnerIds.includes(p.id);
    const row = document.createElement('div');
    row.className = `ranking-row${isWin ? ' winner' : ''}`;
    const scoreStr = p.score > 0 ? `+${p.score}점` : `${p.score}점`;
    row.innerHTML = `
      <span><b>${idx + 1}위</b> ${escapeHtml(p.name)} <span style="color:var(--muted); font-size:12px;">(남은 타일 ${p.tileCount}장)</span></span>
      <span style="font-weight:900; color:${p.score >= 0 ? '#6ee7b7' : '#fca5a5'};">${scoreStr}</span>
    `;
    box.appendChild(row);
  });

  $('victory-modal').classList.remove('hidden');
}

// ==================== CHAT, EMOJI, TOAST ====================

function clearChat() {
  $('chat-list').innerHTML = '';
  $('chat-list-mobile').innerHTML = '';
}

function appendChatMessage(sender, text) {
  const mk = () => {
    const div = document.createElement('div');
    div.className = 'chat-msg';
    div.innerHTML = `<span class="sender">${escapeHtml(sender)}</span>${escapeHtml(text)}`;
    return div;
  };
  for (const id of ['chat-list', 'chat-list-mobile']) {
    const el = $(id);
    el.appendChild(mk());
    el.scrollTop = el.scrollHeight;
  }
}

function appendSystemMessage(text) {
  const mk = () => {
    const div = document.createElement('div');
    div.className = 'chat-msg system';
    div.textContent = `• ${text}`;
    return div;
  };
  for (const id of ['chat-list', 'chat-list-mobile']) {
    const el = $(id);
    el.appendChild(mk());
    el.scrollTop = el.scrollHeight;
  }
}

function spawnFloatingEmoji(emoji, senderName) {
  const stage = $('emoji-stage');
  const el = document.createElement('div');
  el.className = 'floating-emoji';
  el.style.left = `${20 + Math.random() * 60}%`;
  el.style.bottom = `${22 + Math.random() * 18}%`;
  el.innerHTML = `<span class="em-char">${escapeHtml(emoji)}</span><span class="em-name">${escapeHtml(senderName)}</span>`;
  stage.appendChild(el);
  setTimeout(() => el.remove(), 2400);
}

function showToast(message) {
  const bar = $('toast-bar');
  bar.textContent = message;
  bar.classList.remove('hidden');
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => bar.classList.add('hidden'), 2800);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', init);
