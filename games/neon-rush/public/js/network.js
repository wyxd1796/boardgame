// Online Multiplayer Client Manager (Serverless via Supabase Realtime)
import {
  SupabaseRoomTransport,
  generateRoomCode,
} from '../../../../js/supabase-room.js';
import {
  AVATARS,
  createInitialGameState,
  playCard,
  rollDice,
  sanitizeStateForPlayer,
  decideBotAction,
} from '../../shared/gameEngine.js';

const MAX_PLAYERS = 4;
const BOT_NAMES = ['CYBER-BOT', 'NOVA-AI', 'VOLT-X', 'SOLAR-9'];
const ALLOWED_EMOJIS = ['😂', '😈', '😱', '🔥', '💀', '👏', '🛡️', '⚡'];

export class NetworkClient {
  constructor() {
    this.transport = new SupabaseRoomTransport({ gameId: 'neon-rush', prefix: 'u' });
    this.clientId = this.transport.clientId;
    this.connected = false;
    this.handlers = new Map();
    this._hostRoom = null;
    this._connecting = false;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
  }

  emit(type, payload) {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  async connect() {
    if (this.connected || this._connecting) return;
    this._connecting = true;
    try {
      await this.transport.init();
      this.clientId = this.transport.clientId;
      this.connected = true;
      this.emit('status', { connected: true });
      this.emit('welcome', { type: 'welcome', clientId: this.clientId });
    } catch {
      this.connected = false;
      this.emit('status', { connected: false });
    } finally {
      this._connecting = false;
    }
  }

  send(obj) {
    if (!this.connected || !obj || !obj.type) return false;

    if (obj.type === 'create_room') {
      this._createHostRoom(obj);
      return true;
    }
    if (obj.type === 'join_room') {
      this._joinGuestRoom(obj);
      return true;
    }
    if (obj.type === 'leave_room') {
      this._leaveCurrentRoom();
      return true;
    }

    if (this.transport.role === 'host' && this._hostRoom) {
      this._handleHostMessage(this.clientId, obj);
      return true;
    }
    if (this.transport.role === 'guest') {
      return this.transport.sendToHost(obj);
    }
    return false;
  }

  // ==================== ROOM LIFECYCLE ====================

  async _createHostRoom(msg) {
    this._clearHostState();
    const code = generateRoomCode(4);
    const name = String(msg.name || '플레이어').trim().slice(0, 12) || '플레이어';
    const mode = msg.mode === 'speed' ? 'speed' : 'classic';
    const room = {
      code,
      hostId: this.clientId,
      mode,
      status: 'lobby',
      members: [
        {
          id: this.clientId,
          name,
          avatarIndex: 0,
          isBot: false,
          ready: true,
          connected: true,
        },
      ],
      game: null,
      botTimer: null,
    };

    try {
      await this.transport.hostRoom({
        code,
        onClientMessage: (fromId, payload) => this._handleHostMessage(fromId, payload),
        onLocalReceive: (payload) => this._dispatchIncoming(payload),
        onMemberLeave: (memberId) => this._removeMemberFromHostRoom(memberId),
        onError: (errMsg) => this.emit('error', { type: 'error', error: errMsg }),
      });
      this._hostRoom = room;
      this._dispatchIncoming({
        type: 'room_joined',
        clientId: this.clientId,
        room: this._serializeRoom(room),
      });
    } catch (err) {
      this.emit('error', {
        type: 'error',
        error: err?.message || '방 생성 중 연결 오류가 발생했습니다.',
      });
    }
  }

  async _joinGuestRoom(msg) {
    this._clearHostState();
    const code = String(msg.code || '').trim().toUpperCase();
    const name = String(msg.name || '플레이어').trim().slice(0, 12) || '플레이어';
    try {
      await this.transport.joinRoom({
        code,
        joinPayload: { type: 'join_room', code, name },
        onServerMessage: (payload) => this._dispatchIncoming(payload),
        onHostLeft: () => {
          this.transport.leaveRoom();
          this.emit('error', {
            type: 'error',
            error: '방장이 퇴장하여 게임이 종료되었습니다.',
          });
          this.emit('left_room', { type: 'left_room' });
        },
        onError: (errMsg) => this.emit('error', { type: 'error', error: errMsg }),
        notFoundMessage: `방 코드 [${code}]를 찾을 수 없습니다.`,
      });
    } catch (err) {
      this.emit('error', {
        type: 'error',
        error: err?.message || '방 입장 중 연결 오류가 발생했습니다.',
      });
    }
  }

  async _leaveCurrentRoom() {
    if (this.transport.role === 'guest') {
      this.transport.sendToHost({ type: 'leave_room' });
    }
    this._clearHostState();
    await this.transport.leaveRoom();
    this._dispatchIncoming({ type: 'left_room' });
  }

  _clearHostState() {
    if (this._hostRoom?.botTimer) {
      clearTimeout(this._hostRoom.botTimer);
      this._hostRoom.botTimer = null;
    }
    this._hostRoom = null;
  }

  _dispatchIncoming(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'welcome' && msg.clientId) {
      this.clientId = msg.clientId;
    }
    this.emit(msg.type, msg);
  }

