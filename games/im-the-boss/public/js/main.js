/**
 * I'm the Boss! (아임 더 보스) — Main UI & Game Controller
 * Supports Solo (vs AI Negotiators) and Serverless Online Multiplayer (Supabase Realtime).
 */

import {
  AI_PERSONAS,
  BOARD_SPACES,
  CARD_TYPES,
  CLANS,
  DEAL_TILES,
  HAND_LIMIT,
  RECRUIT_REQUIRED_COUNT,
} from './constants.js';
import {
  RuleError,
  applyCommand,
  createGame,
  getEligibleProvidersForClan,
  getPlayerView,
  getValidRecruitTargets,
  getValidTravelTargets,
} from './engine.js';
import { chooseNextAICommand } from './ai.js';
import { BossMultiplayerClient } from './network.js';
import { sound } from './sound.js';
import { getSpaceImageUrl, getSpacePhotoHtml } from './spaceArt.js';
import { BossScene3D } from './scene3d.js';

// ==================== APP STATE ====================
const app = {
  mode: 'solo', // 'solo' | 'online'
  soloState: null, // full authoritative state in solo mode
  soloAiTimer: null,
  mpClient: null,
  currentRoom: null,
  view: null, // sanitized player view rendered to UI
  myId: 'human-1',
  lastSoloConfig: null,

  // Local UI interaction state
  scene3d: null,
  contractMinimized: false,
  bossDraft: null, // { key, assignments: [], split: {} }
  counterDemand: null,
  selectedDiscardIds: new Set(),
  chatMessages: [],
  toastTimer: null,
  dramaTimer: null,
};

// ==================== DOM REFS ====================
const $ = (id) => document.getElementById(id);

const els = {
  toastBar: $('toast-bar'),
  dramaOverlay: $('drama-overlay'),
  dramaStamp: $('drama-stamp'),

  lobbyOverlay: $('lobby-overlay'),
  gameScreen: $('game-screen'),
  panelSolo: $('panel-solo'),
  panelOnline: $('panel-online'),
  soloName: $('solo-name'),
  soloDiffPills: $('solo-diff-pills'),
  soloCountPills: $('solo-count-pills'),
  btnStartSolo: $('btn-start-solo'),

  onlineName: $('online-name'),
  onlineMaxPills: $('online-max-pills'),
  onlineEntryView: $('online-entry-view'),
  onlineRoomView: $('online-room-view'),
  btnCreateRoom: $('btn-create-room'),
  joinCodeInput: $('join-code-input'),
  btnJoinRoom: $('btn-join-room'),
  roomCodeDisplay: $('room-code-display'),
  btnCopyCode: $('btn-copy-code'),
  btnLeaveRoom: $('btn-leave-room'),
  roomSeatCount: $('room-seat-count'),
  roomSeatMax: $('room-seat-max'),
  roomSeatList: $('room-seat-list'),
  hostRoomControls: $('host-room-controls'),
  btnAddAi: $('btn-add-ai'),
  btnStartOnline: $('btn-start-online'),
  guestWaitMsg: $('guest-wait-msg'),

  btnBackLobby: $('btn-back-lobby'),
  hudDealNum: $('hud-deal-num'),
  hudShareVal: $('hud-share-val'),
  hudEndRisk: $('hud-end-risk'),
  hudDeckCount: $('hud-deck-count'),
  hudUnownedWrap: $('hud-unowned-wrap'),
  hudUnownedClans: $('hud-unowned-clans'),
  btnSound: $('btn-sound'),
  btnRules: $('btn-rules'),
  btnOpenRulesLobby: $('btn-open-rules-lobby'),
  btnToggleLog: $('btn-toggle-log'),
  btnCloseLog: $('btn-close-log'),

  playersStrip: $('players-strip'),
  centerArena: $('center-arena'),
  hoverTooltip3d: $('hover-tooltip-3d'),
  logSidebar: $('log-sidebar'),
  logList: $('log-list'),
  chatForm: $('chat-form'),
  chatInput: $('chat-input'),

  myPlacards: $('my-placards'),
  myCashChip: $('my-cash-chip'),
  btnRecruitCombo: $('btn-recruit-combo'),
  myHandCount: $('my-hand-count'),
  handHint: $('hand-hint'),
  myHandCards: $('my-hand-cards'),

  targetModal: $('target-modal'),
  targetModalTitle: $('target-modal-title'),
  targetModalDesc: $('target-modal-desc'),
  targetModalList: $('target-modal-list'),
  btnCloseTarget: $('btn-close-target'),

  rulesModal: $('rules-modal'),
  btnCloseRules: $('btn-close-rules'),

  gameoverModal: $('gameover-modal'),
  gameoverTitle: $('gameover-title'),
  gameoverSubtitle: $('gameover-subtitle'),
  gameoverRankings: $('gameover-rankings'),
  btnPlayAgain: $('btn-play-again'),
  btnGameoverLobby: $('btn-gameover-lobby'),
};

// ==================== HELPERS ====================
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, duration = 2600) {
  els.toastBar.textContent = msg;
  els.toastBar.classList.remove('hidden');
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => {
    els.toastBar.classList.add('hidden');
  }, duration);
}

function showDramaStamp(text, tone = 'gold') {
  els.dramaStamp.textContent = text;
  els.dramaStamp.className = `drama-stamp tone-${tone}`;
  els.dramaOverlay.classList.remove('hidden');
  clearTimeout(app.dramaTimer);
  app.dramaTimer = setTimeout(() => {
    els.dramaOverlay.classList.add('hidden');
  }, 1350);
}

function getActivePillValue(containerEl, fallback) {
  const active = containerEl?.querySelector('.pill-btn.active');
  return active ? active.dataset.val : fallback;
}

function bindPillGroup(containerEl) {
  containerEl?.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    sound.playClick();
    containerEl.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
  });
}

function clanDotHtml(clanId) {
  const c = CLANS[clanId];
  return `<span class="clan-dot" style="background:${c.color};color:${c.color}" title="${c.name}"></span>`;
}

function clanPillHtml(clanId, onVacation = false, showCompany = false) {
  const c = CLANS[clanId];
  return `<span class="placard-chip ${onVacation ? 'on-vacation' : ''}" style="border-top-color:${c.color}">
    ${clanDotHtml(clanId)} ${showCompany ? c.company : c.short}${onVacation ? ' ✈️' : ''}
  </span>`;
}

/**
 * Render an authentic 3D ivory boardgame die face with real CSS pips (1..6).
 */
function renderDieHtml(value, rolling = false) {
  const pipMaps = {
    1: [4],
    2: [2, 6],
    3: [2, 4, 6],
    4: [0, 2, 6, 8],
    5: [0, 2, 4, 6, 8],
    6: [0, 2, 3, 5, 6, 8],
  };
  const v = value >= 1 && value <= 6 ? value : null;
  if (!v) {
    return `<div class="tactile-die ${rolling ? 'rolling' : ''}" title="주사위">
      <span style="grid-column:2;grid-row:2;font-family:'Cinzel',serif;font-weight:900;font-size:20px;color:#786248;">?</span>
    </div>`;
  }
  const active = new Set(pipMaps[v]);
  const cells = [];
  for (let i = 0; i < 9; i++) {
    if (active.has(i)) {
      cells.push(`<span class="die-pip ${v === 1 ? 'red-pip' : ''}"></span>`);
    } else {
      cells.push('<span></span>');
    }
  }
  return `<div class="tactile-die ${rolling ? 'rolling' : ''}" title="주사위 결과: ${v}">${cells.join('')}</div>`;
}

/**
 * Helper to query eligible providers from `app.view` (compatible with engine helpers).
 */
function getViewEligibleProvidersForClan(view, clanId) {
  return getEligibleProvidersForClan(view, clanId);
}

function getViewTravelTargets(view, cardClan) {
  return getValidTravelTargets(view, cardClan);
}

function getViewRecruitTargets(view, playerId) {
  return getValidRecruitTargets(view, playerId);
}

// ==================== DISPATCH COMMAND ====================
function dispatchCommand(command) {
  if (app.mode === 'solo') {
    if (!app.soloState) return;
    try {
      const cmd = { ...command, playerId: app.myId };
      const res = applyCommand(app.soloState, cmd);
      const view = getPlayerView(app.soloState, app.myId);
      handleStateUpdate(view, res.events || []);
      scheduleSoloAI();
    } catch (err) {
      if (err instanceof RuleError) {
        showToast(err.message);
      } else {
        console.error(err);
        showToast('명령을 처리할 수 없습니다.');
      }
    }
  } else if (app.mode === 'online' && app.mpClient) {
    app.mpClient.sendCommand(command);
  }
}

