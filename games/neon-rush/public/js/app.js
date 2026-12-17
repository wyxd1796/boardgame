// NEON RUSH — Main Frontend Controller (Online Multiplayer + Local Pass-and-Play + AI)
import {
  AVATARS,
  CARDS,
  DICE_MODES,
  MAX_HAND_SIZE,
  createInitialGameState,
  playCard,
  rollDice,
  getRankings,
  decideBotAction,
} from '../../shared/gameEngine.js';
import { sound } from './sound.js';
import { NetworkClient } from './network.js';
import { BoardRenderer } from './boardRenderer.js';

// ---------------- App State ----------------
const app = {
  screen: 'home', // 'home' | 'room' | 'game'
  isOnline: false,
  onlineTrackMode: 'classic',
  localCount: 4,
  localTrackMode: 'classic',
  localSlots: [
    { name: '플레이어 1', isBot: false },
    { name: '플레이어 2', isBot: false },
    { name: 'VOLT-AI', isBot: true },
    { name: 'SOLAR-AI', isBot: true },
  ],
  room: null,
  myClientId: null,
  gameState: null,
  pendingMineCardIndex: null,
  pendingOpponentCardIndex: null,
  localBotTimer: null,
  diceRollingAnim: false,
  activeSideTab: 'log',
  hasUnreadChat: false,
  winnerShown: false,
};

const net = new NetworkClient();

// ---------------- DOM Refs ----------------
const $ = (id) => document.getElementById(id);

const screens = {
  home: $('screen-home'),
  room: $('screen-room'),
  game: $('screen-game'),
};

const boardRenderer = new BoardRenderer({
  viewportEl: $('board-viewport'),
  canvasEl: $('board-canvas'),
  svgEl: $('board-svg'),
  tilesEl: $('board-tiles'),
  tokensEl: $('board-tokens'),
  fxEl: $('board-fx'),
  tooltipEl: $('tile-tooltip'),
  onTileClick: handleBoardTileClick,
});

// ---------------- Utilities ----------------
function switchScreen(name) {
  app.screen = name;
  Object.entries(screens).forEach(([k, el]) => {
    el.classList.toggle('active', k === name);
  });
}

function showToast(text, type = 'info') {
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = text;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3100);
}

function spawnFloatingEmoji(emoji, senderName, color = '#00f5ff') {
  const stage = $('emoji-stage');
  const el = document.createElement('div');
  el.className = 'floating-emoji';
  const leftPct = 14 + Math.random() * 72;
  el.style.left = `${leftPct}%`;
  el.innerHTML = `<span class="fe-icon">${emoji}</span><span class="fe-name" style="color:${color}">${escapeHtml(senderName)}</span>`;
  stage.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function copyToClipboard(text, successMsg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(successMsg),
      () => fallbackCopy(text, successMsg)
    );
  } else {
    fallbackCopy(text, successMsg);
  }
}

function fallbackCopy(text, successMsg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(successMsg);
  } catch {
    showToast(`복사 실패 — 직접 복사하세요: ${text}`, 'error');
  }
  ta.remove();
}

function getActivePlayer(state) {
  if (!state) return null;
  return state.players[state.turnIndex] || null;
}

// Which player's hand & status should be displayed on the bottom deck?
function getDeckPlayer(state) {
  if (!state) return null;
  if (app.isOnline) {
    return state.players.find((p) => p.id === app.myClientId) || state.players[0];
  }
  // Local mode: show currently active player (or if bot turn, show the active bot so you see what it has)
  return getActivePlayer(state);
}

function canControlCurrentTurn(state) {
  if (!state || state.phase !== 'action' || app.diceRollingAnim) return false;
  const active = getActivePlayer(state);
  if (!active || active.isBot) return false;
  if (app.isOnline) {
    return active.id === app.myClientId;
  }
  return true;
}

// ---------------- Sound Toggle ----------------
function updateSoundButtons() {
  const on = sound.enabled;
  $('btn-home-sound').textContent = on ? '🔊 사운드 ON' : '🔇 사운드 OFF';
  $('btn-game-sound').textContent = on ? '🔊' : '🔇';
}

// ---------------- Rules Modal ----------------
function initRulesModal() {
  const grid = $('rules-cards-grid');
  grid.innerHTML = Object.values(CARDS)
    .map(
      (c) => `
      <div class="rules-card-row">
        <span class="rc-icon">${c.icon}</span>
        <div>
          <div class="rc-name" style="color:${c.color}">${c.name} <small style="color:#b8ff00">(⚡${c.cost})</small></div>
          <div class="rc-desc">${c.desc}</div>
        </div>
      </div>`
    )
    .join('');

  const openRules = () => {
    sound.click();
    $('modal-rules').classList.remove('hidden');
  };
  const closeRules = () => $('modal-rules').classList.add('hidden');

  $('btn-home-rules').addEventListener('click', openRules);
  $('btn-room-rules').addEventListener('click', openRules);
  $('btn-game-rules').addEventListener('click', openRules);
  $('btn-close-rules').addEventListener('click', closeRules);
  $('modal-rules').querySelector('.modal-backdrop').addEventListener('click', closeRules);
}

