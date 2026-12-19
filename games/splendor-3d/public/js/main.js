/**
 * Splendor 3D Tabletop Main Controller
 * Wires Lobby (Solo / Local Pass-and-Play / Online WebSocket), 3D Tabletop Scene,
 * Tactile UI HUD, Payment Gold-Substitution Modal, Return Tray, Noble Picker, AI Loop, and Audio.
 */

import { CARDS_BY_ID, COLORS, GEM_META, NOBLES_BY_ID, NOBLE_FLAVOR, TOKENS } from './data.js';
import {
  applyCommand,
  canAffordCard,
  computeCardNeed,
  computeDefaultPayment,
  createGame,
  emptyWallet,
  getPlayerView,
  getTokenTotal,
  RuleError,
} from './engine.js';
import { chooseAICommand } from './ai.js';
import { sfx } from './audio.js';
import { getCardBackDataUrl, getCardDataUrl, getNobleDataUrl } from './textures.js';
import { SplendorScene3D } from './scene3d.js';
import { MultiplayerClient } from './network.js';

const $ = (id) => document.getElementById(id);

class SplendorApp {
  constructor() {
    this.mode = 'solo'; // 'solo' | 'local' | 'online'
    this.localState = null; // Full GameState for solo / local
    this.currentView = null; // Sanitized PlayerView currently rendered
    this.viewerId = null; // Player ID of human viewer (in online/solo; rotates in local)
    this.lastSoloConfig = null;
    this.lastLocalConfig = null;
    this.localPrivacyEnabled = false;
    this.privacyLocked = false;

    this.selectedTokens = []; // Pending gem selections in hand
    this.inspectedCard = null; // { source: 'market'|'reserved', cardId, tier, slot }
    this.customPayment = null; // Editable Wallet inside Card Modal
    this.returnDraft = emptyWallet();

    this.aiTimer = null;
    this.toastTimer = null;
    this.chatMessages = [];

    this.net = new MultiplayerClient({
      onRoomUpdate: (room, myId) => this._renderOnlineRoom(room, myId),
      onGameState: (view, events) => this._onOnlineGameState(view, events),
      onChat: (msg) => this._appendChatMessage(msg.senderId, msg.senderName, msg.text),
      onEmoji: (msg) => this._spawnFlyingEmoji(msg.emoji, msg.senderName),
      onError: (msg) => this.showToast(msg, true),
      onClose: () => {
        if (this.mode === 'online' && !this.currentView) {
          this.showToast('서버 연결이 종료되었습니다.', true);
        }
      },
    });

    // Boot 3D Scene immediately so Lobby floats over a live lit Splendor table!
    this.scene3d = new SplendorScene3D($('canvas-container'), {
      onCardClick: (data) => this._handleCardClick(data),
      onDeckClick: (data) => this._handleDeckClick(data),
      onSupplyClick: (data) => this._handleSupplyClick(data.color),
      onNobleClick: (data) => this._handleNobleClick(data.nobleId),
      onHoverChange: (data, x, y) => this._handleHover(data, x, y),
    });

    // Render an attractive idle showcase table behind the lobby
    const demoState = createGame([
      { id: 'd1', name: 'A' },
      { id: 'd2', name: 'B' },
      { id: 'd3', name: 'C' },
      { id: 'd4', name: 'D' },
    ]);
    this.scene3d.syncState(getPlayerView(demoState, 'd1'), [], 'd1');

    this._bindLobbyUI();
    this._bindHUDUI();
    this._renderLocalNameInputs(2);
  }