function scheduleSoloAI() {
  if (app.soloAiTimer) {
    clearTimeout(app.soloAiTimer);
    app.soloAiTimer = null;
  }
  if (app.mode !== 'solo' || !app.soloState || app.soloState.phase === 'GAME_OVER') return;

  const nextCmd = chooseNextAICommand(app.soloState);
  if (!nextCmd) return;

  const delay =
    app.soloState.phase === 'CARD_REACTION' || app.soloState.phase === 'DEAL_COUNTDOWN'
      ? 850
      : 1050;

  app.soloAiTimer = setTimeout(() => {
    app.soloAiTimer = null;
    if (app.mode !== 'solo' || !app.soloState || app.soloState.phase === 'GAME_OVER') return;
    const freshCmd = chooseNextAICommand(app.soloState);
    if (!freshCmd) return;
    try {
      const res = applyCommand(app.soloState, freshCmd);
      const view = getPlayerView(app.soloState, app.myId);
      handleStateUpdate(view, res.events || []);
      scheduleSoloAI();
    } catch (err) {
      console.error('[Solo AI Error]', err);
    }
  }, delay);
}

// ==================== EVENTS & FX ====================
function processEvents(events) {
  app.justRolledDie = false;
  for (const ev of events || []) {
    switch (ev.type) {
      case 'DIE_ROLLED':
      case 'END_DIE_ROLLED':
        app.justRolledDie = true;
        sound.playDice();
        break;
      case 'DEAL_STARTED':
        sound.playCard();
        break;
      case 'BOSS_CHANGED':
        sound.playBossSlam();
        showDramaStamp("👑 I'M THE BOSS!", 'gold');
        break;
      case 'REACTION_OPENED':
        if (ev.cardType === CARD_TYPES.BOSS) {
          sound.playBossSlam();
          showDramaStamp("👑 I'M THE BOSS!", 'gold');
        } else if (ev.cardType === CARD_TYPES.TRAVEL) {
          sound.playTravel();
          showDramaStamp('✈️ 휴가 발동!', 'gold');
        } else if (ev.cardType === CARD_TYPES.RECRUIT) {
          sound.playCard();
          showDramaStamp('💼 투자자 영입!', 'gold');
        }
        break;
      case 'REACTION_STOPPED':
        sound.playStopHorn();
        showDramaStamp('🛑 STOP! 무효화!', 'danger');
        break;
      case 'TRAVEL_APPLIED':
        sound.playTravel();
        break;
      case 'DEAL_CLOSED':
        sound.playCashRegister();
        showDramaStamp(`💰 거래 성사! $${ev.totalPot}M`, 'success');
        break;
      case 'GAME_OVER':
        sound.playFanfare();
        break;
      case 'CARDS_DRAWN':
      case 'CLAN_CARD_PLAYED':
        sound.playCard();
        break;
    }
  }
}

function handleStateUpdate(view, events) {
  app.view = view;
  app.myId = view.viewerId;

  // Reset discard selection when leaving DISCARD_EXCESS
  if (view.phase !== 'DISCARD_EXCESS') {
    app.selectedDiscardIds.clear();
  }
  if (view.phase !== 'NEGOTIATING') {
    app.contractMinimized = false;
  }

  // Sync or initialize Boss Draft if I am the Boss in NEGOTIATING
  syncBossDraft(view);

  processEvents(events);
  app.scene3d?.syncState(view, events);
  renderAll();
}

// ==================== BOSS PROPOSAL DRAFT LOGIC ====================
function syncBossDraft(view) {
  if (view.phase !== 'NEGOTIATING' || !view.activeDeal || view.activeDeal.bossId !== view.viewerId) {
    app.bossDraft = null;
    return;
  }

  const deal = view.activeDeal;
  const space = BOARD_SPACES[deal.spaceId];
  const draftKey = `${deal.dealNumber}:${deal.spaceId}:${deal.bossId}:${deal.bossHistory.length}`;

  // If draft exists for same deal+boss, verify existing slot selections are still eligible
  if (app.bossDraft && app.bossDraft.key === draftKey) {
    const usedClans = new Set();
    app.bossDraft.assignments = space.slots.map((allowed, idx) => {
      const prev = app.bossDraft.assignments[idx];
      if (prev && allowed.includes(prev.clanId) && !usedClans.has(prev.clanId)) {
        const eligible = getViewEligibleProvidersForClan(view, prev.clanId);
        const stillValid = eligible.find(
          (e) => e.playerId === prev.playerId && e.source === prev.source
        );
        if (stillValid) {
          usedClans.add(prev.clanId);
          return { slotIndex: idx, ...stillValid };
        }
      }
      // Pick first available fallback
      for (const cid of allowed) {
        if (usedClans.has(cid)) continue;
        const list = getViewEligibleProvidersForClan(view, cid);
        if (list.length > 0) {
          // Prefer self
          const pick = list.find((e) => e.playerId === view.viewerId) || list[0];
          usedClans.add(cid);
          return { slotIndex: idx, ...pick };
        }
      }
      return null;
    });

    normalizeDraftSplit(view);
    return;
  }

  // Build fresh smart default draft
  const usedClans = new Set();
  const assignments = space.slots.map((allowed, idx) => {
    // Prefer a clan owned by self first
    for (const cid of allowed) {
      if (usedClans.has(cid)) continue;
      const list = getViewEligibleProvidersForClan(view, cid);
      const selfPick = list.find((e) => e.playerId === view.viewerId);
      if (selfPick) {
        usedClans.add(cid);
        return { slotIndex: idx, ...selfPick };
      }
    }
    for (const cid of allowed) {
      if (usedClans.has(cid)) continue;
      const list = getViewEligibleProvidersForClan(view, cid);
      if (list.length > 0) {
        usedClans.add(cid);
        return { slotIndex: idx, ...list[0] };
      }
    }
    return null;
  });

  app.bossDraft = {
    key: draftKey,
    assignments,
    split: {},
  };
  applySplitPreset(view, 'equal');
}

function getDraftParticipants(view) {
  if (!app.bossDraft || !view.activeDeal) return [];
  const ids = new Set([view.activeDeal.bossId]);
  for (const a of app.bossDraft.assignments) {
    if (a && a.playerId) ids.add(a.playerId);
  }
  return [...ids];
}

function normalizeDraftSplit(view) {
  if (!app.bossDraft || !view.activeDeal) return;
  const participants = getDraftParticipants(view);
  const totalPot = view.activeDeal.totalPot;
  const newSplit = {};
  let sum = 0;

  for (const pid of participants) {
    const val = Math.max(0, Number(app.bossDraft.split[pid] ?? 0));
    newSplit[pid] = val;
    sum += val;
  }

  // If participant set changed and sum != totalPot, gently re-balance or adjust boss
  if (sum !== totalPot) {
    const diff = totalPot - sum;
    const bossId = view.activeDeal.bossId;
    if ((newSplit[bossId] || 0) + diff >= 0) {
      newSplit[bossId] = (newSplit[bossId] || 0) + diff;
    } else {
      app.bossDraft.split = newSplit;
      applySplitPreset(view, 'equal');
      return;
    }
  }
  app.bossDraft.split = newSplit;
}

function applySplitPreset(view, mode = 'equal') {
  if (!app.bossDraft || !view.activeDeal) return;
  const participants = getDraftParticipants(view);
  const totalPot = view.activeDeal.totalPot;
  const bossId = view.activeDeal.bossId;
  const split = {};

  if (participants.length === 0) return;
  if (participants.length === 1) {
    split[bossId] = totalPot;
    app.bossDraft.split = split;
    return;
  }

  if (mode === 'boss') {
    const others = participants.filter((id) => id !== bossId);
    const otherShare = Math.max(1, Math.floor((totalPot * 0.55) / others.length));
    let used = 0;
    for (const oid of others) {
      const amt = Math.min(otherShare, totalPot - used);
      split[oid] = amt;
      used += amt;
    }
    split[bossId] = Math.max(0, totalPot - used);
  } else {
    const base = Math.floor(totalPot / participants.length);
    let rem = totalPot - base * participants.length;
    // Give remainder to Boss first
    const ordered = [bossId, ...participants.filter((id) => id !== bossId)];
    for (const pid of ordered) {
      split[pid] = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
    }
  }

  app.bossDraft.split = split;
}

// ==================== RENDERING ====================
function renderAll() {
  const view = app.view;
  if (!view) return;

  els.lobbyOverlay.classList.add('hidden');
  els.gameScreen.classList.remove('hidden');

  renderTopHud(view);
  renderPlayersStrip(view);
  renderBoardAndArena(view);
  renderLogSidebar(view);
  renderHandDock(view);
  renderGameOver(view);
}