// ---------------- Home Screen: Local Setup ----------------
function renderLocalSlots() {
  const list = $('local-player-list');
  list.innerHTML = '';
  for (let i = 0; i < app.localCount; i++) {
    const slot = app.localSlots[i];
    const av = AVATARS[i % AVATARS.length];
    const row = document.createElement('div');
    row.className = 'local-slot';
    row.innerHTML = `
      <div class="slot-avatar-badge" style="background:${av.bg}; color:${av.color}; border:1px solid ${av.color}">${av.icon}</div>
      <input type="text" maxlength="12" value="${escapeHtml(slot.name)}" data-idx="${i}" />
      <button type="button" class="bot-toggle-btn ${slot.isBot ? 'is-bot' : ''}" data-idx="${i}">
        ${slot.isBot ? '🤖 AI 봇' : '👤 사람'}
      </button>
    `;
    const input = row.querySelector('input');
    input.addEventListener('input', (e) => {
      app.localSlots[i].name = e.target.value;
    });

    const toggleBtn = row.querySelector('.bot-toggle-btn');
    toggleBtn.addEventListener('click', () => {
      sound.click();
      // Ensure at least 1 human player exists
      const humanCount = app.localSlots.slice(0, app.localCount).filter((s) => !s.isBot).length;
      if (!slot.isBot && humanCount <= 1) {
        showToast('최소 1명의 사람 플레이어가 필요합니다!', 'error');
        return;
      }
      slot.isBot = !slot.isBot;
      if (slot.isBot && slot.name.startsWith('플레이어')) {
        slot.name = `${av.name}-AI`;
      } else if (!slot.isBot && slot.name.endsWith('-AI')) {
        slot.name = `플레이어 ${i + 1}`;
      }
      renderLocalSlots();
    });

    list.appendChild(row);
  }
}

function startLocalGame() {
  sound.boost();
  stopLocalBotTimer();
  app.isOnline = false;
  app.room = null;
  app.winnerShown = false;
  clearPendingTargets();

  const configs = app.localSlots.slice(0, app.localCount).map((s, idx) => ({
    id: `local_${idx + 1}`,
    name: s.name.trim() || `플레이어 ${idx + 1}`,
    avatarIndex: idx % AVATARS.length,
    isBot: s.isBot,
    connected: true,
  }));

  app.gameState = createInitialGameState(configs, app.localTrackMode);
  $('modal-winner').classList.add('hidden');
  $('game-chat-messages').innerHTML = '';
  switchScreen('game');
  renderArena(app.gameState);
  scheduleLocalBotIfNeeded();
}

function stopLocalBotTimer() {
  if (app.localBotTimer) {
    clearTimeout(app.localBotTimer);
    app.localBotTimer = null;
  }
}

function scheduleLocalBotIfNeeded() {
  stopLocalBotTimer();
  if (app.isOnline || !app.gameState || app.gameState.phase !== 'action') return;
  const active = getActivePlayer(app.gameState);
  if (!active || !active.isBot) return;

  app.localBotTimer = setTimeout(() => {
    app.localBotTimer = null;
    if (app.isOnline || !app.gameState || app.gameState.phase !== 'action') return;
    const current = getActivePlayer(app.gameState);
    if (!current || !current.isBot) return;

    const decision = decideBotAction(app.gameState, current.id);
    if (!decision) return;

    if (decision.action === 'card') {
      const res = playCard(app.gameState, current.id, decision.cardIndex, decision.payload);
      if (res.ok) {
        onGameStateUpdated(app.gameState);
        scheduleLocalBotIfNeeded();
        return;
      }
    }

    const diceMode = decision.action === 'roll' ? decision.diceMode : 'normal';
    const chosenValue = decision.action === 'roll' ? decision.chosenValue : null;
    rollDice(app.gameState, current.id, diceMode, chosenValue);
    onGameStateUpdated(app.gameState);
    if (app.gameState.phase === 'action') {
      scheduleLocalBotIfNeeded();
    }
  }, 950);
}

