/**
 * Real-Time WebSocket Multiplayer Client for Splendor 3D
 */

export class MultiplayerClient {
  constructor(handlers) {
    this.handlers = handlers; // { onOpen, onClose, onRoomUpdate, onGameState, onError, onChat }
    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.roomCode = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}/ws`;
      try {
        this.ws = new WebSocket(url);
      } catch (err) {
        reject(err);
        return;
      }

      this.ws.onopen = () => {
        this.connected = true;
        this.handlers.onOpen?.();
        resolve();
      };

      this.ws.onclose = () => {
        this.connected = false;
        this.handlers.onClose?.();
      };

      this.ws.onerror = (e) => {
        if (!this.connected) reject(new Error('멀티플레이어 서버에 연결할 수 없습니다.'));
        this.handlers.onError?.('웹소켓 연결 오류');
      };

      this.ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === 'WELCOME') {
          this.playerId = msg.playerId;
        } else if (msg.type === 'ROOM_UPDATE') {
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
      };
    });
  }

  send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(payload));
  }

  createRoom(name, maxPlayers = 4) {
    this.send({ type: 'CREATE_ROOM', name, maxPlayers });
  }

  joinRoom(code, name) {
    this.send({ type: 'JOIN_ROOM', code: code.trim().toUpperCase(), name });
  }

  leaveRoom() {
    this.send({ type: 'LEAVE_ROOM' });
    this.roomCode = null;
  }

  addAI(aiLevel = 'medium') {
    this.send({ type: 'ADD_AI', aiLevel });
  }

  removeAI(seatId) {
    this.send({ type: 'REMOVE_AI', seatId });
  }

  startGame(firstPlayerMode = 'random') {
    this.send({ type: 'START_GAME', firstPlayerMode });
  }

  sendCommand(command) {
    this.send({ type: 'GAME_COMMAND', command });
  }

  sendChat(text) {
    this.send({ type: 'CHAT', text });
  }

  sendEmoji(emoji) {
    this.send({ type: 'EMOJI', emoji });
  }

  disconnect() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.connected = false;
    this.roomCode = null;
  }
}