function renderTopHud(view) {
  const tile = view.currentDealTile || DEAL_TILES[DEAL_TILES.length - 1];
  els.hudDealNum.textContent = `#${tile.number} / 15`;
  els.hudShareVal.textContent = `1지분 = $${tile.shareValue}M`;
  els.hudDeckCount.textContent = String(view.deckCount);

  if (tile.endRolls.length > 0) {
    els.hudEndRisk.classList.remove('hidden');
    els.hudEndRisk.textContent =
      tile.number >= 15
        ? '🏁 마지막 거래!'
        : `🎲 종료 주사위: [${tile.endRolls.join(', ')}]`;
  } else {
    els.hudEndRisk.classList.add('hidden');
  }

  if (view.unownedPlacards.length > 0) {
    els.hudUnownedWrap.classList.remove('hidden');
    els.hudUnownedClans.innerHTML = view.unownedPlacards
      .map((cid) => clanDotHtml(cid))
      .join('');
  } else {
    els.hudUnownedWrap.classList.add('hidden');
  }
}

function renderPlayersStrip(view) {
  const vacSet = new Set(view.activeDeal?.vacationingClans || []);
  const bossId = view.activeDeal?.bossId || null;
  const now = Date.now();

  els.playersStrip.innerHTML = view.players
    .map((p) => {
      const isMe = p.id === view.viewerId;
      const isTurn = p.id === view.turnPlayerId;
      const isBoss = p.id === bossId;
      const speech = view.speeches?.[p.id];
      const showSpeech = speech && now - speech.at < 7500;
      const mySuffix = isMe && !p.name.includes('(나)') ? ' (나)' : '';

      const placardsHtml = p.placards.length
        ? p.placards
            .map((cid) => clanPillHtml(cid, vacSet.has(`PLACARD:${cid}`)))
            .join('')
        : '<span style="font-size:10.5px;color:#b8cabf">명패 없음</span>';

      return `
        <div class="player-seat-card ${isMe ? 'is-me' : ''} ${isTurn ? 'is-turn' : ''} ${isBoss ? 'is-boss' : ''}">
          <div class="seat-top">
            <div class="seat-identity">
              <span class="seat-avatar-disc">${p.avatar}</span>
              <span class="seat-name">${escapeHtml(p.name)}${mySuffix}</span>
            </div>
            <div class="seat-badges">
              ${isBoss ? '<span class="boss-desk-plaque">👑 BOSS</span>' : ''}
              ${isTurn && !isBoss ? '<span class="turn-chip">차례</span>' : ''}
            </div>
          </div>
          <div class="seat-bottom">
            <span class="banknote-stack">$${p.money}M</span>
            <div class="seat-meta-right">
              ${placardsHtml}
              <span class="mini-hand-fan" title="보유 영향력 카드 ${p.handCount}장"><span class="mini-card-back"></span>${p.handCount}</span>
            </div>
          </div>
          <div class="seat-quote ${showSpeech ? `has-quote tone-${speech.tone || 'neutral'}` : ''}" title="${
            showSpeech ? escapeHtml(speech.text) : ''
          }">
            ${showSpeech ? `“${escapeHtml(speech.text)}”` : '&nbsp;'}
          </div>
        </div>
      `;
    })
    .join('');
}

function renderBoardAndArena(view) {
  if (!els.centerArena) return;
  els.centerArena.innerHTML = buildCenterArenaHtml(view);
  bindCenterArenaEvents(view);
}

function buildCenterArenaHtml(view) {
  const activePlayer = view.players.find((p) => p.id === view.turnPlayerId);
  const isMyTurn = view.turnPlayerId === view.viewerId;
  const space = view.currentSpace;
  const tile = view.currentDealTile;
  const spaceClosed = Boolean(view.closedSpaces[space.id]);
  const potentialPot = tile ? space.shares * tile.shareValue : 0;

  // 1. CARD_REACTION (STOP! window)
  if (view.phase === 'CARD_REACTION' && view.pendingReaction) {
    const rx = view.pendingReaction;
    const canStop =
      rx.pendingResponders.includes(view.viewerId) &&
      !rx.passedBy.includes(view.viewerId);
    const hasPassed = rx.passedBy.includes(view.viewerId);

    return `
      <div class="arena-centered">
        <div class="reaction-card-spotlight">
          <div class="reaction-title">⚡ 카드 개입: ${escapeHtml(rx.title)}</div>
          <p class="reaction-desc">${escapeHtml(rx.description)}</p>
          ${
            canStop
              ? `<div class="arena-btn-row">
                   <button id="btn-play-stop" class="btn btn-danger" type="button">🛑 정지 (STOP!) 무효화</button>
                   <button id="btn-pass-reaction" class="btn btn-outline" type="button">통과 (그냥 두기)</button>
                 </div>`
              : `<p style="font-size:12.5px;color:var(--ink-mid);font-weight:600;">${
                  hasPassed
                    ? '통과했습니다. 다른 플레이어의 정지(STOP) 카드 반응 대기 중…'
                    : '다른 플레이어의 정지(STOP) 카드 반응 대기 중…'
                }</p>`
          }
        </div>
      </div>
    `;
  }

  // 2. DEAL_COUNTDOWN ("3, 2, 1, 거래 성사!")
  if (view.phase === 'DEAL_COUNTDOWN' && view.activeDeal && view.countdown) {
    const deal = view.activeDeal;
    const boss = view.players.find((p) => p.id === deal.bossId);
    const canInterrupt =
      view.countdown.pendingConfirmers.includes(view.viewerId) &&
      !view.countdown.confirmedBy.includes(view.viewerId);

    const splitSummary = deal.proposal.participantIds
      .map((pid) => {
        const pl = view.players.find((x) => x.id === pid);
        return `<span>${escapeHtml(pl?.name || '')}: <strong style="color:#14532d">$${deal.proposal.split[pid]}M</strong></span>`;
      })
      .join(' · ');

    return `
      <div class="arena-centered">
        <div class="reaction-card-spotlight countdown-theme">
          <div class="reaction-title">🔔 "3, 2, 1… 거래 성사 직전!"</div>
          <p class="reaction-desc">
            보스 <strong>${escapeHtml(boss?.name || '')}</strong>의 거래 #${deal.dealNumber} [${escapeHtml(deal.spaceName)}] 합의 완료!<br/>
            ${splitSummary}
          </p>
          ${
            canInterrupt
              ? `<p style="font-size:12px;color:#8c4a08;font-weight:700;margin-bottom:10px;">
                   ⚡ 막판 개입 가능! 아래 손패의 <strong>보스</strong> 또는 <strong>여행</strong> 카드로 판을 뒤집거나, 이의 없으면 승인하세요.
                 </p>
                 <div class="arena-btn-row">
                   <button id="btn-pass-countdown" class="btn btn-emerald" type="button">✅ 이의 없음 (거래 성사 승인)</button>
                 </div>`
              : `<p style="font-size:12.5px;color:var(--ink-mid);font-weight:600;">다른 플레이어들의 최종 개입 여부 확인 중…</p>`
          }
        </div>
      </div>
    `;
  }

  // 3. DISCARD_EXCESS
  if (view.phase === 'DISCARD_EXCESS' && view.pendingDiscard) {
    const isMe = view.pendingDiscard.playerId === view.viewerId;
    const needed = view.myHand.length - HAND_LIMIT;
    const targetP = view.players.find((p) => p.id === view.pendingDiscard.playerId);
    return `
      <div class="arena-centered">
        <div class="deal-preview-card">
          <div class="deal-preview-name">🗑️ 손패 한도(12장) 초과</div>
          ${
            isMe
              ? `<p style="font-size:12.5px;color:var(--ink-mid);margin:6px 0 10px;font-weight:600;">
                   아래 손패에서 버릴 카드 <strong>${needed}장</strong>을 선택하세요. (선택됨: ${app.selectedDiscardIds.size} / ${needed})
                 </p>
                 <button id="btn-confirm-discard" class="btn btn-danger" ${
                   app.selectedDiscardIds.size !== needed ? 'disabled' : ''
                 } type="button">선택한 ${needed}장 버리기</button>`
              : `<p style="font-size:12.5px;color:var(--ink-mid);margin-top:6px;">
                   ${escapeHtml(targetP?.name || '')}이(가) 초과 카드를 버리는 중입니다…
                 </p>`
          }
        </div>
      </div>
    `;
  }

  // 4. END_ROLL (10th~14th deal end check)
  if (view.phase === 'END_ROLL' && view.endRoll) {
    const er = view.endRoll;
    const boss = view.players.find((p) => p.id === er.bossId);
    const isBoss = er.bossId === view.viewerId;
    return `
      <div class="arena-centered">
        <div class="reaction-card-spotlight">
          <div class="reaction-title">🎲 거래 #${er.dealNumber} 게임 종료 판정!</div>
          <p class="reaction-desc">
            주사위 눈이 <strong style="color:#b91c1c">[${er.endRolls.join(', ')}]</strong> 중 하나가 나오면 <strong>즉시 게임이 종료</strong>됩니다!<br/>
            (종료 확률: ${er.endRolls.length} / 6)
          </p>
          <div style="display:flex;justify-content:center;margin-bottom:12px;">
            ${renderDieHtml(er.rolled, app.justRolledDie)}
          </div>
          ${
            isBoss
              ? `<button id="btn-roll-end-die" class="btn btn-gold" type="button">🎲 종료 판정 주사위 굴리기</button>`
              : `<p style="font-size:12.5px;color:var(--ink-mid)">${escapeHtml(boss?.name || '')}이(가) 운명의 주사위를 굴리는 중…</p>`
          }
        </div>
      </div>
    `;
  }

  // 5. NEGOTIATING
  if (view.phase === 'NEGOTIATING' && view.activeDeal) {
    return buildNegotiatingArenaHtml(view);
  }

  // 6. TURN_CHOICE & POST_ROLL — Ultra-compact Floating Action Pill so the 3D Tabletop Shines!
  const reqChips = space.slots
    .map((g) => `<span class="slot-chip">${g.map((c) => `${clanDotHtml(c)}${CLANS[c].short}`).join('/')}</span>`)
    .join(' ');

  return `
    <div class="turn-action-pill">
      <div class="turn-pill-thumb">${getSpacePhotoHtml(space.id, space.name)}</div>
      <div class="turn-pill-meta">
        <div class="turn-pill-title">#${space.id + 1} ${escapeHtml(space.name)}${spaceClosed ? ' (완료)' : ''}</div>
        <div class="turn-pill-sub">
          ${spaceClosed ? '주사위를 굴려 다음 칸으로 이동' : `${space.shares}지분 × $${tile?.shareValue || 1}M = 총 $${potentialPot}M`}
        </div>
        <div class="space-slots" style="margin-top:2px;">${reqChips}</div>
      </div>
      ${
        isMyTurn
          ? view.phase === 'TURN_CHOICE'
            ? `<div class="arena-btn-row">
                 <button id="btn-start-deal" class="btn btn-gold btn-sm" ${spaceClosed ? 'disabled' : ''} type="button">
                   🤝 거래 개시 ($${potentialPot}M)
                 </button>
                 <button id="btn-roll-die" class="btn btn-paper btn-sm" type="button">
                   🎲 주사위 굴리기
                 </button>
               </div>`
            : `<div class="arena-btn-row">
                 <button id="btn-start-deal" class="btn btn-gold btn-sm" ${spaceClosed ? 'disabled' : ''} type="button">
                   🤝 거래 개시 ($${potentialPot}M)
                 </button>
                 <button id="btn-draw-cards" class="btn btn-emerald btn-sm" type="button">
                   🃏 카드 3장 뽑기
                 </button>
               </div>`
          : `<span style="font-size:12px;font-weight:800;color:#6b4710;">⏳ ${escapeHtml(activePlayer?.name || '')}의 차례…</span>`
      }
    </div>
  `;
}

