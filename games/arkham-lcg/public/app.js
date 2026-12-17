// Arkham-LCG 3D Physical Tabletop Web Client
import { Tabletop3D } from './tabletop3d.js';
import { getArtSvg } from './cardArt.js';
import { soundEngine } from './soundEngine.js';

const STAT_LABELS = { willpower: '의지', intellect: '지식', combat: '힘', agility: '민첩', wild: '만능' };
const STAT_ICONS = { willpower: '🧠', intellect: '📖', combat: '⚔️', agility: '💨', wild: '★' };
const TYPE_LABELS = { asset: '자산', event: '이벤트', skill: '능력', enemy: '적', treachery: '음모', location: '장소', investigator: '조사자' };
const TOKEN_LABELS = { skull: '💀 해골', cultist: '🕯 광신도', tablet: '🪨 석판', elder_thing: '🐙 고대 존재', elder_sign: '⭐ 고대 표식', auto_fail: '🦑 자동 실패' };
const FACTION_LABELS = { seeker: '탐구자', guardian: '수호자', mystic: '신비주의자', neutral: '중립' };
const USE_LABELS = { charge: '충전', ammo: '탄약', secret: '비밀', supply: '보급품' };

const state = {
  content: null,
  cardsById: new Map(),
  locales: {},
  playerId: localStorage.getItem('arkham_player_id') || `p_${Math.random().toString(36).slice(2, 8)}`,
  selectedMode: 'campaign',
  selectedInvId: 'demo:card:researcher',
  activeRoom: null,
  sessionId: null,
  campaignId: null,
  view: null,
  campaignData: null,
  campaignDecks: null,
  ws: null,
  revealAll: false,
  tabletop: null,
  modalPickIds: new Set(),
  damageAllocs: {},
  lastShownTestId: null,
  prevRound: null,
  prevDoom: 0,
  mobileRibbonExpanded: false,
  camCycleIndex: 0,
};
localStorage.setItem('arkham_player_id', state.playerId);

function $(id) { return document.getElementById(id); }

function showToast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  $('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function api(url, { method = 'GET', body = null } = {}) {
  const headers = { 'X-Player-Id': state.playerId };
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body !== null ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok || data.ok === false) {
    throw new Error(data.error?.message || `HTTP ${res.status}`);
  }
  return data;
}

function getCardDef(cardId) { return state.cardsById.get(cardId) || null; }
function getLocale(textKey) { return state.locales[textKey] || { name: textKey, text: '' }; }
function getCardName(cardId) { const d = getCardDef(cardId); return d ? (getLocale(d.text_key).name || cardId) : cardId; }
function getCardText(cardId) { const d = getCardDef(cardId); return d ? (getLocale(d.text_key).text || '') : ''; }
function formatToken(tok) {
  if (!tok) return '?';
  if (tok.kind === 'numeric') return tok.value > 0 ? `+${tok.value}` : String(tok.value);
  if (tok.kind === 'symbol') return TOKEN_LABELS[tok.symbol] || tok.symbol;
  return TOKEN_LABELS[tok.kind] || tok.kind;
}
function cmdId() { return `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`; }

// ---- Build an Authentic Physical Arkham Card HTML Element ----
function renderPhysicalCardHtml(def, { extraClass = '', dataAttr = '', styleAttr = '', footerHtml = '' } = {}) {
  const face = def.faces[0] || {};
  const faction = face.factions?.[0] || face.faction || 'neutral';
  const isPlayableType = def.card_type === 'asset' || def.card_type === 'event';
  const costText = isPlayableType ? (face.cost ?? 0) : '★';
  const levelPips = face.level ? '★'.repeat(face.level) : '';

  const iconPips = [];
  for (const [k, cnt] of Object.entries(face.skill_icons || {})) {
    for (let i = 0; i < cnt; i++) {
      iconPips.push(`<span class="phys-icon-pip" title="${STAT_LABELS[k] || k}">${STAT_ICONS[k] || k}</span>`);
    }
  }

  return `
    <div class="phys-card faction-${faction} ${extraClass}" ${dataAttr} ${styleAttr}>
      <div class="phys-card-head">
        <span class="phys-cost-orb">${costText}</span>
        <span class="phys-card-title" title="${getCardName(def.id)}">${getCardName(def.id)}</span>
      </div>
      <div class="phys-card-art">
        ${getArtSvg(def.art_key)}
        <div class="phys-skill-strip">${iconPips.join('')}</div>
        ${levelPips ? `<div class="phys-level-pips">${levelPips}</div>` : ''}
      </div>
      <div class="phys-card-parchment">
        <div>
          <div class="phys-card-type">
            <span>${TYPE_LABELS[def.card_type] || def.card_type}</span>
            <span>${face.health || face.sanity ? `❤️${face.health || 0} 💠${face.sanity || 0}` : (FACTION_LABELS[faction] || '')}</span>
          </div>
          <div class="phys-card-text">${getCardText(def.id)}</div>
        </div>
        <div class="phys-card-foot">${footerHtml}</div>
      </div>
    </div>
  `;
}

// ---- Initialize 3D Tabletop Engine ----
function ensureTabletop3D() {
  if (state.tabletop) {
    state.tabletop.resize();
    return;
  }
  state.tabletop = new Tabletop3D($('threeCanvasHost'), {
    onHover: (item, pos) => {
      const tip = $('tableHoverTip');
      if (!item) {
        tip.style.display = 'none';
        return;
      }
      tip.textContent = item.label || item.type;
      tip.style.left = `${Math.min(window.innerWidth - 180, pos.x)}px`;
      tip.style.top = `${Math.max(60, pos.y)}px`;
      tip.style.display = '';
    },
    onSelect: (item, pos) => {
      hideContextMenu();
      if (!item || !state.view) return;
      if (item.type === 'chaos_bag') {
        soundEngine.playBagShake();
        openChaosBagModal();
        return;
      }
      if (item.type === 'act') {
        const myInvId = getMyInvestigatorId(state.view);
        showTableContextMenu(pos, '주요목적 (Act)', '파티 단서가 충분하면 즉시 목적을 진전시킬 수 있습니다.', [
          { label: '✦ 목적 진전 시도', cls: 'btn-secondary', onClick: () => sendCommand('perform_action', { investigator_id: myInvId, action: 'advance_act' }) },
        ]);
        return;
      }
      if (item.type === 'location') {
        openLocationContextMenu(item.node_id, pos);
        return;
      }
      if (item.type === 'enemy') {
        openEnemyContextMenu(item.enemy_id, pos);
      }
    },
  });
}

function hideContextMenu() {
  $('tableContextMenu').style.display = 'none';
}

