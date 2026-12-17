// LAS VEGAS (Classic Original Rules) — Frontend Controller
import {
  DICE_PER_PLAYER,
  PLAYER_COLORS,
  formatMoney,
  createInitialGameState,
  rollPlayerDice,
  placeDice,
  startNextRound,
  evaluateCasino,
  previewPlacement,
  getRankings,
  decideBotFace,
} from '../../shared/vegasEngine.js';
import { sound } from './sound.js';
import { NetworkClient } from './network.js';
import { Vegas3DStage } from './vegas3d.js';

// 3x3 Pip patterns for die faces 1..6
const PIP_PATTERNS = {
  1: [0, 0, 0, 0, 1, 0, 0, 0, 0],
  2: [1, 0, 0, 0, 0, 0, 0, 0, 1],
  3: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  4: [1, 0, 1, 0, 0, 0, 1, 0, 1],
  5: [1, 0, 1, 0, 1, 0, 1, 0, 1],
  6: [1, 0, 1, 1, 0, 1, 1, 0, 1],
};

function renderPipDieHTML(face, colorObj = null, extraClass = '') {
  const pattern = PIP_PATTERNS[face] || PIP_PATTERNS[1];
  const style = colorObj
    ? `style="--die-bg:${colorObj.hex};--die-dark:${colorObj.dark};--die-pip:${colorObj.pip}"`
    : '';
  const pips = pattern.map((on) => `<span class="pip ${on ? 'on' : ''}"></span>`).join('');
  return `<span class="pip-die ${extraClass}" ${style} aria-label="${face}">${pips}</span>`;
}

// ---------------- App State ----------------
const app = {
  screen: 'home',
  isOnline: false,
  localCount: 4,
  localSlots: [
    { name: '플레이어 1', isBot: false },
    { name: '플레이어 2', isBot: false },
    { name: '딜러 잭', isBot: true },
    { name: '골드 퀸', isBot: true },
    { name: '매버릭', isBot: true },
  ],
  room: null,
  myClientId: null,
  gameState: null,
  localBotTimer: null,
  hoverFace: null,
  lastActionTs: 0,
  lastDealtRound: 0,
  lastShownRoundModal: 0,
  winnerShown: false,
  activeSideTab: 'log',
  enable3D: true,
  animating3D: false,
  animSeq: 0,
};

const net = new NetworkClient();
const $ = (id) => document.getElementById(id);
const stage3d = new Vegas3DStage($('vegas-3d-canvas'));

const screens = {
  home: $('screen-home'),
  room: $('screen-room'),
  game: $('screen-game'),
};

function switchScreen(name) {
  app.screen = name;
  Object.entries(screens).forEach(([k, el]) => el.classList.toggle('active', k === name));
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(text, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = text;
  $('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function copyText(text, msg) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(msg),
      () => fallbackCopy(text, msg)
    );
  } else {
    fallbackCopy(text, msg);
  }
}

function fallbackCopy(text, msg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    showToast(msg);
  } catch {
    showToast(`복사 실패: ${text}`, 'error');
  }
  ta.remove();
}