// ---------------- Online Room Logic ----------------
function renderRoom(room) {
  app.room = room;
  const isHost = room.hostId === app.myClientId;
  $('room-code-display').textContent = room.code;
  $('room-member-count').textContent = String(room.members.length);

  // Host controls visibility
  $('room-host-controls').classList.toggle('hidden', !isHost);
  $('btn-add-bot').disabled = room.members.length >= 4;

  // Track mode toggle sync
  $('room-track-toggle')
    .querySelectorAll('.seg-btn')
    .forEach((btn) => btn.classList.toggle('active', btn.dataset.mode === room.mode));

  // Render 4 slots
  const slotsEl = $('room-slots');
  slotsEl.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const m = room.members[i];
    const card = document.createElement('div');
    if (!m) {
      card.className = 'room-slot-card empty';
      card.textContent = '빈 슬롯 — 친구 초대 또는 AI 봇 추가';
    } else {
      const av = AVATARS[m.avatarIndex % AVATARS.length];
      card.className = 'room-slot-card';
      card.style.borderColor = m.id === app.myClientId ? av.color : '';
      const isMemberHost = m.id === room.hostId;
      card.innerHTML = `
        <div class="slot-avatar-badge" style="background:${av.bg}; color:${av.color}; border:1px solid ${av.color}">${av.icon}</div>
        <div class="room-slot-info">
          <div class="room-slot-name">${escapeHtml(m.name)} ${m.id === app.myClientId ? '<small style="color:#00f5ff">(나)</small>' : ''}</div>
          <div class="room-slot-meta">
            ${isMemberHost ? '<span class="badge-tag host">👑 방장</span>' : ''}
            ${m.isBot ? '<span class="badge-tag bot">🤖 AI 봇</span>' : ''}
            ${!isMemberHost && !m.isBot ? `<span class="badge-tag ${m.ready ? 'ready' : ''}">${m.ready ? '✔ 준비 완료' : '대기 중'}</span>` : ''}
          </div>
        </div>
        ${isHost && m.isBot ? `<button type="button" class="btn btn-ghost btn-xs btn-rm-bot" data-bot="${m.id}">제거</button>` : ''}
      `;
      const rmBtn = card.querySelector('.btn-rm-bot');
      if (rmBtn) {
        rmBtn.addEventListener('click', () => {
          sound.click();
          net.send({ type: 'remove_bot', botId: m.id });
        });
      }
    }
    slotsEl.appendChild(card);
  }

  // Avatar Picker
  const me = room.members.find((m) => m.id === app.myClientId);
  const pickerEl = $('room-avatar-picker');
  pickerEl.innerHTML = '';
  AVATARS.forEach((av, idx) => {
    const takenByOther = room.members.some((m) => m.id !== app.myClientId && m.avatarIndex === idx);
    const isSelected = me && me.avatarIndex === idx;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `avatar-pick-btn ${isSelected ? 'selected' : ''} ${takenByOther ? 'taken' : ''}`;
    btn.style.color = av.color;
    btn.style.borderColor = isSelected ? av.color : '';
    btn.disabled = takenByOther;
    btn.innerHTML = `<span>${av.icon}</span><span>${av.name}</span>`;
    btn.addEventListener('click', () => {
      sound.click();
      net.send({ type: 'change_avatar', avatarIndex: idx });
    });
    pickerEl.appendChild(btn);
  });

  // Footer start/ready button
  const allReady = room.members.every((m) => m.isBot || m.id === room.hostId || m.ready);
  const startBtn = $('btn-start-online');
  const readyBtn = $('btn-ready-toggle');
  const hint = $('room-wait-hint');

  if (isHost) {
    startBtn.classList.remove('hidden');
    readyBtn.classList.add('hidden');
    startBtn.disabled = room.members.length < 2 || !allReady;
    hint.textContent =
      room.members.length < 2
        ? '최소 2명 이상 필요합니다. 친구에게 방 코드를 공유하거나 AI 봇을 추가하세요!'
        : allReady
          ? '모두 준비 완료! 레이스를 시작하세요!'
          : '모든 참가자가 준비 완료를 누를 때까지 기다려 주세요.';
  } else {
    startBtn.classList.add('hidden');
    readyBtn.classList.remove('hidden');
    const amReady = Boolean(me?.ready);
    readyBtn.textContent = amReady ? '✔ 준비 취소' : '⚡ 준비 완료';
    readyBtn.classList.toggle('btn-lime', !amReady);
    readyBtn.classList.toggle('btn-ghost', amReady);
    hint.textContent = amReady
      ? '방장이 게임을 시작하길 기다리는 중...'
      : '준비 완료 버튼을 눌러 주세요!';
  }
}

function appendChatMessage(containerEl, msg) {
  const div = document.createElement('div');
  const isSys = msg.avatarIndex === -1;
  div.className = `chat-msg ${isSys ? 'system' : ''}`;
  const color = isSys ? '#ffae00' : AVATARS[msg.avatarIndex % AVATARS.length].color;
  div.innerHTML = `<span class="chat-sender" style="color:${color}">${escapeHtml(msg.senderName)}:</span>${escapeHtml(msg.text)}`;
  containerEl.appendChild(div);
  containerEl.scrollTop = containerEl.scrollHeight;
}

// ---------------- Game Arena Rendering & FX ----------------
function applyNeonNonDiceEvents(state, events) {
  for (const ev of events) {
    if (ev.type === 'dice') continue;
    if (ev.type === 'move') {
      const steps = Math.max(1, Math.min(8, Math.abs(ev.to - ev.from)));
      for (let i = 0; i < steps; i++) {
        setTimeout(() => sound.step(i), 80 + i * 75);
      }
    } else if (ev.type === 'boost' || ev.type === 'portal' || ev.type === 'warp' || ev.type === 'gamble_self') {
      sound.boost();
      if (ev.text) boardRenderer.spawnCallout(ev.tileIndex ?? 0, ev.text);
    } else if (ev.type === 'trap_hit' || ev.type === 'hazard' || ev.type === 'portal_down' || ev.type === 'clash' || ev.type === 'push' || ev.type === 'gamble_hit') {
      sound.explosion();
      boardRenderer.shakeBoard();
      if (ev.text) boardRenderer.spawnCallout(ev.tileIndex ?? 0, ev.text, 'hazard');
    } else if (ev.type === 'swap') {
      sound.swap();
      boardRenderer.shakeBoard();
      boardRenderer.spawnCallout(ev.tileIndex ?? 0, ev.text || '🔀 위치 스왑!', 'swap');
    } else if (ev.type === 'shield_block') {
      sound.shield();
      boardRenderer.spawnCallout(ev.tileIndex ?? 0, ev.text || '🛡️ 실드 방어!', 'shield');
    } else if (ev.type === 'card_used' || ev.type === 'draw_card' || ev.type === 'energy' || ev.type === 'trap_placed' || ev.type === 'freeze' || ev.type === 'chaos') {
      if (ev.type === 'card_used' || ev.type === 'draw_card') sound.card();
      if (ev.text) boardRenderer.spawnCallout(ev.tileIndex ?? 0, ev.text);
    } else if (ev.type === 'victory') {
      sound.victory();
      boardRenderer.spawnCallout(state.finishIndex, ev.text || '👑 우승!', 'swap');
    }
  }

  renderArena(state);

  if (state.phase === 'finished' && !app.winnerShown) {
    app.winnerShown = true;
    setTimeout(() => showWinnerModal(state), 750);
  }
}