function showTableContextMenu(pos, title, subtitle, actions) {
  const menu = $('tableContextMenu');
  menu.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div class="ctx-title">${title}</div>
      <button class="btn btn-ghost btn-xs" id="btnCloseCtx">✕</button>
    </div>
    <div class="ctx-sub">${subtitle}</div>
    <div class="ctx-actions">
      ${actions.length
        ? actions.map((a, idx) => `<button class="btn ${a.cls || 'btn-primary'} btn-sm" data-ctx-idx="${idx}">${a.label}</button>`).join('')
        : '<div class="empty-hint" style="padding:4px;">현재 수행할 수 있는 행동이 없습니다.</div>'
      }
    </div>
  `;
  menu.style.left = `${Math.max(16, Math.min(window.innerWidth - 300, pos.x + 12))}px`;
  menu.style.top = `${Math.max(64, Math.min(window.innerHeight - 300, pos.y - 20))}px`;
  menu.style.display = '';

  $('btnCloseCtx').onclick = hideContextMenu;
  menu.querySelectorAll('[data-ctx-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.ctxIdx);
      hideContextMenu();
      actions[idx]?.onClick();
    });
  });
}

function openLocationContextMenu(nodeId, pos) {
  const view = state.view;
  const loc = view.locations[nodeId];
  if (!loc) return;
  const def = getCardDef(loc.card_ref.id);
  const lText = getLocale(def?.text_key);
  const face = def?.faces.find((f) => f.face_id === (loc.revealed ? 'revealed' : 'unrevealed')) || def?.faces[0];

  const myInvId = getMyInvestigatorId(view);
  const myInv = view.investigators[myInvId];
  const isMyTurn = view.status === 'running' && view.phase === 'investigation' && view.active_investigator_id === myInvId;
  const isCurrent = myInv?.location_node_id === nodeId;
  const isConnected = (view.map_edges || []).some(
    (e) => (e.from === myInv?.location_node_id && e.to === nodeId) || (e.direction === 'both' && e.to === myInv?.location_node_id && e.from === nodeId)
  );

  const actions = [];
  if (isMyTurn && myInv.actions_remaining > 0) {
    if (isConnected) {
      actions.push({
        label: `🧭 ${lText.name}(으)로 이동`,
        cls: 'btn-secondary',
        onClick: () => { soundEngine.playPawnMove(); sendCommand('perform_action', { investigator_id: myInvId, action: 'move', target_node_id: nodeId }); },
      });
    }
    if (isCurrent && loc.revealed) {
      actions.push({
        label: `🔍 이 장소 조사 (장막 ${loc.shroud} · 단서 ${loc.clues})`,
        cls: 'btn-primary',
        onClick: () => sendCommand('perform_action', { investigator_id: myInvId, action: 'investigate' }),
      });
      for (const ab of face.abilities || []) {
        const label = ab.ability_id === 'flee_station'
          ? '🚪 시나리오에서 후퇴 (Resign)'
          : ab.ability_id === 'reroute_breaker'
            ? '⚡ 예비 차단기 가동 (지식 3)'
            : ab.ability_id === 'restore_main_power'
              ? '💡 주 전력 복구 (단서 1 · 지식 3)'
              : `✦ 장소 능력: ${ab.ability_id}`;
        actions.push({
          label,
          cls: ab.ability_id === 'flee_station' ? 'btn-ghost' : 'btn-outline',
          onClick: () => sendCommand('perform_action', {
            investigator_id: myInvId,
            action: 'activate_ability',
            source_instance_id: loc.card_instance_id,
            ability_id: ab.ability_id,
          }),
        });
      }
    }
  }

  const sub = `${loc.revealed ? `장막 ${loc.shroud} · 단서 ${loc.clues}` : '미공개 (이동 시 공개됨)'}\n${lText.text || ''}`;
  showTableContextMenu(pos, `📍 ${lText.name}`, sub, actions);
}

function openEnemyContextMenu(enemyId, pos) {
  const view = state.view;
  const ci = view.card_instances[enemyId];
  if (!ci) return;
  const def = getCardDef(ci.definition_ref.id);
  const face = def.faces[0];
  const myInvId = getMyInvestigatorId(view);
  const myInv = view.investigators[myInvId];
  const isMyTurn = view.status === 'running' && view.phase === 'investigation' && view.active_investigator_id === myInvId;
  const atSameLoc = ci.location_node_id === myInv?.location_node_id || ci.engaged_with === myInvId;
  const isEngagedMe = ci.engaged_with === myInvId;
  const isAloof = (face.keywords || []).includes('aloof');

  const actions = [];
  if (isMyTurn && atSameLoc && myInv.actions_remaining > 0) {
    if (!isAloof || isEngagedMe) {
      actions.push({
        label: `⚔️ 전투 공격 (전투 ${face.fight})`,
        cls: 'btn-danger',
        onClick: () => sendCommand('perform_action', { investigator_id: myInvId, action: 'fight', target_enemy_id: enemyId }),
      });
    }
    if (isEngagedMe) {
      actions.push({
        label: `💨 회피 시도 (회피 ${face.evade})`,
        cls: 'btn-secondary',
        onClick: () => sendCommand('perform_action', { investigator_id: myInvId, action: 'evade', target_enemy_id: enemyId }),
      });
    } else {
      actions.push({
        label: `🤝 교전하기`,
        cls: 'btn-outline',
        onClick: () => sendCommand('perform_action', { investigator_id: myInvId, action: 'engage', target_enemy_id: enemyId }),
      });
    }
  }

  const maxHp = typeof face.health === 'number' ? face.health : 2 + 2 * view.starting_investigator_count;
  const sub = `체력 ${Math.max(0, maxHp - ci.damage)}/${maxHp} · 공격 ${face.damage}피해/${face.horror}공포 · ${getCardText(def.id)}`;
  showTableContextMenu(pos, `⚔️ ${getCardName(def.id)}`, sub, actions);
}

// ---- WebSocket ----
function connectWebSocket() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}`);
  state.ws = ws;

  ws.onopen = () => {
    if (state.sessionId) {
      ws.send(JSON.stringify({
        type: 'subscribe_session',
        session_id: state.sessionId,
        player_id: state.playerId,
        reveal_all: state.revealAll,
      }));
    }
    if (state.activeRoom) {
      ws.send(JSON.stringify({ type: 'subscribe_room', room_code: state.activeRoom.code }));
    }
  };

  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'session_view' && msg.view) onSessionViewReceived(msg.view);
      else if (msg.type === 'room_update' && msg.room) {
        state.activeRoom = msg.room;
        if (msg.room.status === 'playing' && msg.room.session_id) {
          state.campaignId = msg.room.campaign_id;
          enterSession(msg.room.session_id, false);
        } else {
          renderRoomBox();
        }
      }
    } catch { /* ignore */ }
  };

  ws.onclose = () => setTimeout(connectWebSocket, 2500);
}

// ---- View Switching ----
function showView(name) {
  $('viewLobby').style.display = name === 'lobby' ? '' : 'none';
  $('viewGame').style.display = name === 'game' ? '' : 'none';
  $('viewCampaign').style.display = name === 'campaign' ? '' : 'none';
  $('sessionHudBar').style.display = name === 'game' ? 'flex' : 'none';
  $('btnChaosBag').style.display = name === 'game' ? '' : 'none';
  $('btnEventLog').style.display = name === 'game' ? '' : 'none';
  $('btnBackToLobby').style.display = name !== 'lobby' ? '' : 'none';
  $('btnMobileCamCycle').style.display = name === 'game' ? '' : 'none';
  hideContextMenu();
  if (name !== 'game') $('eventLogDrawer').style.display = 'none';
  if (name === 'game') {
    requestAnimationFrame(() => ensureTabletop3D());
  }
}

// ---- Bootstrap ----
async function init() {
  try {
    const [packData, health] = await Promise.all([api('/content/packs'), api('/api/health')]);
    state.content = packData;
    state.locales = packData.locales?.ko || {};
    for (const c of packData.cards || []) state.cardsById.set(c.id, c);
    if (health.lan_ips?.length) $('lanIpBadge').textContent = `LAN ${health.lan_ips[0]}:${health.port}`;
    renderInvestigatorPicker();
    await refreshSavedList();
    connectWebSocket();
  } catch (err) {
    showToast(`초기화 실패: ${err.message}`, 'error');
  }
}