function spawnFloatingEmoji(emoji, senderName, color = '#f4c453') {
  const el = document.createElement('div');
  el.className = 'floating-emoji';
  el.style.left = `${14 + Math.random() * 72}%`;
  el.innerHTML = `<span class="fe-icon">${emoji}</span><span class="fe-name" style="color:${color}">${escapeHtml(senderName)}</span>`;
  $('emoji-stage').appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function updateSoundButtons() {
  const on = sound.enabled;
  $('btn-home-sound').textContent = on ? '🔊 사운드 ON' : '🔇 사운드 OFF';
  $('btn-game-sound').textContent = on ? '🔊' : '🔇';
}

function getActivePlayer(state) {
  if (!state) return null;
  return state.players[state.turnIndex] || null;
}

function canControlTurn(state) {
  if (!state || app.animating3D) return false;
  if (state.phase !== 'roll' && state.phase !== 'choose') return false;
  const active = getActivePlayer(state);
  if (!active || active.isBot) return false;
  if (app.isOnline) return active.id === app.myClientId;
  return true;
}

// ---------------- Home Local Config ----------------
function renderLocalSlots() {
  const list = $('local-player-list');
  list.innerHTML = '';
  for (let i = 0; i < app.localCount; i++) {
    const slot = app.localSlots[i];
    const col = PLAYER_COLORS[i % PLAYER_COLORS.length];
    const row = document.createElement('div');
    row.className = 'local-slot';
    row.innerHTML = `
      ${renderPipDieHTML(i + 1, col)}
      <input type="text" maxlength="12" value="${escapeHtml(slot.name)}" />
      <button type="button" class="bot-toggle-btn ${slot.isBot ? 'is-bot' : ''}">
        ${slot.isBot ? '🤖 AI 딜러' : '👤 사람'}
      </button>
    `;
    row.querySelector('input').addEventListener('input', (e) => {
      slot.name = e.target.value;
    });
    row.querySelector('.bot-toggle-btn').addEventListener('click', () => {
      sound.click();
      const humanCount = app.localSlots.slice(0, app.localCount).filter((s) => !s.isBot).length;
      if (!slot.isBot && humanCount <= 1) {
        showToast('최소 1명의 사람 플레이어가 필요합니다!', 'error');
        return;
      }
      slot.isBot = !slot.isBot;
      renderLocalSlots();
    });
    list.appendChild(row);
  }
}

function stopLocalBotTimer() {
  if (app.localBotTimer) {
    clearTimeout(app.localBotTimer);
    app.localBotTimer = null;
  }
}

function startLocalGame() {
  sound.payout();
  stopLocalBotTimer();
  app.isOnline = false;
  app.room = null;
  app.hoverFace = null;
  app.lastActionTs = 0;
  app.lastDealtRound = 0;
  app.lastShownRoundModal = 0;
  app.winnerShown = false;

  const configs = app.localSlots.slice(0, app.localCount).map((s, idx) => ({
    id: `local_${idx + 1}`,
    name: s.name.trim() || `플레이어 ${idx + 1}`,
    colorIndex: idx % PLAYER_COLORS.length,
    isBot: s.isBot,
    connected: true,
  }));

  app.gameState = createInitialGameState(configs);
  $('modal-round').classList.add('hidden');
  $('modal-winner').classList.add('hidden');
  $('game-chat-messages').innerHTML = '';
  switchScreen('game');
  renderArena(app.gameState);
  triggerRoundDealAnimation(app.gameState);
}

function triggerRoundDealAnimation(state) {
  if (!state || app.lastDealtRound === state.round) {
    scheduleLocalBotIfNeeded();
    return;
  }
  app.lastDealtRound = state.round;
  if (!app.enable3D || !stage3d.ready) {
    scheduleLocalBotIfNeeded();
    return;
  }

  stopLocalBotTimer();
  app.animating3D = true;
  const mySeq = ++app.animSeq;

  // Hide all banknotes initially so each bill physically lands onto its casino board!
  const allBills = document.querySelectorAll('.phys-banknote');
  allBills.forEach((b) => {
    b.classList.remove('bill-landed');
    b.classList.add('dealing-hidden');
  });

  $('btn-roll-dice').disabled = true;
  $('tray-prompt').textContent = `💵 ROUND ${state.round} — 카지노 보드 위에 지폐를 배치하고 있습니다...`;

  requestAnimationFrame(() => {
    stage3d
      .animateDealBanknotes(
        state.casinos,
        () => sound.cardFlick(),
        (casinoId, billIdx) => {
          if (mySeq !== app.animSeq) return;
          const slot = document.querySelector(
            `.phys-banknote[data-casino="${casinoId}"][data-bill-idx="${billIdx}"]`
          );
          if (slot) {
            slot.classList.remove('dealing-hidden');
            slot.classList.add('bill-landed');
          }
        }
      )
      .then(() => {
        if (mySeq !== app.animSeq) return;
        // Safety: make sure every bill is visible
        document.querySelectorAll('.phys-banknote.dealing-hidden').forEach((b) => {
          b.classList.remove('dealing-hidden');
        });
        app.animating3D = false;
        renderDiceTray(app.gameState);
        scheduleLocalBotIfNeeded();
      });
  });
}

function scheduleLocalBotIfNeeded() {
  stopLocalBotTimer();
  if (app.isOnline || !app.gameState || app.animating3D) return;
  const st = app.gameState;
  if (st.phase !== 'roll' && st.phase !== 'choose') return;
  const active = getActivePlayer(st);
  if (!active || !active.isBot) return;

  const delay = st.phase === 'roll' ? 750 : 850;
  app.localBotTimer = setTimeout(() => {
    app.localBotTimer = null;
    if (app.isOnline || !app.gameState || app.animating3D) return;
    const current = getActivePlayer(app.gameState);
    if (!current || !current.isBot) return;

    if (app.gameState.phase === 'roll') {
      rollPlayerDice(app.gameState, current.id);
      onGameStateUpdated(app.gameState);
    } else if (app.gameState.phase === 'choose') {
      const face = decideBotFace(app.gameState, current.id);
      if (face != null) {
        placeDice(app.gameState, current.id, face);
        onGameStateUpdated(app.gameState);
      }
    }
  }, delay);
}

// ---------------- Online Waiting Room ----------------
function renderRoom(room) {
  app.room = room;
  const isHost = room.hostId === app.myClientId;
  $('room-code-display').textContent = room.code;
  $('room-member-count').textContent = String(room.members.length);
  $('room-host-controls').classList.toggle('hidden', !isHost);
  $('btn-add-bot').disabled = room.members.length >= 5;

  const slotsEl = $('room-slots');
  slotsEl.innerHTML = '';
  for (let i = 0; i < 5; i++) {
    const m = room.members[i];
    const card = document.createElement('div');
    if (!m) {
      card.className = 'room-slot-card empty';
      card.textContent = '빈 좌석 — 친구 초대 또는 AI 추가';
    } else {
      const col = PLAYER_COLORS[m.colorIndex % PLAYER_COLORS.length];
      const isMemberHost = m.id === room.hostId;
      card.className = 'room-slot-card';
      card.style.borderColor = m.id === app.myClientId ? col.hex : '';
      card.innerHTML = `
        ${renderPipDieHTML(i + 1, col)}
        <div class="room-slot-info">
          <div class="room-slot-name">${escapeHtml(m.name)} ${m.id === app.myClientId ? '<small style="color:#f4c453">(나)</small>' : ''}</div>
          <div class="room-slot-meta">
            ${isMemberHost ? '<span class="badge-tag host">👑 방장</span>' : ''}
            ${m.isBot ? '<span class="badge-tag bot">🤖 AI 딜러</span>' : ''}
            ${!isMemberHost && !m.isBot ? `<span class="badge-tag ${m.ready ? 'ready' : ''}">${m.ready ? '✔ 준비 완료' : '대기 중'}</span>` : ''}
          </div>
        </div>
        ${isHost && m.isBot ? `<button type="button" class="btn btn-ghost btn-xs btn-rm-bot">제거</button>` : ''}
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

  // Dice color picker
  const me = room.members.find((m) => m.id === app.myClientId);
  const pickerEl = $('room-color-picker');
  pickerEl.innerHTML = '';
  PLAYER_COLORS.forEach((col, idx) => {
    const taken = room.members.some((m) => m.id !== app.myClientId && m.colorIndex === idx);
    const selected = me && me.colorIndex === idx;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-pick-btn ${selected ? 'selected' : ''} ${taken ? 'taken' : ''}`;
    btn.disabled = taken;
    btn.innerHTML = `<span class="color-swatch" style="background:${col.hex}"></span><span>${col.name}</span>`;
    btn.addEventListener('click', () => {
      sound.click();
      net.send({ type: 'change_color', colorIndex: idx });
    });
    pickerEl.appendChild(btn);
  });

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
        ? '최소 2명 이상 필요합니다. 테이블 코드를 친구에게 공유하거나 AI 딜러를 추가하세요!'
        : allReady
          ? '모든 플레이어 준비 완료! 게임을 시작하세요.'
          : '모든 참가자가 준비 완료를 누를 때까지 기다려 주세요.';
  } else {
    startBtn.classList.add('hidden');
    readyBtn.classList.remove('hidden');
    const amReady = Boolean(me?.ready);
    readyBtn.textContent = amReady ? '✔ 준비 취소' : '🎰 준비 완료';
    readyBtn.classList.toggle('btn-gold', !amReady);
    readyBtn.classList.toggle('btn-ghost', amReady);
    hint.textContent = amReady ? '방장이 게임을 시작하길 기다리는 중...' : '준비 완료 버튼을 눌러 주세요!';
  }
}