function onGameStateUpdated(state) {
  app.gameState = state;
  clearPendingTargets();

  const events = state.lastEvents || [];
  const diceEv = events.find((e) => e.type === 'dice');

  if (diceEv) {
    animateDiceRoll(
      diceEv.rawRoll,
      diceEv.diceMode,
      diceEv.totalSteps,
      diceEv.wasFrozen,
      diceEv.turboBonus,
      () => applyNeonNonDiceEvents(app.gameState, events)
    );
    return;
  }

  applyNeonNonDiceEvents(state, events);
}

function animateDiceRoll(finalVal, diceMode, totalSteps, wasFrozen, turboBonus, onComplete = null) {
  const dieEl = $('neon-die');
  const valEl = $('neon-die-value');
  const subEl = $('neon-die-sub');
  const faces = DICE_MODES[diceMode]?.faces || [1, 2, 3, 4, 5, 6];

  app.diceRollingAnim = true;
  $('btn-roll-normal').disabled = true;
  $('btn-roll-turbo').disabled = true;
  $('btn-roll-precision').disabled = true;
  dieEl.classList.add('rolling');
  subEl.textContent = `${DICE_MODES[diceMode]?.shortName || '일반'} 굴리는 중...`;

  let ticks = 0;
  const timer = setInterval(() => {
    sound.diceTick();
    valEl.textContent = String(faces[Math.floor(Math.random() * faces.length)]);
    ticks++;
    if (ticks >= 8) {
      clearInterval(timer);
      dieEl.classList.remove('rolling');
      valEl.textContent = String(finalVal);
      const parts = [`총 ${totalSteps}칸`];
      if (wasFrozen) parts.push('🧊감속');
      if (turboBonus > 0) parts.push(`⚡+${turboBonus}`);
      subEl.textContent = parts.join(' · ');
      app.diceRollingAnim = false;
      if (onComplete) onComplete();
      else if (app.gameState) renderControlDeck(app.gameState);
    }
  }, 60);
}

function renderArena(state) {
  // Top HUD
  $('hud-mode-badge').textContent = state.mode === 'speed' ? 'SPEED 28' : 'CLASSIC 40';
  const roomBadge = $('hud-room-badge');
  if (app.isOnline && app.room) {
    roomBadge.textContent = `ROOM: ${app.room.code}`;
    roomBadge.classList.remove('hidden');
  } else {
    roomBadge.classList.add('hidden');
  }

  const active = getActivePlayer(state);
  const activeAv = active ? AVATARS[active.avatarIndex % AVATARS.length] : AVATARS[0];
  $('turn-avatar-dot').style.background = activeAv.color;
  $('turn-avatar-dot').style.color = activeAv.color;
  $('hud-round').textContent = `R${state.round}`;

  if (state.phase === 'finished') {
    const winner = state.players.find((p) => p.id === state.winnerId);
    $('turn-banner-text').textContent = `👑 ${winner ? winner.name : ''} 우승!`;
  } else if (active) {
    const isMine = app.isOnline ? active.id === app.myClientId : !active.isBot;
    $('turn-banner-text').textContent = active.isBot
      ? `🤖 ${active.name} 생각 중...`
      : isMine
        ? `${activeAv.icon} ${active.name}님의 턴! (행동하세요)`
        : `${activeAv.icon} ${active.name}님의 턴`;
  }

  // Board
  const viewerId = app.isOnline ? app.myClientId : active?.id;
  boardRenderer.render(state, {
    targetingMine: app.pendingMineCardIndex !== null,
    myPlayerId: viewerId,
  });

  // Control Deck
  renderControlDeck(state);

  // Scoreboard
  renderScoreboard(state);

  // Log
  renderLog(state);
}