// ---- Lobby Rendering ----
function renderInvestigatorPicker() {
  const invs = (state.content?.cards || []).filter((c) => c.card_type === 'investigator');
  const container = $('investigatorPicker');
  container.innerHTML = invs.map((inv) => {
    const face = inv.faces[0];
    const loc = getLocale(inv.text_key);
    const sel = inv.id === state.selectedInvId ? 'selected' : '';
    return `
      <div class="inv-option ${sel}" data-inv-id="${inv.id}">
        <div class="inv-art-banner">${getArtSvg(inv.art_key)}</div>
        <div class="inv-option-body">
          <div class="inv-option-name">${loc.name}</div>
          <div class="inv-option-sub">${FACTION_LABELS[face.faction] || face.faction} · ${loc.subtitle || ''}</div>
          <div class="stat-mini-row">
            <span class="stat-pill">🧠${face.stats.willpower}</span>
            <span class="stat-pill">📖${face.stats.intellect}</span>
            <span class="stat-pill">⚔️${face.stats.combat}</span>
            <span class="stat-pill">💨${face.stats.agility}</span>
            <span class="stat-pill">❤️${face.health}/💠${face.sanity}</span>
          </div>
          <div class="inv-option-text">${(loc.text || '').split('\n')[0]}</div>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('.inv-option').forEach((el) => {
    el.addEventListener('click', () => {
      soundEngine.playCardSlide();
      state.selectedInvId = el.dataset.invId;
      renderInvestigatorPicker();
    });
  });
}

async function refreshSavedList() {
  try {
    const [cpRes, sessRes] = await Promise.all([api('/campaigns'), api('/sessions')]);
    const list = $('savedList');
    const items = [];
    for (const cp of cpRes.campaigns || []) {
      const nodeLoc = getLocale(`demo.campaign.node.${cp.current_node_id}`);
      items.push(`
        <div class="saved-item">
          <div>
            <div class="saved-item-title">📜 캠페인 · ${nodeLoc.name || cp.current_node_id}</div>
            <div class="saved-item-meta">상태: ${cp.status} · 난이도: ${cp.difficulty} · 조사자 ${Object.keys(cp.party).length}명</div>
          </div>
          <div class="btn-row">
            ${cp.active_session_id
              ? `<button class="btn btn-primary btn-xs" data-resume-session="${cp.active_session_id}" data-cp-id="${cp.campaign_instance_id}">세션 복구</button>`
              : `<button class="btn btn-secondary btn-xs" data-open-campaign="${cp.campaign_instance_id}">캠페인 일지</button>`}
          </div>
        </div>
      `);
    }
    for (const s of (sessRes.sessions || []).filter((x) => !x.campaign_instance_id)) {
      items.push(`
        <div class="saved-item">
          <div>
            <div class="saved-item-title">🚂 독립 시나리오 · 라운드 ${s.round} (${s.status})</div>
            <div class="saved-item-meta">세션 ${s.session_id} · 난이도 ${s.difficulty}</div>
          </div>
          <button class="btn btn-outline btn-xs" data-resume-session="${s.session_id}">이어하기</button>
        </div>
      `);
    }
    list.innerHTML = items.length ? items.join('') : '<div class="empty-hint">저장된 진행 기록이 없습니다.</div>';

    list.querySelectorAll('[data-resume-session]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.campaignId = btn.dataset.cpId || null;
        enterSession(btn.dataset.resumeSession, true);
      });
    });
    list.querySelectorAll('[data-open-campaign]').forEach((btn) => {
      btn.addEventListener('click', () => openCampaignHub(btn.dataset.openCampaign));
    });
  } catch (err) {
    showToast(`저장 목록 불러오기 실패: ${err.message}`, 'error');
  }
}

function renderRoomBox() {
  const box = $('activeRoomPanel');
  const room = state.activeRoom;
  if (!room) { box.style.display = 'none'; return; }
  box.style.display = '';
  const invs = (state.content?.cards || []).filter((c) => c.card_type === 'investigator');
  const isHost = room.host_id === state.playerId;

  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong>방 코드: <span style="color:var(--brass-bright);font-size:16px;letter-spacing:0.15em;">${room.code}</span></strong>
      <span class="badge">${room.members.length}/4명</span>
    </div>
    <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px;">
      ${room.members.map((m) => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:12px;">
          <span>${m.is_bot ? '🤖 ' : '🕵️ '}${m.name}</span>
          ${m.player_id === state.playerId
            ? `<select class="room-inv-sel" style="width:155px;padding:4px;" data-pid="${m.player_id}">
                ${invs.map((inv) => `<option value="${inv.id}" ${inv.id === m.investigator_id_ref ? 'selected' : ''}>${getCardName(inv.id)}</option>`).join('')}
               </select>`
            : `<span style="color:var(--brass-bright);">${getCardName(m.investigator_id_ref)}</span>`}
        </div>
      `).join('')}
    </div>
    <div class="btn-row">
      ${isHost ? `<button class="btn btn-primary btn-sm" id="btnRoomStart">게임 시작</button>` : '<span class="empty-hint" style="padding:4px;">방장이 시작하기를 기다리는 중...</span>'}
      ${isHost && room.members.length < 4 ? `<button class="btn btn-ghost btn-sm" id="btnRoomAddBot">+ AI 동료</button>` : ''}
    </div>
  `;

  box.querySelectorAll('.room-inv-sel').forEach((sel) => {
    sel.addEventListener('change', async () => {
      await api(`/rooms/${room.code}/update`, { method: 'POST', body: { player_id: sel.dataset.pid, investigator_id_ref: sel.value } });
    });
  });
  if ($('btnRoomStart')) {
    $('btnRoomStart').onclick = async () => {
      try {
        const res = await api(`/rooms/${room.code}/start`, { method: 'POST', body: {} });
        state.campaignId = res.room.campaign_id;
        enterSession(res.room.session_id, false);
      } catch (err) { showToast(err.message, 'error'); }
    };
  }
  if ($('btnRoomAddBot')) {
    $('btnRoomAddBot').onclick = async () => {
      try { await api(`/rooms/${room.code}/join`, { method: 'POST', body: { player_name: `AI 동료 ${room.members.length}`, is_bot: true } }); }
      catch (err) { showToast(err.message, 'error'); }
    };
  }
}

// ---- Enter Session & Commands ----
async function enterSession(sessionId, revealAll = false) {
  state.sessionId = sessionId;
  state.revealAll = revealAll;
  state.lastShownTestId = null;
  state.prevRound = null;
  state.prevDoom = 0;
  try {
    const res = await api(`/sessions/${sessionId}/view?reveal_all=${revealAll ? '1' : '0'}`);
    showView('game');
    ensureTabletop3D();
    onSessionViewReceived(res.view);
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'subscribe_session', session_id: sessionId, player_id: state.playerId, reveal_all: revealAll }));
    }
  } catch (err) {
    showToast(`세션 로드 실패: ${err.message}`, 'error');
  }
}

async function sendCommand(kind, payload = {}) {
  if (!state.sessionId || !state.view) return;
  hideContextMenu();
  try {
    const res = await api(`/sessions/${state.sessionId}/commands?reveal_all=${state.revealAll ? '1' : '0'}`, {
      method: 'POST',
      body: {
        schema_version: '1.0.0',
        session_id: state.sessionId,
        command_id: cmdId(),
        expected_version: state.view.state_version,
        kind,
        payload,
      },
    });
    if (res.view) onSessionViewReceived(res.view);
  } catch (err) {
    showToast(err.message, 'error');
    try {
      const r = await api(`/sessions/${state.sessionId}/view?reveal_all=${state.revealAll ? '1' : '0'}`);
      onSessionViewReceived(r.view);
    } catch { /* ignore */ }
  }
}

function getMyInvestigatorId(view) {
  const invs = Object.values(view.investigators);
  const owned = invs.find((i) => i.owner_player_id === state.playerId && !i.is_bot);
  if (owned) return owned.investigator_id;
  if (view.active_investigator_id && view.investigators[view.active_investigator_id]) return view.active_investigator_id;
  return invs[0]?.investigator_id;
}

function onSessionViewReceived(view) {
  state.view = view;
  if (view.campaign_instance_id) state.campaignId = view.campaign_instance_id;

  // Trigger dramatic 3D Chaos Token Launch + Foley on new skill test resolution!
  if (view.last_test_report && view.last_test_report.test_id !== state.lastShownTestId) {
    state.lastShownTestId = view.last_test_report.test_id;
    const r = view.last_test_report;
    const outcomeSound = r.token?.kind === 'auto_fail' ? 'auto_fail' : r.token?.kind === 'elder_sign' ? 'elder_sign' : r.success ? 'success' : 'fail';
    soundEngine.playBagShake();
    setTimeout(() => soundEngine.playTokenSlam(outcomeSound), 480);
    if (state.tabletop) {
      state.tabletop.triggerChaosTokenReveal(r.token, r.success);
    }
    const label = `${STAT_LABELS[r.stat]} 판정 ${r.success ? '성공!' : '실패'} (${r.modified_skill} vs 난이도 ${r.difficulty} · 토큰 ${formatToken(r.token)})`;
    showToast(label, r.success ? 'info' : 'error');
  }

  // Doom bell audio cue if doom increased
  if (state.prevRound !== null && view.total_doom_in_play > state.prevDoom) {
    soundEngine.playDoomBell();
  }
  state.prevRound = view.round;
  state.prevDoom = view.total_doom_in_play;

  renderGameView(view);
}

// ---- Render Tabletop HUD + Sync 3D Scene ----
function renderGameView(view) {
  const myInvId = getMyInvestigatorId(view);
  const scLoc = getLocale('demo.scenario.station');
  $('hudScenarioName').textContent = `${scLoc.name || '폐쇄된 중앙역'}${view.parameters?.route === 'alternate' ? ' (변이)' : ''}`;
  $('hudRound').textContent = `라운드 ${view.round || 1}`;
  $('hudPhaseStrip').querySelectorAll('span').forEach((sp) => {
    sp.classList.toggle('active', sp.dataset.phase === view.phase);
  });

  // Sync live 3D Three.js Tabletop!
  if (state.tabletop) {
    state.tabletop.syncGameView(view, { getCardDef, getLocale, getCardName, myInvId });
  }

  renderProgressOverlay(view, myInvId);
  renderMobileStatusRibbon(view, myInvId);
  renderPartyOverlay(view);
  renderPlayerDesk(view, myInvId);
  renderEventLog(view);
  renderPendingChoiceOrResolution(view);
}

function renderMobileStatusRibbon(view, myInvId) {
  const ribbon = $('mobileStatusRibbon');
  if (!ribbon) return;
  const myInv = view.investigators[myInvId];
  const agId = view.zones.agenda_active?.[0];
  const agDef = agId && view.card_instances[agId] ? getCardDef(view.card_instances[agId].definition_ref.id) : null;
  const agFace = agDef?.faces[0];
  const agLoc = agDef ? getLocale(agDef.text_key) : { name: '사건', text: '' };
  const doomThreshold = typeof agFace?.threshold === 'number' ? agFace.threshold : '?';

  const actId = view.zones.act_active?.[0];
  const actDef = actId && view.card_instances[actId] ? getCardDef(view.card_instances[actId].definition_ref.id) : null;
  const actFace = actDef?.faces[0];
  const actLoc = actDef ? getLocale(actDef.text_key) : { name: '목적', text: '' };
  let actThreshold = 0;
  if (typeof actFace?.threshold === 'number') actThreshold = actFace.threshold;
  else if (actFace?.threshold?.op === 'mul') actThreshold = actFace.threshold.args[0] * view.starting_investigator_count;

  const partyClues = Object.values(view.investigators).filter((i) => i.status === 'active').reduce((s, i) => s + i.clues, 0);
  const canAdvanceAct = view.status === 'running' && view.phase === 'investigation' && view.active_investigator_id === myInvId && actThreshold > 0 && partyClues >= actThreshold;
  const pips = [0, 1, 2].map((idx) => `<span class="pip ${idx < (myInv?.actions_remaining || 0) ? 'filled' : ''}"></span>`).join('');
  const locName = myInv ? getCardName(view.locations[myInv.location_node_id]?.card_ref.id || '') : '';

  ribbon.innerHTML = `
    <div class="mrib-row">
      <div class="mrib-pills">
        <span class="prog-counter doom">🕯 ${view.total_doom_in_play}/${doomThreshold}</span>
        <span class="prog-counter clue">🧭 ${partyClues}/${actThreshold}</span>
        ${myInv ? `<span class="vital-hp">❤️${myInv.damage}/${myInv.max_health}</span><span class="vital-san">💠${myInv.horror}/${myInv.max_sanity}</span><span class="vital-res">💰${myInv.resources}</span>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <div class="action-pips">${pips}</div>
        <button class="btn btn-ghost btn-xs" id="btnToggleMobileRibbon" style="padding:2px 6px;">${state.mobileRibbonExpanded ? '▲' : '▼'}</button>
      </div>
    </div>
    ${canAdvanceAct ? `<button class="btn btn-secondary btn-xs" id="btnMobileAdvanceAct" style="width:100%;min-height:32px;">✦ 단서 ${actThreshold}개 소비하여 목적 진전!</button>` : ''}
    ${state.mobileRibbonExpanded ? `
      <div class="mrib-detail">
        <div><strong>📍 현재 위치:</strong> ${locName}</div>
        <div><strong>🕯 ${agLoc.name}:</strong> ${agLoc.text}</div>
        <div><strong>🧭 ${actLoc.name}:</strong> ${actLoc.text}</div>
      </div>
    ` : ''}
  `;

  $('btnToggleMobileRibbon').onclick = () => {
    state.mobileRibbonExpanded = !state.mobileRibbonExpanded;
    renderMobileStatusRibbon(view, myInvId);
  };
  if ($('btnMobileAdvanceAct')) {
    $('btnMobileAdvanceAct').onclick = () => {
      soundEngine.playCardFlip();
      sendCommand('perform_action', { investigator_id: myInvId, action: 'advance_act' });
    };
  }
}

function renderProgressOverlay(view, myInvId) {
  const agId = view.zones.agenda_active?.[0];
  const agCi = agId ? view.card_instances[agId] : null;
  const agDef = agCi ? getCardDef(agCi.definition_ref.id) : null;
  const agFace = agDef?.faces.find((f) => f.face_id === agCi.face_id) || agDef?.faces[0];
  const agLoc = agDef ? getLocale(agDef.text_key) : { name: '사건 없음', text: '' };
  const doomThreshold = typeof agFace?.threshold === 'number' ? agFace.threshold : '?';

  $('agendaCardBox').innerHTML = `
    <div class="prog-head">
      <span class="prog-title">🕯 ${agLoc.name}</span>
      <span class="prog-counter doom">파멸 ${view.total_doom_in_play} / ${doomThreshold}</span>
    </div>
    <div class="prog-text">${agLoc.text || ''}</div>
  `;

  const actId = view.zones.act_active?.[0];
  const actCi = actId ? view.card_instances[actId] : null;
  const actDef = actCi ? getCardDef(actCi.definition_ref.id) : null;
  const actFace = actDef?.faces.find((f) => f.face_id === actCi.face_id) || actDef?.faces[0];
  const actLoc = actDef ? getLocale(actDef.text_key) : { name: '목적 없음', text: '' };
  let actThreshold = 0;
  if (typeof actFace?.threshold === 'number') actThreshold = actFace.threshold;
  else if (actFace?.threshold?.op === 'mul') actThreshold = actFace.threshold.args[0] * view.starting_investigator_count;

  const partyClues = Object.values(view.investigators).filter((i) => i.status === 'active').reduce((s, i) => s + i.clues, 0);
  const canAdvanceAct = view.status === 'running' && view.phase === 'investigation' && view.active_investigator_id === myInvId && actThreshold > 0 && partyClues >= actThreshold;

  $('actCardBox').innerHTML = `
    <div class="prog-head">
      <span class="prog-title">🧭 ${actLoc.name}</span>
      <span class="prog-counter clue">단서 ${partyClues} / ${actThreshold}</span>
    </div>
    <div class="prog-text">${actLoc.text || ''}</div>
    ${canAdvanceAct ? `<div style="margin-top:6px;"><button class="btn btn-secondary btn-xs" id="btnAdvanceAct" style="width:100%;">✦ 단서 ${actThreshold}개 소비하여 목적 진전</button></div>` : ''}
  `;
  if ($('btnAdvanceAct')) {
    $('btnAdvanceAct').onclick = () => {
      soundEngine.playCardFlip();
      sendCommand('perform_action', { investigator_id: myInvId, action: 'advance_act' });
    };
  }

  const r = view.last_test_report;
  const flags = view.scenario_flags || {};
  const flagStr = [
    flags.breaker_primed ? '⚡차단기' : '',
    flags.act_unlocked ? '🔓제어실 개방' : '',
    flags.power_restored ? '💡전력 복구' : '',
  ].filter(Boolean).join(' · ');

  $('statusSummaryBox').innerHTML = `
    <div class="prog-head">
      <span class="prog-title">📋 현장 판정</span>
      <span class="badge">${flagStr || `인원 ${view.starting_investigator_count}명 기준`}</span>
    </div>
    ${r
      ? `<div class="prog-text">
           ${STAT_ICONS[r.stat]} ${STAT_LABELS[r.stat]} ${r.base_skill + r.skill_delta}${r.committed_icons ? `+${r.committed_icons}` : ''} + [${formatToken(r.token)}] = <strong>${r.modified_skill}</strong> vs ${r.difficulty}
           → <span class="${r.success ? 'test-outcome-win' : 'test-outcome-fail'}">${r.success ? `성공 (+${r.margin})` : `실패 (-${r.margin})`}</span>
         </div>`
      : `<div class="prog-text">3D 지도의 장소 카드를 클릭하거나 우측 콘솔로 행동하세요.</div>`
    }
  `;
}

function renderPartyOverlay(view) {
  $('partyPanel').innerHTML = Object.values(view.investigators).map((inv) => {
    const isActive = view.active_investigator_id === inv.investigator_id;
    const pips = [0, 1, 2].map((idx) => `<span class="pip ${idx < inv.actions_remaining ? 'filled' : ''}"></span>`).join('');
    const locName = getCardName(view.locations[inv.location_node_id]?.card_ref.id || '');
    return `
      <div class="party-chip ${isActive ? 'active-turn' : ''}">
        <div class="party-chip-top">
          <strong>${inv.is_bot ? '🤖 ' : '🕵️ '}${getCardName(inv.investigator_ref.id)}</strong>
          <div class="action-pips">${inv.status === 'active' ? pips : `<span class="badge">${inv.status}</span>`}</div>
        </div>
        <div style="font-size:10px;color:var(--text-dim);margin-bottom:3px;">📍 ${locName} ${view.lead_investigator_id === inv.investigator_id ? '· ⭐대표' : ''}</div>
        <div class="vital-row">
          <span class="vital-hp">❤️${inv.damage}/${inv.max_health}</span>
          <span class="vital-san">💠${inv.horror}/${inv.max_sanity}</span>
          <span class="vital-res">💰${inv.resources}</span>
          <span class="vital-clue">🔍${inv.clues}</span>
        </div>
      </div>
    `;
  }).join('');
}

function renderPlayerDesk(view, myInvId) {
  const myInv = view.investigators[myInvId];
  if (!myInv) return;
  const myDef = getCardDef(myInv.investigator_ref.id);
  const isMyTurn = view.status === 'running' && view.phase === 'investigation' && view.active_investigator_id === myInvId;
  const canAct = isMyTurn && myInv.actions_remaining > 0;

  // 1. Left Wing: Ornate Physical Investigator Board
  const pips = [0, 1, 2].map((idx) => `<span class="pip ${idx < myInv.actions_remaining ? 'filled' : ''}"></span>`).join('');
  $('myInvestigatorBoard').innerHTML = `
    <div class="inv-portrait-medallion">${getArtSvg(myDef?.art_key)}</div>
    <div class="inv-board-info">
      <div class="inv-board-name">
        <span>${getCardName(myInv.investigator_ref.id)}</span>
        <div class="action-pips" title="남은 행동 토큰">${pips}</div>
      </div>
      <div class="inv-board-stats">
        <span class="stat-badge">🧠 ${myInv.base_stats.willpower}</span>
        <span class="stat-badge">📖 ${myInv.base_stats.intellect}</span>
        <span class="stat-badge">⚔️ ${myInv.base_stats.combat}</span>
        <span class="stat-badge">💨 ${myInv.base_stats.agility}</span>
      </div>
      <div class="vital-row">
        <span class="vital-hp">❤️ 피해 ${myInv.damage}/${myInv.max_health}</span>
        <span class="vital-san">💠 공포 ${myInv.horror}/${myInv.max_sanity}</span>
        <span class="vital-res">💰 ${myInv.resources}</span>
        <span class="vital-clue">🔍 ${myInv.clues}</span>
      </div>
    </div>
  `;

  // Play Area Mini Cards
  const playIds = view.zones[`play:${myInvId}`] || [];
  const slotCounts = { hand: 0, arcane: 0, ally: 0, body: 0, accessory: 0 };
  for (const cid of playIds) {
    const ci = view.card_instances[cid];
    const d = ci ? getCardDef(ci.definition_ref.id) : null;
    for (const [s, v] of Object.entries(d?.faces[0]?.slots || {})) slotCounts[s] = (slotCounts[s] || 0) + v;
  }
  $('slotSummary').textContent = `손${slotCounts.hand}/2 · 비전${slotCounts.arcane}/2 · 조력${slotCounts.ally}/1`;

  $('playAreaCards').innerHTML = playIds.length
    ? playIds.map((cid) => {
        const ci = view.card_instances[cid];
        const def = getCardDef(ci.definition_ref.id);
        const face = def.faces[0];
        const cntText = Object.entries(ci.counters || {}).map(([k, v]) => `${USE_LABELS[k] || k}:${v}`).join(' ');
        const soakText = (face.health || face.sanity) ? `❤️${ci.damage}/${face.health || 0} 💠${ci.horror}/${face.sanity || 0}` : '';
        const abBtns = (face.abilities || []).map((ab) => {
          const ok = isMyTurn && (!ab.costs?.actions || myInv.actions_remaining >= ab.costs.actions) && !(ab.costs?.exhaust_source && ci.exhausted);
          return `<button class="btn btn-primary btn-xs" data-play-ab="${ab.ability_id}" data-source="${cid}" ${ok ? '' : 'disabled'}>발동</button>`;
        }).join('');
        return `
          <div class="mini-asset-card ${ci.exhausted ? 'exhausted' : ''}">
            <div class="mini-asset-title">${getCardName(def.id)}</div>
            <div class="mini-asset-meta">${cntText || soakText || (ci.exhausted ? '소진됨' : '지속 효과')}</div>
            ${abBtns}
          </div>
        `;
      }).join('')
    : '<div class="empty-hint" style="padding:4px;">배치된 자산 없음</div>';

  $('playAreaCards').querySelectorAll('[data-play-ab]').forEach((b) => {
    b.onclick = () => {
      soundEngine.playTokenClink();
      sendCommand('perform_action', { investigator_id: myInvId, action: 'activate_ability', source_instance_id: b.dataset.source, ability_id: b.dataset.playAb });
    };
  });

  // Threat Area Mini Cards
  const threatIds = view.zones[`threat:${myInvId}`] || [];
  const hasReadyEnemy = threatIds.some((cid) => {
    const ci = view.card_instances[cid];
    return ci && !ci.exhausted && getCardDef(ci.definition_ref.id)?.card_type === 'enemy';
  });
  $('aooWarning').style.display = hasReadyEnemy ? '' : 'none';

  $('threatAreaCards').innerHTML = threatIds.length
    ? threatIds.map((cid) => {
        const ci = view.card_instances[cid];
        const def = getCardDef(ci.definition_ref.id);
        const face = def.faces[0];
        if (def.card_type === 'enemy') {
          const maxHp = typeof face.health === 'number' ? face.health : 2 + 2 * view.starting_investigator_count;
          return `
            <div class="mini-asset-card enemy-mini ${ci.exhausted ? 'exhausted' : ''}">
              <div class="mini-asset-title">⚔ ${getCardName(def.id)} (${Math.max(0, maxHp - ci.damage)}/${maxHp})</div>
              <div style="display:flex;gap:4px;">
                <button class="btn btn-danger btn-xs" data-th-fight="${cid}" ${canAct ? '' : 'disabled'}>전투</button>
                <button class="btn btn-secondary btn-xs" data-th-evade="${cid}" ${canAct ? '' : 'disabled'}>회피</button>
              </div>
            </div>
          `;
        }
        const ab = face.abilities?.[0];
        return `
          <div class="mini-asset-card enemy-mini">
            <div class="mini-asset-title">🌀 ${getCardName(def.id)}</div>
            ${ab ? `<button class="btn btn-outline btn-xs" data-th-ab="${ab.ability_id}" data-source="${cid}" ${canAct ? '' : 'disabled'}>해제 시도</button>` : ''}
          </div>
        `;
      }).join('')
    : '<div class="empty-hint" style="padding:4px;">위협 없음</div>';

  $('threatAreaCards').querySelectorAll('[data-th-fight]').forEach((b) => {
    b.onclick = () => sendCommand('perform_action', { investigator_id: myInvId, action: 'fight', target_enemy_id: b.dataset.thFight });
  });
  $('threatAreaCards').querySelectorAll('[data-th-evade]').forEach((b) => {
    b.onclick = () => sendCommand('perform_action', { investigator_id: myInvId, action: 'evade', target_enemy_id: b.dataset.thEvade });
  });
  $('threatAreaCards').querySelectorAll('[data-th-ab]').forEach((b) => {
    b.onclick = () => sendCommand('perform_action', { investigator_id: myInvId, action: 'activate_ability', source_instance_id: b.dataset.source, ability_id: b.dataset.thAb });
  });

  // 2. Center Wing: Curved 3D-Perspective Physical Hand Fan!
  const handRaw = view.zones[`hand:${myInvId}`];
  const handIds = Array.isArray(handRaw) ? handRaw : [];
  const deckCount = view.zones[`deck:${myInvId}`]?.count ?? 0;
  const discardCount = (view.zones[`discard:${myInvId}`] || []).length;
  const encCount = view.zones.encounter_deck?.count ?? 0;

  $('handHeader').textContent = `🃏 내 손패 (${handIds.length}/8)`;
  if ($('mtabHandBtn')) $('mtabHandBtn').textContent = `🃏 손패 (${handIds.length})`;
  $('deckCounters').innerHTML = `<span>덱 ${deckCount}</span><span>버림 ${discardCount}</span><span>조우 ${encCount}</span>`;

  const n = handIds.length;
  $('handCards').innerHTML = n
    ? handIds.map((cid, idx) => {
        const ci = view.card_instances[cid];
        const def = getCardDef(ci.definition_ref.id);
        const face = def.faces[0];
        const isPlayableType = def.card_type === 'asset' || def.card_type === 'event';
        const isFast = (face.keywords || []).includes('fast');
        const cost = face.cost ?? 0;
        const canPlay = isMyTurn && isPlayableType && myInv.resources >= cost && (isFast || myInv.actions_remaining >= 1);

        // Fan curve math
        const mid = (n - 1) / 2;
        const offset = idx - mid;
        const angle = offset * Math.min(5.5, 22 / Math.max(1, n));
        const liftY = Math.abs(offset) * Math.abs(offset) * 2.6;

        const footerHtml = isPlayableType
          ? `<button class="phys-play-btn" data-play-card="${cid}" ${canPlay ? '' : 'disabled'}>${isFast ? '⚡ 신속 플레이' : `플레이 (${cost}자원)`}</button>`
          : `<span style="font-size:9px;color:#6e5529;width:100%;text-align:center;">테스트 시 투입 가능</span>`;

        return renderPhysicalCardHtml(def, {
          extraClass: canPlay ? 'playable' : '',
          styleAttr: `style="--fan-angle:${angle.toFixed(1)}deg;--fan-y:${liftY.toFixed(1)}px;--fan-z:${idx + 1};"`,
          footerHtml,
        });
      }).join('')
    : '<div class="empty-hint" style="margin:auto;">손패가 비어 있습니다.</div>';

  $('handCards').querySelectorAll('[data-play-card]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      soundEngine.playCardSlide();
      sendCommand('perform_action', { investigator_id: myInvId, action: 'play_card', card_instance_id: b.dataset.playCard });
    });
  });

  // 3. Right Wing: Brass Tactical Action Console + Connected Location Quick Moves
  const myLocId = myInv.location_node_id;
  const connectedIds = [];
  for (const edge of view.map_edges || []) {
    if (edge.from === myLocId) connectedIds.push(edge.to);
    else if (edge.direction === 'both' && edge.to === myLocId) connectedIds.push(edge.from);
  }
  const uniqueConn = [...new Set(connectedIds)];
  const myAbility = myDef?.faces[0]?.abilities?.[0];
  const curLoc = view.locations[myLocId];
  const curLocDef = curLoc ? getCardDef(curLoc.card_ref.id) : null;
  const curLocFace = curLocDef?.faces.find((f) => f.face_id === 'revealed');
  const locAbilities = (curLoc?.revealed && curLocFace?.abilities) ? curLocFace.abilities : [];

  $('actionPanel').innerHTML = `
    <div class="console-head">
      <span>⚙ 행동 콘솔</span>
      <span class="badge">${isMyTurn ? `행동 ${myInv.actions_remaining}` : '대기 중'}</span>
    </div>
    <div class="action-grid">
      <button class="btn btn-primary" id="btnActInvestigate" ${canAct ? '' : 'disabled'}>🔍 현재 장소 조사</button>
      <button class="btn btn-secondary" id="btnActResource" ${canAct ? '' : 'disabled'}>💰 자원 +1</button>
      <button class="btn btn-secondary" id="btnActDraw" ${canAct ? '' : 'disabled'}>🃏 카드 뽑기</button>
      ${myAbility ? `<button class="btn btn-outline" id="btnActInvAbility" ${canAct ? '' : 'disabled'}>✦ 고유 능력</button>` : ''}
      <button class="btn btn-danger" id="btnEndTurn" style="grid-column:span 2;" ${isMyTurn ? '' : 'disabled'}>⏭ 차례 종료</button>
    </div>
    <div class="quick-moves">
      ${uniqueConn.map((nid) => {
        const lName = getCardName(view.locations[nid]?.card_ref.id || nid);
        const rev = view.locations[nid]?.revealed;
        return `<button class="btn btn-ghost btn-xs" data-quick-move="${nid}" ${canAct ? '' : 'disabled'}>🧭 ${lName}${rev ? '' : ' (미공개)'}</button>`;
      }).join('')}
      ${locAbilities.map((ab) => {
        const lbl = ab.ability_id === 'flee_station' ? '🚪 후퇴' : ab.ability_id === 'reroute_breaker' ? '⚡ 차단기' : ab.ability_id === 'restore_main_power' ? '💡 전력 복구' : ab.ability_id;
        return `<button class="btn btn-outline btn-xs" data-quick-loc-ab="${ab.ability_id}" data-src="${curLoc.card_instance_id}" ${canAct ? '' : 'disabled'}>${lbl}</button>`;
      }).join('')}
    </div>
  `;

  $('btnActInvestigate').onclick = () => sendCommand('perform_action', { investigator_id: myInvId, action: 'investigate' });
  $('btnActResource').onclick = () => { soundEngine.playTokenClink(); sendCommand('perform_action', { investigator_id: myInvId, action: 'gain_resource' }); };
  $('btnActDraw').onclick = () => { soundEngine.playCardSlide(); sendCommand('perform_action', { investigator_id: myInvId, action: 'draw_card' }); };
  $('btnEndTurn').onclick = () => sendCommand('end_turn', { investigator_id: myInvId });
  if ($('btnActInvAbility') && myAbility) {
    $('btnActInvAbility').onclick = () => sendCommand('perform_action', { investigator_id: myInvId, action: 'activate_ability', source_instance_id: myInvId, ability_id: myAbility.ability_id });
  }
  $('actionPanel').querySelectorAll('[data-quick-move]').forEach((b) => {
    b.onclick = () => {
      soundEngine.playPawnMove();
      sendCommand('perform_action', { investigator_id: myInvId, action: 'move', target_node_id: b.dataset.quickMove });
    };
  });
  $('actionPanel').querySelectorAll('[data-quick-loc-ab]').forEach((b) => {
    b.onclick = () => sendCommand('perform_action', { investigator_id: myInvId, action: 'activate_ability', source_instance_id: b.dataset.src, ability_id: b.dataset.quickLocAb });
  });
}