function appendChatMessage(containerEl, msg) {
  const div = document.createElement('div');
  const isSys = msg.colorIndex === -1;
  div.className = `chat-msg ${isSys ? 'system' : ''}`;
  const color = isSys ? '#f4c453' : PLAYER_COLORS[msg.colorIndex % PLAYER_COLORS.length].hex;
  div.innerHTML = `<span class="chat-sender" style="color:${color}">${escapeHtml(msg.senderName)}:</span>${escapeHtml(msg.text)}`;
  containerEl.appendChild(div);
  containerEl.scrollTop = containerEl.scrollHeight;
}

// ---------------- Game State Updates & FX ----------------
function commitVegasStateToUI(state, { isNewRoundDeal = false, triggerShowdown = false } = {}) {
  app.gameState = state;
  app.hoverFace = null;
  renderArena(state);

  if (isNewRoundDeal || app.lastDealtRound !== state.round) {
    triggerRoundDealAnimation(state);
    return;
  }

  if (
    triggerShowdown &&
    (state.phase === 'round_end' || state.phase === 'finished') &&
    state.lastRoundSummary &&
    app.lastShownRoundModal !== state.lastRoundSummary.round
  ) {
    app.lastShownRoundModal = state.lastRoundSummary.round;
    showRoundShowdownModal(state);
  } else {
    scheduleLocalBotIfNeeded();
  }
}

function onGameStateUpdated(state) {
  app.gameState = state;
  app.hoverFace = null;

  const act = state.lastAction;
  const isNewAction = act && act.ts !== app.lastActionTs;

  if (isNewAction) {
    app.lastActionTs = act.ts;
    const use3D = app.enable3D && stage3d.ready;

    if (act.type === 'roll') {
      sound.diceClatter();
      if (use3D) {
        stopLocalBotTimer();
        app.animating3D = true;
        const mySeq = ++app.animSeq;
        const roller = state.players.find((p) => p.id === act.playerId);
        const col = roller ? PLAYER_COLORS[roller.colorIndex % PLAYER_COLORS.length] : PLAYER_COLORS[0];

        $('btn-roll-dice').disabled = true;
        $('tray-prompt').textContent = `🎲 ${roller ? roller.name : ''}님의 3D 주사위가 카지노 테이블 위에서 구르는 중...`;
        $('rolled-dice-area').innerHTML = '';

        stage3d.animateDiceRoll(
          act.rolled,
          col,
          () => sound.diceBounce(),
          () => {
            if (mySeq !== app.animSeq) return;
            app.animating3D = false;
            commitVegasStateToUI(app.gameState);
          }
        );
        return;
      }
    } else if (act.type === 'place') {
      if (use3D) {
        stopLocalBotTimer();
        app.animating3D = true;
        const mySeq = ++app.animSeq;
        const placer = state.players.find((p) => p.id === act.playerId);
        const col = placer ? PLAYER_COLORS[placer.colorIndex % PLAYER_COLORS.length] : PLAYER_COLORS[0];

        $('rolled-dice-area').innerHTML = '';
        $('tray-prompt').textContent = `🎯 ${act.casinoId}번 카지노로 주사위 ${act.count}개 배치 중...`;

        stage3d.animatePlaceDice(
          act.casinoId,
          act.count,
          col,
          Boolean(act.createdTie),
          () => {
            if (mySeq !== app.animSeq) return;
            sound.placeChip(Boolean(act.createdTie));
            app.animating3D = false;
            commitVegasStateToUI(app.gameState);
          }
        );
        return;
      }
      sound.placeChip(Boolean(act.createdTie));
    } else if (act.type === 'round_resolved') {
      if (state.phase === 'finished') sound.victory();
      else sound.payout();

      renderArena(state);
      if (use3D && state.lastRoundSummary) {
        stopLocalBotTimer();
        app.animating3D = true;
        const mySeq = ++app.animSeq;
        stage3d.animateRoundPayout(state.lastRoundSummary).then(() => {
          if (mySeq !== app.animSeq) return;
          app.animating3D = false;
          commitVegasStateToUI(app.gameState, { triggerShowdown: true });
        });
        return;
      }
      commitVegasStateToUI(state, { triggerShowdown: true });
      return;
    } else if (act.type === 'next_round') {
      sound.click();
      $('modal-round').classList.add('hidden');
      app.animating3D = false;
      commitVegasStateToUI(state, { isNewRoundDeal: true });
      return;
    }
  }

  app.animating3D = false;
  commitVegasStateToUI(state, {
    triggerShowdown: state.phase === 'round_end' || state.phase === 'finished',
  });
}