  // ==================== HOST AUTHORITATIVE LOGIC ====================

  _getAvailableAvatar(room) {
    const used = new Set(room.members.map((m) => m.avatarIndex));
    for (let i = 0; i < AVATARS.length; i++) {
      if (!used.has(i)) return i;
    }
    return room.members.length % AVATARS.length;
  }

  _serializeRoom(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      mode: room.mode,
      status: room.status,
      members: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        avatarIndex: m.avatarIndex,
        isBot: m.isBot,
        ready: m.ready,
        connected: m.isBot ? true : Boolean(m.connected),
      })),
    };
  }

  _broadcastRoom() {
    if (!this._hostRoom) return;
    this.transport.broadcastFromHost({
      type: 'room_update',
      room: this._serializeRoom(this._hostRoom),
    });
  }

  _broadcastGameState() {
    const room = this._hostRoom;
    if (!room || !room.game) return;
    // Send player-sanitized state individually so private hand cards stay hidden
    for (const m of room.members) {
      if (!m.isBot && m.connected) {
        this.transport.sendFromHost(m.id, {
          type: 'game_state',
          state: sanitizeStateForPlayer(room.game, m.id),
        });
      }
    }
  }

  _scheduleBotTurn() {
    const room = this._hostRoom;
    if (!room) return;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (!room.game || room.game.phase !== 'action') return;
    const active = room.game.players[room.game.turnIndex];
    if (!active || !active.isBot) return;

    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (this._hostRoom !== room || !room.game || room.game.phase !== 'action') return;
      const current = room.game.players[room.game.turnIndex];
      if (!current || !current.isBot) return;

      const decision = decideBotAction(room.game, current.id);
      if (!decision) return;

      if (decision.action === 'card') {
        const res = playCard(room.game, current.id, decision.cardIndex, decision.payload);
        if (res.ok) {
          this._broadcastGameState();
          this._scheduleBotTurn();
          return;
        }
      }

      const diceMode = decision.action === 'roll' ? decision.diceMode : 'normal';
      const chosenValue = decision.action === 'roll' ? decision.chosenValue : null;
      rollDice(room.game, current.id, diceMode, chosenValue);
      this._broadcastGameState();
      if (room.game.phase === 'action') {
        this._scheduleBotTurn();
      }
    }, 950);
  }

  _removeMemberFromHostRoom(memberId) {
    const room = this._hostRoom;
    if (!room || memberId === room.hostId) return;
    const idx = room.members.findIndex((m) => m.id === memberId);
    if (idx === -1) return;
    const member = room.members[idx];

    if (room.status === 'playing' && room.game) {
      member.connected = false;
      member.isBot = true;
      const gp = room.game.players.find((p) => p.id === memberId);
      if (gp) {
        gp.isBot = true;
        gp.connected = false;
        if (!gp.name.endsWith('(AI)')) gp.name = `${gp.name.slice(0, 10)}(AI)`;
      }
      this.transport.broadcastFromHost({
        type: 'chat',
        senderName: 'SYSTEM',
        avatarIndex: -1,
        text: `${member.name}님이 퇴장하여 AI 봇이 이어서 플레이합니다.`,
        ts: Date.now(),
      });
      this._broadcastRoom();
      this._broadcastGameState();
      this._scheduleBotTurn();
    } else {
      room.members.splice(idx, 1);
      this._broadcastRoom();
    }
  }

  _handleHostMessage(senderId, msg) {
    const room = this._hostRoom;
    if (!room || !msg || !msg.type) return;
    const sendError = (error) =>
      this.transport.sendFromHost(senderId, { type: 'error', error });

    switch (msg.type) {
      case 'join_room': {
        const existing = room.members.find((m) => m.id === senderId);
        if (existing) {
          existing.connected = true;
          this.transport.sendFromHost(senderId, {
            type: 'room_joined',
            clientId: senderId,
            room: this._serializeRoom(room),
          });
          return;
        }
        if (room.status !== 'lobby') {
          sendError('이미 게임이 진행 중인 방입니다.');
          return;
        }
        if (room.members.length >= MAX_PLAYERS) {
          sendError('방 정원(4명)이 가득 찼습니다.');
          return;
        }
        const name = String(msg.name || '플레이어').trim().slice(0, 12) || '플레이어';
        room.members.push({
          id: senderId,
          name,
          avatarIndex: this._getAvailableAvatar(room),
          isBot: false,
          ready: false,
          connected: true,
        });
        this.transport.sendFromHost(senderId, {
          type: 'room_joined',
          clientId: senderId,
          room: this._serializeRoom(room),
        });
        this._broadcastRoom();
        break;
      }

      case 'leave_room': {
        this._removeMemberFromHostRoom(senderId);
        break;
      }

      case 'toggle_ready': {
        if (room.status !== 'lobby') return;
        const m = room.members.find((x) => x.id === senderId);
        if (!m || m.id === room.hostId) return;
        m.ready = !m.ready;
        this._broadcastRoom();
        break;
      }

      case 'change_avatar': {
        if (room.status !== 'lobby') return;
        const m = room.members.find((x) => x.id === senderId);
        if (!m) return;
        const targetIdx = Number(msg.avatarIndex);
        if (targetIdx < 0 || targetIdx >= AVATARS.length) return;
        if (room.members.some((x) => x.id !== senderId && x.avatarIndex === targetIdx)) {
          sendError('다른 플레이어가 사용 중인 캐릭터입니다.');
          return;
        }
        m.avatarIndex = targetIdx;
        this._broadcastRoom();
        break;
      }

      case 'set_mode': {
        if (room.status !== 'lobby' || room.hostId !== senderId) return;
        room.mode = msg.mode === 'speed' ? 'speed' : 'classic';
        this._broadcastRoom();
        break;
      }

      case 'add_bot': {
        if (room.status !== 'lobby' || room.hostId !== senderId) return;
        if (room.members.length >= MAX_PLAYERS) {
          sendError('최대 4명까지만 참가할 수 있습니다.');
          return;
        }
        const avatarIndex = this._getAvailableAvatar(room);
        const botId = `bot_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
        room.members.push({
          id: botId,
          name: BOT_NAMES[avatarIndex] || `BOT-${avatarIndex + 1}`,
          avatarIndex,
          isBot: true,
          ready: true,
          connected: true,
        });
        this._broadcastRoom();
        break;
      }

      case 'remove_bot': {
        if (room.status !== 'lobby' || room.hostId !== senderId) return;
        const idx = room.members.findIndex((m) => m.id === msg.botId && m.isBot);
        if (idx !== -1) {
          room.members.splice(idx, 1);
          this._broadcastRoom();
        }
        break;
      }

      case 'start_game': {
        if (room.hostId !== senderId) return;
        if (room.members.length < 2) {
          sendError('최소 2명 이상 필요합니다. 친구를 초대하거나 AI 봇을 추가하세요!');
          return;
        }
        const notReady = room.members.find(
          (m) => !m.isBot && m.id !== room.hostId && !m.ready
        );
        if (notReady) {
          sendError(`${notReady.name}님이 아직 준비되지 않았습니다.`);
          return;
        }
        room.status = 'playing';
        room.game = createInitialGameState(
          room.members.map((m) => ({
            id: m.id,
            name: m.name,
            avatarIndex: m.avatarIndex,
            isBot: m.isBot,
            connected: true,
          })),
          room.mode
        );
        this._broadcastRoom();
        this._broadcastGameState();
        this._scheduleBotTurn();
        break;
      }

      case 'rematch': {
        if (room.hostId !== senderId) return;
        if (room.botTimer) {
          clearTimeout(room.botTimer);
          room.botTimer = null;
        }
        room.members = room.members.filter((m) => m.connected || m.id.startsWith('bot_'));
        if (room.members.length < 2) {
          room.status = 'lobby';
          room.game = null;
          this._broadcastRoom();
          return;
        }
        room.status = 'playing';
        room.game = createInitialGameState(
          room.members.map((m) => ({
            id: m.id,
            name: m.name,
            avatarIndex: m.avatarIndex,
            isBot: m.isBot,
            connected: true,
          })),
          room.mode
        );
        this._broadcastRoom();
        this._broadcastGameState();
        this._scheduleBotTurn();
        break;
      }

      case 'back_to_lobby': {
        if (room.hostId !== senderId) return;
        if (room.botTimer) {
          clearTimeout(room.botTimer);
          room.botTimer = null;
        }
        room.members = room.members.filter((m) => m.connected || m.id.startsWith('bot_'));
        for (const m of room.members) {
          m.ready = m.isBot || m.id === room.hostId;
        }
        room.status = 'lobby';
        room.game = null;
        this._broadcastRoom();
        this.transport.broadcastFromHost({ type: 'returned_to_lobby' });
        break;
      }

      case 'play_card': {
        if (!room.game) return;
        const res = playCard(room.game, senderId, Number(msg.cardIndex), msg.payload || {});
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        this._broadcastGameState();
        this._scheduleBotTurn();
        break;
      }

      case 'roll_dice': {
        if (!room.game) return;
        const res = rollDice(
          room.game,
          senderId,
          msg.diceMode || 'normal',
          msg.chosenValue ?? null
        );
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        this._broadcastGameState();
        this._scheduleBotTurn();
        break;
      }

      case 'emoji': {
        const m = room.members.find((x) => x.id === senderId);
        if (!m) return;
        const emoji = ALLOWED_EMOJIS.includes(msg.emoji) ? msg.emoji : '🔥';
        this.transport.broadcastFromHost({
          type: 'emoji',
          playerId: senderId,
          senderName: m.name,
          avatarIndex: m.avatarIndex,
          emoji,
        });
        break;
      }

      case 'chat': {
        const m = room.members.find((x) => x.id === senderId);
        if (!m) return;
        const text = String(msg.text || '').trim().slice(0, 120);
        if (!text) return;
        this.transport.broadcastFromHost({
          type: 'chat',
          playerId: senderId,
          senderName: m.name,
          avatarIndex: m.avatarIndex,
          text,
          ts: Date.now(),
        });
        break;
      }
    }
  }
}