function renderEventLog(view) {
  const events = [...(view.events || [])].reverse();
  $('eventLogList').innerHTML = events.map((ev) => `
    <div class="event-entry">
      <div style="color:var(--brass-bright);font-weight:700;">#${ev.view_cursor} ${ev.type}</div>
      <div style="color:var(--text-dim);word-break:break-word;">${JSON.stringify(ev.payload)}</div>
    </div>
  `).join('');
}

// ---- Modals & Physical Skill Test Tray ----
function closeModal() {
  $('modalBackdrop').style.display = 'none';
  $('modalBackdrop').classList.remove('skill-test-mode');
}

function openModal(html, { skillTestMode = false } = {}) {
  $('modalBox').innerHTML = html;
  $('modalBackdrop').classList.toggle('skill-test-mode', skillTestMode);
  $('modalBackdrop').style.display = 'grid';
}

function renderPendingChoiceOrResolution(view) {
  if (view.status === 'completed' && view.resolution) {
    renderResolutionModal(view);
    return;
  }
  const pc = view.pending_choice;
  if (!pc) { closeModal(); return; }
  if (pc.redacted) {
    openModal(`<h2 class="modal-title">다른 플레이어의 선택 대기 중...</h2><p class="modal-sub">대상 조사자(${pc.waiting_for?.join(', ')})의 입력을 기다리고 있습니다.</p>`);
    return;
  }
  if (pc.kind === 'mulligan') renderMulliganModal(view, pc);
  else if (pc.kind === 'choose_turn') renderChooseTurnModal(view, pc);
  else if (pc.kind === 'commit_cards') renderCommitCardsModal(view, pc);
  else if (pc.kind === 'assign_damage') renderAssignDamageModal(view, pc);
  else if (pc.kind === 'discard_hand') renderDiscardHandModal(view, pc);
}

