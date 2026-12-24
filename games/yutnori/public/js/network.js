// Online Multiplayer Client Manager (Serverless via Supabase Realtime)
import {
  SupabaseRoomTransport,
  generateRoomCode,
} from '../../../../js/supabase-room.js';
import {
  PLAYER_THEMES,
  createInitialGameState,
  throwYut,
  movePiece,
  decideBotMove,
} from '../../shared/yutEngine.js';

const MAX_PLAYERS = 4;
const BOT_NAMES = ['홍길동(AI)', '춘향이(AI)', '이도령(AI)', '도깨비(AI)'];
const ALLOWED_EMOJIS = ['🎉', '😂', '😱', '🔥', '🍶', '👏'];

export class NetworkClient {
  constructor() {
    this.transport = new SupabaseRoomTransport({ gameId: 'yutnori', prefix: 'y' });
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
    const name = String(msg.name || '선비').trim().slice(0, 12) || '선비';
    const partyMode = msg.partyMode === true;
    const room = {
      code,
      hostId: this.clientId,
      partyMode,
      enableNak: partyMode ? msg.enableNak !== false : false,
      enableEvents: partyMode ? msg.enableEvents !== false : false,
      piecesPerPlayer: Number(msg.piecesPerPlayer) === 3 ? 3 : 4,
      status: 'lobby',
      members: [
        {
          id: this.clientId,
          name,
          themeIndex: 0,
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
    const name = String(msg.name || '나그네').trim().slice(0, 12) || '나그네';
    try {
      await this.transport.joinRoom({
        code,
        joinPayload: { type: 'join_room', code, name },
        onServerMessage: (payload) => this._dispatchIncoming(payload),
        onHostLeft: () => {
          this.transport.leaveRoom();
          this.emit('error', {
            type: 'error',
            error: '방장이 마당을 떠나 게임이 종료되었습니다.',
          });
          this.emit('left_room', { type: 'left_room' });
        },
        onError: (errMsg) => this.emit('error', { type: 'error', error: errMsg }),
        notFoundMessage: `마당 코드 [${code}]를 찾을 수 없습니다.`,
      });
    } catch (err) {
      this.emit('error', {
        type: 'error',
        error: err?.message || '방 참가 중 연결 오류가 발생했습니다.',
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

  _getAvailableTheme(room) {
    const used = new Set(room.members.map((m) => m.themeIndex));
    for (let i = 0; i < PLAYER_THEMES.length; i++) {
      if (!used.has(i)) return i;
    }
    return room.members.length % PLAYER_THEMES.length;
  }

  _serializeRoom(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      partyMode: room.partyMode,
      enableNak: room.enableNak,
      enableEvents: room.enableEvents,
      piecesPerPlayer: room.piecesPerPlayer,
      status: room.status,
      members: room.members.map((m) => ({
        id: m.id,
        name: m.name,
        themeIndex: m.themeIndex,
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
    if (!this._hostRoom || !this._hostRoom.game) return;
    this.transport.broadcastFromHost({
      type: 'game_state',
      state: this._hostRoom.game,
    });
  }

  _scheduleBotTurn() {
    const room = this._hostRoom;
    if (!room) return;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (!room.game || room.game.phase === 'finished') return;
    const active = room.game.players[room.game.turnIndex];
    if (!active || !active.isBot) return;

    const delay = room.game.phase === 'throw' ? 1600 : 1800;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (this._hostRoom !== room || !room.game || room.game.phase === 'finished') return;
      const current = room.game.players[room.game.turnIndex];
      if (!current || !current.isBot) return;

      if (room.game.phase === 'throw') {
        const res = throwYut(room.game, current.id);
        if (res.ok) {
          this._broadcastGameState();
          this._scheduleBotTurn();
        }
      } else if (room.game.phase === 'move') {
        const choice = decideBotMove(room.game, current.id);
        if (choice) {
          const res = movePiece(room.game, current.id, choice.rollIndex, choice.pieceId);
          if (res.ok) {
            this._broadcastGameState();
            this._scheduleBotTurn();
          }
        }
      }
    }, delay);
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
        if (!gp.name.endsWith('(AI)')) gp.name = `${gp.name.slice(0, 8)}(AI)`;
      }
      this.transport.broadcastFromHost({
        type: 'chat',
        senderName: '마당지기',
        themeIndex: -1,
        text: `${member.name}님이 자리를 비워 AI가 이어서 던집니다.`,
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
          sendError('이미 윷판이 벌어진 방입니다.');
          return;
        }
        if (room.members.length >= MAX_PLAYERS) {
          sendError(`최대 인원(${MAX_PLAYERS}명)이 가득 찼습니다.`);
          return;
        }
        const name = String(msg.name || '나그네').trim().slice(0, 12) || '나그네';
        room.members.push({
          id: senderId,
          name,
          themeIndex: this._getAvailableTheme(room),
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

      case 'change_theme': {
        if (room.status !== 'lobby') return;
        const m = room.members.find((x) => x.id === senderId);
        if (!m) return;
        const tIdx = Number(msg.themeIndex);
        if (tIdx < 0 || tIdx >= PLAYER_THEMES.length) return;
        if (room.members.some((x) => x.id !== senderId && x.themeIndex === tIdx)) {
          sendError('다른 분이 선택 중인 말 색상입니다.');
          return;
        }
        m.themeIndex = tIdx;
        this._broadcastRoom();
        break;
      }

      case 'set_options': {
        if (room.status !== 'lobby' || room.hostId !== senderId) return;
        if (typeof msg.partyMode === 'boolean') {
          const prev = room.partyMode;
          room.partyMode = msg.partyMode;
          if (msg.partyMode && !prev) {
            room.enableNak = msg.enableNak !== false;
            room.enableEvents = msg.enableEvents !== false;
          } else if (!msg.partyMode) {
            room.enableNak = false;
            room.enableEvents = false;
          }
        }
        if (typeof msg.enableNak === 'boolean' && room.partyMode) room.enableNak = msg.enableNak;
        if (typeof msg.enableEvents === 'boolean' && room.partyMode) room.enableEvents = msg.enableEvents;
        if (msg.piecesPerPlayer === 3 || msg.piecesPerPlayer === 4) {
          room.piecesPerPlayer = msg.piecesPerPlayer;
        }
        this._broadcastRoom();
        break;
      }

      case 'add_bot': {
        if (room.status !== 'lobby' || room.hostId !== senderId) return;
        if (room.members.length >= MAX_PLAYERS) {
          sendError('최대 4명까지 참가할 수 있습니다.');
          return;
        }
        const themeIndex = this._getAvailableTheme(room);
        const botId = `bot_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
        room.members.push({
          id: botId,
          name: BOT_NAMES[themeIndex] || `AI-${themeIndex + 1}`,
          themeIndex,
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
          sendError('최소 2명 이상 필요합니다. 친구를 초대하거나 AI를 추가하세요!');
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
            themeIndex: m.themeIndex,
            isBot: m.isBot,
            connected: true,
          })),
          {
            partyMode: room.partyMode,
            enableNak: room.enableNak,
            enableEvents: room.enableEvents,
            piecesPerPlayer: room.piecesPerPlayer,
          }
        );
        this._broadcastRoom();
        this._broadcastGameState();
        this._scheduleBotTurn();
        break;
      }

      case 'throw_yut': {
        if (!room.game) return;
        const res = throwYut(room.game, senderId);
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        this._broadcastGameState();
        this._scheduleBotTurn();
        break;
      }

      case 'move_piece': {
        if (!room.game) return;
        const res = movePiece(room.game, senderId, Number(msg.rollIndex), msg.pieceId);
        if (!res.ok) {
          sendError(res.error);
          return;
        }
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
          this.transport.broadcastFromHost({ type: 'returned_to_lobby' });
          return;
        }
        room.status = 'playing';
        room.game = createInitialGameState(
          room.members.map((m) => ({
            id: m.id,
            name: m.name,
            themeIndex: m.themeIndex,
            isBot: m.isBot,
            connected: true,
          })),
          {
            partyMode: room.partyMode,
            enableNak: room.enableNak,
            enableEvents: room.enableEvents,
            piecesPerPlayer: room.piecesPerPlayer,
          }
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

      case 'emoji': {
        const m = room.members.find((x) => x.id === senderId);
        if (!m) return;
        const emoji = ALLOWED_EMOJIS.includes(msg.emoji) ? msg.emoji : '🎉';
        this.transport.broadcastFromHost({
          type: 'emoji',
          playerId: senderId,
          senderName: m.name,
          themeIndex: m.themeIndex,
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
          themeIndex: m.themeIndex,
          text,
          ts: Date.now(),
        });
        break;
      }
    }
  }
}