function renderControlDeck(state) {
  const deckEl = $('control-deck');
  const deckPlayer = getDeckPlayer(state);
  const canAct = canControlCurrentTurn(state);
  deckEl.classList.toggle('not-my-turn', !canAct);

  if (!deckPlayer) return;
  const av = AVATARS[deckPlayer.avatarIndex % AVATARS.length];
  const avEl = $('deck-avatar');
  avEl.textContent = av.icon;
  avEl.style.background = av.bg;
  avEl.style.color = av.color;
  avEl.style.border = `1px solid ${av.color}`;

  $('deck-player-name').textContent = deckPlayer.name + (deckPlayer.isBot ? ' (AI)' : '');

  // Buff pills
  const buffsEl = $('deck-buffs');
  const buffs = [];
  if (deckPlayer.shield) buffs.push('<span class="buff-pill">🛡️ 실드 ON</span>');
  if (deckPlayer.turboBonus > 0) buffs.push(`<span class="buff-pill turbo">⚡ +${deckPlayer.turboBonus} 부스트</span>`);
  if (deckPlayer.frozen) buffs.push('<span class="buff-pill frozen">🧊 감속 상태</span>');
  buffsEl.innerHTML = buffs.join('');

  // Energy
  $('deck-energy-text').textContent = `${deckPlayer.energy} / ${deckPlayer.maxEnergy}`;
  $('deck-energy-fill').style.width = `${(deckPlayer.energy / deckPlayer.maxEnergy) * 100}%`;

  // Hand of cards
  const hand = deckPlayer.hand || [];
  $('deck-hand-count').textContent = `${hand.length} / ${MAX_HAND_SIZE}`;
  const handEl = $('deck-hand');
  handEl.innerHTML = '';

  for (let i = 0; i < MAX_HAND_SIZE; i++) {
    const cardId = hand[i];
    if (!cardId) {
      const empty = document.createElement('div');
      empty.className = 'empty-hand-slot';
      empty.textContent = '빈 슬롯';
      handEl.appendChild(empty);
      continue;
    }
    const card = CARDS[cardId];
    const affordable = deckPlayer.energy >= card.cost;
    const shieldDup = cardId === 'shield' && deckPlayer.shield;
    const playable = canAct && affordable && !shieldDup;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `item-card ${playable ? 'playable' : ''}`;
    btn.style.setProperty('--card-color', card.color);
    btn.disabled = !playable;
    btn.innerHTML = `
      <div>
        <div class="item-card-top">
          <span class="item-card-icon">${card.icon}</span>
          <span class="item-card-cost">⚡${card.cost}</span>
        </div>
        <div class="item-card-name" style="color:${card.color}">${card.name}</div>
      </div>
      <div class="item-card-desc">${card.desc}</div>
    `;
    btn.addEventListener('click', () => handleCardClick(i, card));
    handEl.appendChild(btn);
  }

  // Dice buttons
  $('btn-roll-normal').disabled = !canAct;
  $('btn-roll-turbo').disabled = !canAct || deckPlayer.energy < DICE_MODES.turbo.cost;
  $('btn-roll-precision').disabled = !canAct || deckPlayer.energy < DICE_MODES.precision.cost;
  if (!canAct) {
    $('precision-picker').classList.add('hidden');
  }
}