function renderMulliganModal(view, pc) {
  const invId = pc.investigator_id;
  const hand = view.zones[`hand:${invId}`] || [];
  state.modalPickIds = new Set();

  const renderInner = () => {
    openModal(`
      <h2 class="modal-title">🃏 초기 손패 멀리건 — ${getCardName(view.investigators[invId].investigator_ref.id)}</h2>
      <p class="modal-sub">덱으로 되돌리고 새로 뽑고 싶은 카드를 클릭해 선택하세요.</p>
      <div class="modal-card-strip">
        ${hand.map((cid) => {
          const def = getCardDef(view.card_instances[cid].definition_ref.id);
          const picked = state.modalPickIds.has(cid);
          return renderPhysicalCardHtml(def, {
            extraClass: picked ? 'picked' : '',
            dataAttr: `data-pick="${cid}"`,
            footerHtml: `<span style="font-size:10px;font-weight:700;color:${picked ? '#116b58' : '#6e5529'};width:100%;text-align:center;">${picked ? '✓ 교체 선택됨' : '클릭하여 교체'}</span>`,
          });
        }).join('')}
      </div>
      <div class="btn-row" style="margin-top:10px;">
        <button class="btn btn-primary btn-lg" id="btnConfirmMulligan">선택한 ${state.modalPickIds.size}장 교체하고 테이블 시작</button>
        <button class="btn btn-outline" id="btnSkipMulligan">그대로 시작</button>
      </div>
    `);
    $('modalBox').querySelectorAll('[data-pick]').forEach((el) => {
      el.onclick = () => {
        soundEngine.playCardSlide();
        const id = el.dataset.pick;
        if (state.modalPickIds.has(id)) state.modalPickIds.delete(id);
        else state.modalPickIds.add(id);
        renderInner();
      };
    });
    $('btnConfirmMulligan').onclick = () => { soundEngine.playCardFlip(); sendCommand('respond_choice', { choice_id: pc.choice_id, discard_instance_ids: [...state.modalPickIds] }); };
    $('btnSkipMulligan').onclick = () => { soundEngine.playCardSlide(); sendCommand('respond_choice', { choice_id: pc.choice_id, discard_instance_ids: [] }); };
  };
  renderInner();
}

