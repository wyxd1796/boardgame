// 윷놀이 한마당 (YUTNORI) — Frontend Controller (Online + Local + AI + Three.js 3D Sticks)
import {
  PLAYER_THEMES,
  YUT_RESULTS,
  BOARD_NODES,
  PARTY_TILES,
  FINISH_POS,
  OFFBOARD_POS,
  createInitialGameState,
  getLegalMoves,
  throwYut,
  movePiece,
  decideBotMove,
} from '../../shared/yutEngine.js';
import { sound } from './sound.js';
import { NetworkClient } from './network.js';
import { Yut3DStage } from './yut3d.js';

// ---------------- App State ----------------
const app = {
  screen: 'home',
  isOnline: false,
  onlinePartyMode: false,
  onlineEnableNak: true,
  onlineEnableEvents: true,
  localCount: 4,
  localPartyMode: false,
  localEnableNak: true,
  localEnableEvents: true,
  localPieces: 4,
  localSlots: [
    { name: '선비 1', isBot: false },
    { name: '선비 2', isBot: false },
    { name: '이도령(AI)', isBot: true },
    { name: '도깨비(AI)', isBot: true },
  ],
  room: null,
  myClientId: null,
  gameState: null,
  selectedRollIndex: 0,
  selectedPieceId: null,
  localBotTimer: null,
  lastActionTs: 0,
  winnerShown: false,
  activeSideTab: 'log',
  enable3D: true,
  savedEnable3D: true,
  animating3D: false,
  animSeq: 0,
  uiTheme: 'hanji',
  lastSticksAction: null,
  lastRendered2DTs: -1,
};

const UI_THEME_LABELS = {
  hanji: '🏮 전통 한지 테마',
  dark: '🌙 다크 모드 테마',
  excel: '📊 엑셀 스타일 테마',
};

const EXCEL_EVENT_CODES = {
  makgeolli: '추가+1',
  wind: '가속+2',
  pouch: '랜덤',
  frog: '감속-2',
  goblin: '견제-2',
  lantern: '보너스',
};

const EXCEL_TEAM_CODES = ['A팀', 'B팀', 'C팀', 'D팀'];

const EXCEL_EMOJI_NOTES = {
  '🎉': '[승인] 검토 완료되었습니다.',
  '😂': '[확인] 내용 확인했습니다.',
  '😱': '[보류] 재검토 요청합니다.',
  '🔥': '[긴급] 우선 처리 부탁드립니다.',
  '🍶': '[협의] 일정 공유 부탁드립니다.',
  '👏': '[완료] 수고하셨습니다.',
};

function isExcelTheme() {
  return app.uiTheme === 'excel';
}

function update3DButton() {
  const btn = $('btn-game-3d');
  if (btn) {
    if (isExcelTheme()) {
      btn.textContent = app.enable3D ? '3D: 켬' : '3D: 끔(스텔스)';
    } else {
      btn.textContent = app.enable3D ? '✨ 3D 켜짐' : '✨ 3D 꺼짐';
    }
  }
  sync2DYutVisibility();
}

function sync2DYutVisibility() {
  const show2D = !app.enable3D;
  const excelPanel = $('excel-2d-yut-panel');
  const sideCard = $('side-2d-yut-card');
  if (excelPanel) excelPanel.classList.toggle('hidden', !show2D);
  if (sideCard) sideCard.classList.toggle('hidden', !show2D || isExcelTheme());
  if (show2D) {
    const curTs = app.lastSticksAction?.ts || 0;
    const isEmpty = !$('excel-2d-stage')?.children.length;
    if (isEmpty || curTs !== app.lastRendered2DTs) {
      render2DYutPanels(false);
    }
  }
}

function build2DYutSticksHtml(act, animate = false) {
  if (!act || !Array.isArray(act.sticks) || act.sticks.length !== 4) {
    return [1, 2, 3, 4]
      .map(
        (n) => `
        <div class="yut-2d-col">
          <div class="yut-2d-stick is-idle"><span class="yut-2d-mark">-</span></div>
          <span class="yut-2d-axis">S${n} 대기</span>
        </div>`
      )
      .join('');
  }

  const isNak = act.resultId === 'nak';
  return act.sticks
    .map((flat, idx) => {
      const isBackdoStick = idx === 3;
      const isRogue = isNak && idx === 3;
      const animCls = animate ? 'rolling' : '';
      const delayStyle = animate ? `style="animation-delay:${idx * 45}ms"` : '';
      const stickCls = flat
        ? `is-flat ${isBackdoStick ? 'is-backdo' : ''}`
        : 'is-round';
      const rogueCls = isRogue ? 'is-nak-rogue' : '';

      let marksHtml = '';
      if (flat) {
        marksHtml = isBackdoStick
          ? `<span class="yut-2d-mark">×</span><span class="yut-2d-mark backdo-seal">빽</span><span class="yut-2d-mark">×</span>`
          : `<span class="yut-2d-mark">×</span><span class="yut-2d-mark">×</span><span class="yut-2d-mark">×</span>`;
      } else {
        marksHtml = `<span class="yut-2d-mark">─</span><span class="yut-2d-mark">─</span>`;
      }

      const axisLabel = isRogue
        ? `S${idx + 1} 이탈`
        : flat
          ? isBackdoStick
            ? `S${idx + 1} 빽`
            : `S${idx + 1} 배`
          : `S${idx + 1} 등`;

      return `
        <div class="yut-2d-col">
          <div class="yut-2d-stick ${stickCls} ${rogueCls} ${animCls}" ${delayStyle}>${marksHtml}</div>
          <span class="yut-2d-axis">${axisLabel}</span>
        </div>`;
    })
    .join('');
}

function render2DYutPanels(animate = false) {
  const act = app.lastSticksAction;
  app.lastRendered2DTs = act?.ts || 0;
  const html = build2DYutSticksHtml(act, animate);

  let badgeText = '대기 중';
  let badgeCls = 'excel-2d-badge';
  let captionText = isExcelTheme()
    ? 'Space 또는 [데이터 갱신]을 눌러 결과를 산출하세요.'
    : '윷을 던지면 2D 윷가락 결과가 표시됩니다.';

  if (act && Array.isArray(act.sticks) && act.sticks.length === 4) {
    const steps = YUT_RESULTS[act.resultId]?.steps ?? 0;
    const stepStr = steps > 0 ? `+${steps}칸` : `${steps}칸`;
    const isBonus = act.resultId === 'yut' || act.resultId === 'mo';
    badgeText = isBonus ? `${act.resultName} (${stepStr} · +1회)` : `${act.resultName} (${stepStr})`;
    if (isBonus) badgeCls += ' is-yutmo';
    else if (act.resultId === 'backdo') badgeCls += ' is-backdo';
    else if (act.resultId === 'nak') badgeCls += ' is-nak';

    const flatCount = act.sticks.filter(Boolean).length;
    const roundCount = 4 - flatCount;
    const actor = app.gameState?.players?.find((p) => p.id === act.playerId);
    const who = actor ? actor.name : '';
    captionText =
      act.resultId === 'nak'
        ? `${who ? who + ' · ' : ''}낙 (이탈 처리 → 이동 0칸)`
        : `${who ? who + ' · ' : ''}배 ${flatCount} / 등 ${roundCount} → ${act.resultName} (${stepStr})`;
  }

  for (const prefix of ['excel-2d', 'side-2d']) {
    const stageEl = $(`${prefix}-stage`);
    const badgeEl = $(`${prefix}-badge`);
    const capEl = $(`${prefix}-caption`);
    if (stageEl) stageEl.innerHTML = html;
    if (badgeEl) {
      badgeEl.className = badgeCls;
      badgeEl.textContent = badgeText;
    }
    if (capEl) capEl.textContent = captionText;
  }
}

