// 윷놀이 한마당 (YUTNORI) — HTTP Static + Authoritative WebSocket Multiplayer Server (Port 3002)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './wsServer.js';
import {
  PLAYER_THEMES,
  createInitialGameState,
  throwYut,
  movePiece,
  decideBotMove,
} from './shared/yutEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');

const PORT = Number(process.env.PORT || 3002);
const MAX_PLAYERS = 4;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(urlObj.pathname);

  if (pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, game: 'yutnori', rooms: rooms.size }));
    return;
  }

  let baseDir = PUBLIC_DIR;
  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (pathname.startsWith('/shared/')) {
    baseDir = SHARED_DIR;
    relPath = pathname.slice('/shared/'.length);
  }

  const fullPath = path.resolve(baseDir, relPath);
  if (!fullPath.startsWith(baseDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

// ---------------- Room Manager ----------------
const rooms = new Map();
let clientCounter = 1;
const BOT_NAMES = ['홍길동(AI)', '춘향이(AI)', '이도령(AI)', '도깨비(AI)'];

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 50; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function getAvailableTheme(room) {
  const used = new Set(room.members.map((m) => m.themeIndex));
  for (let i = 0; i < PLAYER_THEMES.length; i++) {
    if (!used.has(i)) return i;
  }
  return room.members.length % PLAYER_THEMES.length;
}

function serializeRoom(room) {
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
      connected: m.isBot ? true : Boolean(m.ws && m.ws.open),
    })),
  };
}

function broadcastRoom(room) {
  const payload = { type: 'room_update', room: serializeRoom(room) };
  for (const m of room.members) {
    if (!m.isBot && m.ws && m.ws.open) m.ws.sendJSON(payload);
  }
}

function broadcastGameState(room) {
  if (!room.game) return;
  const payload = { type: 'game_state', state: room.game };
  for (const m of room.members) {
    if (!m.isBot && m.ws && m.ws.open) m.ws.sendJSON(payload);
  }
}

function broadcastToRoom(room, msg) {
  for (const m of room.members) {
    if (!m.isBot && m.ws && m.ws.open) m.ws.sendJSON(msg);
  }
}

function clearBotTimer(room) {
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
}

function scheduleBotTurn(room) {
  clearBotTimer(room);
  if (!room.game || room.game.phase === 'finished') return;
  const active = room.game.players[room.game.turnIndex];
  if (!active || !active.isBot) return;

  const delay = room.game.phase === 'throw' ? 1600 : 1800;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!room.game || room.game.phase === 'finished') return;
    const current = room.game.players[room.game.turnIndex];
    if (!current || !current.isBot) return;

    if (room.game.phase === 'throw') {
      const res = throwYut(room.game, current.id);
      if (res.ok) {
        broadcastGameState(room);
        scheduleBotTurn(room);
      }
    } else if (room.game.phase === 'move') {
      const choice = decideBotMove(room.game, current.id);
      if (choice) {
        const res = movePiece(room.game, current.id, choice.rollIndex, choice.pieceId);
        if (res.ok) {
          broadcastGameState(room);
          scheduleBotTurn(room);
        }
      }
    }
  }, delay);
}

function removeMemberFromRoom(room, memberId) {
  const idx = room.members.findIndex((m) => m.id === memberId);
  if (idx === -1) return;
  const member = room.members[idx];

  if (room.status === 'playing' && room.game) {
    member.ws = null;
    member.isBot = true;
    const gp = room.game.players.find((p) => p.id === memberId);
    if (gp) {
      gp.isBot = true;
      gp.connected = false;
      if (!gp.name.endsWith('(AI)')) gp.name = `${gp.name.slice(0, 8)}(AI)`;
    }
    broadcastToRoom(room, {
      type: 'chat',
      senderName: '마당지기',
      themeIndex: -1,
      text: `${member.name}님이 자리를 비워 AI가 이어서 던집니다.`,
      ts: Date.now(),
    });
    broadcastRoom(room);
    broadcastGameState(room);
    scheduleBotTurn(room);
  } else {
    room.members.splice(idx, 1);
  }

  const remainingHumans = room.members.filter((m) => !m.isBot && m.ws && m.ws.open);
  if (remainingHumans.length === 0) {
    clearBotTimer(room);
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === memberId) {
    room.hostId = remainingHumans[0].id;
    remainingHumans[0].ready = true;
  }
  broadcastRoom(room);
}