function renderChooseTurnModal(view, pc) {
  openModal(`
    <h2 class="modal-title">🧭 조사 단계 — 차례 순서 선택</h2>
    <p class="modal-sub">이번 라운드에 먼저 행동할 조사자를 선택하세요.</p>
    <div class="btn-row">
      ${pc.eligible_investigators.map((id) => {
        const inv = view.investigators[id];
        return `<button class="btn btn-primary btn-lg" data-turn-pick="${id}">${inv.is_bot ? '🤖 ' : '🕵️ '}${getCardName(inv.investigator_ref.id)}</button>`;
      }).join('')}
    </div>
  `);
  $('modalBox').querySelectorAll('[data-turn-pick]').forEach((b) => {
    b.onclick = () => { soundEngine.playTokenClink(); sendCommand('choose_turn', { investigator_id: b.dataset.turnPick }); };
  });
}

function renderCommitCardsModal(view, pc) {
  const test = view.active_test;
  const stat = pc.stat;
  const myInvId = getMyInvestigatorId(view);
  const myHand = Array.isArray(view.zones[`hand:${myInvId}`]) ? view.zones[`hand:${myInvId}`] : [];
  const eligibleCards = [];

  for (const cid of myHand) {
    const ci = view.card_instances[cid];
    if (!ci) continue;
    const def = getCardDef(ci.definition_ref.id);
    const face = def.faces[0];
    const icons = (face.skill_icons?.[stat] || 0) + (face.skill_icons?.wild || 0);
    if (icons > 0) eligibleCards.push({ cid, def, icons });
  }

  const alreadyIcons = (test?.committed || []).reduce((s, c) => s + c.icons, 0);
  const isSupport = myInvId !== pc.primary_investigator;
  const canCommitMore = pc.eligible_investigators.includes(myInvId) && (!isSupport || (test?.committed || []).filter((c) => c.owner_id === myInvId).length < 1);

  // Use docked skill-test-mode so the 3D mahogany table & velvet chaos bag remain visible behind!
  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <h2 class="modal-title" style="margin:0;">🎲 능력 테스트 — ${STAT_ICONS[stat]} ${STAT_LABELS[stat]} 판정</h2>
      <button class="btn btn-primary btn-lg" id="btnRevealToken">🎲 혼돈 주머니에서 토큰 뽑기!</button>
    </div>
    <p class="modal-sub" style="margin-top:6px;">
      수행자: <strong>${getCardName(view.investigators[pc.primary_investigator].investigator_ref.id)}</strong> ·
      일치하는 아이콘(${STAT_LABELS[stat]}/만능) 카드를 클릭해 투입한 뒤 혼돈 토큰을 뽑으세요.
    </p>
    <div class="test-equation">
      <span class="eq-skill">${STAT_ICONS[stat]} ${STAT_LABELS[stat]} ${pc.base_skill + alreadyIcons}</span>
      <span>vs</span>
      <span class="eq-diff">난이도 ${pc.difficulty}</span>
    </div>
    ${test?.committed?.length ? `
      <div style="margin-bottom:8px;font-size:12px;color:var(--teal);font-weight:700;">
        ✓ 투입됨: ${test.committed.map((c) => `${getCardName(c.card_id)} (+${c.icons})`).join(', ')}
      </div>
    ` : ''}
    ${canCommitMore && eligibleCards.length ? `
      <div class="modal-card-strip">
        ${eligibleCards.map(({ cid, def, icons }) =>
          renderPhysicalCardHtml(def, {
            extraClass: 'playable',
            dataAttr: `data-commit-cid="${cid}"`,
            footerHtml: `<span style="font-size:10px;font-weight:800;color:#116b58;width:100%;text-align:center;">+ ${icons} 아이콘 투입</span>`,
          })
        ).join('')}
      </div>
    ` : `<div class="empty-hint">투입 가능한 일치 아이콘 카드가 없습니다. 바로 혼돈 토큰을 뽑으세요!</div>`}
  `, { skillTestMode: true });

  $('modalBox').querySelectorAll('[data-commit-cid]').forEach((el) => {
    el.onclick = () => {
      soundEngine.playCardSlide();
      sendCommand('commit_card', { choice_id: pc.choice_id, investigator_id: myInvId, card_instance_id: el.dataset.commitCid });
    };
  });
  $('btnRevealToken').onclick = () => {
    sendCommand('respond_choice', { choice_id: pc.choice_id, commits: [] });
  };
}

function renderAssignDamageModal(view, pc) {
  const invId = pc.investigator_id;
  const allocs = {};
  let remD = pc.damage;
  let remH = pc.horror;
  for (const a of pc.assets) {
    const d = Math.min(remD, a.remaining_health);
    const h = Math.min(remH, a.remaining_sanity);
    allocs[a.instance_id] = { damage: d, horror: h, maxD: a.remaining_health, maxH: a.remaining_sanity };
    remD -= d; remH -= h;
  }
  allocs[invId] = { damage: remD, horror: remH, maxD: pc.damage, maxH: pc.horror };
  state.damageAllocs = allocs;

  const renderInner = () => {
    const sumD = Object.values(state.damageAllocs).reduce((s, x) => s + x.damage, 0);
    const sumH = Object.values(state.damageAllocs).reduce((s, x) => s + x.horror, 0);
    const valid = sumD === pc.damage && sumH === pc.horror;
    const rows = [
      { id: invId, label: `🕵️ ${getCardName(view.investigators[invId].investigator_ref.id)} (본인)`, sub: '직접 수용' },
      ...pc.assets.map((a) => ({ id: a.instance_id, label: `🛡 ${getCardName(a.card_id)}`, sub: `잔여 ❤️${a.remaining_health} / 💠${a.remaining_sanity}` })),
    ];

    openModal(`
      <h2 class="modal-title">🩸 피해 / 공포 토큰 분배</h2>
      <p class="modal-sub">총 <strong>피해 ${pc.damage}</strong>, <strong>공포 ${pc.horror}</strong>를 조사자와 자산에 분배하세요. (현재: ❤️${sumD}/${pc.damage}, 💠${sumH}/${pc.horror})</p>
      ${rows.map((r) => {
        const cur = state.damageAllocs[r.id];
        return `
          <div class="alloc-row">
            <div><strong>${r.label}</strong><div style="font-size:11px;color:var(--text-dim);">${r.sub}</div></div>
            <div class="alloc-controls">
              ${pc.damage > 0 ? `<span>❤️</span><button class="btn btn-ghost btn-xs" data-adj="${r.id}:damage:-1">-</button><strong>${cur.damage}</strong><button class="btn btn-ghost btn-xs" data-adj="${r.id}:damage:1">+</button>` : ''}
              ${pc.horror > 0 ? `<span>💠</span><button class="btn btn-ghost btn-xs" data-adj="${r.id}:horror:-1">-</button><strong>${cur.horror}</strong><button class="btn btn-ghost btn-xs" data-adj="${r.id}:horror:1">+</button>` : ''}
            </div>
          </div>
        `;
      }).join('')}
      <button class="btn btn-primary btn-lg" id="btnConfirmDamage" style="margin-top:10px;" ${valid ? '' : 'disabled'}>분배 확정</button>
    `);

    $('modalBox').querySelectorAll('[data-adj]').forEach((btn) => {
      btn.onclick = () => {
        soundEngine.playTokenClink();
        const [tid, field, deltaStr] = btn.dataset.adj.split(':');
        const cur = state.damageAllocs[tid];
        const max = field === 'damage' ? cur.maxD : cur.maxH;
        cur[field] = Math.max(0, Math.min(max, cur[field] + Number(deltaStr)));
        renderInner();
      };
    });
    $('btnConfirmDamage').onclick = () => {
      const allocations = Object.entries(state.damageAllocs).map(([target_id, v]) => ({ target_id, damage: v.damage, horror: v.horror }));
      sendCommand('respond_choice', { choice_id: pc.choice_id, allocations });
    };
  };
  renderInner();
}

function renderDiscardHandModal(view, pc) {
  const invId = pc.investigator_id;
  const hand = view.zones[`hand:${invId}`] || [];
  state.modalPickIds = new Set();

  const renderInner = () => {
    openModal(`
      <h2 class="modal-title">정리 단계 — 손패 제한 초과</h2>
      <p class="modal-sub">버릴 카드 <strong>${pc.min}장</strong>을 선택하세요 (${state.modalPickIds.size}/${pc.min}).</p>
      <div class="modal-card-strip">
        ${hand.map((cid) => {
          const def = getCardDef(view.card_instances[cid].definition_ref.id);
          const picked = state.modalPickIds.has(cid);
          return renderPhysicalCardHtml(def, { extraClass: picked ? 'picked' : '', dataAttr: `data-dpick="${cid}"` });
        }).join('')}
      </div>
      <button class="btn btn-primary" id="btnConfirmDiscard" ${state.modalPickIds.size === pc.min ? '' : 'disabled'}>선택한 카드 버리기</button>
    `);
    $('modalBox').querySelectorAll('[data-dpick]').forEach((el) => {
      el.onclick = () => {
        const id = el.dataset.dpick;
        if (state.modalPickIds.has(id)) state.modalPickIds.delete(id);
        else if (state.modalPickIds.size < pc.min) state.modalPickIds.add(id);
        renderInner();
      };
    });
    $('btnConfirmDiscard').onclick = () => sendCommand('respond_choice', { choice_id: pc.choice_id, discard_instance_ids: [...state.modalPickIds] });
  };
  renderInner();
}

async function renderResolutionModal(view) {
  const resId = view.resolution.resolution_id;
  const scLoc = getLocale('demo.scenario.station');
  const resText = scLoc.resolutions?.[resId] || { title: `결말: ${resId}`, text: '' };
  let result = null;
  try { result = (await api(`/sessions/${state.sessionId}/result`)).result; } catch { /* ignore */ }

  openModal(`
    <h2 class="modal-title">✦ ${resText.title}</h2>
    <p class="modal-sub">${resText.text}</p>
    ${result ? `
      <div class="panel" style="margin-bottom:14px;">
        <div><strong>획득 경험치(XP):</strong> 승점 ${result.victory_xp} + 결말 보너스 ${result.resolution_xp_bonus} = <strong style="color:var(--brass-bright);">${result.victory_xp + result.resolution_xp_bonus} XP</strong></div>
        <div style="margin-top:6px;font-size:12px;color:var(--text-dim);">
          ${result.participant_results.map((pr) => `${getCardName(view.investigators[pr.investigator_id].investigator_ref.id)}: ${pr.status} (육체 트라우마 +${pr.trauma_delta.physical}, 정신 트라우마 +${pr.trauma_delta.mental})`).join('<br/>')}
        </div>
      </div>
    ` : ''}
    <div class="btn-row">
      ${state.campaignId
        ? `<button class="btn btn-primary btn-lg" id="btnApplyCampaignRes">캠페인 일지 기록 & XP 덱 업그레이드 →</button>`
        : `<button class="btn btn-primary btn-lg" id="btnResToLobby">로비로 돌아가기</button>`}
    </div>
  `);

  if ($('btnApplyCampaignRes')) {
    $('btnApplyCampaignRes').onclick = async () => {
      try {
        await api(`/campaigns/${state.campaignId}/apply-result`, { method: 'POST', body: { session_id: state.sessionId } });
        closeModal();
        await openCampaignHub(state.campaignId);
      } catch (err) { showToast(err.message, 'error'); }
    };
  }
  if ($('btnResToLobby')) {
    $('btnResToLobby').onclick = () => { closeModal(); showView('lobby'); refreshSavedList(); };
  }
}

// ---- Campaign Journal & XP Upgrade ----
async function openCampaignHub(campaignId) {
  state.campaignId = campaignId;
  try {
    const data = await api(`/campaigns/${campaignId}`);
    state.campaignData = data.campaign;
    state.campaignDecks = data.decks;
    showView('campaign');
    renderCampaignHub();
  } catch (err) { showToast(`캠페인 로드 실패: ${err.message}`, 'error'); }
}

function renderCampaignHub() {
  const cp = state.campaignData;
  const cpDef = (state.content?.campaigns || []).find((c) => c.id === cp.campaign_ref.id);
  const cpLoc = getLocale(cpDef?.text_key || 'demo.campaign.midnight_signal');

  $('campaignHeaderPanel').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <div class="hero-badge">CAMPAIGN JOURNAL · ${cp.status.toUpperCase()}</div>
        <h2 style="margin:0;color:var(--parchment);">${cpLoc.name}</h2>
        <div style="font-size:12px;color:var(--text-dim);margin-top:4px;">기록: ${Object.entries(cp.log).map(([k, v]) => `${k}=${v}`).join(' · ')}</div>
      </div>
      <div class="btn-row">
        ${cp.status === 'upgrade' ? `<button class="btn btn-primary btn-lg" id="btnFinishUpgrade">업그레이드 완료 → 다음 시나리오 준비</button>` : ''}
        ${cp.status === 'in_progress' && !cp.active_session_id ? `<button class="btn btn-primary btn-lg" id="btnLaunchNextScenario">▶ 다음 시나리오 착석</button>` : ''}
        ${cp.active_session_id ? `<button class="btn btn-secondary" id="btnRejoinActiveSess">진행 중 세션 복구</button>` : ''}
      </div>
    </div>
  `;

  if ($('btnFinishUpgrade')) {
    $('btnFinishUpgrade').onclick = async () => {
      try {
        await api(`/campaigns/${cp.campaign_instance_id}/advance-upgrade`, { method: 'POST', body: {} });
        await openCampaignHub(cp.campaign_instance_id);
        showToast('2부: 변이된 선로가 준비되었습니다!');
      } catch (err) { showToast(err.message, 'error'); }
    };
  }
  if ($('btnLaunchNextScenario')) {
    $('btnLaunchNextScenario').onclick = async () => {
      try {
        const res = await api(`/campaigns/${cp.campaign_instance_id}/start`, { method: 'POST', body: {} });
        enterSession(res.session_id, true);
      } catch (err) { showToast(err.message, 'error'); }
    };
  }
  if ($('btnRejoinActiveSess')) $('btnRejoinActiveSess').onclick = () => enterSession(cp.active_session_id, true);

  $('campaignGraphPanel').innerHTML = `
    <div class="panel-header"><h2>캠페인 경로</h2></div>
    ${(cpDef?.nodes || []).map((n) => {
      const nLoc = getLocale(n.text_key);
      const isCur = n.node_id === cp.current_node_id;
      return `<div class="node-step ${isCur ? 'current' : ''}"><div style="display:flex;justify-content:space-between;"><strong>${isCur ? '▶ ' : ''}${nLoc.name || n.node_id}</strong><span class="badge">${n.kind}</span></div></div>`;
    }).join('')}
  `;

  const members = Object.values(cp.party);
  const targetMember = members.find((m) => !m.is_bot) || members[0];
  const availXp = targetMember.xp_earned - targetMember.xp_spent;
  const curDeck = state.campaignDecks[targetMember.investigator_id];
  const rules = getCardDef(targetMember.investigator_ref.id).deck_rules;

  const upgradeCards = (state.content?.cards || []).filter((c) => {
    if (!['asset', 'event', 'skill'].includes(c.card_type) || (c.subtypes || []).includes('signature')) return false;
    const f = c.faces[0];
    if ((f.level || 0) < 1) return false;
    return rules.options.some((opt) => (f.factions || []).some((fac) => opt.factions.includes(fac)) && f.level >= opt.min_level && f.level <= opt.max_level);
  });

  $('campaignUpgradePanel').innerHTML = `
    <div class="panel-header">
      <h2>XP 덱 업그레이드 — ${getCardName(targetMember.investigator_ref.id)}</h2>
      <span class="badge">사용 가능 XP: ${availXp}</span>
    </div>
    <div class="upgrade-catalog">
      ${upgradeCards.map((c) => {
        const f = c.faces[0];
        const canBuy = cp.status === 'upgrade' && availXp >= f.level;
        return renderPhysicalCardHtml(c, {
          footerHtml: `<button class="phys-play-btn" data-buy-card="${c.id}" ${canBuy ? '' : 'disabled'}>${canBuy ? `XP ${f.level} 업그레이드` : (cp.status !== 'upgrade' ? '정비 시 가능' : 'XP 부족')}</button>`,
        });
      }).join('')}
    </div>
  `;

  $('campaignUpgradePanel').querySelectorAll('[data-buy-card]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        const buyDef = getCardDef(btn.dataset.buyCard);
        const entries = JSON.parse(JSON.stringify(curDeck.entries));
        let removeIdx = entries.findIndex((e) => {
          const d = getCardDef(e.card_ref.id);
          return d && d.title_id === buyDef.title_id && d.id !== buyDef.id && e.quantity > 0;
        });
        if (removeIdx < 0) {
          removeIdx = entries.findIndex((e) => {
            const d = getCardDef(e.card_ref.id);
            return d && !(d.subtypes || []).includes('signature') && !(d.subtypes || []).includes('weakness') && (d.faces[0].level || 0) === 0 && e.quantity > 0;
          });
        }
        if (removeIdx < 0) throw new Error('교체할 레벨 0 카드가 없습니다.');
        entries[removeIdx].quantity -= 1;
        if (entries[removeIdx].quantity <= 0) entries.splice(removeIdx, 1);
        const existing = entries.find((e) => e.card_ref.id === buyDef.id);
        if (existing) existing.quantity += 1;
        else entries.push({ card_ref: { id: buyDef.id, revision: buyDef.revision }, quantity: 1, acquisition: 'upgrade' });

        await api(`/campaigns/${cp.campaign_instance_id}/upgrade`, { method: 'POST', body: { investigator_id: targetMember.investigator_id, after_entries: entries } });
        soundEngine.playTokenClink();
        showToast(`${getCardName(buyDef.id)} 업그레이드 완료!`);
        await openCampaignHub(cp.campaign_instance_id);
      } catch (err) { showToast(err.message, 'error'); }
    };
  });
}