function syncStealthCopy() {
  const excel = isExcelTheme();
  document.title = excel
    ? '2026_4분기_실적보고서_최종.xlsx - Excel'
    : '윷놀이 한마당 — 전통 파티 윷놀이 (3D)';

  const heroTitle = document.querySelector('.hero-title');
  if (heroTitle) heroTitle.textContent = excel ? '2026년 4분기 부서별 실적 집계표' : '윷놀이 한마당';

  const brandYut = document.querySelector('.brand-yut');
  if (brandYut) brandYut.textContent = excel ? 'Sheet1: 4분기_실적' : '윷놀이 한마당';

  const statusTitle = document.querySelector('.pieces-status-title');
  if (statusTitle) statusTitle.textContent = excel ? '부서별 진행 요약 (집계표)' : '현재 말 현황';

  const sideTitles = document.querySelectorAll('.arena-sidebar .side-card:not(.side-2d-yut-card) .side-title');
  if (sideTitles[0]) sideTitles[0].textContent = excel ? '빠른 검토 태그' : '🎉 흥겨운 추임새';
  if (sideTitles[1]) sideTitles[1].textContent = excel ? '검토 메모' : '💬 채팅';

  const throwMain = document.querySelector('.center-throw-main');
  if (throwMain) throwMain.textContent = excel ? '▶ 데이터 갱신' : '윷 던지기!';

  const rulesBtn = $('btn-game-rules');
  if (rulesBtn) rulesBtn.textContent = excel ? '도움말' : '📜 규칙';
  const exitBtn = $('btn-game-exit');
  if (exitBtn) exitBtn.textContent = excel ? '닫기' : '🚪 나가기';
  const homeRulesBtn = $('btn-home-rules');
  if (homeRulesBtn) homeRulesBtn.textContent = excel ? '작성 가이드' : '📜 윷놀이 규칙';

  const cardHeads = document.querySelectorAll('#screen-home .card-head');
  if (cardHeads[0]) {
    cardHeads[0].querySelector('h2').textContent = excel ? '공유 통합 문서 (실시간 협업)' : '온라인 마당 (멀티플레이)';
    cardHeads[0].querySelector('p').textContent = excel
      ? '문서 코드로 팀원들과 실시간 시트 동기화 (+ 자동 처리 가능)'
      : '마당 코드로 친구들과 실시간 윷놀이 (+ AI 혼합 가능)';
  }
  if (cardHeads[1]) {
    cardHeads[1].querySelector('h2').textContent = excel ? '로컬 시트 작성 & 자동 집계' : '로컬 한판 & AI 대전';
    cardHeads[1].querySelector('p').textContent = excel
      ? '단일 워크북에서 부서별 진행 현황을 바로 시뮬레이션'
      : '한 기기에서 친구들과 번갈아 던지거나 AI와 바로 대결';
  }
  const createBtn = $('btn-create-room');
  if (createBtn) createBtn.textContent = excel ? '새 통합 문서 생성' : '🪵 마당 만들기';
  const joinBtn = $('btn-join-room');
  if (joinBtn) joinBtn.textContent = excel ? '공유 문서 열기' : '🏮 마당 입장';
  const startLocalBtn = $('btn-start-local');
  if (startLocalBtn) startLocalBtn.textContent = excel ? '통합 문서 열기 (집계 시작)' : '🎉 윷판 바로 벌이기!';

  const gameChatInput = $('game-chat-input');
  if (gameChatInput) gameChatInput.placeholder = excel ? '검토 메모 입력...' : '채팅 입력...';
  const gameChatSubmit = document.querySelector('#game-chat-form button[type="submit"]');
  if (gameChatSubmit) gameChatSubmit.textContent = excel ? '등록' : '전송';

  document.querySelectorAll('#emoji-bar .emoji-btn').forEach((btn) => {
    btn.textContent = excel ? btn.dataset.excelLabel || '확인' : btn.dataset.emoji;
  });

  updateSoundButtons();
  update3DButton();
}

function applyUiTheme(theme, { silent = false } = {}) {
  const prevTheme = app.uiTheme;
  const valid = theme === 'dark' || theme === 'excel' ? theme : 'hanji';
  app.uiTheme = valid;
  document.documentElement.dataset.theme = valid;
  try {
    localStorage.setItem('yut_ui_theme', valid);
  } catch {}

  // Auto-enable stealth mode (disable flashy 3D sticks) when entering Excel theme, and restore when leaving
  if (valid === 'excel' && prevTheme !== 'excel') {
    app.savedEnable3D = app.enable3D;
    app.enable3D = false;
  } else if (valid !== 'excel' && prevTheme === 'excel') {
    app.enable3D = app.savedEnable3D;
  }

  document.querySelectorAll('.theme-opt-btn[data-ui-theme]').forEach((btn) => {
    const isActive = btn.dataset.uiTheme === valid;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', String(isActive));
  });

  stage3d.setTheme(valid);
  syncStealthCopy();
  renderLocalSlots();
  if (app.room) renderRoom(app.room);
  if (app.gameState) renderArena(app.gameState);

  if (!silent) {
    showToast(
      valid === 'excel'
        ? '엑셀 보기 모드 적용 (스텔스 3D 끔 — 상단에서 다시 켤 수 있음)'
        : `${UI_THEME_LABELS[valid]}로 변경되었습니다!`
    );
  }
}

function nodeToExcelRef(nodeId) {
  const node = BOARD_NODES[nodeId];
  if (!node) return 'F6';
  const cols = ['A', 'B', 'C', 'D', 'E', 'F'];
  const cIdx = Math.min(5, Math.max(0, Math.floor((node.x / 100) * 6)));
  const rIdx = Math.min(5, Math.max(0, Math.floor((node.y / 100) * 6)));
  return `${cols[cIdx]}${rIdx + 1}`;
}

function renderExcelSticksCells() {
  const wrap = $('excel-sticks-cells');
  if (!wrap) return;
  const act = app.lastSticksAction;
  if (!act || !Array.isArray(act.sticks) || act.sticks.length !== 4) {
    wrap.innerHTML = `<span class="excel-stick-bit">-</span><span class="excel-stick-bit">-</span><span class="excel-stick-bit">-</span><span class="excel-stick-bit">-</span><span class="excel-stick-res">대기</span>`;
    return;
  }
  const bits = act.sticks
    .map((flat, idx) => {
      const isBackdo = idx === 3 && flat && act.resultId === 'backdo';
      const cls = isBackdo ? 'backdo' : flat ? 'flat' : '';
      const val = isBackdo ? '-1' : flat ? '1' : '0';
      return `<span class="excel-stick-bit ${cls}">${val}</span>`;
    })
    .join('');
  const resCls = act.resultId === 'nak' ? 'nak' : '';
  const steps = YUT_RESULTS[act.resultId]?.steps ?? 0;
  const stepStr = steps > 0 ? `+${steps}` : `${steps}`;
  wrap.innerHTML = `${bits}<span class="excel-stick-res ${resCls}">${escapeHtml(act.resultName)}(${stepStr})</span>`;
}

function updateExcelFormulaBar(state) {
  const refEl = $('excel-cell-ref');
  const txtEl = $('excel-formula-text');
  const sbEl = $('excel-sb-stats');
  if (!refEl || !txtEl || !state) return;

  const active = getActivePlayer(state);
  const finishedTotal = state.players.reduce(
    (sum, p) => sum + p.pieces.filter((x) => x.pos === FINISH_POS).length,
    0
  );
  const totalPieces = state.players.length * state.piecesPerPlayer;

  if (sbEl) {
    const pct = totalPieces > 0 ? ((finishedTotal / totalPieces) * 100).toFixed(1) : '0.0';
    sbEl.innerHTML = `진척률: ${pct}% &nbsp;&nbsp; 회전: ${state.round} &nbsp;&nbsp; 완료: ${finishedTotal}/${totalPieces}`;
  }
  renderExcelSticksCells();

  if (state.phase === 'finished') {
    const winner = state.players.find((p) => p.id === state.winnerId);
    refEl.textContent = 'F6';
    txtEl.textContent = `=IF(완료=${state.piecesPerPlayer}, "${winner ? winner.name : ''}_확정", "진행중")`;
    return;
  }

  let focusNode = 0;
  if (active && app.selectedPieceId) {
    const pc = active.pieces.find((x) => x.id === app.selectedPieceId);
    if (pc && pc.pos >= 0 && pc.pos < FINISH_POS) focusNode = pc.pos;
  } else if (state.lastAction?.dest >= 0 && state.lastAction.dest < FINISH_POS) {
    focusNode = state.lastAction.dest;
  }
  refEl.textContent = nodeToExcelRef(focusNode);

  if (state.phase === 'throw') {
    txtEl.textContent = `=SUMIFS(실적!A1:F6, 담당자,"${active ? active.name : ''}", 상태,"갱신대기", 회차,${state.round})`;
  } else {
    const curRoll = state.pendingRolls[app.selectedRollIndex];
    const rollStr = curRoll ? `${curRoll.name}(${curRoll.steps > 0 ? '+' : ''}${curRoll.steps})` : '-';
    txtEl.textContent = `=OFFSET(${refEl.textContent}, "${active ? active.name : ''}", "${rollStr}", 대기:${state.pendingRolls.length})`;
  }
}