function renderScoreboard(state) {
  const listEl = $('scoreboard-list');
  const ranked = getRankings(state);
  const activeId = state.players[state.turnIndex]?.id;

  listEl.innerHTML = ranked
    .map((p, idx) => {
      const av = AVATARS[p.avatarIndex % AVATARS.length];
      const pct = Math.min(100, Math.round((p.pos / state.finishIndex) * 100));
      const isTurn = p.id === activeId && state.phase === 'action';
      const statusIcons = [
        p.shield ? '🛡️' : '',
        p.frozen ? '🧊' : '',
        p.turboBonus > 0 ? '⚡' : '',
      ].join('');
      const cardCount = p.handCount ?? p.hand.length;
      return `
        <div class="score-row ${isTurn ? 'is-active' : ''}" style="--row-color:${av.color}">
          <div class="score-rank">${idx + 1}</div>
          <div class="score-avatar" style="background:${av.bg}; color:${av.color}; border:1px solid ${av.color}">${av.icon}</div>
          <div class="score-body">
            <div class="score-name-line">
              <span class="score-name">${escapeHtml(p.name)} ${statusIcons}</span>
              <span class="score-pos">${p.pos}/${state.finishIndex}</span>
            </div>
            <div class="score-progress">
              <div class="score-progress-fill" style="width:${pct}%; background:${av.color}; box-shadow:0 0 8px ${av.glow}"></div>
            </div>
            <div class="score-meta">
              <span>⚡${p.energy}</span>
              <span>🃏${cardCount}</span>
              ${p.isBot ? '<span>🤖AI</span>' : ''}
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderLog(state) {
  const list = $('game-log-list');
  list.innerHTML = (state.log || [])
    .map((item) => `<div class="log-item ${item.type || ''}">${escapeHtml(item.text)}</div>`)
    .join('');
}

// ---------------- Player Actions (Cards & Dice) ----------------
function clearPendingTargets() {
  app.pendingMineCardIndex = null;
  app.pendingOpponentCardIndex = null;
  $('tile-target-banner').classList.add('hidden');
  $('modal-target').classList.add('hidden');
  $('precision-picker').classList.add('hidden');
}

function handleCardClick(cardIndex, card) {
  if (!canControlCurrentTurn(app.gameState)) return;
  sound.click();
  $('precision-picker').classList.add('hidden');

  if (card.target === 'self') {
    executeCardAction(cardIndex, {});
  } else if (card.target === 'opponent') {
    openTargetModal(cardIndex, card);
  } else if (card.target === 'tile') {
    app.pendingMineCardIndex = cardIndex;
    $('tile-target-banner').classList.remove('hidden');
    renderArena(app.gameState);
  }
}

function handleBoardTileClick(tileIndex) {
  if (app.pendingMineCardIndex === null || !app.gameState) return;
  const idx = app.pendingMineCardIndex;
  const state = app.gameState;
  const valid =
    tileIndex > 0 &&
    tileIndex < state.finishIndex &&
    !state.traps.some((t) => t.tileIndex === tileIndex) &&
    !state.players.some((p) => p.pos === tileIndex);

  if (!valid) {
    showToast('빈 트랙 칸(출발/결승 및 플레이어 위치 제외)에만 지뢰를 설치할 수 있습니다!', 'error');
    return;
  }

  clearPendingTargets();
  executeCardAction(idx, { tileIndex });
}

function openTargetModal(cardIndex, card) {
  app.pendingOpponentCardIndex = cardIndex;
  const state = app.gameState;
  const active = getActivePlayer(state);
  const opponents = state.players
    .filter((p) => p.id !== active.id)
    .sort((a, b) => b.pos - a.pos);

  $('target-modal-title').textContent = `${card.icon} ${card.name} — 대상 선택`;
  $('target-modal-desc').textContent = card.desc;

  const listEl = $('target-player-list');
  listEl.innerHTML = '';
  for (const opp of opponents) {
    const av = AVATARS[opp.avatarIndex % AVATARS.length];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'target-option-btn';
    btn.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px">
        <span class="slot-avatar-badge" style="background:${av.bg};color:${av.color};border:1px solid ${av.color}">${av.icon}</span>
        <div style="text-align:left">
          <div style="font-weight:800">${escapeHtml(opp.name)}</div>
          <div style="font-size:0.78rem;color:#94a3b8">${opp.pos}번 칸 (결승까지 ${state.finishIndex - opp.pos}칸)</div>
        </div>
      </div>
      <div style="font-size:0.82rem;font-weight:700;color:${opp.shield ? '#38bdf8' : '#ff2a85'}">
        ${opp.shield ? '🛡️ 실드 보유' : '🎯 선택'}
      </div>
    `;
    btn.addEventListener('click', () => {
      const idx = app.pendingOpponentCardIndex;
      clearPendingTargets();
      executeCardAction(idx, { targetId: opp.id });
    });
    listEl.appendChild(btn);
  }

  $('modal-target').classList.remove('hidden');
}

function executeCardAction(cardIndex, payload) {
  if (!app.gameState) return;
  if (app.isOnline) {
    net.send({ type: 'play_card', cardIndex, payload });
  } else {
    const active = getActivePlayer(app.gameState);
    const res = playCard(app.gameState, active.id, cardIndex, payload);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    onGameStateUpdated(app.gameState);
  }
}

function executeRollAction(diceMode, chosenValue = null) {
  if (!canControlCurrentTurn(app.gameState)) return;
  clearPendingTargets();
  if (app.isOnline) {
    net.send({ type: 'roll_dice', diceMode, chosenValue });
  } else {
    const active = getActivePlayer(app.gameState);
    const res = rollDice(app.gameState, active.id, diceMode, chosenValue);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    onGameStateUpdated(app.gameState);
    scheduleLocalBotIfNeeded();
  }
}

// ---------------- Winner Modal ----------------
function showWinnerModal(state) {
  const rankings = getRankings(state);
  const champ = rankings[0];
  $('winner-title').textContent = `${champ.name} CHAMPION!`;
  $('winner-sub').textContent = `총 ${state.round}라운드 만에 NEON RUSH 서킷을 제패했습니다!`;

  $('winner-rankings').innerHTML = rankings
    .map((p, idx) => {
      const av = AVATARS[p.avatarIndex % AVATARS.length];
      const medal = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '4️⃣';
      return `
        <div class="winner-row ${idx === 0 ? 'first' : ''}">
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:1.3rem">${medal}</span>
            <span class="slot-avatar-badge" style="background:${av.bg};color:${av.color};border:1px solid ${av.color}">${av.icon}</span>
            <div>
              <div style="font-weight:800">${escapeHtml(p.name)}</div>
              <div style="font-size:0.75rem;color:#94a3b8">
                카드 ${p.stats.cardsUsed}회 · 충돌 ${p.stats.clashes}회 · 스왑 ${p.stats.swaps}회 · 지뢰피격 ${p.stats.trapsHit}회
              </div>
            </div>
          </div>
          <strong style="font-family:var(--font-display);color:${av.color}">${p.pos} / ${state.finishIndex}</strong>
        </div>
      `;
    })
    .join('');

  const isHostOrLocal = !app.isOnline || (app.room && app.room.hostId === app.myClientId);
  $('btn-rematch').classList.toggle('hidden', !isHostOrLocal);
  $('modal-winner').classList.remove('hidden');
}

// ---------------- Event Listeners & Networking ----------------
function bindEvents() {
  // Sound buttons
  const toggleSound = () => {
    sound.toggle();
    updateSoundButtons();
  };
  $('btn-home-sound').addEventListener('click', toggleSound);
  $('btn-game-sound').addEventListener('click', toggleSound);

  // Online track mode toggle (home)
  $('online-track-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.toggle-opt');
    if (!btn) return;
    sound.click();
    app.onlineTrackMode = btn.dataset.mode;
    $('online-track-toggle')
      .querySelectorAll('.toggle-opt')
      .forEach((b) => b.classList.toggle('active', b === btn));
  });

  // Create online room
  $('btn-create-room').addEventListener('click', () => {
    sound.click();
    if (!net.connected) {
      showToast('온라인 서버에 연결되지 않았습니다. node server.js로 서버를 실행해 주세요!', 'error');
      return;
    }
    const name = $('online-name').value.trim() || '네온레이서';
    localStorage.setItem('neon_rush_name', name);
    net.send({ type: 'create_room', name, mode: app.onlineTrackMode });
  });

  // Join online room
  $('btn-join-room').addEventListener('click', () => {
    sound.click();
    if (!net.connected) {
      showToast('온라인 서버에 연결되지 않았습니다.', 'error');
      return;
    }
    const code = $('join-code-input').value.trim().toUpperCase();
    if (code.length < 4) {
      showToast('4자리 방 코드를 입력해 주세요!', 'error');
      return;
    }
    const name = $('online-name').value.trim() || '도전자';
    localStorage.setItem('neon_rush_name', name);
    net.send({ type: 'join_room', code, name });
  });

  $('join-code-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-join-room').click();
  });

  // Local player count & track toggles
  $('local-count-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    app.localCount = Number(btn.dataset.count);
    $('local-count-toggle')
      .querySelectorAll('.seg-btn')
      .forEach((b) => b.classList.toggle('active', b === btn));
    renderLocalSlots();
  });

  $('local-track-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    app.localTrackMode = btn.dataset.mode;
    $('local-track-toggle')
      .querySelectorAll('.seg-btn')
      .forEach((b) => b.classList.toggle('active', b === btn));
  });

  $('btn-start-local').addEventListener('click', startLocalGame);

  // Room screen buttons
  $('btn-leave-room').addEventListener('click', () => {
    sound.click();
    net.send({ type: 'leave_room' });
    app.room = null;
    app.isOnline = false;
    switchScreen('home');
  });

  $('btn-copy-code').addEventListener('click', () => {
    if (!app.room) return;
    sound.click();
    copyToClipboard(app.room.code, `방 코드 [${app.room.code}] 복사 완료!`);
  });

  $('btn-copy-link').addEventListener('click', () => {
    if (!app.room) return;
    sound.click();
    const link = `${location.origin}${location.pathname}?room=${app.room.code}`;
    copyToClipboard(link, '초대 링크 복사 완료! 친구에게 공유하세요.');
  });

  $('room-track-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    net.send({ type: 'set_mode', mode: btn.dataset.mode });
  });

  $('btn-add-bot').addEventListener('click', () => {
    sound.click();
    net.send({ type: 'add_bot' });
  });

  $('btn-ready-toggle').addEventListener('click', () => {
    sound.click();
    net.send({ type: 'toggle_ready' });
  });

  $('btn-start-online').addEventListener('click', () => {
    sound.boost();
    net.send({ type: 'start_game' });
  });

  // Room chat form
  $('room-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('room-chat-input');
    const text = input.value.trim();
    if (!text) return;
    net.send({ type: 'chat', text });
    input.value = '';
  });

  // In-game chat form
  $('game-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('game-chat-input');
    const text = input.value.trim();
    if (!text) return;
    if (app.isOnline) {
      net.send({ type: 'chat', text });
    } else {
      const p = getDeckPlayer(app.gameState);
      appendChatMessage($('game-chat-messages'), {
        senderName: p ? p.name : '플레이어',
        avatarIndex: p ? p.avatarIndex : 0,
        text,
      });
    }
    input.value = '';
  });

  // Side tabs (log vs chat)
  $('tab-log').addEventListener('click', () => {
    app.activeSideTab = 'log';
    $('tab-log').classList.add('active');
    $('tab-chat').classList.remove('active');
    $('game-log-list').classList.remove('hidden');
    $('game-chat-wrap').classList.add('hidden');
  });

  $('tab-chat').addEventListener('click', () => {
    app.activeSideTab = 'chat';
    app.hasUnreadChat = false;
    $('chat-unread-dot').classList.add('hidden');
    $('tab-chat').classList.add('active');
    $('tab-log').classList.remove('active');
    $('game-chat-wrap').classList.remove('hidden');
    $('game-log-list').classList.add('hidden');
  });

  // Emoji reactions
  $('emoji-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.emoji-btn');
    if (!btn) return;
    sound.click();
    const emoji = btn.dataset.emoji;
    if (app.isOnline) {
      net.send({ type: 'emoji', emoji });
    } else {
      const p = getDeckPlayer(app.gameState);
      const av = p ? AVATARS[p.avatarIndex % AVATARS.length] : AVATARS[0];
      spawnFloatingEmoji(emoji, p ? p.name : 'PLAYER', av.color);
    }
  });

  // Dice buttons
  $('btn-roll-normal').addEventListener('click', () => executeRollAction('normal'));
  $('btn-roll-turbo').addEventListener('click', () => executeRollAction('turbo'));
  $('btn-roll-precision').addEventListener('click', () => {
    if (!canControlCurrentTurn(app.gameState)) return;
    sound.click();
    $('precision-picker').classList.toggle('hidden');
  });

  $('precision-picker').addEventListener('click', (e) => {
    const btn = e.target.closest('.prec-num');
    if (!btn) return;
    executeRollAction('precision', Number(btn.dataset.val));
  });

  // Cancel mine targeting / close target modal
  $('btn-cancel-tile-target').addEventListener('click', () => {
    clearPendingTargets();
    if (app.gameState) renderArena(app.gameState);
  });
  $('btn-close-target').addEventListener('click', clearPendingTargets);
  $('modal-target').querySelector('.modal-backdrop').addEventListener('click', clearPendingTargets);

  // Copy room code from HUD
  $('hud-room-badge').addEventListener('click', () => {
    if (app.room) {
      copyToClipboard(app.room.code, `방 코드 [${app.room.code}] 복사 완료!`);
    }
  });

  // Exit game
  $('btn-game-exit').addEventListener('click', () => {
    sound.click();
    stopLocalBotTimer();
    clearPendingTargets();
    $('modal-winner').classList.add('hidden');
    if (app.isOnline) {
      net.send({ type: 'leave_room' });
      app.room = null;
      app.isOnline = false;
    }
    app.gameState = null;
    switchScreen('home');
  });

  // Winner modal buttons
  $('btn-rematch').addEventListener('click', () => {
    sound.boost();
    $('modal-winner').classList.add('hidden');
    app.winnerShown = false;
    if (app.isOnline) {
      net.send({ type: 'rematch' });
    } else {
      startLocalGame();
    }
  });

  $('btn-winner-lobby').addEventListener('click', () => {
    sound.click();
    stopLocalBotTimer();
    $('modal-winner').classList.add('hidden');
    if (app.isOnline && app.room && app.room.hostId === app.myClientId) {
      net.send({ type: 'back_to_lobby' });
    } else if (app.isOnline) {
      net.send({ type: 'leave_room' });
      app.room = null;
      app.isOnline = false;
      switchScreen('home');
    } else {
      switchScreen('home');
    }
  });
}