function buildNegotiatingArenaHtml(view) {
  const deal = view.activeDeal;
  const space = BOARD_SPACES[deal.spaceId];
  const boss = view.players.find((p) => p.id === deal.bossId);
  const isBoss = deal.bossId === view.viewerId;
  const vacSet = new Set(deal.vacationingClans);

  // Table Clan Cards badge bar
  const tableClansHtml =
    deal.tableClanCards.length > 0
      ? `<div class="neg-table-clans">
           <span>테이블 일족 카드:</span>
           ${deal.tableClanCards
             .map((tc) => {
               const pl = view.players.find((x) => x.id === tc.playerId);
               const vac = vacSet.has(`CARD:${tc.cardId}`);
               return `<span class="placard-chip ${vac ? 'on-vacation' : ''}" style="border-top-color:${CLANS[tc.clanId].color}">
                 ${clanDotHtml(tc.clanId)} ${escapeHtml(pl?.name || '')}: ${CLANS[tc.clanId].short}${vac ? ' ✈️' : ''}
               </span>`;
             })
             .join('')}
         </div>`
      : '';

  // Peek / Minimize Contract mode so player can admire & orbit 3D board anytime!
  if (app.contractMinimized) {
    return `
      <div class="floating-contract-tray minimized">
        <div style="display:flex;align-items:center;gap:12px;">
          <strong style="color:#fff4d2;font-size:13px;">🤝 거래 #${deal.dealNumber} [${escapeHtml(deal.spaceName)}] · $${deal.totalPot}M</strong>
          <button id="btn-toggle-contract" class="btn btn-gold btn-xs" type="button">📋 계약서 펼치기</button>
        </div>
      </div>
    `;
  }

  if (isBoss && app.bossDraft) {
    // BOSS VIEW: Interactive Slot Picker + Money Split Steppers
    const chosenClansBySlot = app.bossDraft.assignments.map((a) => a?.clanId || null);

    const slotsHtml = space.slots
      .map((allowedClans, idx) => {
        const currentPick = app.bossDraft.assignments[idx];
        const otherUsedClans = new Set(
          chosenClansBySlot.filter((c, i) => i !== idx && c !== null)
        );

        const eligibleAll = [];
        for (const cid of allowedClans) {
          const list = getViewEligibleProvidersForClan(view, cid);
          for (const pr of list) {
            eligibleAll.push({ ...pr, disabledByDup: otherUsedClans.has(cid) });
          }
        }

        const reqText = allowedClans
          .map((cid) => `${clanDotHtml(cid)}${CLANS[cid].short}`)
          .join(' / ');

        return `
          <div class="slot-assign-row">
            <div class="slot-req-label">슬롯 ${idx + 1}: ${reqText}</div>
            <div class="provider-chips">
              ${
                eligibleAll.length > 0
                  ? eligibleAll
                      .map((pr) => {
                        const pl = view.players.find((x) => x.id === pr.playerId);
                        const isSel =
                          currentPick &&
                          currentPick.playerId === pr.playerId &&
                          currentPick.clanId === pr.clanId &&
                          currentPick.source === pr.source;
                        const srcTag = pr.source === 'CLAN_CARD' ? '(카드)' : '';
                        return `<button
                            class="provider-chip ${isSel ? 'selected' : ''}"
                            data-pick-slot="${idx}"
                            data-pick-player="${pr.playerId}"
                            data-pick-clan="${pr.clanId}"
                            data-pick-source="${pr.source}"
                            data-pick-card="${pr.cardId || ''}"
                            ${pr.disabledByDup ? 'disabled title="이미 다른 슬롯에 사용된 일족"' : ''}
                            type="button">
                            ${clanDotHtml(pr.clanId)} ${escapeHtml(pl?.name || '')}${srcTag}
                          </button>`;
                      })
                      .join('')
                  : '<span class="slot-missing">⚠️ 참여 가능한 투자자 없음 (일족 카드 필요)</span>'
              }
            </div>
          </div>
        `;
      })
      .join('');

    const participants = getDraftParticipants(view);
    const allocatedSum = participants.reduce(
      (acc, pid) => acc + Number(app.bossDraft.split[pid] || 0),
      0
    );
    const remaining = deal.totalPot - allocatedSum;
    const allSlotsFilled = app.bossDraft.assignments.every(Boolean);

    const splitRowsHtml = participants
      .map((pid) => {
        const pl = view.players.find((x) => x.id === pid);
        const amt = Number(app.bossDraft.split[pid] || 0);
        const resp = deal.proposal?.responses?.[pid];
        let respHtml = '';
        if (resp && pid !== deal.bossId) {
          const label =
            resp.status === 'ACCEPTED'
              ? '✅ 수락'
              : resp.status === 'REJECTED'
              ? resp.demand !== null
                ? `❌ $${resp.demand}M 요구`
                : '❌ 거절'
              : '⏳ 응답 대기';
          respHtml = `<span class="resp-badge ${resp.status}">${label}</span>`;
        }
        return `
          <div class="split-row">
            <div class="split-player-info">
              <div class="split-player-name">
                ${pl?.avatar || ''} ${escapeHtml(pl?.name || '')}${pid === deal.bossId ? ' (보스)' : ''}
              </div>
              <div>${respHtml}</div>
            </div>
            <div class="stepper">
              <button class="step-btn" data-step-pid="${pid}" data-step-delta="-1" type="button">−</button>
              <span class="step-val">$${amt}M</span>
              <button class="step-btn" data-step-pid="${pid}" data-step-delta="1" type="button">+</button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="floating-contract-tray">
      <div class="arena-header has-photo-banner" style="background-image:linear-gradient(90deg, rgba(12,24,18,0.86) 0%, rgba(12,24,18,0.48) 55%, rgba(12,24,18,0.82) 100%), url('${getSpaceImageUrl(deal.spaceId)}')">
        <div class="arena-title">👑 거래 #${deal.dealNumber} [${escapeHtml(deal.spaceName)}] — 내가 보스!</div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="arena-pot-badge">총 배당금 $${deal.totalPot}M</span>
          <button id="btn-toggle-contract" class="btn btn-xs btn-outline" type="button" title="계약서 접고 3D 보드 보기">👁️ 보드</button>
        </div>
      </div>
      ${tableClansHtml}
      <div class="neg-grid">
        <div class="contract-panel">
          <div class="contract-panel-title"><span>1. 투자자 일족 배정</span></div>
          ${slotsHtml}
        </div>
        <div class="contract-panel">
          <div class="contract-panel-title">
            <span>2. 배당 지폐 분배</span>
            <span>
              <button id="btn-preset-equal" class="btn btn-xs btn-paper" type="button">균등</button>
              <button id="btn-preset-boss" class="btn btn-xs btn-paper" type="button">보스 우대</button>
            </span>
          </div>
          ${splitRowsHtml}
          <div class="split-summary-bar">
            <span>합계: $${allocatedSum}M / $${deal.totalPot}M</span>
            <span class="split-remaining ${remaining === 0 ? 'ok' : 'bad'}">
              ${remaining === 0 ? '✓ 분배 완료' : `남은 금액: $${remaining}M`}
            </span>
          </div>
        </div>
      </div>
      <div class="neg-footer">
        <button id="btn-abandon-deal" class="btn btn-sm btn-paper" type="button">💨 거래 포기</button>
        <button id="btn-send-proposal" class="btn btn-gold" ${
          !allSlotsFilled || remaining !== 0 ? 'disabled' : ''
        } type="button">
          📨 ${deal.proposal ? '수정안 재제안' : '투자자들에게 제안 발송'}
        </button>
      </div>
      </div>
    `;
  }

  // NON-BOSS VIEW: Observe Boss's proposal & Accept / Counter if invited
  const prop = deal.proposal;
  const myResp = prop?.responses?.[view.viewerId];
  const needMyDecision =
    prop &&
    prop.participantIds.includes(view.viewerId) &&
    myResp &&
    myResp.status === 'PENDING';

  if (needMyDecision) {
    const myOffer = prop.split[view.viewerId] || 0;
    if (app.counterDemand === null || app.counterDemand <= myOffer) {
      app.counterDemand = Math.min(deal.totalPot, myOffer + 1);
    }
  } else {
    app.counterDemand = null;
  }

  let bodyHtml = '';
  if (!prop) {
    bodyHtml = `
      <div class="arena-centered">
        <p style="font-size:14px;color:#fff3cc;font-weight:800;">
          👑 보스 ${escapeHtml(boss?.name || '')}이(가) 계약서를 작성하고 있습니다…
        </p>
        <p style="font-size:12px;color:#cfe4d8;font-weight:600;">
          아래 손패의 <strong>일족 / 보스 / 여행 / 고용</strong> 카드를 꺼내 언제든 판에 개입할 수 있습니다!
        </p>
      </div>
    `;
  } else {
    const assignedHtml = prop.assignments
      .map((a, idx) => {
        const pl = view.players.find((x) => x.id === a.playerId);
        return `<div class="slot-assign-row" style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;color:var(--ink-muted);font-weight:700;">슬롯 ${idx + 1}</span>
          <span>${clanPillHtml(a.clanId)}</span>
          <strong style="font-size:12px;color:var(--ink-dark);">${escapeHtml(pl?.name || '')}</strong>
        </div>`;
      })
      .join('');

    const splitHtml = prop.participantIds
      .map((pid) => {
        const pl = view.players.find((x) => x.id === pid);
        const amt = prop.split[pid] || 0;
        const r = prop.responses[pid];
        const statusLabel =
          pid === deal.bossId
            ? '👑 보스'
            : r?.status === 'ACCEPTED'
            ? '✅ 수락'
            : r?.status === 'REJECTED'
            ? r.demand !== null
              ? `❌ $${r.demand}M 요구`
              : '❌ 거절'
            : '⏳ 응답 대기';
        return `<div class="split-row">
          <span style="font-size:12px;font-weight:800;color:var(--ink-dark);">${pl?.avatar || ''} ${escapeHtml(pl?.name || '')}</span>
          <span style="display:flex;align-items:center;gap:7px;">
            <strong style="color:#14532d;font-size:13.5px;font-family:'Cinzel',serif;">$${amt}M</strong>
            <span class="resp-badge ${r?.status || 'ACCEPTED'}">${statusLabel}</span>
          </span>
        </div>`;
      })
      .join('');

    const myOffer = prop.split[view.viewerId] || 0;

    bodyHtml = `
      <div class="neg-grid">
        <div class="contract-panel">
          <div class="contract-panel-title">계약 참여 투자자</div>
          ${assignedHtml}
        </div>
        <div class="contract-panel">
          <div class="contract-panel-title">보스의 배당 지폐 제안</div>
          ${splitHtml}
        </div>
      </div>
      ${
        needMyDecision
          ? `<div class="investor-decision-box">
               <div>
                 <div style="font-size:11px;color:var(--ink-mid);font-weight:700;">나에게 제안된 배당</div>
                 <strong style="font-size:18px;color:#14532d;font-family:'Cinzel',serif;">$${myOffer}M</strong>
               </div>
               <div class="arena-btn-row" style="gap:6px;">
                 <button id="btn-accept-offer" class="btn btn-emerald btn-sm" type="button">✅ 서명 수락 ($${myOffer}M)</button>
                 <div class="stepper">
                   <button id="btn-counter-minus" class="step-btn" type="button">−</button>
                   <span id="counter-val-text" class="step-val">$${app.counterDemand}M</span>
                   <button id="btn-counter-plus" class="step-btn" type="button">+</button>
                 </div>
                 <button id="btn-counter-offer" class="btn btn-gold btn-sm" type="button">💬 역제안</button>
                 <button id="btn-reject-offer" class="btn btn-danger-ghost btn-sm" type="button">❌ 거절</button>
               </div>
             </div>`
          : `<div style="text-align:center;font-size:11.5px;color:#f3e5c2;font-weight:600;margin-top:6px;">
               💡 아래 손패의 <strong>아임 더 보스 / 여행 / 일족</strong> 카드를 꺼내 판에 개입할 수 있습니다.
             </div>`
      }
    `;
  }

  return `
    <div class="floating-contract-tray">
    <div class="arena-header has-photo-banner" style="background-image:linear-gradient(90deg, rgba(12,24,18,0.86) 0%, rgba(12,24,18,0.48) 55%, rgba(12,24,18,0.82) 100%), url('${getSpaceImageUrl(deal.spaceId)}')">
      <div class="arena-title">🤝 거래 #${deal.dealNumber} [${escapeHtml(deal.spaceName)}] · 보스: ${escapeHtml(boss?.name || '')}</div>
      <div style="display:flex;align-items:center;gap:6px;">
        <span class="arena-pot-badge">총 배당금 $${deal.totalPot}M</span>
        <button id="btn-toggle-contract" class="btn btn-xs btn-outline" type="button" title="계약서 접고 3D 보드 보기">👁️ 보드</button>
      </div>
    </div>
    ${tableClansHtml}
    ${bodyHtml}
    </div>
  `;
}

function bindCenterArenaEvents(view) {
  $('btn-toggle-contract')?.addEventListener('click', () => {
    sound.playClick();
    app.contractMinimized = !app.contractMinimized;
    renderBoardAndArena(view);
  });

  $('btn-roll-die')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'ROLL_DIE' });
  });

  $('btn-start-deal')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'START_DEAL' });
  });

  $('btn-draw-cards')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'DRAW_CARDS' });
  });

  $('btn-abandon-deal')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'ABANDON_DEAL' });
  });

  $('btn-send-proposal')?.addEventListener('click', () => {
    if (!app.bossDraft) return;
    sound.playClick();
    dispatchCommand({
      type: 'PROPOSE_DEAL',
      assignments: app.bossDraft.assignments.map((a) => ({
        clanId: a.clanId,
        playerId: a.playerId,
        source: a.source,
        cardId: a.cardId || null,
      })),
      split: { ...app.bossDraft.split },
    });
  });

  $('btn-preset-equal')?.addEventListener('click', () => {
    sound.playClick();
    applySplitPreset(view, 'equal');
    renderBoardAndArena(view);
  });

  $('btn-preset-boss')?.addEventListener('click', () => {
    sound.playClick();
    applySplitPreset(view, 'boss');
    renderBoardAndArena(view);
  });

  // Boss slot provider selection
  els.centerArena.querySelectorAll('[data-pick-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!app.bossDraft) return;
      sound.playClick();
      const idx = Number(btn.dataset.pickSlot);
      app.bossDraft.assignments[idx] = {
        slotIndex: idx,
        playerId: btn.dataset.pickPlayer,
        clanId: btn.dataset.pickClan,
        source: btn.dataset.pickSource,
        cardId: btn.dataset.pickCard || null,
      };
      normalizeDraftSplit(view);
      renderBoardAndArena(view);
    });
  });

  // Boss money allocation steppers
  els.centerArena.querySelectorAll('[data-step-pid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!app.bossDraft || !view.activeDeal) return;
      sound.playClick();
      const pid = btn.dataset.stepPid;
      const delta = Number(btn.dataset.stepDelta);
      const cur = Number(app.bossDraft.split[pid] || 0);
      const next = Math.max(0, Math.min(view.activeDeal.totalPot, cur + delta));
      app.bossDraft.split[pid] = next;
      renderBoardAndArena(view);
    });
  });

  // Investor response controls
  $('btn-accept-offer')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'RESPOND_PROPOSAL', decision: 'ACCEPT' });
  });

  $('btn-reject-offer')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'RESPOND_PROPOSAL', decision: 'REJECT' });
  });

  $('btn-counter-minus')?.addEventListener('click', () => {
    if (!view.activeDeal) return;
    sound.playClick();
    app.counterDemand = Math.max(1, (app.counterDemand || 1) - 1);
    const el = $('counter-val-text');
    if (el) el.textContent = `$${app.counterDemand}M`;
  });

  $('btn-counter-plus')?.addEventListener('click', () => {
    if (!view.activeDeal) return;
    sound.playClick();
    app.counterDemand = Math.min(view.activeDeal.totalPot, (app.counterDemand || 1) + 1);
    const el = $('counter-val-text');
    if (el) el.textContent = `$${app.counterDemand}M`;
  });

  $('btn-counter-offer')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({
      type: 'RESPOND_PROPOSAL',
      decision: 'COUNTER',
      demand: app.counterDemand,
    });
  });

  // Reaction STOP / PASS
  $('btn-play-stop')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'PLAY_STOP_CARD' });
  });

  $('btn-pass-reaction')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'PASS_REACTION' });
  });

  // Countdown PASS
  $('btn-pass-countdown')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'PASS_COUNTDOWN' });
  });

  // Confirm discard excess
  $('btn-confirm-discard')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({
      type: 'DISCARD_CARDS',
      cardIds: [...app.selectedDiscardIds],
    });
  });

  // Roll End Die
  $('btn-roll-end-die')?.addEventListener('click', () => {
    sound.playClick();
    dispatchCommand({ type: 'ROLL_END_DIE' });
  });
}