const net = new NetworkClient();
const $ = (id) => document.getElementById(id);
const stage3d = new Yut3DStage($('yut-3d-canvas'));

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
  setTimeout(() => el.remove(), 3100);
}

let calloutTimer = null;
function showYutCallout(text, variant = '') {
  const el = $('yut-callout-overlay');
  el.className = `yut-callout-overlay ${variant}`;
  el.textContent = text;
  // Restart CSS animation cleanly
  el.classList.remove('hidden');
  void el.offsetWidth;
  if (calloutTimer) clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => el.classList.add('hidden'), 1450);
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

function spawnFloatingEmoji(emoji, senderName, color = '#c9382b') {
  const el = document.createElement('div');
  el.className = 'floating-emoji';
  el.style.left = `${14 + Math.random() * 72}%`;
  el.innerHTML = `<span class="fe-icon">${emoji}</span><span class="fe-name" style="border:1px solid ${color}">${escapeHtml(senderName)}</span>`;
  $('emoji-stage').appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function updateSoundButtons() {
  const on = sound.enabled;
  if (isExcelTheme()) {
    $('btn-home-sound').textContent = on ? '오디오: 켬' : '오디오: 음소거';
    $('btn-game-sound').textContent = on ? '음량: 켬' : '음소거';
  } else {
    $('btn-home-sound').textContent = on ? '🔊 소리 켜짐' : '🔇 소리 꺼짐';
    $('btn-game-sound').textContent = on ? '🔊' : '🔇';
  }
}

function getActivePlayer(state) {
  if (!state) return null;
  return state.players[state.turnIndex] || null;
}

function canControlTurn(state) {
  if (!state || state.phase === 'finished' || app.animating3D) return false;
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
    const tIdx = i % PLAYER_THEMES.length;
    const th = PLAYER_THEMES[tIdx];
    const row = document.createElement('div');
    row.className = 'local-slot';
    const sealText = isExcelTheme() ? EXCEL_TEAM_CODES[tIdx] : th.icon;
    row.innerHTML = `
      <span class="team-seal" data-team-idx="${tIdx}" style="background:${th.color}">${sealText}</span>
      <input type="text" maxlength="12" value="${escapeHtml(slot.name)}" />
      <button type="button" class="bot-toggle-btn ${slot.isBot ? 'is-bot' : ''}">
        ${isExcelTheme() ? (slot.isBot ? '자동(AI)' : '담당자') : slot.isBot ? '🤖 AI' : '👤 사람'}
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
  sound.yutMo();
  stopLocalBotTimer();
  app.isOnline = false;
  app.room = null;
  app.selectedRollIndex = 0;
  app.selectedPieceId = null;
  app.lastActionTs = 0;
  app.lastSticksAction = null;
  app.lastRendered2DTs = -1;
  app.winnerShown = false;

  const configs = app.localSlots.slice(0, app.localCount).map((s, idx) => ({
    id: `local_${idx + 1}`,
    name: s.name.trim() || `선비 ${idx + 1}`,
    themeIndex: idx % PLAYER_THEMES.length,
    isBot: s.isBot,
    connected: true,
  }));

  app.gameState = createInitialGameState(configs, {
    partyMode: app.localPartyMode,
    enableNak: app.localEnableNak,
    enableEvents: app.localEnableEvents,
    piecesPerPlayer: app.localPieces,
  });
  $('modal-winner').classList.add('hidden');
  $('game-chat-messages').innerHTML = '';
  switchScreen('game');
  renderArena(app.gameState);
  scheduleLocalBotIfNeeded();
}

function scheduleLocalBotIfNeeded() {
  stopLocalBotTimer();
  if (app.isOnline || !app.gameState || app.gameState.phase === 'finished' || app.animating3D) return;
  const active = getActivePlayer(app.gameState);
  if (!active || !active.isBot) return;

  const delay = app.gameState.phase === 'throw' ? 850 : 900;
  app.localBotTimer = setTimeout(() => {
    app.localBotTimer = null;
    if (app.isOnline || !app.gameState || app.gameState.phase === 'finished' || app.animating3D) return;
    const current = getActivePlayer(app.gameState);
    if (!current || !current.isBot) return;

    if (app.gameState.phase === 'throw') {
      throwYut(app.gameState, current.id);
      onGameStateUpdated(app.gameState);
    } else if (app.gameState.phase === 'move') {
      const choice = decideBotMove(app.gameState, current.id);
      if (choice) {
        movePiece(app.gameState, current.id, choice.rollIndex, choice.pieceId);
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
  $('btn-add-bot').disabled = room.members.length >= 4;

  $('room-rule-toggle')
    .querySelectorAll('.seg-btn')
    .forEach((b) => b.classList.toggle('active', String(room.partyMode) === b.dataset.party));
  const roomPartyOpts = $('room-party-options');
  if (roomPartyOpts) {
    roomPartyOpts.classList.toggle('hidden', !room.partyMode);
    const rNak = room.enableNak !== false;
    const rEv = room.enableEvents !== false;
    const nakBtn = roomPartyOpts.querySelector('[data-opt="nak"]');
    const evBtn = roomPartyOpts.querySelector('[data-opt="events"]');
    if (nakBtn) {
      nakBtn.classList.toggle('active', rNak);
      nakBtn.textContent = `${rNak ? '✓' : '✕'} 낙`;
    }
    if (evBtn) {
      evBtn.classList.toggle('active', rEv);
      evBtn.textContent = `${rEv ? '✓' : '✕'} 특수 이벤트`;
    }
  }
  $('room-pieces-toggle')
    .querySelectorAll('.seg-btn')
    .forEach((b) => b.classList.toggle('active', Number(b.dataset.pieces) === room.piecesPerPlayer));

  const slotsEl = $('room-slots');
  slotsEl.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const m = room.members[i];
    const card = document.createElement('div');
    if (!m) {
      card.className = 'room-slot-card empty';
      card.textContent = '빈 자리 — 친구 초대 또는 AI 추가';
    } else {
      const tIdx = m.themeIndex % PLAYER_THEMES.length;
      const th = PLAYER_THEMES[tIdx];
      const isMemberHost = m.id === room.hostId;
      card.className = 'room-slot-card';
      card.style.borderColor = m.id === app.myClientId ? th.color : '';
      card.innerHTML = `
        <span class="team-seal" data-team-idx="${tIdx}" style="background:${th.color}">${isExcelTheme() ? EXCEL_TEAM_CODES[tIdx] : th.icon}</span>
        <div class="room-slot-info">
          <div class="room-slot-name">${escapeHtml(m.name)} ${m.id === app.myClientId ? '<small class="me-tag">(나)</small>' : ''}</div>
          <div class="room-slot-meta">
            ${isMemberHost ? '<span class="badge-tag host">👑 방장</span>' : ''}
            ${m.isBot ? '<span class="badge-tag bot">🤖 AI</span>' : ''}
            ${!isMemberHost && !m.isBot ? `<span class="badge-tag ${m.ready ? 'ready' : ''}">${m.ready ? '✔ 준비 완료' : '대기 중'}</span>` : ''}
          </div>
        </div>
        ${isHost && m.isBot ? `<button type="button" class="btn btn-paper btn-xs btn-rm-bot">제거</button>` : ''}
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

  const me = room.members.find((m) => m.id === app.myClientId);
  const pickerEl = $('room-theme-picker');
  pickerEl.innerHTML = '';
  PLAYER_THEMES.forEach((th, idx) => {
    const taken = room.members.some((m) => m.id !== app.myClientId && m.themeIndex === idx);
    const selected = me && me.themeIndex === idx;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-pick-btn ${selected ? 'selected' : ''} ${taken ? 'taken' : ''}`;
    btn.disabled = taken;
    btn.innerHTML = `<span class="theme-dot" style="background:${th.color}"></span><span>${th.name}</span>`;
    btn.addEventListener('click', () => {
      sound.click();
      net.send({ type: 'change_theme', themeIndex: idx });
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
        ? '최소 2명 이상 필요합니다. 마당 코드를 친구에게 공유하거나 AI를 추가하세요!'
        : allReady
          ? '모두 준비 완료! 윷판을 시작하세요!'
          : '모든 참가자가 준비 완료를 누를 때까지 기다려 주세요.';
  } else {
    startBtn.classList.add('hidden');
    readyBtn.classList.remove('hidden');
    const amReady = Boolean(me?.ready);
    readyBtn.textContent = amReady ? '✔ 준비 취소' : '🪵 준비 완료';
    readyBtn.classList.toggle('btn-indigo', !amReady);
    readyBtn.classList.toggle('btn-paper', amReady);
    hint.textContent = amReady ? '방장이 시작할 때까지 기다리는 중...' : '준비 완료 버튼을 눌러 주세요!';
  }
}

function appendChatMessage(containerEl, msg) {
  const div = document.createElement('div');
  const isSys = msg.themeIndex === -1;
  div.className = `chat-msg ${isSys ? 'system' : ''}`;
  const teamAttr = isSys ? '' : ` data-team-text="${msg.themeIndex % PLAYER_THEMES.length}"`;
  div.innerHTML = `<span class="chat-sender"${teamAttr}>${escapeHtml(msg.senderName)}:</span>${escapeHtml(msg.text)}`;
  containerEl.appendChild(div);
  containerEl.scrollTop = containerEl.scrollHeight;
}

// ---------------- Game State Updates & 3D FX ----------------
function commitYutStateToUI(state) {
  app.gameState = state;
  if (app.selectedRollIndex >= state.pendingRolls.length) {
    app.selectedRollIndex = 0;
  }

  // Auto-select first legal movable piece so 1-click move works smoothly!
  if (canControlTurn(state) && state.phase === 'move') {
    const legal = getLegalMoves(state, getActivePlayer(state).id, app.selectedRollIndex);
    if (!legal.some((m) => m.pieceId === app.selectedPieceId)) {
      app.selectedPieceId = legal[0]?.pieceId ?? null;
    }
  } else {
    app.selectedPieceId = null;
  }

  renderArena(state);

  if (state.phase === 'finished' && !app.winnerShown) {
    app.winnerShown = true;
    sound.victory();
    setTimeout(() => showWinnerModal(state), 700);
  } else {
    scheduleLocalBotIfNeeded();
  }
}

function revealThrowOutcome(act) {
  app.lastSticksAction = act;
  renderExcelSticksCells();
  if (!app.enable3D) render2DYutPanels(true);
  if (isExcelTheme()) {
    const steps = YUT_RESULTS[act.resultId]?.steps ?? 0;
    if (act.resultId === 'nak') {
      sound.nak();
      showYutCallout('[계산] 낙 (0칸 · 이동 없음)', 'nak');
    } else if (act.resultId === 'yut' || act.resultId === 'mo') {
      sound.yutMo();
      showYutCallout(`[계산] ${act.resultName} (+${steps}칸 · 추가 1회)`, 'yutmo');
    } else if (act.resultId === 'backdo') {
      showYutCallout('[계산] 빽도 (-1칸)', '');
    } else {
      showYutCallout(`[계산] ${act.resultName} (+${steps}칸)`, '');
    }
    return;
  }
  if (act.resultId === 'nak') {
    sound.nak();
    showYutCallout('낙!! (멍석 밖)', 'nak');
  } else if (act.resultId === 'yut' || act.resultId === 'mo') {
    sound.yutMo();
    showYutCallout(`${act.resultName}이야!! 한 번 더!`, 'yutmo');
  } else if (act.resultId === 'backdo') {
    showYutCallout('빽도! (-1칸)', '');
  } else {
    showYutCallout(`${act.resultName}!`, '');
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function animatePieceSteps(hopperEl, steps, startStepIdx = 0) {
  for (let i = 0; i < steps.length; i++) {
    const nodeId = steps[i];
    if (nodeId === FINISH_POS) {
      sound.yutMo();
      hopperEl.classList.remove('hop-jump');
      hopperEl.classList.add('goal-fly');
      await sleep(420);
      return;
    }
    const targetNode = BOARD_NODES[nodeId];
    if (!targetNode) continue;

    sound.stepHop(startStepIdx + i);
    hopperEl.classList.remove('hop-jump');
    void hopperEl.offsetWidth;
    hopperEl.classList.add('hop-jump');
    hopperEl.style.left = `${targetNode.x}%`;
    hopperEl.style.top = `${targetNode.y}%`;
    await sleep(195);
  }
}

async function runPieceMoveAnimation(act, mySeq) {
  const piecesLayer = $('yut-pieces-layer');
  const nodesLayer = $('yut-nodes-layer');

  // Clear destination highlight tags during hop
  nodesLayer.querySelectorAll('.dest-highlight').forEach((n) => {
    n.classList.remove('dest-highlight', 'dest-goal');
  });
  nodesLayer.querySelectorAll('.dest-tag').forEach((t) => t.remove());

  // Remove the moving piece's static element at its origin so it doesn't double-render
  if (act.fromPos >= 0) {
    piecesLayer
      .querySelectorAll(`.yut-piece[data-player="${act.playerId}"][data-pos="${act.fromPos}"]`)
      .forEach((el) => el.remove());
  }

  const startNodeId = act.fromPos === OFFBOARD_POS ? 0 : act.fromPos;
  const startNode = BOARD_NODES[startNodeId] || BOARD_NODES[0];
  const tIdx = (act.themeIndex ?? 0) % PLAYER_THEMES.length;
  const th = PLAYER_THEMES[tIdx];

  const hopper = document.createElement('div');
  hopper.className = 'yut-piece hopping-piece';
  hopper.dataset.teamIdx = String(tIdx);
  hopper.style.background = `linear-gradient(145deg, ${th.color}, ${th.dark})`;
  hopper.style.left = `${startNode.x}%`;
  hopper.style.top = `${startNode.y}%`;
  hopper.innerHTML = `${isExcelTheme() ? EXCEL_TEAM_CODES[tIdx] : th.icon}${act.stackSize > 1 ? `<span class="stack-badge">×${act.stackSize}</span>` : ''}`;
  piecesLayer.appendChild(hopper);

  // Brief frame so initial CSS position paints before transitioning to step 1
  await sleep(30);
  if (mySeq !== app.animSeq) {
    hopper.remove();
    return;
  }

  await animatePieceSteps(hopper, act.path || [], 0);
  if (mySeq !== app.animSeq) {
    hopper.remove();
    return;
  }

  // Trigger landing effects (capture / party event / normal landing)
  if (act.captured && act.captured.length > 0) {
    sound.capture();
    showYutCallout(isExcelTheme() ? '[갱신] 항목 교체 완료 (+1회)' : '잡았다!! 한 번 더!', 'yutmo');
    if (app.enable3D && stage3d.ready) {
      const landNode = act.path?.[act.path.length - 1] ?? act.dest;
      const nodeEl = document.querySelector(`.board-node[data-node="${landNode}"]`);
      stage3d.animateNodeBurst(nodeEl, 0xc9382b, true);
    }
  } else if (act.partyEvent) {
    sound.yutMo();
    showYutCallout(act.partyEvent.summary, '');
    if (act.partyEvent.extraPath && act.partyEvent.extraPath.length > 0) {
      await sleep(220);
      if (mySeq !== app.animSeq) {
        hopper.remove();
        return;
      }
      await animatePieceSteps(hopper, act.partyEvent.extraPath, (act.path || []).length);
    }
  } else if (act.dest !== FINISH_POS) {
    sound.janggu();
  }

  hopper.remove();
  if (mySeq !== app.animSeq) return;
  app.animating3D = false;
  commitYutStateToUI(app.gameState);
}

function onGameStateUpdated(state) {
  app.gameState = state;
  const act = state.lastAction;
  const isNewAction = act && act.ts !== app.lastActionTs;

  if (isNewAction) {
    app.lastActionTs = act.ts;

    if (act.type === 'throw' && app.enable3D && stage3d.ready) {
      // Wait for the 3D wooden Yut sticks to finish tumbling & land BEFORE revealing the result!
      stopLocalBotTimer();
      app.animating3D = true;
      const mySeq = ++app.animSeq;

      $('board-center-throw-btn').classList.add('hidden');
      $('pending-rolls-bar').innerHTML = '';
      $('status-guide-text').textContent = '나무 윷가락이 멍석 위로 날아갑니다...';

      stage3d.animateThrowYut(
        act.sticks,
        act.resultId,
        () => sound.yutClack(),
        () => {
          if (mySeq !== app.animSeq) return;
          app.animating3D = false;
          revealThrowOutcome(act);
          commitYutStateToUI(app.gameState);
        }
      );
      return;
    }

    if (act.type === 'throw') {
      sound.yutClack();
      revealThrowOutcome(act);
    } else if (act.type === 'move' && act.path && act.path.length > 0) {
      stopLocalBotTimer();
      app.animating3D = true;
      const mySeq = ++app.animSeq;
      $('board-center-throw-btn').classList.add('hidden');
      runPieceMoveAnimation(act, mySeq);
      return;
    } else if (act.type === 'move') {
      sound.janggu();
    }
  }

  app.animating3D = false;
  commitYutStateToUI(state);
}

// ---------------- Render Yutnori Arena ----------------
function formatRuleBadge(state) {
  const excel = isExcelTheme();
  if (!state.partyMode) return excel ? '모드: 기본집계' : '정통 룰';
  const useNak = typeof state.enableNak === 'boolean' ? state.enableNak : true;
  const useEv = typeof state.enableEvents === 'boolean' ? state.enableEvents : true;
  if (useNak && useEv) return excel ? '모드: 확장(낙·특수)' : '파티 룰 (낙·특수칸)';
  if (useNak) return excel ? '모드: 확장(낙)' : '파티 룰 (낙 ON)';
  if (useEv) return excel ? '모드: 확장(특수)' : '파티 룰 (특수칸 ON)';
  return excel ? '모드: 기본집계' : '파티 룰 (기본)';
}

function renderArena(state) {
  $('hud-mode-badge').textContent = formatRuleBadge(state);
  const roomBadge = $('hud-room-badge');
  if (app.isOnline && app.room) {
    roomBadge.textContent = `마당: ${app.room.code}`;
    roomBadge.classList.remove('hidden');
  } else {
    roomBadge.classList.add('hidden');
  }

  const active = getActivePlayer(state);
  const activeIdx = active ? active.themeIndex % PLAYER_THEMES.length : 0;
  const activeTheme = PLAYER_THEMES[activeIdx];
  const seal = $('turn-seal-dot');
  seal.dataset.teamIdx = String(activeIdx);
  seal.style.background = activeTheme.color;
  seal.textContent = isExcelTheme() ? EXCEL_TEAM_CODES[activeIdx] : activeTheme.icon;
  $('hud-round').textContent = `${state.round}회전`;

  if (state.phase === 'finished') {
    const winner = state.players.find((p) => p.id === state.winnerId);
    $('turn-banner-text').textContent = isExcelTheme()
      ? `[완료] ${winner ? winner.name : ''} 최종 확정`
      : `👑 ${winner ? winner.name : ''} 장원 급제!`;
  } else if (active) {
    const canAct = canControlTurn(state);
    const stepText =
      state.phase === 'throw'
        ? state.throwsLeft > 1
          ? isExcelTheme()
            ? `데이터 갱신 대기 (잔여 ${state.throwsLeft}회)`
            : `윷을 던지세요! (남은 기회 ${state.throwsLeft}회)`
          : isExcelTheme()
            ? '데이터 갱신 대기 (Space)'
            : '윷을 던지세요!'
        : isExcelTheme()
          ? '이동할 셀 선택'
          : '이동할 말과 칸을 선택하세요!';
    $('turn-banner-text').textContent = active.isBot
      ? isExcelTheme()
        ? `[자동] ${active.name} 처리 중...`
        : `🤖 ${active.name} 생각 중...`
      : canAct
        ? `${active.name} — ${stepText}`
        : `${active.name} 대기 중`;
  }

  renderBoard(state);
  renderTurnControls(state);
  renderScoreboard(state);
  updateExcelFormulaBar(state);
  sync2DYutVisibility();
}

function renderBoard(state) {
  const nodesLayer = $('yut-nodes-layer');
  const piecesLayer = $('yut-pieces-layer');
  nodesLayer.innerHTML = '';
  piecesLayer.innerHTML = '';

  const active = getActivePlayer(state);
  const canMove = canControlTurn(state) && state.phase === 'move';
  const legalMoves = canMove && active ? getLegalMoves(state, active.id, app.selectedRollIndex) : [];
  const selectedMove = legalMoves.find((m) => m.pieceId === app.selectedPieceId) || null;

  // Map each board node to the legal move that lands there (prefer selectedMove if two pieces share a destination!)
  // For FINISH_POS moves, bind them onto node 0 (참먹이) with a golden '완주' tag!
  const moveByNode = new Map();
  for (const m of legalMoves) {
    const visualNodeId = m.dest === FINISH_POS ? 0 : m.dest;
    if (!moveByNode.has(visualNodeId) || m.pieceId === selectedMove?.pieceId) {
      moveByNode.set(visualNodeId, m);
    }
  }

  // 1. Render 29 board spots
  const partyMap = state.partyTiles || PARTY_TILES;
  const useEvents = typeof state.enableEvents === 'boolean' ? state.enableEvents : state.partyMode;
  for (const node of BOARD_NODES) {
    const event = useEvents ? partyMap[node.id] : null;
    const nodeMove = moveByNode.get(node.id) || null;
    const isDest = Boolean(nodeMove);
    const isGoalDest = Boolean(nodeMove && nodeMove.dest === FINISH_POS);
    const isStackDest = Boolean(
      nodeMove &&
        !isGoalDest &&
        active?.pieces.some((p) => p.pos === nodeMove.dest && p.id !== nodeMove.pieceId)
    );

    const el = document.createElement('div');
    el.className = `board-node kind-${node.kind} ${event ? 'has-event' : ''} ${isDest ? 'dest-highlight' : ''} ${isGoalDest ? 'dest-goal' : ''}`;
    el.dataset.node = String(node.id);
    el.style.left = `${node.x}%`;
    el.style.top = `${node.y}%`;

    if (isExcelTheme()) {
      if (event) {
        const code = EXCEL_EVENT_CODES[event.id] || '특수';
        el.innerHTML = `<span class="node-excel-event">${code}</span>`;
      } else {
        el.innerHTML = `<span class="node-excel-ref">${nodeToExcelRef(node.id)}</span>`;
      }
    } else if (event) {
      el.innerHTML = `<span class="node-event-icon">${event.icon}</span>`;
    } else if (node.label) {
      el.innerHTML = `<span class="node-label">${node.label}</span>`;
    }

    if (nodeMove) {
      const tag = document.createElement('span');
      tag.className = `dest-tag ${isStackDest ? 'is-stack' : ''}`;
      tag.textContent = isGoalDest
        ? '완주!'
        : isStackDest
          ? nodeMove.fromPos === OFFBOARD_POS
            ? '새 말 업기!'
            : `${nodeMove.fromPos}번 업기!`
          : nodeMove.fromPos === OFFBOARD_POS
            ? '새 말'
            : `${nodeMove.fromPos}번 말`;
      tag.addEventListener('click', (ev) => {
        ev.stopPropagation();
        executeMovePiece(app.selectedRollIndex, nodeMove.pieceId);
      });
      el.appendChild(tag);
    }

    // Hover tooltip only for party-mode special event spots
    if (event) {
      el.addEventListener('mouseenter', (ev) => {
        const tip = $('board-tooltip');
        tip.innerHTML = `<strong>${isExcelTheme() ? '' : event.icon + ' '}${event.name}</strong>${event.desc}`;
        tip.classList.remove('hidden');
        const rect = $('yut-board-wrap').getBoundingClientRect();
        tip.style.left = `${Math.max(8, Math.min(rect.width - 190, ev.clientX - rect.left + 12))}px`;
        tip.style.top = `${Math.max(8, ev.clientY - rect.top - 52)}px`;
      });
      el.addEventListener('mouseleave', () => $('board-tooltip').classList.add('hidden'));
    }

    if (nodeMove) {
      el.addEventListener('click', () => executeMovePiece(app.selectedRollIndex, nodeMove.pieceId));
    }

    nodesLayer.appendChild(el);
  }

  // 2. Group on-board pieces by (playerId, nodePos) so stacked pieces render with a crisp ×N badge
  const stacksByNode = new Map();
  for (const p of state.players) {
    const byPos = new Map();
    for (const pc of p.pieces) {
      if (pc.pos >= 0 && pc.pos < FINISH_POS) {
        if (!byPos.has(pc.pos)) byPos.set(pc.pos, []);
        byPos.get(pc.pos).push(pc);
      }
    }
    for (const [pos, group] of byPos.entries()) {
      if (!stacksByNode.has(pos)) stacksByNode.set(pos, []);
      stacksByNode.get(pos).push({ player: p, pieces: group });
    }
  }

  for (const [pos, stacks] of stacksByNode.entries()) {
    const node = BOARD_NODES[pos];
    if (!node) continue;

    stacks.forEach((stack, sIdx) => {
      const tIdx = stack.player.themeIndex % PLAYER_THEMES.length;
      const th = PLAYER_THEMES[tIdx];
      const repPiece = stack.pieces[0];
      const moveOpt = legalMoves.find(
        (m) => m.fromPos === pos && stack.player.id === active?.id
      );
      const isMovable = Boolean(moveOpt);
      const isSelected = isMovable && app.selectedPieceId === moveOpt.pieceId;

      const el = document.createElement('div');
      el.className = `yut-piece ${isMovable ? 'movable' : ''} ${isSelected ? 'selected-piece' : ''}`;
      el.dataset.player = stack.player.id;
      el.dataset.pos = String(pos);
      el.dataset.teamIdx = String(tIdx);
      el.style.background = `linear-gradient(145deg, ${th.color}, ${th.dark})`;
      el.style.left = `${node.x + (stacks.length > 1 ? (sIdx === 0 ? -2.2 : 2.2) : 0)}%`;
      el.style.top = `${node.y + (stacks.length > 1 ? (sIdx === 0 ? -1.8 : 1.8) : 0)}%`;
      el.innerHTML = `${isExcelTheme() ? EXCEL_TEAM_CODES[tIdx] : th.icon}${stack.pieces.length > 1 ? `<span class="stack-badge">×${stack.pieces.length}</span>` : ''}`;

      const incomingStackMove = legalMoves.find(
        (m) => m.dest === pos && m.fromPos !== pos && stack.player.id === active?.id
      );

      if (isMovable || incomingStackMove) {
        el.title = incomingStackMove
          ? '클릭해 이 칸에 업기! (이 말을 옮기려면 도착 칸을 클릭하세요)'
          : '클릭해 말 선택 (도착 칸을 클릭하면 이동!)';
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          sound.click();
          // Priority 1: If clicking an ally piece that is the destination of the currently selected move (업기!)
          if (selectedMove && selectedMove.dest === pos && selectedMove.fromPos !== pos) {
            executeMovePiece(app.selectedRollIndex, selectedMove.pieceId);
            return;
          }
          // Priority 2: If another legal move (e.g., 새 말!) can land on this exact spot to stack (업기!),
          // clicking this occupied spot executes the stacking move instead of moving the existing piece away!
          if (incomingStackMove) {
            executeMovePiece(app.selectedRollIndex, incomingStackMove.pieceId);
            return;
          }
          if (moveOpt) {
            if (app.selectedPieceId === moveOpt.pieceId) {
              executeMovePiece(app.selectedRollIndex, moveOpt.pieceId);
            } else {
              app.selectedPieceId = moveOpt.pieceId;
              renderArena(app.gameState);
            }
          }
        });
      }

      piecesLayer.appendChild(el);
    });
  }
}

function renderTurnControls(state) {
  const active = getActivePlayer(state);
  const canAct = canControlTurn(state);

  // Center-of-board floating throw button (my turn, throw phase)
  const centerBtn = $('board-center-throw-btn');
  const canThrow = canAct && state.phase === 'throw' && state.throwsLeft > 0;
  centerBtn.classList.toggle('hidden', !canThrow);
  if (canThrow && active) {
    const isBonus = state.pendingRolls.length > 0 || state.throwsLeft > 1;
    if (isExcelTheme()) {
      $('center-throw-badge').textContent = isBonus
        ? `${active.name} 추가 갱신`
        : `${active.name} 갱신 대기`;
      $('center-throw-sub').textContent =
        state.throwsLeft > 1 ? `잔여 ${state.throwsLeft}회 · Space` : '클릭 또는 Space';
    } else {
      $('center-throw-badge').textContent = isBonus
        ? `${active.name} 보너스 기회!`
        : `${active.name}님의 차례!`;
      $('center-throw-sub').textContent =
        state.throwsLeft > 1 ? `남은 기회 ${state.throwsLeft}회 · 클릭/Space` : '클릭 또는 Space';
    }
  }

  // Inline pending rolls bar inside bottom status panel header (never covers the board!)
  const rollsBar = $('pending-rolls-bar');
  const guideEl = $('status-guide-text');
  const moveOptsBar = $('move-options-bar');
  rollsBar.innerHTML = '';
  if (moveOptsBar) {
    moveOptsBar.innerHTML = '';
    moveOptsBar.classList.add('hidden');
  }

  if (state.phase === 'finished') {
    guideEl.textContent = isExcelTheme() ? '4분기 실적 집계가 완료되었습니다.' : '경기가 종료되었습니다!';
    return;
  }

  if (!canAct) {
    guideEl.textContent = isExcelTheme()
      ? `${active ? active.name : ''} 데이터 처리 대기 중...`
      : active?.isBot
        ? `${active.name}의 차례를 지켜보는 중...`
        : `${active ? active.name : ''}님의 차례를 기다리는 중...`;
    return;
  }

  if (state.phase === 'throw') {
    guideEl.textContent = isExcelTheme()
      ? state.pendingRolls.length > 0
        ? '추가 갱신 가능 — [데이터 갱신] 또는 Space 키를 누르세요.'
        : '시트 중앙 [데이터 갱신] 또는 Space 키로 다음 값을 산출하세요.'
      : state.pendingRolls.length > 0
        ? '보너스 윷 기회! 윷판 가운데 버튼을 눌러 한 번 더 던지세요!'
        : '윷판 가운데 [윷 던지기!] 버튼(또는 Space키)을 눌러주세요!';
    return;
  }

  // Move phase: show compact roll chips in status header & 1-click move options (새 말 / 업기 / 이동 / 완주)!
  state.pendingRolls.forEach((roll, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `roll-chip ${idx === app.selectedRollIndex ? 'active-roll' : ''}`;
    btn.textContent = `${roll.name} (${roll.steps > 0 ? '+' + roll.steps : roll.steps})`;
    btn.addEventListener('click', () => {
      sound.click();
      app.selectedRollIndex = idx;
      const legal = getLegalMoves(state, active.id, idx);
      app.selectedPieceId = legal[0]?.pieceId ?? null;
      renderArena(state);
    });
    rollsBar.appendChild(btn);
  });

  const curRoll = state.pendingRolls[app.selectedRollIndex];
  const legalMoves = active ? getLegalMoves(state, active.id, app.selectedRollIndex) : [];

  if (moveOptsBar && legalMoves.length > 0) {
    moveOptsBar.classList.remove('hidden');
    const excel = isExcelTheme();
    legalMoves.forEach((m) => {
      const isGoal = m.dest === FINISH_POS;
      const isStack =
        !isGoal &&
        active.pieces.some((p) => p.pos === m.dest && p.id !== m.pieceId);
      const isCapture =
        !isGoal &&
        state.players.some(
          (opp) => opp.id !== active.id && opp.pieces.some((p) => p.pos === m.dest)
        );

      const fromLabel =
        m.fromPos === OFFBOARD_POS
          ? '새 말'
          : excel
            ? `${nodeToExcelRef(m.fromPos)} 말`
            : `${m.fromPos}번 말`;
      const destLabel = isGoal
        ? excel
          ? '완료'
          : '완주!'
        : excel
          ? nodeToExcelRef(m.dest)
          : `${m.dest}번`;

      const badge = isGoal
        ? excel
          ? '완료'
          : '완주'
        : isCapture
          ? excel
            ? '교체'
            : '잡기!'
          : isStack
            ? '업기!'
            : '';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `move-opt-btn ${isGoal ? 'is-goal' : isCapture ? 'is-capture' : isStack ? 'is-stack' : ''}`;
      btn.innerHTML = `<span>${fromLabel} → ${destLabel}</span>${badge ? `<span class="move-opt-badge">${badge}</span>` : ''}`;
      btn.addEventListener('click', () => executeMovePiece(app.selectedRollIndex, m.pieceId));
      moveOptsBar.appendChild(btn);
    });
  }

  guideEl.textContent = isExcelTheme()
    ? `[${curRoll?.name}] 강조 셀 또는 아래 버튼을 클릭해 시트에 반영하세요.`
    : `[${curRoll?.name}] 윷판 도착 칸 또는 아래 이동 버튼을 클릭하세요!`;
}

function renderScoreboard(state) {
  const activeId = state.players[state.turnIndex]?.id;
  const listEl = $('scoreboard-list');
  listEl.className = 'scoreboard-list scoreboard-horizontal';
  listEl.innerHTML = state.players
    .map((p) => {
      const tIdx = p.themeIndex % PLAYER_THEMES.length;
      const th = PLAYER_THEMES[tIdx];
      const finished = p.pieces.filter((x) => x.pos === FINISH_POS).length;
      const isTurn = p.id === activeId && state.phase !== 'finished';
      const dots = p.pieces
        .map((pc) => {
          const cls = pc.pos === FINISH_POS ? 'finished' : pc.pos === OFFBOARD_POS ? 'offboard' : '';
          return `<span class="mini-piece-dot ${cls}" data-team-idx="${tIdx}" style="background:${th.color}" title="${pc.pos === FINISH_POS ? '완주' : pc.pos === OFFBOARD_POS ? '대기' : pc.pos + '번 칸'}">${pc.pos === FINISH_POS ? (isExcelTheme() ? '✓' : '★') : ''}</span>`;
        })
        .join('');
      return `
        <div class="score-row ${isTurn ? 'is-active' : ''}">
          <div class="score-cell-top">
            <span class="score-cell-name">
              <span class="team-seal" data-team-idx="${tIdx}" style="background:${th.color};width:${isExcelTheme() ? '28px' : '20px'};height:20px;font-size:0.65rem">${isExcelTheme() ? EXCEL_TEAM_CODES[tIdx] : th.icon}</span>
              <span>${escapeHtml(p.name)}</span>
            </span>
            <strong data-team-text="${tIdx}">${finished}/${state.piecesPerPlayer}</strong>
          </div>
          <div class="score-dots">${dots}</div>
        </div>
      `;
    })
    .join('');
}

// ---------------- Actions ----------------
function executeThrowYut() {
  if (!canControlTurn(app.gameState) || app.gameState.phase !== 'throw') return;
  if (app.isOnline) {
    net.send({ type: 'throw_yut' });
  } else {
    const active = getActivePlayer(app.gameState);
    const res = throwYut(app.gameState, active.id);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    onGameStateUpdated(app.gameState);
  }
}

function executeMovePiece(rollIndex, pieceId) {
  if (!canControlTurn(app.gameState) || app.gameState.phase !== 'move') return;
  if (app.isOnline) {
    net.send({ type: 'move_piece', rollIndex, pieceId });
  } else {
    const active = getActivePlayer(app.gameState);
    const res = movePiece(app.gameState, active.id, rollIndex, pieceId);
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    onGameStateUpdated(app.gameState);
  }
}

// ---------------- Winner Modal ----------------
function showWinnerModal(state) {
  const ranked = [...state.players].sort((a, b) => {
    if (a.id === state.winnerId) return -1;
    if (b.id === state.winnerId) return 1;
    const af = a.pieces.filter((x) => x.pos === FINISH_POS).length;
    const bf = b.pieces.filter((x) => x.pos === FINISH_POS).length;
    return bf - af;
  });
  const champ = ranked[0];
  $('winner-title').textContent = `${champ.name} 장원 급제!`;
  $('winner-sub').textContent = `총 ${state.round}회전 만에 말 ${state.piecesPerPlayer}개를 모두 완주시켰습니다!`;

  $('winner-rankings').innerHTML = ranked
    .map((p, idx) => {
      const th = PLAYER_THEMES[p.themeIndex % PLAYER_THEMES.length];
      const done = p.pieces.filter((x) => x.pos === FINISH_POS).length;
      const medal = idx === 0 ? '👑' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '4위';
      return `
        <div class="winner-row ${idx === 0 ? 'first' : ''}">
          <div style="display:flex;align-items:center;gap:10px">
            <span style="font-size:1.25rem">${medal}</span>
            <span class="team-seal" style="background:${th.color}">${th.icon}</span>
            <div>
              <div style="font-weight:800">${escapeHtml(p.name)}</div>
              <div class="winner-stats">
                잡기 ${p.stats.captures}회 · 윷/모 ${p.stats.yutMo}회 · 낙 ${p.stats.naks}회 · 이벤트 ${p.stats.events}회
              </div>
            </div>
          </div>
          <strong data-team-text="${p.themeIndex % PLAYER_THEMES.length}">${done} / ${state.piecesPerPlayer} 완주</strong>
        </div>
      `;
    })
    .join('');

  const isHostOrLocal = !app.isOnline || (app.room && app.room.hostId === app.myClientId);
  $('btn-rematch').classList.toggle('hidden', !isHostOrLocal);
  $('modal-winner').classList.remove('hidden');
  if (app.enable3D && stage3d.ready) {
    stage3d.animateVictoryPetals();
  }
}

// ---------------- Event Listeners & Networking ----------------
function bindEvents() {
  const toggleSound = () => {
    sound.toggle();
    updateSoundButtons();
  };
  $('btn-home-sound').addEventListener('click', toggleSound);
  $('btn-game-sound').addEventListener('click', toggleSound);

  // UI Theme Switchers (전통 한지 / 다크 / 엑셀) across all screens
  document.querySelectorAll('.theme-opt-btn[data-ui-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = btn.dataset.uiTheme;
      if (nextTheme === app.uiTheme) return;
      sound.click();
      applyUiTheme(nextTheme);
    });
  });

  $('btn-game-3d').addEventListener('click', () => {
    sound.click();
    app.enable3D = !app.enable3D;
    if (!isExcelTheme()) app.savedEnable3D = app.enable3D;
    update3DButton();
    showToast(app.enable3D ? '3D 윷가락 애니메이션 켜짐' : '3D 애니메이션 꺼짐 (스텔스)');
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

  // Home online toggles
  const syncHomePartyOptions = () => {
    const onWrap = $('online-party-options');
    if (onWrap) {
      onWrap.classList.toggle('hidden', !app.onlinePartyMode);
      const nakB = onWrap.querySelector('[data-opt="nak"]');
      const evB = onWrap.querySelector('[data-opt="events"]');
      if (nakB) {
        nakB.classList.toggle('active', app.onlineEnableNak);
        nakB.textContent = `${app.onlineEnableNak ? '✓' : '✕'} 낙 (8%)`;
      }
      if (evB) {
        evB.classList.toggle('active', app.onlineEnableEvents);
        evB.textContent = `${app.onlineEnableEvents ? '✓' : '✕'} 특수 이벤트`;
      }
    }
    const locWrap = $('local-party-options');
    if (locWrap) {
      locWrap.classList.toggle('hidden', !app.localPartyMode);
      const nakB = locWrap.querySelector('[data-opt="nak"]');
      const evB = locWrap.querySelector('[data-opt="events"]');
      if (nakB) {
        nakB.classList.toggle('active', app.localEnableNak);
        nakB.textContent = `${app.localEnableNak ? '✓' : '✕'} 낙 (8%)`;
      }
      if (evB) {
        evB.classList.toggle('active', app.localEnableEvents);
        evB.textContent = `${app.localEnableEvents ? '✓' : '✕'} 특수 이벤트 칸`;
      }
    }
  };
  syncHomePartyOptions();

  $('online-rule-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    app.onlinePartyMode = btn.dataset.party === 'true';
    $('online-rule-toggle')
      .querySelectorAll('.seg-btn')
      .forEach((b) => b.classList.toggle('active', b === btn));
    syncHomePartyOptions();
  });

  $('online-party-options')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.opt-toggle-chip');
    if (!btn) return;
    sound.click();
    if (btn.dataset.opt === 'nak') app.onlineEnableNak = !app.onlineEnableNak;
    if (btn.dataset.opt === 'events') app.onlineEnableEvents = !app.onlineEnableEvents;
    syncHomePartyOptions();
  });

  // Home local toggles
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

  $('local-rule-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    app.localPartyMode = btn.dataset.party === 'true';
    $('local-rule-toggle')
      .querySelectorAll('.seg-btn')
      .forEach((b) => b.classList.toggle('active', b === btn));
    syncHomePartyOptions();
  });

  $('local-party-options')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.opt-toggle-chip');
    if (!btn) return;
    sound.click();
    if (btn.dataset.opt === 'nak') app.localEnableNak = !app.localEnableNak;
    if (btn.dataset.opt === 'events') app.localEnableEvents = !app.localEnableEvents;
    syncHomePartyOptions();
  });

  $('local-pieces-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    app.localPieces = Number(btn.dataset.pieces);
    $('local-pieces-toggle')
      .querySelectorAll('.seg-btn')
      .forEach((b) => b.classList.toggle('active', b === btn));
  });

  $('btn-start-local').addEventListener('click', startLocalGame);

  // Online create / join
  $('btn-create-room').addEventListener('click', () => {
    sound.click();
    if (!net.connected) {
      showToast('온라인 서버가 오프라인입니다. yutnori 폴더에서 node server.js를 실행해 주세요.', 'error');
      return;
    }
    const name = $('online-name').value.trim() || '윷신';
    localStorage.setItem('yut_player_name', name);
    net.send({
      type: 'create_room',
      name,
      partyMode: app.onlinePartyMode,
      enableNak: app.onlineEnableNak,
      enableEvents: app.onlineEnableEvents,
      piecesPerPlayer: 4,
    });
  });

  $('btn-join-room').addEventListener('click', () => {
    sound.click();
    if (!net.connected) {
      showToast('온라인 서버에 연결되지 않았습니다.', 'error');
      return;
    }
    const code = $('join-code-input').value.trim().toUpperCase();
    if (code.length < 4) {
      showToast('4자리 마당 코드를 입력해 주세요!', 'error');
      return;
    }
    const name = $('online-name').value.trim() || '나그네';
    localStorage.setItem('yut_player_name', name);
    net.send({ type: 'join_room', code, name });
  });
  $('join-code-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-join-room').click();
  });

  // Waiting room controls
  $('btn-leave-room').addEventListener('click', () => {
    sound.click();
    net.send({ type: 'leave_room' });
    app.room = null;
    app.isOnline = false;
    switchScreen('home');
  });
  $('btn-copy-code').addEventListener('click', () => {
    if (app.room) copyText(app.room.code, `마당 코드 [${app.room.code}] 복사 완료!`);
  });
  $('btn-copy-link').addEventListener('click', () => {
    if (app.room) {
      copyText(`${location.origin}${location.pathname}?room=${app.room.code}`, '초대 링크 복사 완료!');
    }
  });
  $('hud-room-badge').addEventListener('click', () => {
    if (app.room) copyText(app.room.code, `마당 코드 [${app.room.code}] 복사 완료!`);
  });

  $('room-rule-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    const isParty = btn.dataset.party === 'true';
    net.send({
      type: 'set_options',
      partyMode: isParty,
      enableNak: isParty ? (app.room?.enableNak ?? true) : false,
      enableEvents: isParty ? (app.room?.enableEvents ?? true) : false,
    });
  });
  $('room-party-options')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.opt-toggle-chip');
    if (!btn || !app.room) return;
    sound.click();
    if (btn.dataset.opt === 'nak') {
      net.send({ type: 'set_options', enableNak: !(app.room.enableNak !== false) });
    } else if (btn.dataset.opt === 'events') {
      net.send({ type: 'set_options', enableEvents: !(app.room.enableEvents !== false) });
    }
  });
  $('room-pieces-toggle').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    sound.click();
    net.send({ type: 'set_options', piecesPerPlayer: Number(btn.dataset.pieces) });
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
    sound.yutMo();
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
        senderName: p ? p.name : '선비',
        themeIndex: p ? p.themeIndex : 0,
        text,
      });
    }
    input.value = '';
  });

  // Emoji bar (quiet review note in Excel stealth mode!)
  $('emoji-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.emoji-btn');
    if (!btn) return;
    sound.click();
    const emoji = btn.dataset.emoji;
    if (app.isOnline) {
      net.send({ type: 'emoji', emoji });
    } else {
      const p = getActivePlayer(app.gameState);
      if (isExcelTheme()) {
        appendChatMessage($('game-chat-messages'), {
          senderName: p ? p.name : '담당자',
          themeIndex: p ? p.themeIndex : 0,
          text: EXCEL_EMOJI_NOTES[emoji] || '[검토] 확인했습니다.',
        });
      } else {
        const th = p ? PLAYER_THEMES[p.themeIndex % PLAYER_THEMES.length] : PLAYER_THEMES[0];
        spawnFloatingEmoji(emoji, p ? p.name : '선비', th.color);
      }
    }
  });

  // Center-of-board Throw Yut button + Spacebar shortcut
  $('board-center-throw-btn').addEventListener('click', executeThrowYut);
  window.addEventListener('keydown', (e) => {
    if (
      e.code === 'Space' &&
      app.screen === 'game' &&
      document.activeElement?.tagName !== 'INPUT' &&
      canControlTurn(app.gameState) &&
      app.gameState.phase === 'throw'
    ) {
      e.preventDefault();
      executeThrowYut();
    }
  });

  // Exit & Winner actions
  $('btn-game-exit').addEventListener('click', () => {
    sound.click();
    stopLocalBotTimer();
    $('modal-winner').classList.add('hidden');
    if (app.isOnline) {
      net.send({ type: 'leave_room' });
      app.room = null;
      app.isOnline = false;
    }
    app.gameState = null;
    switchScreen('home');
  });

  $('btn-rematch').addEventListener('click', () => {
    sound.yutMo();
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
      pill.textContent = '온라인 윷놀이 서버 연결됨 (준비 완료)';
      pill.className = 'ws-status online';
    } else {
      pill.textContent = '서버 오프라인 — 로컬 한판은 지금 바로 가능!';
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
    app.winnerShown = false;
    $('room-chat-messages').innerHTML = '';
    $('game-chat-messages').innerHTML = '';
    renderRoom(room);
    switchScreen('room');
    showToast(`마당 [${room.code}]에 입장했습니다!`);
  });

  net.on('room_update', ({ room }) => renderRoom(room));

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

  net.on('emoji', ({ emoji, senderName, themeIndex }) => {
    if (isExcelTheme()) {
      appendChatMessage($('game-chat-messages'), {
        senderName,
        themeIndex: themeIndex ?? 0,
        text: EXCEL_EMOJI_NOTES[emoji] || '[검토] 확인했습니다.',
      });
      return;
    }
    const th = PLAYER_THEMES[themeIndex % PLAYER_THEMES.length] || PLAYER_THEMES[0];
    spawnFloatingEmoji(emoji, senderName, th.color);
  });

  net.on('chat', (msg) => {
    appendChatMessage($('room-chat-messages'), msg);
    appendChatMessage($('game-chat-messages'), msg);
  });

  net.on('error', ({ error }) => showToast(error || '요청을 처리할 수 없습니다.', 'error'));

  net.connect();
}

function init() {
  let savedTheme = 'hanji';
  try {
    savedTheme = localStorage.getItem('yut_ui_theme') || document.documentElement.dataset.theme || 'hanji';
  } catch {}
  applyUiTheme(savedTheme, { silent: true });

  renderLocalSlots();
  updateSoundButtons();
  bindEvents();
  bindNetwork();

  const saved = localStorage.getItem('yut_player_name');
  if (saved) $('online-name').value = saved;

  const params = new URLSearchParams(location.search);
  const inviteRoom = params.get('room');
  if (inviteRoom) {
    $('join-code-input').value = inviteRoom.toUpperCase().slice(0, 4);
    showToast(`초대된 마당 코드 [${inviteRoom.toUpperCase().slice(0, 4)}]가 자동 입력되었습니다!`);
  }
}

init();