function bindNetwork() {
  net.on('status', ({ connected, dropped }) => {
    const pill = $('ws-status-pill');
    if (connected) {
      pill.textContent = '온라인 멀티플레이 서버 연결됨 (준비 완료)';
      pill.className = 'ws-status online';
    } else {
      pill.textContent = '서버 오프라인 — 로컬 멀티플레이는 지금 바로 가능!';
      pill.className = 'ws-status offline';
      if (dropped && app.isOnline) {
        showToast('서버 연결이 끊어졌습니다. 재연결 시도 중...', 'error');
      }
    }
  });

  net.on('welcome', ({ clientId }) => {
    app.myClientId = clientId;
  });

  net.on('room_joined', ({ clientId, room }) => {
    app.myClientId = clientId;
    app.isOnline = true;
    app.winnerShown = false;
    $('room-chat-messages').innerHTML = '';
    $('game-chat-messages').innerHTML = '';
    renderRoom(room);
    switchScreen('room');
    showToast(`방 [${room.code}]에 입장했습니다!`);
  });

  net.on('room_update', ({ room }) => {
    renderRoom(room);
  });

  net.on('returned_to_lobby', () => {
    $('modal-winner').classList.add('hidden');
    app.gameState = null;
    app.winnerShown = false;
    switchScreen('room');
  });

  net.on('game_state', ({ state }) => {
    if (app.screen !== 'game') {
      app.winnerShown = false;
      $('modal-winner').classList.add('hidden');
      switchScreen('game');
    }
    onGameStateUpdated(state);
  });

  net.on('emoji', ({ emoji, senderName, avatarIndex }) => {
    const av = AVATARS[avatarIndex % AVATARS.length] || AVATARS[0];
    spawnFloatingEmoji(emoji, senderName, av.color);
  });

  net.on('chat', (msg) => {
    appendChatMessage($('room-chat-messages'), msg);
    appendChatMessage($('game-chat-messages'), msg);
    if (app.screen === 'game' && app.activeSideTab !== 'chat') {
      app.hasUnreadChat = true;
      $('chat-unread-dot').classList.remove('hidden');
    }
  });

  net.on('error', ({ error }) => {
    showToast(error || '요청을 처리할 수 없습니다.', 'error');
  });

  net.connect();
}

// ---------------- Bootstrap ----------------
function init() {
  initRulesModal();
  renderLocalSlots();
  updateSoundButtons();
  bindEvents();
  bindNetwork();

  // Restore saved nickname & auto-fill invite room code from URL (?room=XXXX)
  const savedName = localStorage.getItem('neon_rush_name');
  if (savedName) $('online-name').value = savedName;

  const params = new URLSearchParams(location.search);
  const inviteRoom = params.get('room');
  if (inviteRoom) {
    $('join-code-input').value = inviteRoom.toUpperCase().slice(0, 4);
    showToast(`초대된 방 코드 [${inviteRoom.toUpperCase().slice(0, 4)}]가 자동 입력되었습니다! 닉네임 입력 후 참가하세요.`);
  }
}

init();