function renderLogSidebar(view) {
  const items = [];
  for (const l of view.logs) {
    items.push(`<div class="log-item tone-${l.tone || 'info'}">${escapeHtml(l.text)}</div>`);
  }
  els.logList.innerHTML = items.join('');
  els.chatForm.classList.toggle('hidden', app.mode !== 'online');
}

function canPlayCardNow(view, card) {
  if (view.phase === 'DISCARD_EXCESS' && view.pendingDiscard?.playerId === view.viewerId) {
    return true; // clickable to toggle discard selection
  }

  if (card.type === CARD_TYPES.STOP) {
    return (
      view.phase === 'CARD_REACTION' &&
      view.pendingReaction &&
      view.pendingReaction.actorId !== view.viewerId &&
      !view.pendingReaction.passedBy.includes(view.viewerId)
    );
  }

  if (card.type === CARD_TYPES.BOSS) {
    return (
      (view.phase === 'NEGOTIATING' || view.phase === 'DEAL_COUNTDOWN') &&
      view.activeDeal &&
      view.activeDeal.bossId !== view.viewerId
    );
  }

  if (card.type === CARD_TYPES.TRAVEL) {
    if (
      (view.phase !== 'NEGOTIATING' && view.phase !== 'DEAL_COUNTDOWN') ||
      !view.activeDeal
    ) {
      return false;
    }
    return getViewTravelTargets(view, card.clan).length > 0;
  }

  if (card.type === CARD_TYPES.CLAN) {
    if (view.phase !== 'NEGOTIATING' || !view.activeDeal) return false;
    const space = BOARD_SPACES[view.activeDeal.spaceId];
    return space.slots.flat().includes(card.clan);
  }

  if (card.type === CARD_TYPES.RECRUIT) {
    const recruitCount = view.myHand.filter((c) => c.type === CARD_TYPES.RECRUIT).length;
    const allowedPhase =
      view.phase === 'TURN_CHOICE' ||
      view.phase === 'POST_ROLL' ||
      view.phase === 'NEGOTIATING' ||
      view.phase === 'DEAL_COUNTDOWN';
    return (
      allowedPhase &&
      recruitCount >= RECRUIT_REQUIRED_COUNT &&
      getViewRecruitTargets(view, view.viewerId).length > 0
    );
  }

  return false;
}

