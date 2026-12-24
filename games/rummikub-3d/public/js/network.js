/**
 * Real-Time Multiplayer Client for Rummikub 3D (Serverless via Supabase Realtime)
 * Host runs the authoritative Rummikub engine locally and broadcasts per-player
 * sanitized views over Supabase Realtime. Zero backend servers required.
 */

import {
  SupabaseRoomTransport,
  generateRoomCode,
} from '../../../../js/supabase-room.js';
import {
  RuleError,
  applyCommand,
  createGame,
  getPlayerView,
} from './engine.js';
import { chooseAICommand } from './ai.js';

const AI_NAMES = ['에프라임 AI', '마스터 루미 AI', '타일 장인 AI'];

export class MultiplayerClient {
  constructor(handlers) {
    this.handlers = handlers; // { onOpen, onClose, onRoomUpdate, onGameState, onError, onChat, onEmoji }
    this.transport = new SupabaseRoomTransport({ gameId: 'rummikub-3d', prefix: 'rk' });
    this.connected = false;
    this.playerId = this.transport.clientId;
    this.roomCode = null;
    this._hostRoom = null;
  }

  async connect() {
    if (this.connected) return;
    await this.transport.init();
    this.playerId = this.transport.clientId;
    this.connected = true;
    this.handlers.onOpen?.();
  }

  async createRoom(name, maxPlayers = 4, turnTimeLimitSec = 0) {
    if (!this.connected) await this.connect();
    this._clearHostState();

    const code = generateRoomCode(4);
    const cleanName = String(name || '방장').trim().slice(0, 14) || '방장';
    const clampedMax = Math.max(2, Math.min(4, Number(maxPlayers) || 4));

    const room = {
      code,
      hostId: this.playerId,
      maxPlayers: clampedMax,
      turnTimeLimitSec: Number(turnTimeLimitSec) || 0,
      seats: [
        {
          id: this.playerId,
          name: cleanName,
          isAI: false,
          aiLevel: 'medium',
        },
      ],
      connectedHumans: new Set([this.playerId]),
      state: null,
      aiTimer: null,
    };

    try {
      await this.transport.hostRoom({
        code,
        onClientMessage: (fromId, payload) => this._handleHostMessage(fromId, payload),
        onLocalReceive: (payload) => this._dispatchIncoming(payload),
        onMemberLeave: (memberId) => this._handleHostMemberLeave(memberId),
        onError: (msg) => this.handlers.onError?.(msg),
      });
      this._hostRoom = room;
      this.roomCode = code;
      this._broadcastRoom();
    } catch (err) {
      this.handlers.onError?.(err?.message || '방 생성에 실패했습니다.');
    }
  }

  async joinRoom(code, name) {
    if (!this.connected) await this.connect();
    this._clearHostState();

    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || '참가자').trim().slice(0, 14) || '참가자';