// ---------------- Render Casino Table Arena ----------------
function renderArena(state) {
  $('hud-round-pill').textContent = `ROUND ${state.round} / ${state.totalRounds}`;
  const deckCountEl = $('hud-deck-count');
  if (deckCountEl) deckCountEl.textContent = `${state.deck ? state.deck.length : 0}장`;
  const roundChipEl = $('hud-round-chip');
  if (roundChipEl) roundChipEl.textContent = `${state.round}/${state.totalRounds}`;

  const roomBadge = $('hud-room-badge');
  if (app.isOnline && app.room) {
    roomBadge.textContent = `TABLE: ${app.room.code}`;
    roomBadge.classList.remove('hidden');
  } else {
    roomBadge.classList.add('hidden');
  }

  const active = getActivePlayer(state);
  const activeCol = active ? PLAYER_COLORS[active.colorIndex % PLAYER_COLORS.length] : PLAYER_COLORS[0];
  $('turn-color-dot').style.background = activeCol.hex;
  $('turn-color-dot').style.color = activeCol.hex;

  if (state.phase === 'finished') {
    const champ = getRankings(state)[0];
    $('turn-banner-text').textContent = `👑 최종 우승: ${champ.name} (${formatMoney(champ.money)})`;
  } else if (state.phase === 'round_end') {
    $('turn-banner-text').textContent = `💰 ROUND ${state.round} 정산 완료!`;
  } else if (active) {
    const canAct = canControlTurn(state);
    const phaseHint = state.phase === 'roll' ? '주사위를 굴려주세요!' : '카지노를 선택해 배치하세요!';
    $('turn-banner-text').textContent = active.isBot
      ? `🤖 ${active.name} 생각 중...`
      : canAct
        ? `${active.name}님의 턴 — ${phaseHint}`
        : `${active.name}님의 턴 진행 중`;
  }

  renderCasinos(state);
  renderDiceTray(state);
  renderScoreboard(state);
  renderLog(state);
}

function renderCasinos(state) {
  const grid = $('casinos-grid');
  grid.innerHTML = '';

  const active = getActivePlayer(state);
  const canPlace = canControlTurn(state) && state.phase === 'choose';
  const rollCounts = new Map();
  if (state.phase === 'choose') {
    for (const v of state.currentRoll) {
      rollCounts.set(v, (rollCounts.get(v) || 0) + 1);
    }
  }

  const justPlacedAct =
    state.lastAction?.type === 'place' && Date.now() - state.lastAction.ts < 850
      ? state.lastAction
      : null;
  const justPlacedCasinoId = justPlacedAct ? justPlacedAct.casinoId : null;
  const justPlacedTie = justPlacedAct ? Boolean(justPlacedAct.createdTie) : false;

  for (const casino of state.casinos) {
    const evalRes = evaluateCasino(casino, state.players);
    const addCount = rollCounts.get(casino.id) || 0;
    const isSelectable = canPlace && addCount > 0;
    const isDimmed = canPlace && addCount === 0;
    const isHighlighted = isSelectable && app.hoverFace === casino.id;

    const mat = document.createElement('div');
    const flashCls =
      justPlacedCasinoId === casino.id ? (justPlacedTie ? 'tie-flash' : 'just-placed') : '';
    mat.className = `casino-mat ${isSelectable ? 'selectable' : ''} ${isDimmed ? 'dimmed' : ''} ${isHighlighted ? 'highlighted' : ''} ${flashCls}`;
    mat.dataset.casinoId = String(casino.id);

    const totalPot = casino.bills.reduce((a, b) => a + b, 0);

    // Physical Banknotes tucked neatly above the cardboard casino board
    const billTilts = [-2.4, 1.9, -1.3, 2.2, -1.8];
    const billsHtml = `
      <div class="bills-tuck-bay">
        ${casino.bills
          .map((bill, bIdx) => {
            const tilt = billTilts[(casino.id + bIdx) % billTilts.length];
            const kLabel = `$${Math.round(bill / 1000)}K`;
            return `
              <div class="phys-banknote ${bill >= 70000 ? 'high-value' : ''}" data-casino="${casino.id}" data-bill-idx="${bIdx}" style="--bill-tilt:${tilt}deg">
                <span class="phys-banknote-top"><span>${bIdx + 1}등</span><span>${kLabel}</span></span>
                <span class="phys-banknote-val">${formatMoney(bill)}</span>
              </div>`;
          })
          .join('')}
      </div>
    `;

    // Vegas Marquee Header on the Thick Cardboard Tile
    const headHtml = `
      <div class="casino-marquee-bar">
        <div class="casino-title-wrap">
          ${renderPipDieHTML(casino.id, null, 'casino-header-die')}
          <div style="min-width:0">
            <div class="casino-name-en">${casino.name}</div>
            <div class="casino-name-ko">${casino.id}번 · ${casino.ko}</div>
          </div>
        </div>
        <span class="casino-pot-badge">${formatMoney(totalPot)}</span>
      </div>
    `;

    // Physical Acrylic Dice Clusters sitting directly on the green baize felt!
    const rotPattern = [-6, 4, -3, 7, -5, 3, -7, 5];
    let diceZoneHtml = '';
    if (evalRes.entries.length === 0) {
      diceZoneHtml = `<div class="casino-empty-hint">PLACE DICE HERE</div>`;
    } else {
      diceZoneHtml = evalRes.entries
        .map((e, eIdx) => {
          const col = PLAYER_COLORS[e.colorIndex % PLAYER_COLORS.length];
          const isTied = evalRes.tiedPlayerIds.includes(e.playerId);
          const winMoney = evalRes.winnerMap[e.playerId] || 0;
          const diceIcons = Array.from({ length: Math.min(e.count, 8) })
            .map((_, dIdx) => {
              const rot = rotPattern[(casino.id + eIdx * 3 + dIdx) % rotPattern.length];
              const dieHtml = renderPipDieHTML(casino.id, col, 'sm');
              return dieHtml.replace('style="', `style="--die-rot:${rot}deg;`);
            })
            .join('');
          const winTag =
            !isTied && winMoney > 0
              ? `<span class="cluster-win-tag">👑$${Math.round(winMoney / 1000)}K</span>`
              : `<span style="color:#94a3b8;font-size:0.62rem">×${e.count}</span>`;
          return `
            <div class="dice-cluster ${isTied ? 'is-tied' : winMoney > 0 ? 'is-winning' : ''}">
              <div class="cluster-dice-pile">${diceIcons}</div>
              <div class="cluster-plaque">
                <span class="cluster-name" style="color:${col.hex}">${escapeHtml(e.name)}</span>
                ${winTag}
              </div>
              ${isTied ? '<span class="tie-stamp-ribbon">동점 상쇄</span>' : ''}
            </div>
          `;
        })
        .join('');
    }

    // Live strategic preview when player can place on this casino
    let previewHtml = '';
    if (isSelectable && active) {
      const sim = previewPlacement(state, active.id, casino.id, addCount);
      if (sim.isTied) {
        const knockMsg = sim.knockedOutNames.length
          ? ` (${sim.knockedOutNames.join(', ')} 동반 탈락!)`
          : '';
        previewHtml = `<div class="casino-preview-bar tie-warn">+${addCount}개 배치 → 동점 상쇄${knockMsg}</div>`;
      } else if (sim.expectedPayout > 0) {
        previewHtml = `<div class="casino-preview-bar">+${addCount}개 배치 → 👑 ${formatMoney(sim.expectedPayout)} 선두!</div>`;
      } else {
        previewHtml = `<div class="casino-preview-bar">+${addCount}개 배치 (총 ${sim.myNewCount}개)</div>`;
      }
    }

    mat.innerHTML = `
      ${billsHtml}
      <div class="casino-cardboard">
        ${headHtml}
        <div class="casino-felt-field">
          <div class="casino-dice-zone">${diceZoneHtml}</div>
          ${previewHtml}
        </div>
      </div>
    `;

    if (isSelectable) {
      mat.addEventListener('mouseenter', () => {
        app.hoverFace = casino.id;
        mat.classList.add('highlighted');
      });
      mat.addEventListener('mouseleave', () => {
        if (app.hoverFace === casino.id) app.hoverFace = null;
        mat.classList.remove('highlighted');
      });
      mat.addEventListener('click', () => executePlaceDice(casino.id));
    }

    grid.appendChild(mat);
  }
}