function renderHandDock(view) {
  const me = view.players.find((p) => p.id === view.viewerId);
  const vacSet = new Set(view.activeDeal?.vacationingClans || []);

  // Permanent Standee Placards & Cash Stack
  if (me) {
    if (els.myCashChip) {
      els.myCashChip.textContent = `$${me.money}M`;
    }
    els.myPlacards.innerHTML =
      me.placards.length > 0
        ? me.placards
            .map((cid) => {
              const c = CLANS[cid];
              const vac = vacSet.has(`PLACARD:${cid}`);
              return `<div class="standee-placard ${vac ? 'on-vacation' : ''}" style="border-top-color:${c.color}">
                <strong>${clanDotHtml(cid)} ${c.short}${vac ? ' ✈️' : ''}</strong>
                <small>${c.company}</small>
              </div>`;
            })
            .join('')
        : '<span style="font-size:11.5px;color:#dec99e">보유 명패 없음</span>';
  }

  // Recruit 3-card combo quick button
  const recruitCount = view.myHand.filter((c) => c.type === CARD_TYPES.RECRUIT).length;
  const canRecruit =
    recruitCount >= RECRUIT_REQUIRED_COUNT &&
    ['TURN_CHOICE', 'POST_ROLL', 'NEGOTIATING', 'DEAL_COUNTDOWN'].includes(view.phase) &&
    getViewRecruitTargets(view, view.viewerId).length > 0;
  els.btnRecruitCombo.classList.toggle('hidden', !canRecruit);

  // Hand count & hint
  els.myHandCount.textContent = String(view.myHand.length);
  if (view.phase === 'DISCARD_EXCESS' && view.pendingDiscard?.playerId === view.viewerId) {
    els.handHint.textContent = `버릴 카드를 클릭해 선택하세요 (${app.selectedDiscardIds.size}/${
      view.myHand.length - HAND_LIMIT
    })`;
  } else if (view.phase === 'CARD_REACTION') {
    els.handHint.textContent = '정지(STOP!) 카드를 보유 중이면 클릭해 무효화할 수 있습니다.';
  } else if (view.phase === 'NEGOTIATING' || view.phase === 'DEAL_COUNTDOWN') {
    els.handHint.textContent = '황금빛 테두리 카드를 클릭해 협상에 개입하세요!';
  } else {
    els.handHint.textContent = '고용 카드 3장이 모이면 투자자 패를 영입할 수 있습니다.';
  }

  // Sort hand cleanly by category
  const typeOrder = { BOSS: 0, STOP: 1, TRAVEL: 2, RECRUIT: 3, CLAN: 4 };
  const sortedHand = [...view.myHand].sort((a, b) => {
    const td = (typeOrder[a.type] ?? 9) - (typeOrder[b.type] ?? 9);
    if (td !== 0) return td;
    return String(a.clan || '').localeCompare(String(b.clan || ''));
  });

  const totalCards = sortedHand.length;
  els.myHandCards.innerHTML = sortedHand
    .map((card, idx) => {
      const playable = canPlayCardNow(view, card);
      const isDiscardSel = app.selectedDiscardIds.has(card.id);
      // Gentle physical hand-fan tilt (-4deg .. +4deg)
      const mid = (totalCards - 1) / 2;
      const fanAngle = totalCards > 1 ? Math.max(-4.5, Math.min(4.5, (idx - mid) * 1.15)) : 0;

      let corner = '';
      let icon = '🃏';
      let sub = '';
      let inlineStyle = `--fan-angle:${fanAngle.toFixed(2)}deg;`;

      if (card.type === CARD_TYPES.BOSS) {
        corner = '★';
        icon = '👑';
        sub = '보스 자리 탈취';
      } else if (card.type === CARD_TYPES.STOP) {
        corner = '!';
        icon = '<span class="stop-octagon">STOP</span>';
        sub = '상대 카드 무효화';
      } else if (card.type === CARD_TYPES.TRAVEL) {
        corner = '✈';
        icon = '✈️';
        sub = card.clan === 'ANY' ? '아무 투자자 휴가' : `${CLANS[card.clan].short} 휴가`;
      } else if (card.type === CARD_TYPES.RECRUIT) {
        corner = '×3';
        icon = '💼';
        sub = `3장 조합 (${recruitCount}/3)`;
      } else if (card.type === CARD_TYPES.CLAN) {
        const c = CLANS[card.clan];
        corner = c.code;
        icon = `<span class="clan-emblem" style="background:${c.color}">${c.code}</span>`;
        sub = `${c.company}`;
        inlineStyle += `outline-color:${c.color};`;
      }

      return `
        <button
          class="hand-card type-${card.type} ${playable ? 'playable' : ''} ${
            isDiscardSel ? 'selected-discard' : ''
          }"
          style="${inlineStyle}"
          data-card-id="${card.id}"
          type="button"
          ${!playable ? 'disabled' : ''}>
          <span class="card-corner">${corner}</span>
          <span class="card-icon">${icon}</span>
          <span class="card-name">${escapeHtml(card.label)}</span>
          <span class="card-sub">${escapeHtml(sub)}</span>
        </button>
      `;
    })
    .join('');

  els.myHandCards.querySelectorAll('.hand-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = view.myHand.find((c) => c.id === btn.dataset.cardId);
      if (!card) return;
      handleHandCardClick(view, card);
    });
  });
}