attachWebSocketServer(server, (ws) => {
  const clientId = `y_${clientCounter++}_${Math.random().toString(36).slice(2, 6)}`;
  let currentRoom = null;

  ws.sendJSON({ type: 'welcome', clientId });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    const sendError = (error) => ws.sendJSON({ type: 'error', error });

    switch (msg.type) {
      case 'create_room': {
        if (currentRoom) {
          removeMemberFromRoom(currentRoom, clientId);
          currentRoom = null;
        }
        const name = String(msg.name || '선비').trim().slice(0, 12) || '선비';
        const code = generateRoomCode();
        const partyMode = msg.partyMode === true;
        const room = {
          code,
          hostId: clientId,
          partyMode,
          enableNak: partyMode ? msg.enableNak !== false : false,
          enableEvents: partyMode ? msg.enableEvents !== false : false,
          piecesPerPlayer: Number(msg.piecesPerPlayer) === 3 ? 3 : 4,
          status: 'lobby',
          members: [{ id: clientId, name, themeIndex: 0, isBot: false, ready: true, ws }],
          game: null,
          botTimer: null,
        };
        rooms.set(code, room);
        currentRoom = room;
        ws.sendJSON({ type: 'room_joined', clientId, room: serializeRoom(room) });
        break;
      }

      case 'join_room': {
        const code = String(msg.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          sendError(`마당 코드 [${code}]를 찾을 수 없습니다.`);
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
        if (currentRoom) {
          removeMemberFromRoom(currentRoom, clientId);
          currentRoom = null;
        }
        const name = String(msg.name || '나그네').trim().slice(0, 12) || '나그네';
        room.members.push({
          id: clientId,
          name,
          themeIndex: getAvailableTheme(room),
          isBot: false,
          ready: false,
          ws,
        });
        currentRoom = room;
        ws.sendJSON({ type: 'room_joined', clientId, room: serializeRoom(room) });
        broadcastRoom(room);
        break;
      }

      case 'leave_room': {
        if (currentRoom) {
          removeMemberFromRoom(currentRoom, clientId);
          currentRoom = null;
        }
        ws.sendJSON({ type: 'left_room' });
        break;
      }

      case 'toggle_ready': {
        if (!currentRoom || currentRoom.status !== 'lobby') return;
        const m = currentRoom.members.find((x) => x.id === clientId);
        if (!m || m.id === currentRoom.hostId) return;
        m.ready = !m.ready;
        broadcastRoom(currentRoom);
        break;
      }

      case 'change_theme': {
        if (!currentRoom || currentRoom.status !== 'lobby') return;
        const m = currentRoom.members.find((x) => x.id === clientId);
        if (!m) return;
        const tIdx = Number(msg.themeIndex);
        if (tIdx < 0 || tIdx >= PLAYER_THEMES.length) return;
        if (currentRoom.members.some((x) => x.id !== clientId && x.themeIndex === tIdx)) {
          sendError('다른 분이 선택 중인 말 색상입니다.');
          return;
        }
        m.themeIndex = tIdx;
        broadcastRoom(currentRoom);
        break;
      }

      case 'set_options': {
        if (!currentRoom || currentRoom.status !== 'lobby' || currentRoom.hostId !== clientId) return;
        if (typeof msg.partyMode === 'boolean') {
          const prev = currentRoom.partyMode;
          currentRoom.partyMode = msg.partyMode;
          if (msg.partyMode && !prev) {
            currentRoom.enableNak = msg.enableNak !== false;
            currentRoom.enableEvents = msg.enableEvents !== false;
          } else if (!msg.partyMode) {
            currentRoom.enableNak = false;
            currentRoom.enableEvents = false;
          }
        }
        if (typeof msg.enableNak === 'boolean' && currentRoom.partyMode) currentRoom.enableNak = msg.enableNak;
        if (typeof msg.enableEvents === 'boolean' && currentRoom.partyMode) currentRoom.enableEvents = msg.enableEvents;
        if (msg.piecesPerPlayer === 3 || msg.piecesPerPlayer === 4) {
          currentRoom.piecesPerPlayer = msg.piecesPerPlayer;
        }
        broadcastRoom(currentRoom);
        break;
      }

      case 'add_bot': {
        if (!currentRoom || currentRoom.status !== 'lobby' || currentRoom.hostId !== clientId) return;
        if (currentRoom.members.length >= MAX_PLAYERS) {
          sendError('최대 4명까지 참가할 수 있습니다.');
          return;
        }
        const themeIndex = getAvailableTheme(currentRoom);
        const botId = `bot_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
        currentRoom.members.push({
          id: botId,
          name: BOT_NAMES[themeIndex] || `AI-${themeIndex + 1}`,
          themeIndex,
          isBot: true,
          ready: true,
          ws: null,
        });
        broadcastRoom(currentRoom);
        break;
      }

      case 'remove_bot': {
        if (!currentRoom || currentRoom.status !== 'lobby' || currentRoom.hostId !== clientId) return;
        const idx = currentRoom.members.findIndex((m) => m.id === msg.botId && m.isBot);
        if (idx !== -1) {
          currentRoom.members.splice(idx, 1);
          broadcastRoom(currentRoom);
        }
        break;
      }

      case 'start_game': {
        if (!currentRoom || currentRoom.hostId !== clientId) return;
        if (currentRoom.members.length < 2) {
          sendError('최소 2명 이상 필요합니다. 친구를 초대하거나 AI를 추가하세요!');
          return;
        }
        const notReady = currentRoom.members.find(
          (m) => !m.isBot && m.id !== currentRoom.hostId && !m.ready
        );
        if (notReady) {
          sendError(`${notReady.name}님이 아직 준비되지 않았습니다.`);
          return;
        }
        currentRoom.status = 'playing';
        currentRoom.game = createInitialGameState(
          currentRoom.members.map((m) => ({
            id: m.id,
            name: m.name,
            themeIndex: m.themeIndex,
            isBot: m.isBot,
            connected: true,
          })),
          {
            partyMode: currentRoom.partyMode,
            enableNak: currentRoom.enableNak,
            enableEvents: currentRoom.enableEvents,
            piecesPerPlayer: currentRoom.piecesPerPlayer,
          }
        );
        broadcastRoom(currentRoom);
        broadcastGameState(currentRoom);
        scheduleBotTurn(currentRoom);
        break;
      }

      case 'throw_yut': {
        if (!currentRoom || !currentRoom.game) return;
        const res = throwYut(currentRoom.game, clientId);
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        broadcastGameState(currentRoom);
        scheduleBotTurn(currentRoom);
        break;
      }

      case 'move_piece': {
        if (!currentRoom || !currentRoom.game) return;
        const res = movePiece(currentRoom.game, clientId, Number(msg.rollIndex), msg.pieceId);
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        broadcastGameState(currentRoom);
        scheduleBotTurn(currentRoom);
        break;
      }

      case 'rematch': {
        if (!currentRoom || currentRoom.hostId !== clientId) return;
        clearBotTimer(currentRoom);
        currentRoom.members = currentRoom.members.filter(
          (m) => (m.ws && m.ws.open) || m.id.startsWith('bot_')
        );
        if (currentRoom.members.length < 2) {
          currentRoom.status = 'lobby';
          currentRoom.game = null;
          broadcastRoom(currentRoom);
          broadcastToRoom(currentRoom, { type: 'returned_to_lobby' });
          return;
        }
        currentRoom.status = 'playing';
        currentRoom.game = createInitialGameState(
          currentRoom.members.map((m) => ({
            id: m.id,
            name: m.name,
            themeIndex: m.themeIndex,
            isBot: m.isBot,
            connected: true,
          })),
          {
            partyMode: currentRoom.partyMode,
            enableNak: currentRoom.enableNak,
            enableEvents: currentRoom.enableEvents,
            piecesPerPlayer: currentRoom.piecesPerPlayer,
          }
        );
        broadcastRoom(currentRoom);
        broadcastGameState(currentRoom);
        scheduleBotTurn(currentRoom);
        break;
      }

      case 'back_to_lobby': {
        if (!currentRoom || currentRoom.hostId !== clientId) return;
        clearBotTimer(currentRoom);
        currentRoom.members = currentRoom.members.filter(
          (m) => (m.ws && m.ws.open) || m.id.startsWith('bot_')
        );
        for (const m of currentRoom.members) {
          m.ready = m.isBot || m.id === currentRoom.hostId;
        }
        currentRoom.status = 'lobby';
        currentRoom.game = null;
        broadcastRoom(currentRoom);
        broadcastToRoom(currentRoom, { type: 'returned_to_lobby' });
        break;
      }

      case 'emoji': {
        if (!currentRoom) return;
        const m = currentRoom.members.find((x) => x.id === clientId);
        if (!m) return;
        const allowed = ['🎉', '😂', '😱', '🔥', '🍶', '👏'];
        const emoji = allowed.includes(msg.emoji) ? msg.emoji : '🎉';
        broadcastToRoom(currentRoom, {
          type: 'emoji',
          playerId: clientId,
          senderName: m.name,
          themeIndex: m.themeIndex,
          emoji,
        });
        break;
      }

      case 'chat': {
        if (!currentRoom) return;
        const m = currentRoom.members.find((x) => x.id === clientId);
        if (!m) return;
        const text = String(msg.text || '').trim().slice(0, 120);
        if (!text) return;
        broadcastToRoom(currentRoom, {
          type: 'chat',
          playerId: clientId,
          senderName: m.name,
          themeIndex: m.themeIndex,
          text,
          ts: Date.now(),
        });
        break;
      }
    }
  });

  ws.on('close', () => {
    if (currentRoom) {
      removeMemberFromRoom(currentRoom, clientId);
      currentRoom = null;
    }
  });
});

function getLocalIPs() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPs();
  console.log('\n==================================================');
  console.log('  🪵 윷놀이 한마당 - 멀티플레이 서버 실행 중!');
  console.log('==================================================');
  console.log(`  로컬 접속  : http://localhost:${PORT}`);
  if (ips.length > 0) {
    console.log(`  같은 Wi-Fi : http://${ips[0]}:${PORT}`);
  }
  console.log('  종료하려면 Ctrl+C 를 누르세요.');
  console.log('==================================================\n');
});