function renderDiceTray(state) {
  const tray = $('dice-tray');
  const active = getActivePlayer(state);
  const canAct = canControlTurn(state);
  tray.classList.toggle('not-my-turn', !canAct);

  // Display my info (online) or active player info (local)
  const displayPlayer = app.isOnline
    ? state.players.find((p) => p.id === app.myClientId) || active
    : active;

  if (displayPlayer) {
    const col = PLAYER_COLORS[displayPlayer.colorIndex % PLAYER_COLORS.length];
    $('tray-color-chip').style.background = `linear-gradient(145deg, ${col.hex}, ${col.dark})`;
    $('tray-player-name').textContent = displayPlayer.name + (displayPlayer.isBot ? ' (AI)' : '');
    $('tray-dice-left').textContent = `남은 주사위: ${displayPlayer.diceLeft} / ${DICE_PER_PLAYER}개`;

    const dotsEl = $('tray-remaining-dots');
    dotsEl.innerHTML = Array.from({ length: DICE_PER_PLAYER })
      .map(
        (_, i) =>
          `<span class="rem-die-pip ${i >= displayPlayer.diceLeft ? 'used' : ''}" style="background:${col.hex}"></span>`
      )
      .join('');
  }

  const rollBtn = $('btn-roll-dice');
  const canRoll = canAct && state.phase === 'roll';
  rollBtn.disabled = !canRoll;
  rollBtn.querySelector('.roll-label').textContent =
    state.phase === 'roll'
      ? active && canRoll
        ? `주사위 ${active.diceLeft}개 굴리기!`
        : '대기 중...'
      : state.phase === 'choose'
        ? '카지노 선택 중'
        : '라운드 종료';

  // Rolled dice area
  const promptEl = $('tray-prompt');
  const rolledArea = $('rolled-dice-area');
  rolledArea.innerHTML = '';

  if (state.phase === 'choose' && state.currentRoll.length > 0 && active) {
    const activeCol = PLAYER_COLORS[active.colorIndex % PLAYER_COLORS.length];
    const canChoose = canAct;
    promptEl.textContent = canChoose
      ? '👇 배치할 눈금 묶음 또는 위쪽 반짝이는 카지노를 클릭하세요!'
      : `🎲 ${active.name}님이 굴린 주사위 (${state.currentRoll.length}개) — 선택 중...`;

    // Group rolled dice by face 1..6
    const groups = new Map();
    for (const v of state.currentRoll) {
      groups.set(v, (groups.get(v) || 0) + 1);
    }

    for (const [face, count] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'roll-group-btn';
      btn.disabled = !canChoose;
      const diceHtml = Array.from({ length: count })
        .map(() => renderPipDieHTML(face, activeCol))
        .join('');
      btn.innerHTML = `
        <div class="roll-group-dice">${diceHtml}</div>
        <div class="roll-group-label">${face}번 카지노 · ${count}개 배치</div>
      `;
      if (canChoose) {
        btn.addEventListener('mouseenter', () => {
          app.hoverFace = face;
          const targetMat = document.querySelector(`.casino-mat[data-casino-id="${face}"]`);
          if (targetMat) targetMat.classList.add('highlighted');
        });
        btn.addEventListener('mouseleave', () => {
          app.hoverFace = null;
          const targetMat = document.querySelector(`.casino-mat[data-casino-id="${face}"]`);
          if (targetMat) targetMat.classList.remove('highlighted');
        });
        btn.addEventListener('click', () => executePlaceDice(face));
      }
      rolledArea.appendChild(btn);
    }
  } else if (state.phase === 'roll') {
    promptEl.textContent = canRoll
      ? '🎲 오른쪽 버튼을 눌러 남은 주사위를 한꺼번에 굴리세요!'
      : `${active ? active.name : ''}님이 주사위를 굴릴 차례입니다...`;
    rolledArea.innerHTML = `<span style="font-size:0.82rem;color:var(--text-dim)">주사위를 굴리면 눈금별로 자동 묶여 표시됩니다.</span>`;
  } else {
    promptEl.textContent = '🎰 라운드 정산이 완료되었습니다!';
  }
}