function handleHandCardClick(view, card) {
  sound.playClick();

  // Discard Excess selection mode
  if (view.phase === 'DISCARD_EXCESS' && view.pendingDiscard?.playerId === view.viewerId) {
    const needed = view.myHand.length - HAND_LIMIT;
    if (app.selectedDiscardIds.has(card.id)) {
      app.selectedDiscardIds.delete(card.id);
    } else if (app.selectedDiscardIds.size < needed) {
      app.selectedDiscardIds.add(card.id);
    } else {
      showToast(`정확히 ${needed}장만 선택하면 됩니다.`);
    }
    renderHandDock(view);
    renderBoardAndArena(view);
    return;
  }

  if (card.type === CARD_TYPES.STOP) {
    dispatchCommand({ type: 'PLAY_STOP_CARD' });
  } else if (card.type === CARD_TYPES.BOSS) {
    dispatchCommand({ type: 'PLAY_BOSS_CARD', cardId: card.id });
  } else if (card.type === CARD_TYPES.CLAN) {
    dispatchCommand({ type: 'PLAY_CLAN_CARD', cardId: card.id });
  } else if (card.type === CARD_TYPES.TRAVEL) {
    openTravelTargetModal(view, card);
  } else if (card.type === CARD_TYPES.RECRUIT) {
    openRecruitTargetModal(view);
  }
}

function openTravelTargetModal(view, card) {
  const targets = getViewTravelTargets(view, card.clan);
  if (targets.length === 0) {
    showToast('여행을 보낼 수 있는 대상이 없습니다.');
    return;
  }
  els.targetModalTitle.textContent = `✈️ ${card.label} — 휴가 보낼 투자자 선택`;
  els.targetModalDesc.textContent =
    '선택한 투자자는 이번 거래가 끝날 때까지 참여할 수 없습니다.';
  els.targetModalList.innerHTML = targets
    .map(
      (t) => `
      <button class="target-option-btn" data-tkey="${escapeHtml(t.targetKey)}" type="button">
        <span>${clanPillHtml(t.clanId)} ${escapeHtml(t.label)}</span>
        <span style="font-size:11px;font-weight:800;color:${t.relevantToDeal ? '#15803d' : 'var(--ink-muted)'}">
          ${t.relevantToDeal ? '이번 거래 관련' : '기타'}
        </span>
      </button>
    `
    )
    .join('');

  els.targetModalList.querySelectorAll('.target-option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.targetModal.classList.add('hidden');
      dispatchCommand({
        type: 'PLAY_TRAVEL_CARD',
        cardId: card.id,
        targetKey: btn.dataset.tkey,
      });
    });
  });

  els.targetModal.classList.remove('hidden');
}

function openRecruitTargetModal(view) {
  const targets = getViewRecruitTargets(view, view.viewerId);
  if (targets.length === 0) {
    showToast('영입할 수 있는 투자자 패가 없습니다.');
    return;
  }
  els.targetModalTitle.textContent = '💼 투자자 고용 (카드 3장 사용)';
  els.targetModalDesc.textContent =
    view.unownedPlacards.length > 0
      ? '주인 없는 투자자 패 중 하나를 영구적으로 획득합니다.'
      : '모든 패가 소유 중입니다. 상대 플레이어의 투자자 패 하나를 스카우트합니다!';

  els.targetModalList.innerHTML = targets
    .map(
      (t) => `
      <button class="target-option-btn" data-tclan="${t.clanId}" type="button">
        <span>${clanPillHtml(t.clanId, false, true)}</span>
        <span style="font-size:12px;color:var(--gold);">${escapeHtml(t.ownerName)}</span>
      </button>
    `
    )
    .join('');

  els.targetModalList.querySelectorAll('.target-option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      els.targetModal.classList.add('hidden');
      dispatchCommand({
        type: 'PLAY_RECRUIT_SET',
        targetClan: btn.dataset.tclan,
      });
    });
  });

  els.targetModal.classList.remove('hidden');
}

function renderGameOver(view) {
  if (view.phase !== 'GAME_OVER') {
    els.gameoverModal.classList.add('hidden');
    return;
  }

  const ranked = [...view.players].sort((a, b) => b.money - a.money);
  const winners = ranked.filter((p) => view.winnerIds.includes(p.id));
  const iWon = view.winnerIds.includes(view.viewerId);

  els.gameoverTitle.textContent = iWon
    ? '🏆 당신이 진정한 보스입니다!'
    : `🏆 최종 우승: ${winners.map((w) => w.name).join(', ')}`;
  els.gameoverSubtitle.textContent = `총 ${view.dealIndex}개 거래 완료 · 우승 자산 $${winners[0]?.money || 0}M`;

  els.gameoverRankings.innerHTML = ranked
    .map((p, idx) => {
      const isWin = view.winnerIds.includes(p.id);
      return `
        <div class="rank-row ${isWin ? 'winner' : ''}">
          <div class="rank-left">
            <span class="rank-num">#${idx + 1}</span>
            <div>
              <div style="font-weight:800;font-size:14px;">${p.avatar} ${escapeHtml(p.name)}${
                p.id === view.viewerId ? ' (나)' : ''
              }</div>
              <div class="rank-stats">
                성사 참여 ${p.stats.dealsParticipated}회 · 보스 ${p.stats.dealsAsBoss}회 · 탈취 ${p.stats.bossHijacks}회 · 정지 ${p.stats.stopsPlayed}회
              </div>
            </div>
          </div>
          <div class="rank-money">$${p.money}M</div>
        </div>
      `;
    })
    .join('');

  els.btnPlayAgain.classList.toggle('hidden', app.mode !== 'solo');
  els.gameoverModal.classList.remove('hidden');
}

// ==================== LOBBY & ROOM MANAGEMENT ====================
function startSoloGame(config) {
  app.mode = 'solo';
  app.lastSoloConfig = config;
  app.myId = 'human-1';
  app.bossDraft = null;

  const seats = [
    {
      id: app.myId,
      name: config.name,
      isAI: false,
      avatar: '🎩',
    },
  ];

  for (let i = 0; i < config.count - 1; i++) {
    const persona = AI_PERSONAS[i % AI_PERSONAS.length];
    seats.push({
      id: `ai-${i + 1}`,
      name: `${persona.name}`,
      isAI: true,
      aiLevel: config.difficulty,
      avatar: persona.avatar,
      persona,
    });
  }

  const firstIdx = Math.floor(Math.random() * seats.length);
  app.soloState = createGame(seats, firstIdx);
  const view = getPlayerView(app.soloState, app.myId);
  handleStateUpdate(view, []);
  scheduleSoloAI();
}

function ensureMpClient() {
  if (app.mpClient) return app.mpClient;
  app.mpClient = new BossMultiplayerClient({
    onOpen: () => {},
    onClose: () => {
      app.currentRoom = null;
      els.onlineRoomView.classList.add('hidden');
      els.onlineEntryView.classList.remove('hidden');
    },
    onRoomUpdate: (room, myId) => {
      app.mode = 'online';
      app.currentRoom = room;
      app.myId = myId;
      renderOnlineRoom(room, myId);
    },
    onGameState: (view, events) => {
      app.mode = 'online';
      handleStateUpdate(view, events);
    },
    onError: (msg) => showToast(msg, 3200),
    onChat: (msg) => {
      if (app.view) {
        app.view.logs.unshift({
          id: Date.now(),
          text: `💬 ${msg.senderName}: ${msg.text}`,
          tone: 'chat',
        });
        renderLogSidebar(app.view);
      }
    },
  });
  return app.mpClient;
}

function renderOnlineRoom(room, myId) {
  els.onlineEntryView.classList.add('hidden');
  els.onlineRoomView.classList.remove('hidden');

  els.roomCodeDisplay.textContent = room.code;
  els.roomSeatCount.textContent = String(room.seats.length);
  els.roomSeatMax.textContent = String(room.maxPlayers);

  const isHost = room.hostId === myId;
  els.hostRoomControls.classList.toggle('hidden', !isHost);
  els.guestWaitMsg.classList.toggle('hidden', isHost);

  els.btnAddAi.disabled = room.seats.length >= room.maxPlayers;
  els.btnStartOnline.disabled = room.seats.length < 2;

  els.roomSeatList.innerHTML = room.seats
    .map((s) => {
      const hostTag = s.id === room.hostId ? ' 👑방장' : '';
      const aiTag = s.isAI ? ' 🤖AI' : '';
      return `
        <li class="room-seat-item">
          <span>${s.avatar || '💼'} <strong>${escapeHtml(s.name)}</strong>${hostTag}${aiTag}</span>
          ${
            isHost && s.isAI
              ? `<button class="btn btn-xs btn-danger-ghost" data-remove-ai="${s.id}" type="button">제거</button>`
              : ''
          }
        </li>
      `;
    })
    .join('');

  els.roomSeatList.querySelectorAll('[data-remove-ai]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playClick();
      app.mpClient?.removeAI(btn.dataset.removeAi);
    });
  });
}