function openChaosBagModal() {
  if (!state.view) return;
  const counts = {};
  for (const t of state.view.chaos_bag_summary || []) {
    const k = formatToken(t);
    counts[k] = (counts[k] || 0) + 1;
  }
  const refDef = getCardDef('demo:card:station_reference');
  const refFace = refDef?.faces.find((f) => f.face_id === (state.view.difficulty === 'hard' ? 'hard' : 'standard'));
  openModal(`
    <h2 class="modal-title">🎲 벨벳 혼돈 주머니 (${state.view.chaos_bag_summary?.length || 0}개 토큰)</h2>
    <p class="modal-sub">현재 난이도: <strong>${state.view.difficulty}</strong></p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      ${Object.entries(counts).map(([k, v]) => `<span class="badge" style="font-size:13px;padding:4px 10px;">${k} ×${v}</span>`).join('')}
    </div>
    ${refFace ? `
      <div class="panel" style="margin-bottom:14px;font-size:12px;">
        <strong>시나리오 참조 기호 효과:</strong><br/>
        ${Object.values(refFace.token_effects || {}).map((e) => `• ${state.locales[e.label_key] || e.label_key}`).join('<br/>')}
      </div>
    ` : ''}
    <button class="btn btn-primary" id="btnCloseSimpleModal">닫기</button>
  `);
  $('btnCloseSimpleModal').onclick = () => {
    closeModal();
    if (state.view?.pending_choice) renderPendingChoiceOrResolution(state.view);
  };
}