function renderScoreboard(state) {
  const ranked = getRankings(state);
  const activeId = state.players[state.turnIndex]?.id;
  const starterId = state.players[state.startPlayerIndex]?.id;

  $('scoreboard-list').innerHTML = ranked
    .map((p, idx) => {
      const col = PLAYER_COLORS[p.colorIndex % PLAYER_COLORS.length];
      const isTurn = p.id === activeId && (state.phase === 'roll' || state.phase === 'choose');
      const isDealer = p.id === starterId;
      return `
        <div class="score-row ${isTurn ? 'is-active' : ''}" data-player-id="${p.id}">
          <div class="score-rank">${idx + 1}</div>
          ${renderPipDieHTML(Math.min(6, Math.max(1, p.diceLeft || 1)), col, 'sm')}
          <div class="score-body">
            <div class="score-top">
              <span class="score-name" style="color:${col.hex}">${escapeHtml(p.name)}${p.isBot ? ' 🤖' : ''}${isDealer ? '<span class="dealer-chip" title="이번 라운드 선 플레이어">D</span>' : ''}</span>
              <span class="score-money">${formatMoney(p.money)}</span>
            </div>
            <div class="score-sub">
              <span>남은 주사위: <strong>${p.diceLeft}개</strong></span>
              <span>지폐 ${p.bills.length}장</span>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderLog(state) {
  $('game-log-list').innerHTML = (state.log || [])
    .map((item) => `<div class="log-item ${item.type || ''}">${escapeHtml(item.text)}</div>`)
    .join('');
}

// ---------------- Round Showdown & Winner Modals ----------------
function showRoundShowdownModal(state) {
  const summary = state.lastRoundSummary;
  if (!summary) return;

  $('showdown-badge').textContent = `ROUND ${summary.round} / ${state.totalRounds} SHOWDOWN`;
  $('showdown-title').textContent = summary.isFinal
    ? '🎰 최종 4라운드 카지노 정산!'
    : `🎰 ${summary.round}라운드 카지노 정산 결과!`;

  $('showdown-casinos').innerHTML = summary.results
    .map((res) => {
      const payoutLines = res.payouts
        .map((pay) => {
          if (pay.winnerId) {
            const col = PLAYER_COLORS[pay.winnerColorIndex % PLAYER_COLORS.length];
            return `
              <div class="sd-payout-line">
                <strong style="color:#6ee7b7">${formatMoney(pay.bill)}</strong>
                <span style="color:${col.hex};font-weight:800">→ ${escapeHtml(pay.winnerName)} (${pay.diceCount}개)</span>
              </div>`;
          }
          return `
            <div class="sd-payout-line" style="opacity:0.55">
              <span>${formatMoney(pay.bill)}</span>
              <span>주인 없음 (폐기)</span>
            </div>`;
        })
        .join('');

      const tiedNames = res.tiedPlayerIds
        .map((id) => state.players.find((p) => p.id === id)?.name || '')
        .filter(Boolean);
      const tiedLine = tiedNames.length
        ? `<div class="sd-tied-line">⚡ 동점 상쇄 탈락: ${escapeHtml(tiedNames.join(', '))}</div>`
        : '';

      return `
        <div class="sd-casino">
          <div class="sd-casino-head">
            <span>${res.casinoId}번 ${res.casinoKo}</span>
            <span>${formatMoney(res.bills.reduce((a, b) => a + b, 0))}</span>
          </div>
          ${payoutLines}
          ${tiedLine}
        </div>
      `;
    })
    .join('');

  $('showdown-earnings').innerHTML = state.players
    .map((p) => {
      const col = PLAYER_COLORS[p.colorIndex % PLAYER_COLORS.length];
      const earned = summary.roundEarnings[p.id] || 0;
      return `
        <div class="sd-earn-chip">
          <span style="color:${col.hex}">${escapeHtml(p.name)}</span>
          <span style="color:#34d399;margin-left:6px">+${formatMoney(earned)}</span>
          <small style="color:#a7c4b8;margin-left:4px">(총 ${formatMoney(p.money)})</small>
        </div>
      `;
    })
    .join('');

  const nextBtn = $('btn-next-round');
  const waitMsg = $('showdown-wait-msg');

  if (summary.isFinal) {
    nextBtn.textContent = '👑 최종 우승자 발표 보기!';
    nextBtn.classList.remove('hidden');
    waitMsg.classList.add('hidden');
  } else {
    const canAdvance = !app.isOnline || (app.room && app.room.hostId === app.myClientId);
    nextBtn.textContent = `▶ ROUND ${summary.round + 1} 시작하기!`;
    nextBtn.classList.toggle('hidden', !canAdvance);
    waitMsg.classList.toggle('hidden', canAdvance);
  }

  $('modal-round').classList.remove('hidden');
}

function showWinnerModal(state) {
  const ranked = getRankings(state);
  const winners = ranked.filter((p) => state.winnerIds.includes(p.id));
  const winnerLabel = winners.map((w) => w.name).join(' & ');

  $('winner-title').textContent = `${winnerLabel} HIGH ROLLER!`;
  $('winner-sub').textContent = `최종 상금 ${formatMoney(winners[0].money)}으로 라스베가스를 제패했습니다!`;

  $('winner-rankings').innerHTML = ranked
    .map((p, idx) => {
      const col = PLAYER_COLORS[p.colorIndex % PLAYER_COLORS.length];
      const isWinner = state.winnerIds.includes(p.id);
      const medal = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}위`;
      return `
        <div class="winner-row ${isWinner ? 'first' : ''}">
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:1.3rem">${medal}</span>
            ${renderPipDieHTML(Math.min(6, idx + 1), col)}
            <div>
              <div style="font-weight:800;color:${col.hex}">${escapeHtml(p.name)}</div>
              <div style="font-size:0.75rem;color:#a7c4b8">
                획득 지폐 ${p.bills.length}장 · 최고 지폐 ${formatMoney(p.stats.biggestBill)} · 동점 상쇄 ${p.stats.tiesCancelled}회
              </div>
            </div>
          </div>
          <strong style="font-family:var(--font-display);font-size:1.08rem;color:#34d399">${formatMoney(p.money)}</strong>
        </div>
      `;
    })
    .join('');

  const isHostOrLocal = !app.isOnline || (app.room && app.room.hostId === app.myClientId);
  $('btn-rematch').classList.toggle('hidden', !isHostOrLocal);
  $('modal-winner').classList.remove('hidden');
  if (app.enable3D && stage3d.ready) {
    stage3d.animateVictoryShower();
  }
}