  // ==================== LOBBY BINDINGS ====================
  _bindLobbyUI() {
    document.querySelectorAll('.mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.mode = btn.dataset.mode;
        $('panel-solo').classList.toggle('hidden', this.mode !== 'solo');
        $('panel-local').classList.toggle('hidden', this.mode !== 'local');
        $('panel-online').classList.toggle('hidden', this.mode !== 'online');
        sfx.hoverTick();
      });
    });

    const wirePills = (groupId, onChange) => {
      const group = $(groupId);
      group.querySelectorAll('.pill-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          group.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          sfx.hoverTick();
          onChange?.(btn.dataset.val);
        });
      });
    };

    wirePills('solo-count-pills');
    wirePills('solo-diff-pills');
    wirePills('local-count-pills', (val) => this._renderLocalNameInputs(Number(val)));

    $('btn-start-solo').addEventListener('click', () => this._startSolo());
    $('btn-start-local').addEventListener('click', () => this._startLocal());

    // Online controls
    $('btn-create-room').addEventListener('click', async () => {
      const name = $('online-name').value.trim() || '상인';
      const maxPlayers = Number($('online-max-players').value);
      try {
        if (!this.net.connected) await this.net.connect();
        this.net.createRoom(name, maxPlayers);
      } catch (e) {
        this.showToast(e.message, true);
      }
    });

    $('btn-join-room').addEventListener('click', async () => {
      const code = $('join-code-input').value.trim().toUpperCase();
      const name = $('online-name').value.trim() || '상인';
      if (code.length < 4) {
        this.showToast('4자리 방 코드를 입력하세요.', true);
        return;
      }
      try {
        if (!this.net.connected) await this.net.connect();
        this.net.joinRoom(code, name);
      } catch (e) {
        this.showToast(e.message, true);
      }
    });

    $('btn-copy-code').addEventListener('click', () => {
      const code = $('room-code-display').textContent;
      navigator.clipboard?.writeText(code).catch(() => {});
      this.showToast(`방 코드 ${code} 복사 완료!`);
    });

    $('btn-leave-room').addEventListener('click', () => {
      this.net.leaveRoom();
      $('online-room-view').classList.add('hidden');
      $('online-connect-view').classList.remove('hidden');
    });

    $('btn-add-ai').addEventListener('click', () => {
      this.net.addAI($('room-ai-level').value);
    });

    $('btn-start-online').addEventListener('click', () => {
      this.net.startGame('random');
    });
  }

  _renderLocalNameInputs(count) {
    const box = $('local-names-box');
    const defaults = ['메디치 상인', '베네치아 상인', '피렌체 상인', '제노바 상인'];
    box.innerHTML = `<label>플레이어 이름</label><div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">${Array.from(
      { length: count },
      (_, i) =>
        `<input class="local-name-in" type="text" value="${defaults[i]}" maxlength="14" placeholder="플레이어 ${
          i + 1
        }" />`
    ).join('')}</div>`;
  }

  _bindHUDUI() {
    document.querySelectorAll('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.scene3d.setCameraPreset(btn.dataset.cam);
        sfx.hoverTick();
      });
    });

    $('btn-sound').addEventListener('click', () => {
      const muted = sfx.toggleMute();
      $('btn-sound').textContent = muted ? '🔇' : '🔊';
    });

    $('btn-rules').addEventListener('click', () => $('rules-modal').classList.remove('hidden'));
    $('btn-close-rules').addEventListener('click', () => $('rules-modal').classList.add('hidden'));
    $('rules-modal').addEventListener('click', (e) => {
      if (e.target === $('rules-modal')) $('rules-modal').classList.add('hidden');
    });

    // Mobile Players & Chat Drawer
    const openDrawer = (tab = 'players') => {
      $('mobile-drawer-modal').classList.remove('hidden');
      const showPlayers = tab === 'players';
      $('mobile-drawer-players').classList.toggle('hidden', !showPlayers);
      $('mobile-drawer-chat').classList.toggle('hidden', showPlayers);
      $('tab-sheet-players').classList.toggle('btn-gold', showPlayers);
      $('tab-sheet-chat').classList.toggle('btn-gold', !showPlayers);
      sfx.hoverTick();
    };
    this._openMobileDrawer = openDrawer;
    $('btn-mobile-drawer').addEventListener('click', () => openDrawer('players'));
    $('tab-sheet-players').addEventListener('click', () => openDrawer('players'));
    $('tab-sheet-chat').addEventListener('click', () => openDrawer('chat'));
    $('btn-close-drawer').addEventListener('click', () => $('mobile-drawer-modal').classList.add('hidden'));
    $('mobile-drawer-modal').addEventListener('click', (e) => {
      if (e.target === $('mobile-drawer-modal')) $('mobile-drawer-modal').classList.add('hidden');
    });

    // Chat forms (Desktop + Mobile)
    const wireChatForm = (formId, inputId) => {
      $(formId).addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = $(inputId);
        const text = inp.value.trim();
        if (!text) return;
        inp.value = '';
        this._sendChatMessage(text);
      });
    };
    wireChatForm('chat-form-desktop', 'chat-input-desktop');
    wireChatForm('chat-form-mobile', 'chat-input-mobile');

    // Emoji launcher buttons (Desktop + Mobile)
    document.querySelectorAll('.emoji-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._sendEmojiReaction(btn.dataset.emoji);
      });
    });

    $('btn-back-lobby').addEventListener('click', () => this._returnToLobby());
    $('btn-victory-lobby').addEventListener('click', () => this._returnToLobby());
    $('btn-rematch').addEventListener('click', () => {
      $('victory-modal').classList.add('hidden');
      if (this.mode === 'solo' && this.lastSoloConfig) {
        this._launchLocalGame(this.lastSoloConfig.players, this.lastSoloConfig.firstIdx, false);
      } else if (this.mode === 'local' && this.lastLocalConfig) {
        this._launchLocalGame(this.lastLocalConfig.players, 0, this.lastLocalConfig.privacy);
      } else {
        this._returnToLobby();
      }
    });

    $('btn-confirm-gems').addEventListener('click', () => this._confirmSelectedGems());
    $('btn-clear-gems').addEventListener('click', () => {
      this.selectedTokens = [];
      this._refreshUI();
    });

    // Card modal buttons
    $('cm-close-btn').addEventListener('click', () => this._closeCardModal());
    $('card-modal').addEventListener('click', (e) => {
      if (e.target === $('card-modal')) this._closeCardModal();
    });
    $('cm-buy-btn').addEventListener('click', () => this._executeCardBuy());
    $('cm-reserve-btn').addEventListener('click', () => this._executeCardReserve());

    // Return tokens modal
    $('btn-confirm-return').addEventListener('click', () => this._executeReturnTokens());

    // Privacy curtain
    $('btn-privacy-ready').addEventListener('click', () => {
      this.privacyLocked = false;
      $('privacy-curtain').classList.add('hidden');
      this._refreshUI();
    });
  }

  // ==================== START GAME FLOWS ====================
  _startSolo() {
    const count = Number($('solo-count-pills').querySelector('.active').dataset.val);
    const diff = $('solo-diff-pills').querySelector('.active').dataset.val;
    const myName = $('solo-name').value.trim() || '나';
    const firstMode = $('solo-first').value;

    const aiNames = ['코시모 AI', '이사벨라 AI', '로렌초 AI'];
    const players = [{ id: 'human-1', name: myName, isAI: false }];
    for (let i = 1; i < count; i++) {
      players.push({ id: `ai-${i}`, name: aiNames[i - 1], isAI: true, aiLevel: diff });
    }
    const firstIdx = firstMode === 'self' ? 0 : Math.floor(Math.random() * count);
    this.mode = 'solo';
    this.lastSoloConfig = { players, firstIdx };
    this.viewerId = 'human-1';
    this._launchLocalGame(players, firstIdx, false);
  }

  _startLocal() {
    const inputs = [...document.querySelectorAll('.local-name-in')];
    const players = inputs.map((inp, idx) => ({
      id: `local-${idx + 1}`,
      name: inp.value.trim() || `플레이어 ${idx + 1}`,
      isAI: false,
    }));
    const privacy = $('local-privacy').value === 'on';
    const firstIdx = Math.floor(Math.random() * players.length);
    this.mode = 'local';
    this.lastLocalConfig = { players, privacy };
    this._launchLocalGame(players, firstIdx, privacy);
  }

  _launchLocalGame(players, firstIdx, privacy) {
    clearTimeout(this.aiTimer);
    this.localPrivacyEnabled = privacy;
    this.privacyLocked = false;
    this.localState = createGame(players, firstIdx);
    this.selectedTokens = [];
    this.chatMessages = [];
    this._renderChatMessages();
    this.viewerId = this.mode === 'solo' ? 'human-1' : this.localState.players[firstIdx].id;

    $('lobby-overlay').classList.add('hidden');
    $('hud-layer').classList.remove('hidden');
    $('victory-modal').classList.add('hidden');

    sfx.cardSlide();
    this.scene3d.setCameraPreset('tabletop');

    this._syncLocalView([]);
    this._maybeScheduleAI();
  }

  _returnToLobby() {
    clearTimeout(this.aiTimer);
    if (this.mode === 'online' && this.net.roomCode) {
      this.net.leaveRoom();
      $('online-room-view').classList.add('hidden');
      $('online-connect-view').classList.remove('hidden');
    }
    this.localState = null;
    this.currentView = null;
    this.selectedTokens = [];
    $('hud-layer').classList.add('hidden');
    $('victory-modal').classList.add('hidden');
    $('return-modal').classList.add('hidden');
    $('noble-modal').classList.add('hidden');
    $('card-modal').classList.add('hidden');
    $('mobile-drawer-modal').classList.add('hidden');
    $('privacy-curtain').classList.add('hidden');
    $('lobby-overlay').classList.remove('hidden');
  }

  // ==================== ONLINE ROOM UI ====================
  _renderOnlineRoom(room, myId) {
    $('online-connect-view').classList.add('hidden');
    $('online-room-view').classList.remove('hidden');
    $('room-code-display').textContent = room.code;

    const isHost = room.hostId === myId;
    const list = $('room-seat-list');
    list.innerHTML = room.seats
      .map((s) => {
        const tag = s.id === room.hostId ? '👑 방장' : s.isAI ? `🤖 AI (${s.aiLevel})` : '🧑 참가자';
        const rmBtn =
          isHost && s.isAI
            ? `<button class="btn btn-sm btn-danger rm-ai-btn" data-id="${s.id}">제거</button>`
            : '';
        return `<div class="seat-row"><span><b>${s.name}</b> <span style="color:var(--muted); font-size:12px;">${tag}</span></span>${rmBtn}</div>`;
      })
      .join('');

    list.querySelectorAll('.rm-ai-btn').forEach((b) => {
      b.addEventListener('click', () => this.net.removeAI(b.dataset.id));
    });

    $('room-host-controls').style.display = isHost ? 'flex' : 'none';
    $('btn-add-ai').disabled = room.seats.length >= room.maxPlayers;
    $('btn-start-online').disabled = room.seats.length < 2;
  }

  _onOnlineGameState(view, events) {
    this.mode = 'online';
    this.viewerId = this.net.playerId;
    if ($('hud-layer').classList.contains('hidden')) {
      $('lobby-overlay').classList.add('hidden');
      $('hud-layer').classList.remove('hidden');
      this.chatMessages = [];
      this._renderChatMessages();
      this.scene3d.setCameraPreset('tabletop');
    }
    this.currentView = view;
    this.selectedTokens = [];
    this._processEvents(events, view);
    this._refreshUI();
  }

  // ==================== COMMAND EXECUTION ====================
  _dispatchCommand(partialCmd) {
    if (!this.currentView) return;
    const activePlayer = this.currentView.players[this.currentView.currentPlayerIndex];
    const cmd = {
      ...partialCmd,
      playerId: activePlayer.id,
      version: this.currentView.version,
      commandId: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };

    if (this.mode === 'online') {
      this.net.sendCommand(cmd);
      return;
    }

    const prevPlayerId = activePlayer.id;
    try {
      const res = applyCommand(this.localState, cmd);
      this.selectedTokens = [];
      const nextActive = this.localState.players[this.localState.currentPlayerIndex];

      // In local pass-and-play, rotate viewer to the active player
      if (this.mode === 'local') {
        this.viewerId = nextActive.id;
        if (
          this.localPrivacyEnabled &&
          nextActive.id !== prevPlayerId &&
          this.localState.phase === 'ACTION'
        ) {
          this.privacyLocked = true;
          $('privacy-next-name').textContent = `${nextActive.name}님의 차례`;
          $('privacy-curtain').classList.remove('hidden');
        }
      }

      this._syncLocalView(res.events);
      this._maybeScheduleAI();
    } catch (err) {
      sfx.errorBuzz();
      this.showToast(err instanceof RuleError ? err.message : String(err), true);
    }
  }

  _syncLocalView(events) {
    this.currentView = getPlayerView(this.localState, this.viewerId);
    this._processEvents(events, this.currentView);
    this._refreshUI();
  }

  _maybeScheduleAI() {
    clearTimeout(this.aiTimer);
    if (this.mode !== 'solo' || !this.localState) return;
    if (this.localState.phase === 'FINISHED') return;

    const active = this.localState.players[this.localState.currentPlayerIndex];
    if (!active.isAI) return;

    this.aiTimer = setTimeout(() => {
      if (!this.localState || this.localState.phase === 'FINISHED') return;
      const aiView = getPlayerView(this.localState, active.id);
      const aiCmd = chooseAICommand(aiView, active.id, active.aiLevel);
      try {
        const res = applyCommand(this.localState, aiCmd);
        this._syncLocalView(res.events);
        this._maybeScheduleAI();
      } catch (e) {
        console.error('AI error:', e, aiCmd);
      }
    }, 820);
  }

  _isHumanInputAllowed() {
    if (!this.currentView || this.currentView.phase === 'FINISHED') return false;
    if (this.privacyLocked) return false;
    const active = this.currentView.players[this.currentView.currentPlayerIndex];
    if (active.isAI) return false;
    if (this.mode === 'online' && active.id !== this.viewerId) return false;
    return true;
  }

  // ==================== INTERACTIONS ====================
  _handleSupplyClick(color) {
    if (!this._isHumanInputAllowed() || this.currentView.phase !== 'ACTION') return;
    if (color === 'gold') {
      this.showToast('황금은 카드를 예약할 때만 획득할 수 있습니다.', true);
      sfx.errorBuzz();
      return;
    }
    const availCount = this.currentView.supply[color] || 0;
    if (availCount <= 0) {
      this.showToast(`${GEM_META[color].ko} 보석이 공급처에 없습니다.`, true);
      sfx.errorBuzz();
      return;
    }

    const sel = this.selectedTokens;
    const alreadyCount = sel.filter((c) => c === color).length;

    if (alreadyCount === 2) {
      // Unselect all of this color
      this.selectedTokens = sel.filter((c) => c !== color);
    } else if (alreadyCount === 1) {
      // If only this single color is picked and supply >= 4, allow picking 2nd of same color (TAKE_DOUBLE)!
      if (sel.length === 1 && availCount >= 4) {
        this.selectedTokens = [color, color];
      } else {
        // Otherwise deselect it
        this.selectedTokens = sel.filter((c) => c !== color);
      }
    } else {
      // Switching from double-pick to distinct
      if (sel.length === 2 && sel[0] === sel[1]) {
        this.selectedTokens = [sel[0], color];
      } else if (sel.length >= 3) {
        this.showToast('서로 다른 보석은 최대 3개까지 선택할 수 있습니다.', true);
        sfx.errorBuzz();
        return;
      } else {
        this.selectedTokens.push(color);
      }
    }

    sfx.chipClink();
    this._refreshUI();
  }

  _canConfirmSelectedGems() {
    if (!this._isHumanInputAllowed() || this.currentView.phase !== 'ACTION') return false;
    const sel = this.selectedTokens;
    if (sel.length === 0) return false;
    if (sel.length === 2 && sel[0] === sel[1]) {
      return (this.currentView.supply[sel[0]] || 0) >= 4;
    }
    const availableColors = COLORS.filter((c) => (this.currentView.supply[c] || 0) > 0);
    const required = Math.min(3, availableColors.length);
    return new Set(sel).size === sel.length && sel.length === required;
  }

  _confirmSelectedGems() {
    if (!this._canConfirmSelectedGems()) return;
    const sel = this.selectedTokens;
    if (sel.length === 2 && sel[0] === sel[1]) {
      this._dispatchCommand({ type: 'TAKE_DOUBLE', color: sel[0] });
    } else {
      this._dispatchCommand({ type: 'TAKE_DISTINCT', colors: [...sel] });
    }
  }

  _handleCardClick(data) {
    if (!this.currentView) return;
    this._openCardModal({ source: 'market', cardId: data.cardId, tier: data.tier, slot: data.slot });
  }

  _handleDeckClick(data) {
    if (!this._isHumanInputAllowed() || this.currentView.phase !== 'ACTION') return;
    const active = this.currentView.players[this.currentView.currentPlayerIndex];
    if (active.reservedCount >= 3) {
      this.showToast('예약 카드는 최대 3장까지만 보유할 수 있습니다.', true);
      sfx.errorBuzz();
      return;
    }
    const goldMsg = this.currentView.supply.gold > 0 ? ' (황금 1개 획득)' : ' (황금 소진)';
    if (confirm(`${data.tier}단계 더미 맨 위 카드를 비공개로 예약하시겠습니까?${goldMsg}`)) {
      this._dispatchCommand({ type: 'RESERVE_DECK', tier: data.tier });
    }
  }

  _handleNobleClick(nobleId) {
    if (!this._isHumanInputAllowed() || this.currentView.phase !== 'NOBLE') return;
    if (!this.currentView.eligibleNobles.includes(nobleId)) return;
    this._dispatchCommand({ type: 'CHOOSE_NOBLE', nobleId });
  }

  // ==================== CARD MODAL (WITH RULE 5.3 CUSTOM PAYMENT) ====================
  _openCardModal(info) {
    this.inspectedCard = info;
    const card = CARDS_BY_ID[info.cardId];
    const active = this.currentView.players[this.currentView.currentPlayerIndex];
    const viewer = this.currentView.players.find((p) => p.id === this.viewerId) || active;
    const canActNow = this._isHumanInputAllowed() && this.currentView.phase === 'ACTION';

    $('cm-img').src = getCardDataUrl(info.cardId);
    $('cm-title').textContent = `${card.tier}단계 개발 카드 · ${GEM_META[card.bonus].ko} 보너스`;
    $('cm-subtitle').textContent =
      card.points > 0
        ? `명성 +${card.points}점 · 구매 시 이후 모든 ${GEM_META[card.bonus].ko} 비용 영구 1 할인`
        : `영구 ${GEM_META[card.bonus].ko} 1 할인 엔진 카드`;

    const defPay = computeDefaultPayment(viewer, info.cardId);
    this.customPayment = defPay ? { ...defPay } : null;

    this._renderCardPaymentRows(viewer, info.cardId, canActNow);

    const buyBtn = $('cm-buy-btn');
    buyBtn.disabled = !(canActNow && this.customPayment !== null);
    buyBtn.textContent =
      this.customPayment && getTokenTotal(this.customPayment) === 0
        ? '💎 보너스 할인으로 무료 구매!'
        : '💎 이 카드 구매하기';

    const reserveBtn = $('cm-reserve-btn');
    if (info.source === 'market') {
      reserveBtn.classList.remove('hidden');
      const canRes = canActNow && viewer.reservedCount < 3;
      reserveBtn.disabled = !canRes;
      reserveBtn.textContent =
        this.currentView.supply.gold > 0
          ? `🔖 이 카드 예약하기 (+황금 1개)`
          : `🔖 이 카드 예약하기 (황금 소진)`;
    } else {
      reserveBtn.classList.add('hidden');
    }

    $('card-modal').classList.remove('hidden');
    sfx.hoverTick();
  }

  _renderCardPaymentRows(player, cardId, editable) {
    const need = computeCardNeed(player, cardId);
    const card = CARDS_BY_ID[cardId];
    const container = $('cm-payment-rows');
    const activeColors = COLORS.filter((c) => card.cost[c] > 0);

    container.innerHTML = activeColors
      .map((c) => {
        const meta = GEM_META[c];
        const raw = card.cost[c];
        const disc = Math.min(raw, player.bonuses[c]);
        const req = need[c];
        const payVal = this.customPayment ? this.customPayment[c] : Math.min(req, player.tokens[c]);
        const canMinus = editable && this.customPayment && payVal > 0 && this.customPayment.gold < player.tokens.gold;
        const canPlus =
          editable && this.customPayment && payVal < Math.min(req, player.tokens[c]) && this.customPayment.gold > 0;

        return `
          <div class="pay-row">
            <span>
              <span style="display:inline-block; width:12px; height:12px; border-radius:50%; background:${meta.hex}; border:1px solid #fff; vertical-align:middle; margin-right:6px;"></span>
              <b>${meta.ko}</b>
              <span style="color:var(--muted); font-size:12px;">(비용 ${raw}${disc > 0 ? ` - 할인 ${disc}` : ''} = 필요 ${req})</span>
            </span>
            <div class="pay-controls">
              ${
                this.customPayment && req > 0
                  ? `<button class="step-btn pay-minus" data-c="${c}" ${canMinus ? '' : 'disabled'}>−</button>
                     <span style="min-width:20px; text-align:center; font-weight:800;">${payVal}</span>
                     <button class="step-btn pay-plus" data-c="${c}" ${canPlus ? '' : 'disabled'}>+</button>`
                  : `<span style="color:${req === 0 ? '#4ade80' : '#f87171'}; font-weight:700;">${
                      req === 0 ? '무료' : `보유 ${player.tokens[c]}`
                    }</span>`
              }
            </div>
          </div>`;
      })
      .join('');

    if (this.customPayment) {
      const goldUsed = this.customPayment.gold;
      $('cm-gold-summary').innerHTML =
        goldUsed > 0
          ? `✨ 황금(와일드) 사용: <b>${goldUsed}개</b> / 보유 ${player.tokens.gold}개`
          : `✨ 황금 사용 없음 (보유 ${player.tokens.gold}개 · 위 − 버튼으로 황금 대체 가능)`;
    } else {
      $('cm-gold-summary').innerHTML = `<span style="color:#f87171;">보석 및 황금이 부족해 현재 구매할 수 없습니다.</span>`;
    }

    container.querySelectorAll('.pay-minus').forEach((b) => {
      b.addEventListener('click', () => {
        const c = b.dataset.c;
        this.customPayment[c] -= 1;
        this.customPayment.gold += 1;
        this._renderCardPaymentRows(player, cardId, editable);
      });
    });
    container.querySelectorAll('.pay-plus').forEach((b) => {
      b.addEventListener('click', () => {
        const c = b.dataset.c;
        this.customPayment[c] += 1;
        this.customPayment.gold -= 1;
        this._renderCardPaymentRows(player, cardId, editable);
      });
    });
  }

  _closeCardModal() {
    $('card-modal').classList.add('hidden');
    this.inspectedCard = null;
    this.customPayment = null;
  }

  _executeCardBuy() {
    if (!this.inspectedCard || !this.customPayment) return;
    const info = this.inspectedCard;
    const pay = { ...this.customPayment };
    this._closeCardModal();
    if (info.source === 'market') {
      this._dispatchCommand({ type: 'BUY_MARKET', tier: info.tier, slot: info.slot, payment: pay });
    } else {
      this._dispatchCommand({ type: 'BUY_RESERVED', cardId: info.cardId, payment: pay });
    }
  }

  _executeCardReserve() {
    if (!this.inspectedCard || this.inspectedCard.source !== 'market') return;
    const { tier, slot } = this.inspectedCard;
    this._closeCardModal();
    this._dispatchCommand({ type: 'RESERVE_MARKET', tier, slot });
  }

  // ==================== RETURN EXCESS TOKENS MODAL ====================
  _renderReturnModal() {
    const active = this.currentView.players[this.currentView.currentPlayerIndex];
    const total = getTokenTotal(active.tokens);
    const excess = total - 10;
    const selectedTotal = getTokenTotal(this.returnDraft);

    $('return-subtitle').innerHTML = `현재 <b>${total}개</b>를 보유 중입니다. 정확히 <b style="color:var(--gold-bright);">${excess}개</b>를 선택해 공급처로 반납하세요. (선택됨: ${selectedTotal} / ${excess})`;

    const rows = $('return-rows');
    rows.innerHTML = TOKENS.filter((t) => active.tokens[t] > 0)
      .map((t) => {
        const meta = GEM_META[t];
        const held = active.tokens[t];
        const cur = this.returnDraft[t];
        return `
          <div class="pay-row">
            <span>
              <span style="display:inline-block; width:13px; height:13px; border-radius:50%; background:${meta.hex}; border:1px solid #fff; vertical-align:middle; margin-right:7px;"></span>
              <b>${meta.ko}</b> <span style="color:var(--muted); font-size:12px;">(보유 ${held}개)</span>
            </span>
            <div class="pay-controls">
              <button class="step-btn ret-minus" data-t="${t}" ${cur > 0 ? '' : 'disabled'}>−</button>
              <span style="min-width:22px; text-align:center; font-weight:900;">${cur}</span>
              <button class="step-btn ret-plus" data-t="${t}" ${
                cur < held && selectedTotal < excess ? '' : 'disabled'
              }>+</button>
            </div>
          </div>`;
      })
      .join('');

    rows.querySelectorAll('.ret-minus').forEach((b) => {
      b.addEventListener('click', () => {
        this.returnDraft[b.dataset.t] -= 1;
        this._renderReturnModal();
      });
    });
    rows.querySelectorAll('.ret-plus').forEach((b) => {
      b.addEventListener('click', () => {
        this.returnDraft[b.dataset.t] += 1;
        this._renderReturnModal();
      });
    });

    $('btn-confirm-return').disabled = selectedTotal !== excess;
  }

  _executeReturnTokens() {
    const payload = { ...this.returnDraft };
    this.returnDraft = emptyWallet();
    $('return-modal').classList.add('hidden');
    this._dispatchCommand({ type: 'RETURN_TOKENS', tokens: payload });
  }

  // ==================== REFRESH HUD & 3D TABLE ====================
  _refreshUI() {
    if (!this.currentView) return;
    const view = this.currentView;
    const active = view.players[view.currentPlayerIndex];
    const viewer = view.players.find((p) => p.id === this.viewerId) || active;
    const humanTurn = this._isHumanInputAllowed();

    // Sync 3D Board
    this.scene3d.syncState(view, this.selectedTokens, this.viewerId);

    // Top bar
    $('hud-round').textContent = `라운드 ${view.round}`;
    if (view.phase === 'FINISHED') {
      $('hud-turn-text').textContent = '게임 종료';
    } else if (view.phase === 'RETURN') {
      $('hud-turn-text').textContent = `${active.name} · 초과 보석 반납 중`;
    } else if (view.phase === 'NOBLE') {
      $('hud-turn-text').textContent = `${active.name} · 귀족 선택 중`;
    } else {
      $('hud-turn-text').textContent = active.isAI ? `${active.name} 고민 중...` : `${active.name}님의 차례`;
    }
    $('hud-final-badge').classList.toggle('hidden', !view.finalRound);

    // Left Players Rail (Desktop) & Drawer (Mobile)
    const rail = $('players-rail');
    const playersHtml = view.players
      .map((p, idx) => {
        const isActive = idx === view.currentPlayerIndex && view.phase !== 'FINISHED';
        const isFirst = idx === view.firstPlayerIndex;
        const isSelf = p.id === viewer.id;
        const tokenSum = getTokenTotal(p.tokens);

        const colsHtml = TOKENS.map((t) => {
          const bCount = t === 'gold' ? null : p.bonuses[t];
          const tCount = p.tokens[t];
          return `
            <div class="mini-col">
              ${
                bCount !== null
                  ? `<div class="mini-bonus gem-${t} ${bCount === 0 ? 'mini-zero' : ''}" title="${GEM_META[t].ko} 영구 할인">${bCount}</div>`
                  : `<div style="height:22px; font-size:10px; color:var(--gold); display:flex; align-items:center;">★</div>`
              }
              <div class="mini-token gem-${t} ${tCount === 0 ? 'mini-zero' : ''}" title="${GEM_META[t].ko} 보유 토큰">${tCount}</div>
            </div>`;
        }).join('');

        return `
          <div class="glass-panel player-card ${isActive ? 'active-turn' : ''} ${isSelf ? 'is-self' : ''}">
            <div class="player-head">
              <div class="player-name">
                ${isFirst ? '<span class="first-badge">선</span>' : ''}
                <span>${p.name}</span>
              </div>
              <div>
                <div class="prestige-score">${p.prestige}</div>
                <div class="prestige-sub">명성 / 15</div>
              </div>
            </div>
            <div class="mini-matrix">${colsHtml}</div>
            <div class="player-foot">
              <span>카드 ${p.ownedCards.length} · 귀족 ${p.ownedNobles.length}</span>
              <span>예약 ${p.reservedCount}/3 · 칩 ${tokenSum}/10</span>
            </div>
          </div>`;
      })
      .join('');
    rail.innerHTML = playersHtml;
    $('mobile-drawer-players').innerHTML = playersHtml;

    // Mobile Compact Score Strip
    const strip = $('mobile-score-strip');
    strip.innerHTML = view.players
      .map((p, idx) => {
        const isActive = idx === view.currentPlayerIndex && view.phase !== 'FINISHED';
        const isFirst = idx === view.firstPlayerIndex;
        const isSelf = p.id === viewer.id;
        const tokenSum = getTokenTotal(p.tokens);
        return `
          <button class="score-chip-pill ${isActive ? 'active-turn' : ''} ${isSelf ? 'is-self' : ''}" type="button">
            ${isFirst ? '<span class="first-badge">선</span>' : ''}
            <span style="font-weight:700; color:var(--ivory);">${p.name}</span>
            <span class="sc-pts">★${p.prestige}</span>
            <span class="sc-meta">칩${tokenSum}/10</span>
          </button>`;
      })
      .join('');
    strip.querySelectorAll('.score-chip-pill').forEach((btn) => {
      btn.addEventListener('click', () => this._openMobileDrawer('players'));
    });

    // Bottom Dock: My Gem & Bonus Wallet (always visible on both PC and Mobile)
    const myTokenTotal = getTokenTotal(viewer.tokens);
    $('my-gems-label').textContent = `내 보석 현황 (카드 할인 / 보유 칩 ${myTokenTotal}/10)`;
    $('my-gem-status').innerHTML =
      TOKENS.map((t) => {
        const bCount = t === 'gold' ? null : viewer.bonuses[t];
        const tCount = viewer.tokens[t];
        return `
          <div class="my-gem-col" title="${GEM_META[t].ko} — ${
            bCount !== null ? `영구 할인 ${bCount}, ` : ''
          }보유 칩 ${tCount}">
            ${
              bCount !== null
                ? `<div class="my-gem-bonus gem-${t} ${bCount === 0 ? 'mini-zero' : ''}">${bCount}</div>`
                : `<div style="height:22px; font-size:11px; color:var(--gold); display:flex; align-items:center;">★</div>`
            }
            <div class="my-gem-token gem-${t} ${tCount === 0 ? 'mini-zero' : ''}">${tCount}</div>
          </div>`;
      }).join('') +
      `<div class="my-gem-cap" title="최대 보유 가능 보석 칩은 10개입니다">
         <span class="cap-num" style="color:${myTokenTotal >= 10 ? '#f87171' : 'var(--gold-bright)'};">${myTokenTotal}/10</span>
         <span class="cap-lbl">칩 합계</span>
       </div>`;

    // Selected 3D Gems Preview (selection happens exclusively via 3D chips on the table)
    const preview = $('selected-gems-preview');
    if (this.selectedTokens.length === 0) {
      preview.innerHTML = `<span class="selected-gems-empty">3D 보석 칩 클릭</span>`;
    } else {
      preview.innerHTML = this.selectedTokens
        .map(
          (c, i) =>
            `<button class="picked-gem-chip gem-${c}" data-idx="${i}" title="클릭하여 선택 취소">${GEM_META[c].short}</button>`
        )
        .join('');
      preview.querySelectorAll('.picked-gem-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          this.selectedTokens.splice(idx, 1);
          sfx.chipClink();
          this._refreshUI();
        });
      });
    }

    const canConfirm = this._canConfirmSelectedGems();
    $('btn-confirm-gems').disabled = !canConfirm;
    $('btn-clear-gems').disabled = this.selectedTokens.length === 0;

    if (this.selectedTokens.length === 2 && this.selectedTokens[0] === this.selectedTokens[1]) {
      $('btn-confirm-gems').textContent = `${GEM_META[this.selectedTokens[0]].ko} 2개 획득`;
    } else if (this.selectedTokens.length > 0) {
      $('btn-confirm-gems').textContent = `서로 다른 ${this.selectedTokens.length}색 획득`;
    } else {
      $('btn-confirm-gems').textContent = '보석 획득';
    }

    // Bottom Reserved Cards Rack (for viewer)
    const rack = $('reserved-rack');
    const canBuyNow = humanTurn && view.phase === 'ACTION';
    const slots = [0, 1, 2];
    rack.innerHTML = slots
      .map((i) => {
        const entry = viewer.reserved[i];
        if (!entry) return `<div class="reserved-empty">${i + 1}</div>`;
        const imgUrl = entry.cardId ? getCardDataUrl(entry.cardId) : getCardBackDataUrl(entry.tier);
        const afford = canBuyNow && entry.cardId && canAffordCard(viewer, entry.cardId);
        return `<div class="reserved-thumb ${afford ? 'affordable' : ''}" data-idx="${i}" style="background-image:url('${imgUrl}')"></div>`;
      })
      .join('');

    rack.querySelectorAll('.reserved-thumb').forEach((el) => {
      el.addEventListener('click', () => {
        $('hover-tooltip').classList.add('hidden');
        const entry = viewer.reserved[Number(el.dataset.idx)];
        if (entry?.cardId) {
          this._openCardModal({ source: 'reserved', cardId: entry.cardId, tier: entry.tier, slot: null });
        }
      });
      el.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const entry = viewer.reserved[Number(el.dataset.idx)];
        if (entry?.cardId) {
          this._handleHover(
            { kind: 'marketCard', cardId: entry.cardId, affordable: canAffordCard(viewer, entry.cardId) },
            e.clientX,
            e.clientY
          );
        }
      });
      el.addEventListener('pointerleave', () => {
        $('hover-tooltip').classList.add('hidden');
      });
    });

    // Phase-specific Modals
    if (view.phase === 'RETURN' && humanTurn) {
      if ($('return-modal').classList.contains('hidden')) {
        this.returnDraft = emptyWallet();
        $('return-modal').classList.remove('hidden');
      }
      this._renderReturnModal();
    } else {
      $('return-modal').classList.add('hidden');
    }

    if (view.phase === 'NOBLE' && humanTurn) {
      const box = $('noble-choices');
      box.innerHTML = view.eligibleNobles
        .map(
          (nid) => `
          <div class="noble-pick-card" data-nid="${nid}">
            <img src="${getNobleDataUrl(nid)}" alt="${NOBLE_FLAVOR[nid]?.title || nid}" />
          </div>`
        )
        .join('');
      box.querySelectorAll('.noble-pick-card').forEach((el) => {
        el.addEventListener('click', () => {
          $('noble-modal').classList.add('hidden');
          this._dispatchCommand({ type: 'CHOOSE_NOBLE', nobleId: el.dataset.nid });
        });
      });
      $('noble-modal').classList.remove('hidden');
    } else {
      $('noble-modal').classList.add('hidden');
    }

    if (view.phase === 'FINISHED') {
      this._showVictoryModal(view);
    }
  }

  _showVictoryModal(view) {
    const winners = view.rankings.filter((r) => r.isWinner);
    const headline =
      winners.length > 1
        ? `공동 우승: ${winners.map((w) => w.name).join(' & ')}`
        : `${winners[0].name} 승리!`;
    $('victory-headline').textContent = headline;
    $('victory-sub').textContent =
      winners.length > 1
        ? '명성 점수와 구매 카드 수가 모두 동일하여 2024 개정판 규칙에 따라 공동 승리했습니다!'
        : `총 ${view.round}라운드 만에 최고 명성 ${winners[0].prestige}점을 달성했습니다.`;

    $('victory-rankings').innerHTML = view.rankings
      .map(
        (r, idx) => `
        <div class="rank-row ${r.isWinner ? 'winner' : ''}">
          <span style="font-weight:900; color:var(--gold-bright);">${r.isWinner ? '👑' : idx + 1}</span>
          <span style="text-align:left; font-weight:800;">${r.name}</span>
          <span style="color:var(--gold-bright); font-weight:900;">${r.prestige}점</span>
          <span style="color:var(--muted); font-size:12.5px;">카드 ${r.cardCount}장</span>
          <span style="color:var(--muted); font-size:12.5px;">귀족 ${r.nobleCount}</span>
        </div>`
      )
      .join('');

    $('victory-modal').classList.remove('hidden');
  }

  // ==================== CHAT & FLYING EMOJIS ====================
  _getSelfPlayer() {
    if (!this.currentView) return { id: 'me', name: '나' };
    return (
      this.currentView.players.find((p) => p.id === this.viewerId) ||
      this.currentView.players[this.currentView.currentPlayerIndex] || { id: 'me', name: '나' }
    );
  }

  _escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  _sendChatMessage(text) {
    if (this.mode === 'online') {
      this.net.sendChat(text);
      return;
    }
    const self = this._getSelfPlayer();
    this._appendChatMessage(self.id, self.name, text);
  }

  _appendChatMessage(senderId, senderName, text) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    this.chatMessages.push({
      senderId,
      senderName,
      text,
      time: `${hh}:${mm}`,
    });
    if (this.chatMessages.length > 60) this.chatMessages.shift();
    this._renderChatMessages();
    sfx.hoverTick();
  }

  _renderChatMessages() {
    const html =
      this.chatMessages.length === 0
        ? `<div class="chat-empty">대화하거나 아래 이모지를 눌러<br>테이블 위로 날려보세요! ✨</div>`
        : this.chatMessages
            .map((m) => {
              const isSelf = m.senderId === this.viewerId;
              return `
                <div class="chat-msg ${isSelf ? 'is-self' : ''}">
                  <span class="chat-time">${m.time}</span>
                  <span class="chat-sender">${this._escapeHtml(m.senderName)}</span>
                  <span>${this._escapeHtml(m.text)}</span>
                </div>`;
            })
            .join('');

    for (const id of ['chat-list', 'chat-list-mobile']) {
      const el = $(id);
      if (!el) continue;
      el.innerHTML = html;
      el.scrollTop = el.scrollHeight;
    }
  }

  _sendEmojiReaction(emoji) {
    if (this.mode === 'online') {
      this.net.sendEmoji(emoji);
      return;
    }
    const self = this._getSelfPlayer();
    this._spawnFlyingEmoji(emoji, self.name);

    // Playful AI emoji reaction in Solo mode!
    if (this.mode === 'solo' && this.currentView) {
      const ais = this.currentView.players.filter((p) => p.isAI);
      if (ais.length > 0 && Math.random() < 0.65) {
        const ai = ais[Math.floor(Math.random() * ais.length)];
        const replies = {
          '👏': ['👑', '💎', '😏'],
          '💎': ['🔥', '😈', '😱'],
          '🔥': ['🔥', '😏', '😈'],
          '😂': ['😜', '🤡', '😂'],
          '😱': ['😏', '😈', '😂'],
          '👑': ['👏', '🥱', '😈'],
          '😜': ['😈', '🤡', '🔥'],
          '😏': ['🥱', '😜', '😈'],
          '🤡': ['😈', '🔥', '😂'],
          '🥱': ['😈', '😏', '🔥'],
          '😈': ['😱', '😭', '🤡'],
          '😭': ['😜', '😏', '😂'],
        };
        const pool = replies[emoji] || ['👏', '💎', '🔥'];
        const pick = pool[Math.floor(Math.random() * pool.length)];
        setTimeout(() => this._spawnFlyingEmoji(pick, ai.name), 550 + Math.random() * 500);
      }
    }
  }

  _spawnFlyingEmoji(emoji, senderName) {
    const stage = $('emoji-stage');
    if (!stage) return;
    sfx.emojiPop();

    // Launch a main labeled emoji + 2 smaller festive trailing sparkles
    const baseLeft = 22 + Math.random() * 56; // % across center of tabletop
    const baseBottom = 18 + Math.random() * 14; // % from bottom

    const el = document.createElement('div');
    el.className = 'flying-emoji';
    el.style.left = `${baseLeft}vw`;
    el.style.bottom = `${baseBottom}vh`;
    el.style.setProperty('--dx1', `${(Math.random() - 0.5) * 44}px`);
    el.style.setProperty('--dx2', `${(Math.random() - 0.5) * 76}px`);
    el.style.setProperty('--dx3', `${(Math.random() - 0.5) * 60}px`);
    el.style.setProperty('--r0', `${(Math.random() - 0.5) * 24}deg`);
    el.style.setProperty('--r1', `${(Math.random() - 0.5) * 20}deg`);
    el.style.setProperty('--r2', `${(Math.random() - 0.5) * 16}deg`);
    el.innerHTML = `<span class="fe-icon">${this._escapeHtml(emoji)}</span><span class="fe-name">${this._escapeHtml(senderName)}</span>`;
    stage.appendChild(el);
    setTimeout(() => el.remove(), 2250);
  }

  // ==================== 3D ANIMATIONS & EVENT EFFECTS ====================
  _processEvents(events, view) {
    if (!events || events.length === 0) return;
    const viewerSeat = Math.max(
      0,
      view.players.findIndex((p) => p.id === this.viewerId)
    );
    this.scene3d.playEvents(events, view, viewerSeat);

    const nameOf = (pid) => view.players.find((p) => p.id === pid)?.name || pid;
    for (const ev of events) {
      if (ev.type === 'FINAL_ROUND_TRIGGERED') {
        sfx.finalRoundGong();
        this.showToast(`🔥 ${nameOf(ev.playerId)}님이 ${ev.score}점 달성! 마지막 라운드 시작!`);
      } else if (ev.type === 'NOBLE_ACQUIRED') {
        this._spawnFlyingEmoji('👑', nameOf(ev.playerId));
      } else if (ev.type === 'GAME_FINISHED') {
        sfx.victoryFanfare();
      }
    }
  }

  _handleHover(data, x, y) {
    const tip = $('hover-tooltip');
    if (!data || !this.currentView) {
      tip.classList.add('hidden');
      return;
    }
    if (data.kind === 'marketCard') {
      const c = CARDS_BY_ID[data.cardId];
      const active = this.currentView.players[this.currentView.currentPlayerIndex];
      const viewer = this.currentView.players.find((p) => p.id === this.viewerId) || active;
      const need = computeCardNeed(viewer, data.cardId);

      let totalShortage = 0;
      const rowsHtml = COLORS.filter((col) => c.cost[col] > 0)
        .map((col) => {
          const meta = GEM_META[col];
          const rawCost = c.cost[col];
          const bonus = viewer.bonuses[col] || 0;
          const tokens = viewer.tokens[col] || 0;
          const afterDisc = need[col];
          const shortage = Math.max(0, afterDisc - tokens);
          totalShortage += shortage;

          const costCell =
            bonus > 0
              ? `<span>${rawCost}</span> <span class="tip-disc">(-${Math.min(rawCost, bonus)})</span>`
              : `${rawCost}`;
          const heldCell =
            bonus > 0
              ? `<span title="보너스 ${bonus} + 토큰 ${tokens}">${tokens} <span class="tip-disc">(+${bonus})</span></span>`
              : `${tokens}`;
          const needCell =
            shortage === 0
              ? `<span class="tip-ok">충족</span>`
              : `<span class="tip-need">${shortage}개</span>`;

          return `
            <tr>
              <td><span class="tip-dot" style="background:${meta.hex};"></span>${meta.ko}</td>
              <td>${costCell}</td>
              <td>${heldCell}</td>
              <td>${needCell}</td>
            </tr>`;
        })
        .join('');

      const heldGold = viewer.tokens.gold || 0;
      let statusLine = '';
      if (totalShortage === 0) {
        statusLine = `<span class="tip-ok">✓ 지금 바로 구매 가능</span> <span style="color:var(--muted);">(클릭)</span>`;
      } else if (totalShortage <= heldGold) {
        statusLine = `<span class="tip-gold">✨ 황금 ${totalShortage}개 사용 시 구매 가능</span> <span style="color:var(--muted);">(보유 황금 ${heldGold})</span>`;
      } else {
        const netMissing = totalShortage - heldGold;
        statusLine = `<span class="tip-need">부족 총 ${totalShortage}개</span>` +
          (heldGold > 0
            ? ` <span style="color:var(--muted);">(황금 ${heldGold} 적용 시 <b>${netMissing}개</b> 더 필요)</span>`
            : ` <span style="color:var(--muted);">(보유 황금 0)</span>`);
      }

      tip.innerHTML = `
        <div class="tip-head">
          <span><b>${c.tier}단계 ${GEM_META[c.bonus].ko}</b></span>
          <span>${c.points > 0 ? `<span class="tip-gold">★ ${c.points}점</span>` : '<span style="color:var(--muted); font-size:11px;">할인 카드</span>'}</span>
        </div>
        <table class="tip-table">
          <thead>
            <tr>
              <th>보석</th>
              <th>구매비용</th>
              <th>보유</th>
              <th>필요</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="tip-foot">${statusLine}</div>`;
    } else if (data.kind === 'deck') {
      tip.innerHTML = `<b>${data.tier}단계 개발 카드 더미</b> (${data.count}장 남음)<br><span style="color:#fde68a; font-size:11.5px;">클릭하여 맨 위 카드 비공개 예약</span>`;
    } else if (data.kind === 'supplyChip') {
      const extra =
        data.color === 'gold'
          ? '카드 예약 시에만 획득 가능'
          : data.count >= 4
            ? '클릭 1회: 3색 조합 / 2회: 동일색 2개'
            : '클릭하여 서로 다른 색 조합 선택';
      tip.innerHTML = `<b>${GEM_META[data.color].ko} 토큰</b> (${data.count}개 남음)<br><span style="color:var(--muted); font-size:11.5px;">${extra}</span>`;
    } else if (data.kind === 'noble') {
      const nb = NOBLES_BY_ID[data.nobleId];
      const reqText = COLORS.filter((c) => nb.requirement[c] > 0)
        .map((c) => `${GEM_META[c].ko} ${nb.requirement[c]}`)
        .join(', ');
      tip.innerHTML = `<b>👑 ${NOBLE_FLAVOR[data.nobleId]?.title || data.nobleId} (+3점)</b><br><span style="color:var(--muted); font-size:11.5px;">요구 카드 보너스: ${reqText}</span>`;
    } else {
      tip.classList.add('hidden');
      return;
    }

    tip.classList.remove('hidden');
    const pad = 16;
    const rect = tip.getBoundingClientRect();
    let left = x + pad;
    let top = y + pad;
    if (left + rect.width > window.innerWidth - 10) {
      left = Math.max(10, x - rect.width - pad);
    }
    if (top + rect.height > window.innerHeight - 10) {
      top = Math.max(10, y - rect.height - pad);
    }
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  showToast(msg, isError = false) {
    const bar = $('toast-bar');
    bar.textContent = msg;
    bar.style.borderColor = isError ? '#ef4444' : 'var(--gold)';
    bar.style.color = isError ? '#fca5a5' : 'var(--gold-bright)';
    bar.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => bar.classList.add('hidden'), 3200);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__splendorApp = new SplendorApp();
});