    try {
      await this.transport.joinRoom({
        code: cleanCode,
        joinPayload: { type: 'JOIN_ROOM', code: cleanCode, name: cleanName },
        onServerMessage: (payload) => this._dispatchIncoming(payload),
        onHostLeft: () => {
          this.transport.leaveRoom();
          this.roomCode = null;
          this.handlers.onError?.('방장이 방을 떠나 연결이 종료되었습니다.');
          this.handlers.onClose?.();
        },
        onError: (msg) => this.handlers.onError?.(msg),
        notFoundMessage: `방 코드 '${cleanCode}'를 찾을 수 없습니다.`,
      });
    } catch (err) {
      this.handlers.onError?.(err?.message || '방 입장에 실패했습니다.');
    }
  }

  async leaveRoom() {
    if (this.transport.role === 'guest') {
      this.transport.sendToHost({ type: 'LEAVE_ROOM' });
    }
    this._clearHostState();
    this.roomCode = null;
    await this.transport.leaveRoom();
  }

  addAI(aiLevel = 'medium') {
    this._send({ type: 'ADD_AI', aiLevel });
  }

  removeAI(seatId) {
    this._send({ type: 'REMOVE_AI', seatId });
  }

  startGame() {
    this._send({ type: 'START_GAME' });
  }

  sendCommand(command) {
    this._send({ type: 'GAME_COMMAND', command });
  }

  sendChat(text) {
    this._send({ type: 'CHAT', text });
  }

  sendEmoji(emoji) {
    this._send({ type: 'EMOJI', emoji });
  }

  async disconnect() {
    await this.leaveRoom();
    this.connected = false;
    this.handlers.onClose?.();
  }

  _send(payload) {
    if (!this.connected) return;
    if (this.transport.role === 'host' && this._hostRoom) {
      this._handleHostMessage(this.playerId, payload);
    } else if (this.transport.role === 'guest') {
      this.transport.sendToHost(payload);
    }
  }

  _clearHostState() {
    if (this._hostRoom?.aiTimer) {
      clearTimeout(this._hostRoom.aiTimer);
      this._hostRoom.aiTimer = null;
    }
    this._hostRoom = null;
  }

  _dispatchIncoming(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'ROOM_UPDATE') {
      this.roomCode = msg.room.code;
      this.handlers.onRoomUpdate?.(msg.room, this.playerId);
    } else if (msg.type === 'GAME_STATE') {
      this.handlers.onGameState?.(msg.view, msg.events || []);
    } else if (msg.type === 'ERROR') {
      this.handlers.onError?.(msg.message || '요청이 거절되었습니다.');
    } else if (msg.type === 'CHAT') {
      this.handlers.onChat?.(msg);
    } else if (msg.type === 'EMOJI') {
      this.handlers.onEmoji?.(msg);
    }
  }

  // ==================== HOST AUTHORITATIVE LOGIC ====================

  _roomSummary(room) {
    return {
      code: room.code,
      hostId: room.hostId,
      maxPlayers: room.maxPlayers,
      turnTimeLimitSec: room.turnTimeLimitSec,
      started: room.state !== null,
      seats: [...room.seats],
    };
  }

  _broadcastRoom() {
    if (!this._hostRoom) return;
    this.transport.broadcastFromHost({
      type: 'ROOM_UPDATE',
      room: this._roomSummary(this._hostRoom),
    });
  }

  _broadcastState(events) {
    const room = this._hostRoom;
    if (!room || !room.state) return;

    for (const pid of room.connectedHumans) {
      const view = getPlayerView(room.state, pid);
      const sanitizedEvents = (events || []).map((ev) => {
        if (ev.type === 'TILE_DRAWN' && ev.playerId !== pid) {
          return { ...ev, tileId: null };
        }
        return ev;
      });
      this.transport.sendFromHost(pid, {
        type: 'GAME_STATE',
        view,
        events: sanitizedEvents,
      });
    }
  }

  _scheduleAIIfNeeded() {
    const room = this._hostRoom;
    if (!room) return;
    if (room.aiTimer) {
      clearTimeout(room.aiTimer);
      room.aiTimer = null;
    }
    if (!room.state || room.state.phase === 'FINISHED') return;
    const active = room.state.players[room.state.currentPlayerIndex];
    if (!active || !active.isAI) return;

    room.aiTimer = setTimeout(() => {
      room.aiTimer = null;
      if (this._hostRoom !== room || !room.state || room.state.phase === 'FINISHED') return;
      const current = room.state.players[room.state.currentPlayerIndex];
      if (!current || !current.isAI) return;

      try {
        const aiView = getPlayerView(room.state, current.id);
        const cmd = chooseAICommand(aiView, current.id, current.aiLevel || 'medium');
        const res = applyCommand(room.state, cmd);
        this._broadcastState(res.events || []);
        this._scheduleAIIfNeeded();
      } catch (err) {
        console.error('[Rummikub Room AI Error]', err);
        try {
          const fallback = applyCommand(room.state, { type: 'DRAW_TILE', playerId: current.id });
          this._broadcastState(fallback.events || []);
          this._scheduleAIIfNeeded();
        } catch {
          // ignore
        }
      }
    }, 950);
  }

  _handleHostMemberLeave(memberId) {
    const room = this._hostRoom;
    if (!room || memberId === room.hostId) return;
    room.connectedHumans.delete(memberId);

    if (room.state === null) {
      room.seats = room.seats.filter((s) => s.id !== memberId);
      this._broadcastRoom();
    } else {
      const seat = room.seats.find((s) => s.id === memberId);
      const gp = room.state.players.find((p) => p.id === memberId);
      if (seat) seat.isAI = true;
      if (gp) {
        gp.isAI = true;
        gp.aiLevel = 'medium';
        if (!gp.name.endsWith('(AI)')) gp.name = `${gp.name.slice(0, 10)}(AI)`;
      }
      this._broadcastState([]);
      this._scheduleAIIfNeeded();
    }
  }

  _handleHostMessage(senderId, msg) {
    const room = this._hostRoom;
    if (!room || !msg || !msg.type) return;
    const sendError = (message, code) =>
      this.transport.sendFromHost(senderId, { type: 'ERROR', code, message });

    switch (msg.type) {
      case 'JOIN_ROOM': {
        if (room.seats.some((s) => s.id === senderId)) {
          room.connectedHumans.add(senderId);
          this.transport.sendFromHost(senderId, {
            type: 'ROOM_UPDATE',
            room: this._roomSummary(room),
          });
          return;
        }
        if (room.state !== null) {
          sendError('이미 게임이 시작된 방입니다.');
          return;
        }
        if (room.seats.length >= room.maxPlayers) {
          sendError('방 인원이 가득 찼습니다.');
          return;
        }
        const name = String(msg.name || '참가자').trim().slice(0, 14) || '참가자';
        room.seats.push({ id: senderId, name, isAI: false, aiLevel: 'medium' });
        room.connectedHumans.add(senderId);
        this._broadcastRoom();
        break;
      }

      case 'LEAVE_ROOM': {
        this._handleHostMemberLeave(senderId);
        break;
      }

      case 'ADD_AI': {
        if (room.hostId !== senderId || room.state !== null) return;
        if (room.seats.length >= room.maxPlayers) {
          sendError('더 이상 AI를 추가할 수 없습니다.');
          return;
        }
        const aiLevel = String(msg.aiLevel || 'medium');
        const aiIdx = room.seats.filter((s) => s.isAI).length + 1;
        room.seats.push({
          id: `ai-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`,
          name: AI_NAMES[(aiIdx - 1) % AI_NAMES.length],
          isAI: true,
          aiLevel,
        });
        this._broadcastRoom();
        break;
      }

      case 'REMOVE_AI': {
        if (room.hostId !== senderId || room.state !== null) return;
        room.seats = room.seats.filter((s) => !(s.id === msg.seatId && s.isAI));
        this._broadcastRoom();
        break;
      }

      case 'START_GAME': {
        if (room.hostId !== senderId) return;
        if (room.seats.length < 2) {
          sendError('최소 2명 이상 모여야 시작할 수 있습니다.');
          return;
        }
        const firstIdx = Math.floor(Math.random() * room.seats.length);
        room.state = createGame(room.seats, firstIdx, {
          turnTimeLimitSec: room.turnTimeLimitSec,
        });
        this._broadcastState([]);
        this._scheduleAIIfNeeded();
        break;
      }

      case 'GAME_COMMAND': {
        if (!room.state) return;
        const cmd = { ...(msg.command || {}), playerId: senderId };
        try {
          const res = applyCommand(room.state, cmd);
          this._broadcastState(res.events || []);
          this._scheduleAIIfNeeded();
        } catch (err) {
          if (err instanceof RuleError) {
            sendError(err.message, err.code);
          } else {
            sendError(err?.message || '명령 처리 중 오류가 발생했습니다.');
          }
        }
        break;
      }

      case 'CHAT': {
        const text = String(msg.text || '').trim().slice(0, 140);
        if (!text) return;
        const seat = room.seats.find((s) => s.id === senderId);
        const senderName = seat ? seat.name : '플레이어';
        this.transport.broadcastFromHost({
          type: 'CHAT',
          senderId,
          senderName,
          text,
        });
        break;
      }

      case 'EMOJI': {
        const emoji = String(msg.emoji || '').trim().slice(0, 8);
        if (!emoji) return;
        const seat = room.seats.find((s) => s.id === senderId);
        const senderName = seat ? seat.name : '플레이어';
        this.transport.broadcastFromHost({
          type: 'EMOJI',
          senderId,
          senderName,
          emoji,
        });
        break;
      }
    }
  }
}