// ---------------- Player Action Handlers ----------------
function executeRollDice() {
  if (!canControlTurn(app.gameState) || app.gameState.phase !== 'roll') return;
  const btn = $('btn-roll-dice');
  btn.classList.add('rolling');
  setTimeout(() => btn.classList.remove('rolling'), 280);

  if (app.isOnline) {
    net.send({ type: 'roll_dice' });
  } else {
    const active = getActivePlayer(app.gameState);
    const res = rollPlayerDice(app.gameState, active.id);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    onGameStateUpdated(app.gameState);
  }
}

function executePlaceDice(face) {
  if (!canControlTurn(app.gameState) || app.gameState.phase !== 'choose') return;
  if (app.isOnline) {
    net.send({ type: 'place_dice', face });
  } else {
    const active = getActivePlayer(app.gameState);
    const res = placeDice(app.gameState, active.id, face);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    onGameStateUpdated(app.gameState);
  }
}

// ---------------- Bind UI Events & Network ----------------
function bindEvents() {
  const toggleSound = () => {
    sound.toggle();
    updateSoundButtons();
  };
  $('btn-home-sound').addEventListener('click', toggleSound);
  $('btn-game-sound').addEventListener('click', toggleSound);

  $('btn-game-3d').addEventListener('click', () => {
    sound.click();
    app.enable3D = !app.enable3D;
    $('btn-game-3d').textContent = app.enable3D ? '✨ 3D ON' : '✨ 3D OFF';
    showToast(app.enable3D ? 'Three.js 3D 애니메이션 활성화!' : '3D 애니메이션 꺼짐 (라이트 모드)');
  });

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

  // Local player count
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
  $('btn-start-local').addEventListener('click', startLocalGame);

  // Online create / join
  $('btn-create-room').addEventListener('click', () => {
    sound.click();
    if (!net.connected) {
      showToast('온라인 서버가 오프라인입니다. las-vegas 폴더에서 node server.js를 실행하세요.', 'error');
      return;
    }
    const name = $('online-name').value.trim() || '베가스킹';
    localStorage.setItem('vegas_player_name', name);
    net.send({ type: 'create_room', name });
  });

  $('btn-join-room').addEventListener('click', () => {
    sound.click();
    if (!net.connected) {
      showToast('온라인 서버에 연결되지 않았습니다.', 'error');
      return;
    }
    const code = $('join-code-input').value.trim().toUpperCase();
    if (code.length < 4) {
      showToast('4자리 테이블 코드를 입력해 주세요!', 'error');
      return;
    }
    const name = $('online-name').value.trim() || '도전자';
    localStorage.setItem('vegas_player_name', name);
    net.send({ type: 'join_room', code, name });
  });
  $('join-code-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-join-room').click();
  });

  // Room controls
  $('btn-leave-room').addEventListener('click', () => {
    sound.click();
    net.send({ type: 'leave_room' });
    app.room = null;
    app.isOnline = false;
    switchScreen('home');
  });

  $('btn-copy-code').addEventListener('click', () => {
    if (app.room) copyText(app.room.code, `테이블 코드 [${app.room.code}] 복사 완료!`);
  });
  $('btn-copy-link').addEventListener('click', () => {
    if (app.room) {
      copyText(`${location.origin}${location.pathname}?room=${app.room.code}`, '초대 링크 복사 완료!');
    }
  });
  $('hud-room-badge').addEventListener('click', () => {
    if (app.room) copyText(app.room.code, `테이블 코드 [${app.room.code}] 복사 완료!`);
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
    sound.payout();
    net.send({ type: 'start_game' });
  });

  // Chats
  $('room-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('room-chat-input');
    const text = input.value.trim();
    if (!text) return;
    net.send({ type: 'chat', text });
    input.value = '';
  });

  $('game-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('game-chat-input');
    const text = input.value.trim();
    if (!text) return;
    if (app.isOnline) {
      net.send({ type: 'chat', text });
    } else {
      const p = getActivePlayer(app.gameState);
      appendChatMessage($('game-chat-messages'), {
        senderName: p ? p.name : '플레이어',
        colorIndex: p ? p.colorIndex : 0,
        text,
      });
    }
    input.value = '';
  });

  // Side tabs
  $('tab-log').addEventListener('click', () => {
    app.activeSideTab = 'log';
    $('tab-log').classList.add('active');
    $('tab-chat').classList.remove('active');
    $('game-log-list').classList.remove('hidden');
    $('game-chat-wrap').classList.add('hidden');
  });
  $('tab-chat').addEventListener('click', () => {
    app.activeSideTab = 'chat';
    $('chat-unread-dot').classList.add('hidden');
    $('tab-chat').classList.add('active');
    $('tab-log').classList.remove('active');
    $('game-chat-wrap').classList.remove('hidden');
    $('game-log-list').classList.add('hidden');
  });

  // Emoji bar
  $('emoji-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.emoji-btn');
    if (!btn) return;
    sound.click();
    const emoji = btn.dataset.emoji;
    if (app.isOnline) {
      net.send({ type: 'emoji', emoji });
    } else {
      const p = getActivePlayer(app.gameState);
      const col = p ? PLAYER_COLORS[p.colorIndex % PLAYER_COLORS.length] : PLAYER_COLORS[0];
      spawnFloatingEmoji(emoji, p ? p.name : 'PLAYER', col.hex);
    }
  });

  // Roll dice button
  $('btn-roll-dice').addEventListener('click', executeRollDice);

  // Next Round / Show Final Winner button in Showdown Modal
  $('btn-next-round').addEventListener('click', () => {
    sound.click();
    if (!app.gameState) return;
    if (app.gameState.phase === 'finished') {
      $('modal-round').classList.add('hidden');
      app.winnerShown = true;
      showWinnerModal(app.gameState);
      return;
    }
    if (app.isOnline) {
      net.send({ type: 'next_round' });
    } else {
      const res = startNextRound(app.gameState);
      if (res.ok) {
        $('modal-round').classList.add('hidden');
        onGameStateUpdated(app.gameState);
        scheduleLocalBotIfNeeded();
      }
    }
  });

  // Winner modal actions
  $('btn-view-final-showdown').addEventListener('click', () => {
    sound.click();
    $('modal-winner').classList.add('hidden');
    if (app.gameState) showRoundShowdownModal(app.gameState);
  });

  $('btn-rematch').addEventListener('click', () => {
    sound.payout();
    $('modal-winner').classList.add('hidden');
    $('modal-round').classList.add('hidden');
    app.lastDealtRound = 0;
    app.lastShownRoundModal = 0;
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
    $('modal-round').classList.add('hidden');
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

  $('btn-game-exit').addEventListener('click', () => {
    sound.click();
    stopLocalBotTimer();
    $('modal-round').classList.add('hidden');
    $('modal-winner').classList.add('hidden');
    if (app.isOnline) {
      net.send({ type: 'leave_room' });
      app.room = null;
      app.isOnline = false;
    }
    app.gameState = null;
    switchScreen('home');
  });
}

function bindNetwork() {
  net.on('status', ({ connected, dropped }) => {
    const pill = $('ws-status-pill');
    if (connected) {
      pill.textContent = '온라인 라스베가스 서버 연결됨 (준비 완료)';
      pill.className = 'ws-status online';
    } else {
      pill.textContent = '서버 오프라인 — 로컬 멀티플레이는 지금 바로 가능!';
      pill.className = 'ws-status offline';
      if (dropped && app.isOnline) showToast('서버 연결이 끊어졌습니다. 재연결 시도 중...', 'error');
    }
  });

  net.on('welcome', ({ clientId }) => {
    app.myClientId = clientId;
  });

  net.on('room_joined', ({ clientId, room }) => {
    app.myClientId = clientId;
    app.isOnline = true;
    app.lastShownRoundModal = 0;
    app.winnerShown = false;
    $('room-chat-messages').innerHTML = '';
    $('game-chat-messages').innerHTML = '';
    renderRoom(room);
    switchScreen('room');
    showToast(`VIP 테이블 [${room.code}]에 입장했습니다!`);
  });

  net.on('room_update', ({ room }) => renderRoom(room));

  net.on('returned_to_lobby', () => {
    $('modal-round').classList.add('hidden');
    $('modal-winner').classList.add('hidden');
    app.gameState = null;
    app.lastShownRoundModal = 0;
    app.winnerShown = false;
    switchScreen('room');
  });

  net.on('game_state', ({ state }) => {
    if (app.screen !== 'game') {
      app.lastDealtRound = 0;
      app.lastShownRoundModal = 0;
      app.winnerShown = false;
      $('modal-round').classList.add('hidden');
      $('modal-winner').classList.add('hidden');
      switchScreen('game');
    }
    onGameStateUpdated(state);
  });

  net.on('emoji', ({ emoji, senderName, colorIndex }) => {
    const col = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length] || PLAYER_COLORS[0];
    spawnFloatingEmoji(emoji, senderName, col.hex);
  });

  net.on('chat', (msg) => {
    appendChatMessage($('room-chat-messages'), msg);
    appendChatMessage($('game-chat-messages'), msg);
    if (app.screen === 'game' && app.activeSideTab !== 'chat') {
      $('chat-unread-dot').classList.remove('hidden');
    }
  });

  net.on('error', ({ error }) => showToast(error || '요청을 처리할 수 없습니다.', 'error'));

  net.connect();
}

// ---------------- Bootstrap ----------------
function init() {
  renderLocalSlots();
  updateSoundButtons();
  bindEvents();
  bindNetwork();

  const savedName = localStorage.getItem('vegas_player_name');
  if (savedName) $('online-name').value = savedName;

  const params = new URLSearchParams(location.search);
  const inviteRoom = params.get('room');
  if (inviteRoom) {
    $('join-code-input').value = inviteRoom.toUpperCase().slice(0, 4);
    showToast(`초대된 테이블 코드 [${inviteRoom.toUpperCase().slice(0, 4)}]가 자동 입력되었습니다!`);
  }
}

init();