async function returnToLobby() {
  if (app.soloAiTimer) {
    clearTimeout(app.soloAiTimer);
    app.soloAiTimer = null;
  }
  if (app.mode === 'online' && app.mpClient) {
    await app.mpClient.leaveRoom();
    els.onlineRoomView.classList.add('hidden');
    els.onlineEntryView.classList.remove('hidden');
  }
  app.soloState = null;
  app.view = null;
  app.bossDraft = null;
  app.contractMinimized = false;
  app.scene3d?.setLobbyMode(true);
  els.gameoverModal.classList.add('hidden');
  els.gameScreen.classList.add('hidden');
  els.lobbyOverlay.classList.remove('hidden');
}

function init3DScene() {
  const container = $('canvas-container');
  if (!container) return;
  try {
    app.scene3d = new BossScene3D(container, {
      onDieClick: () => {
        if (!app.view) return;
        const isMyTurn = app.view.turnPlayerId === app.view.viewerId;
        if (isMyTurn && app.view.phase === 'TURN_CHOICE') {
          sound.playClick();
          dispatchCommand({ type: 'ROLL_DIE' });
        } else if (
          app.view.phase === 'END_ROLL' &&
          app.view.endRoll?.bossId === app.view.viewerId
        ) {
          sound.playClick();
          dispatchCommand({ type: 'ROLL_END_DIE' });
        }
      },
      onDeckClick: () => {
        if (!app.view) return;
        if (app.view.turnPlayerId === app.view.viewerId && app.view.phase === 'POST_ROLL') {
          sound.playClick();
          dispatchCommand({ type: 'DRAW_CARDS' });
        }
      },
      onSpaceClick: (spaceId) => {
        if (!app.view) return;
        if (
          app.view.turnPlayerId === app.view.viewerId &&
          (app.view.phase === 'TURN_CHOICE' || app.view.phase === 'POST_ROLL') &&
          spaceId === app.view.dollarSpace &&
          !app.view.closedSpaces[spaceId]
        ) {
          sound.playClick();
          dispatchCommand({ type: 'START_DEAL' });
        }
      },
      onSpaceHover: (spaceId, cx, cy) => {
        if (spaceId === null || !app.view) {
          els.hoverTooltip3d?.classList.add('hidden');
          return;
        }
        const sp = BOARD_SPACES[spaceId];
        const closed = app.view.closedSpaces[spaceId];
        const tile = app.view.currentDealTile;
        const pot = tile ? sp.shares * tile.shareValue : 0;
        const reqText = sp.slots
          .map((g) => g.map((c) => CLANS[c].short).join('/'))
          .join(' · ');
        els.hoverTooltip3d.innerHTML = `
          ${getSpacePhotoHtml(sp.id, sp.name)}
          <div>
            <div style="font-size:12px;font-weight:900;">#${sp.id + 1} ${escapeHtml(sp.name)}</div>
            <div style="font-size:11px;font-weight:800;color:${closed ? '#8c5d14' : '#14532d'};">
              ${closed ? `완료 (DEAL #${closed.dealNumber} · $${closed.totalPot}M)` : `${sp.shares}지분 · 현재 가치 $${pot}M`}
            </div>
            <div style="font-size:10px;color:#53402d;">일족: ${reqText}</div>
          </div>
        `;
        els.hoverTooltip3d.style.left = `${Math.min(window.innerWidth - 305, cx + 16)}px`;
        els.hoverTooltip3d.style.top = `${Math.max(54, cy - 28)}px`;
        els.hoverTooltip3d.classList.remove('hidden');
      },
    });
  } catch (err) {
    console.error('[3D Scene Init Error]', err);
  }
}

// ==================== WIRE UP EVENTS ====================
function init() {
  init3DScene();
  bindPillGroup(els.soloDiffPills);
  bindPillGroup(els.soloCountPills);
  bindPillGroup(els.onlineMaxPills);

  // Mode Tabs
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      sound.playClick();
      document.querySelectorAll('.mode-tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      const mode = tab.dataset.mode;
      els.panelSolo.classList.toggle('hidden', mode !== 'solo');
      els.panelOnline.classList.toggle('hidden', mode !== 'online');
    });
  });

  // Start Solo
  els.btnStartSolo.addEventListener('click', () => {
    sound.playClick();
    const name = els.soloName.value.trim().slice(0, 14) || '나 (CEO)';
    const count = Number(getActivePillValue(els.soloCountPills, '4')) || 4;
    const difficulty = getActivePillValue(els.soloDiffPills, 'medium');
    startSoloGame({ name, count, difficulty });
  });

  // Online Room Buttons
  els.btnCreateRoom.addEventListener('click', async () => {
    sound.playClick();
    const client = ensureMpClient();
    const name = els.onlineName.value.trim().slice(0, 14) || '방장';
    const maxP = Number(getActivePillValue(els.onlineMaxPills, '6')) || 6;
    showToast('협상방을 생성하는 중…', 1500);
    await client.createRoom(name, maxP);
  });

  els.btnJoinRoom.addEventListener('click', async () => {
    sound.playClick();
    const code = els.joinCodeInput.value.trim().toUpperCase();
    if (code.length < 3) {
      showToast('4자리 방 코드를 입력해 주세요.');
      return;
    }
    const client = ensureMpClient();
    const name = els.onlineName.value.trim().slice(0, 14) || '투자자';
    showToast(`방 [${code}]에 접속 중…`, 1800);
    await client.joinRoom(code, name);
  });

  els.btnCopyCode.addEventListener('click', () => {
    const code = els.roomCodeDisplay.textContent;
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast(`방 코드 [${code}] 복사 완료!`);
  });

  els.btnLeaveRoom.addEventListener('click', async () => {
    sound.playClick();
    await app.mpClient?.leaveRoom();
    els.onlineRoomView.classList.add('hidden');
    els.onlineEntryView.classList.remove('hidden');
  });

  els.btnAddAi.addEventListener('click', () => {
    sound.playClick();
    app.mpClient?.addAI('medium');
  });

  els.btnStartOnline.addEventListener('click', () => {
    sound.playClick();
    app.mpClient?.startGame();
  });

  // Top HUD & Modals
  els.btnBackLobby.addEventListener('click', () => {
    sound.playClick();
    returnToLobby();
  });

  els.btnSound.addEventListener('click', () => {
    const on = sound.toggle();
    els.btnSound.textContent = on ? '🔊' : '🔇';
    showToast(on ? '효과음 켜짐' : '효과음 꺼짐', 1400);
  });

  const openRules = () => {
    sound.playClick();
    els.rulesModal.classList.remove('hidden');
  };
  els.btnRules.addEventListener('click', openRules);
  els.btnOpenRulesLobby.addEventListener('click', openRules);
  els.btnCloseRules.addEventListener('click', () => els.rulesModal.classList.add('hidden'));
  els.rulesModal.addEventListener('click', (e) => {
    if (e.target === els.rulesModal) els.rulesModal.classList.add('hidden');
  });

  els.btnCloseTarget.addEventListener('click', () => els.targetModal.classList.add('hidden'));
  els.targetModal.addEventListener('click', (e) => {
    if (e.target === els.targetModal) els.targetModal.classList.add('hidden');
  });

  els.btnRecruitCombo.addEventListener('click', () => {
    if (!app.view) return;
    sound.playClick();
    openRecruitTargetModal(app.view);
  });

  // 3D Camera Presets
  document.querySelectorAll('.cam-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playClick();
      document.querySelectorAll('.cam-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      app.scene3d?.setCameraPreset(btn.dataset.cam);
    });
  });

  // Ledger Drawer Toggle
  els.btnToggleLog.addEventListener('click', () => {
    sound.playClick();
    els.logSidebar.classList.toggle('hidden');
  });
  els.btnCloseLog.addEventListener('click', () => {
    els.logSidebar.classList.add('hidden');
  });

  // Online Chat
  els.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.chatInput.value.trim();
    if (!text) return;
    app.mpClient?.sendChat(text);
    els.chatInput.value = '';
  });

  // Game Over actions
  els.btnPlayAgain.addEventListener('click', () => {
    sound.playClick();
    els.gameoverModal.classList.add('hidden');
    if (app.lastSoloConfig) {
      startSoloGame(app.lastSoloConfig);
    }
  });

  els.btnGameoverLobby.addEventListener('click', () => {
    sound.playClick();
    returnToLobby();
  });
}

init();