// ---- Global Event Wiring ----
$('segMode').querySelectorAll('.seg-btn').forEach((btn) => {
  btn.onclick = () => {
    $('segMode').querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.selectedMode = btn.dataset.value;
    $('rowRoute').style.display = state.selectedMode === 'standalone' ? '' : 'none';
  };
});

document.querySelectorAll('.cam-btn').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.cam-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.tabletop?.setCameraPreset(btn.dataset.cam);
  };
});

$('btnToggleSound').onclick = () => {
  const muted = soundEngine.toggleMute();
  $('btnToggleSound').innerHTML = muted
    ? '<span class="ico">🔇</span><span class="lbl"> 음소거</span>'
    : '<span class="ico">🔊</span><span class="lbl"> 효과음</span>';
};
$('btnToggleAmbience').onclick = () => {
  const on = soundEngine.toggleAmbience();
  $('btnToggleAmbience').textContent = on ? '🌧 앰비언스 ON' : '🌧 앰비언스';
};

// Mobile camera preset cycler & thumb tab bar
const CAM_ORDER = ['overview', 'focus_map', 'dramatic'];
$('btnMobileCamCycle').onclick = () => {
  state.camCycleIndex = (state.camCycleIndex + 1) % CAM_ORDER.length;
  const preset = CAM_ORDER[state.camCycleIndex];
  state.tabletop?.setCameraPreset(preset);
  const names = { overview: '전체 테이블', focus_map: '지도 집중', dramatic: '시네마틱' };
  showToast(`🎥 시점: ${names[preset]}`);
};

$('mobileDeskNav').querySelectorAll('.mtab-btn').forEach((btn) => {
  btn.onclick = () => {
    const desk = $('playerDesk');
    const tab = btn.dataset.mtab;
    const isSame = desk.dataset.mobileTab === tab && !desk.classList.contains('collapsed');
    $('mobileDeskNav').querySelectorAll('.mtab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    desk.dataset.mobileTab = tab;
    if (isSame) {
      desk.classList.add('collapsed');
      $('btnCollapseDesk').textContent = '⌃';
    } else {
      desk.classList.remove('collapsed');
      $('btnCollapseDesk').textContent = '⌄';
    }
  };
});

$('btnCollapseDesk').onclick = () => {
  const desk = $('playerDesk');
  const collapsed = desk.classList.toggle('collapsed');
  $('btnCollapseDesk').textContent = collapsed ? '⌃' : '⌄';
};

$('btnStartGame').onclick = async () => {
  try {
    soundEngine.playCardFlip();
    const difficulty = $('selDifficulty').value;
    const rules_profile = $('selProfile').value;
    const addAi = $('chkAddAiAlly').checked;
    const party = [{ investigator_id: 'i_001', investigator_ref: { id: state.selectedInvId, revision: '1.0.0' }, owner_player_id: state.playerId, is_bot: false }];
    if (addAi) {
      const otherInv = ['demo:card:warden', 'demo:card:researcher', 'demo:card:occultist'].find((id) => id !== state.selectedInvId);
      party.push({ investigator_id: 'i_002', investigator_ref: { id: otherInv, revision: '1.0.0' }, owner_player_id: 'ai_ally', is_bot: true });
    }
    if (state.selectedMode === 'campaign') {
      const cpRes = await api('/campaigns', { method: 'POST', body: { party, difficulty, rules_profile } });
      const cpId = cpRes.campaign.campaign_instance_id;
      const startRes = await api(`/campaigns/${cpId}/start`, { method: 'POST', body: {} });
      state.campaignId = cpId;
      enterSession(startRes.session_id, false);
    } else {
      const startRes = await api('/sessions/standalone', {
        method: 'POST',
        body: { scenario_ref: { id: 'demo:scenario:station', revision: '1.0.0' }, difficulty, parameters: { route: $('selRoute').value }, party, rules_profile },
      });
      state.campaignId = null;
      enterSession(startRes.session_id, false);
    }
  } catch (err) { showToast(`시작 실패: ${err.message}`, 'error'); }
};

$('btnCreateRoom').onclick = async () => {
  try {
    const res = await api('/rooms', {
      method: 'POST',
      body: { player_id: state.playerId, player_name: $('inpPlayerName').value.trim() || '조사자 1', investigator_id_ref: state.selectedInvId, mode: state.selectedMode, difficulty: $('selDifficulty').value, rules_profile: $('selProfile').value, route: $('selRoute').value },
    });
    state.activeRoom = res.room;
    renderRoomBox();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'subscribe_room', room_code: res.room.code }));
    showToast(`방 ${res.room.code} 생성 완료!`);
  } catch (err) { showToast(err.message, 'error'); }
};

$('btnJoinRoom').onclick = async () => {
  const code = $('inpRoomCode').value.trim().toUpperCase();
  if (!code) return showToast('방 코드를 입력하세요.', 'error');
  try {
    const res = await api(`/rooms/${code}/join`, {
      method: 'POST',
      body: { player_id: state.playerId, player_name: $('inpPlayerName').value.trim() || '조사자', investigator_id_ref: state.selectedInvId },
    });
    state.activeRoom = res.room;
    renderRoomBox();
    if (state.ws && state.ws.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify({ type: 'subscribe_room', room_code: code }));
    showToast(`방 ${code} 참가 완료!`);
  } catch (err) { showToast(err.message, 'error'); }
};

$('btnRefreshSaves').onclick = refreshSavedList;
$('btnBackToLobby').onclick = () => { closeModal(); showView('lobby'); refreshSavedList(); };
$('btnHomeLogo').onclick = () => { closeModal(); showView('lobby'); refreshSavedList(); };
$('btnEventLog').onclick = () => { $('eventLogDrawer').style.display = $('eventLogDrawer').style.display === 'none' ? 'flex' : 'none'; };
$('btnCloseDrawer').onclick = () => { $('eventLogDrawer').style.display = 'none'; };
$('btnChaosBag').onclick = () => { soundEngine.playBagShake(); openChaosBagModal(); };

$('btnCardCodex').onclick = () => {
  const playerCards = (state.content?.cards || []).filter((c) => ['asset', 'event', 'skill'].includes(c.card_type));
  openModal(`
    <h2 class="modal-title">📖 물리 카드 도감 (${playerCards.length}종)</h2>
    <div class="upgrade-catalog" style="margin-bottom:14px;">
      ${playerCards.map((c) => renderPhysicalCardHtml(c)).join('')}
    </div>
    <button class="btn btn-primary" id="btnCloseCodex">닫기</button>
  `);
  $('btnCloseCodex').onclick = () => { closeModal(); if (state.view?.pending_choice) renderPendingChoiceOrResolution(state.view); };
};

$('btnRulesHelp').onclick = () => {
  openModal(`
    <h2 class="modal-title">📜 3D 테이블탑 조작 및 규칙 가이드</h2>
    <div style="font-size:13px;line-height:1.65;color:var(--text-dim);margin-bottom:14px;">
      <p><strong style="color:var(--brass-bright);">🖱 3D 테이블 조작:</strong> 마우스 드래그로 테이블 시점을 회전하고, 휠로 확대/축소하세요. 테이블 위의 3D 장소 카드·적 카드·주요목적·벨벳 혼돈 주머니를 직접 클릭해 행동할 수 있습니다.</p>
      <p><strong style="color:var(--brass-bright);">🃏 손패 부채꼴:</strong> 하단 카드에 마우스를 올리면 확대되며, 플레이 버튼으로 자산/이벤트를 내려놓을 수 있습니다.</p>
      <p><strong style="color:var(--brass-bright);">🎲 능력 테스트:</strong> 조사·전투·회피 시 카드를 투입한 뒤 혼돈 토큰을 뽑으면, 3D 벨벳 주머니에서 금속 혼돈 토큰이 실제로 날아와 테이블에 착지합니다!</p>
    </div>
    <button class="btn btn-primary" id="btnCloseRules">닫기</button>
  `);
  $('btnCloseRules').onclick = () => { closeModal(); if (state.view?.pending_choice) renderPendingChoiceOrResolution(state.view); };
};

init();
