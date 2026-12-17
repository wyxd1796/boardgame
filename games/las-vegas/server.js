// LAS VEGAS — HTTP Static + Authoritative Multiplayer WebSocket Server (2~5 Players + AI)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './wsServer.js';
import {
  PLAYER_COLORS,
  createInitialGameState,
  rollPlayerDice,
  placeDice,
  startNextRound,
  decideBotFace,
} from './shared/vegasEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');

const PORT = Number(process.env.PORT || 3001);
const MAX_PLAYERS = 5;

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
    res.end(JSON.stringify({ ok: true, game: 'las-vegas', rooms: rooms.size }));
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
const BOT_NAMES = ['딜러 루비', '하이롤러 잭', '골드 퀸', '매버릭', '에이스 VIP'];

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let tries = 0; tries < 50; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function getAvailableColor(room) {
  const used = new Set(room.members.map((m) => m.colorIndex));
  for (let i = 0; i < PLAYER_COLORS.length; i++) {
    if (!used.has(i)) return i;
  }
  return room.members.length % PLAYER_COLORS.length;
}

function serializeRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    members: room.members.map((m) => ({
      id: m.id,
      name: m.name,
      colorIndex: m.colorIndex,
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
  if (!room.game) return;
  if (room.game.phase !== 'roll' && room.game.phase !== 'choose') return;

  const active = room.game.players[room.game.turnIndex];
  if (!active || !active.isBot) return;

  const delay = room.game.phase === 'roll' ? 1350 : 1650;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!room.game) return;
    const current = room.game.players[room.game.turnIndex];
    if (!current || !current.isBot) return;

    if (room.game.phase === 'roll') {
      const res = rollPlayerDice(room.game, current.id);
      if (res.ok) {
        broadcastGameState(room);
        scheduleBotTurn(room);
      }
    } else if (room.game.phase === 'choose') {
      const face = decideBotFace(room.game, current.id);
      if (face != null) {
        const res = placeDice(room.game, current.id, face);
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
      if (!gp.name.endsWith('(AI)')) gp.name = `${gp.name.slice(0, 10)}(AI)`;
    }
    broadcastToRoom(room, {
      type: 'chat',
      senderName: 'DEALER',
      colorIndex: -1,
      text: `${member.name}님이 퇴장하여 AI 딜러가 이어서 플레이합니다.`,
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
  const clientId = `v_${clientCounter++}_${Math.random().toString(36).slice(2, 6)}`;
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
        const name = String(msg.name || '플레이어').trim().slice(0, 12) || '플레이어';
        const code = generateRoomCode();
        const room = {
          code,
          hostId: clientId,
          status: 'lobby',
          members: [
            { id: clientId, name, colorIndex: 0, isBot: false, ready: true, ws },
          ],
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
          sendError(`테이블 코드 [${code}]를 찾을 수 없습니다.`);
          return;
        }
        if (room.status !== 'lobby') {
          sendError('이미 게임이 진행 중인 테이블입니다.');
          return;
        }
        if (room.members.length >= MAX_PLAYERS) {
          sendError(`최대 정원(${MAX_PLAYERS}명)이 가득 찼습니다.`);
          return;
        }
        if (currentRoom) {
          removeMemberFromRoom(currentRoom, clientId);
          currentRoom = null;
        }
        const name = String(msg.name || '플레이어').trim().slice(0, 12) || '플레이어';
        room.members.push({
          id: clientId,
          name,
          colorIndex: getAvailableColor(room),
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

      case 'change_color': {
        if (!currentRoom || currentRoom.status !== 'lobby') return;
        const m = currentRoom.members.find((x) => x.id === clientId);
        if (!m) return;
        const cIdx = Number(msg.colorIndex);
        if (cIdx < 0 || cIdx >= PLAYER_COLORS.length) return;
        if (currentRoom.members.some((x) => x.id !== clientId && x.colorIndex === cIdx)) {
          sendError('다른 플레이어가 선택 중인 주사위 색상입니다.');
          return;
        }
        m.colorIndex = cIdx;
        broadcastRoom(currentRoom);
        break;
      }

      case 'add_bot': {
        if (!currentRoom || currentRoom.status !== 'lobby' || currentRoom.hostId !== clientId) return;
        if (currentRoom.members.length >= MAX_PLAYERS) {
          sendError(`최대 ${MAX_PLAYERS}명까지 참가 가능합니다.`);
          return;
        }
        const colorIndex = getAvailableColor(currentRoom);
        const botId = `bot_${Date.now().toString(36)}_${Math.floor(Math.random() * 999)}`;
        currentRoom.members.push({
          id: botId,
          name: BOT_NAMES[colorIndex] || `AI-${colorIndex + 1}`,
          colorIndex,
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
            colorIndex: m.colorIndex,
            isBot: m.isBot,
            connected: true,
          }))
        );
        broadcastRoom(currentRoom);
        broadcastGameState(currentRoom);
        scheduleBotTurn(currentRoom);
        break;
      }

      case 'roll_dice': {
        if (!currentRoom || !currentRoom.game) return;
        const res = rollPlayerDice(currentRoom.game, clientId);
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        broadcastGameState(currentRoom);
        break;
      }

      case 'place_dice': {
        if (!currentRoom || !currentRoom.game) return;
        const res = placeDice(currentRoom.game, clientId, Number(msg.face));
        if (!res.ok) {
          sendError(res.error);
          return;
        }
        broadcastGameState(currentRoom);
        scheduleBotTurn(currentRoom);
        break;
      }

      case 'next_round': {
        if (!currentRoom || !currentRoom.game) return;
        if (currentRoom.hostId !== clientId) {
          sendError('방장만 다음 라운드를 시작할 수 있습니다.');
          return;
        }
        const res = startNextRound(currentRoom.game);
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
            colorIndex: m.colorIndex,
            isBot: m.isBot,
            connected: true,
          }))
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
        const allowed = ['🤑', '😈', '😱', '🎲', '💀', '👏'];
        const emoji = allowed.includes(msg.emoji) ? msg.emoji : '🎲';
        broadcastToRoom(currentRoom, {
          type: 'emoji',
          playerId: clientId,
          senderName: m.name,
          colorIndex: m.colorIndex,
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
          colorIndex: m.colorIndex,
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
  console.log('  🎰 LAS VEGAS - 클래식 카지노 보드게임 서버 실행 중!');
  console.log('==================================================');
  console.log(`  로컬 접속  : http://localhost:${PORT}`);
  if (ips.length > 0) {
    console.log(`  같은 Wi-Fi : http://${ips[0]}:${PORT}`);
  }
  console.log('  종료하려면 Ctrl+C 를 누르세요.');
  console.log('==================================================\n');
});
