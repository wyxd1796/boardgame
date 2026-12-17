// Arkham-LCG Modular Web Boardgame Server (Zero-dependency Node.js HTTP + WebSocket, Port 3003)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './wsServer.js';
import { DomainError, ERROR_CODES } from './packages/contracts/index.js';
import { ContentRegistry } from './packages/content-registry/index.js';
import { SessionService } from './packages/session-service/index.js';
import { RULE_PROFILES, buildStarterDeckEntries } from './packages/rules-engine/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const CONTENT_DIR = path.join(__dirname, 'content');
const STORAGE_FILE = path.join(__dirname, 'data', 'store.json');
const PORT = Number(process.env.PORT || 3003);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const registry = ContentRegistry.loadFromDirectory(CONTENT_DIR);
const sessionService = new SessionService({
  registry,
  storagePath: STORAGE_FILE,
  defaultProfile: 'demo',
});

// ---- Multiplayer Rooms (in-memory lobby for 1~4 players + optional AI ally) ----
const rooms = new Map();
const wsSubscribers = new Map(); // client -> { sessionId, playerId, revealAll, roomCode }

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 40; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

function broadcastSession(sessionId) {
  for (const [client, sub] of wsSubscribers.entries()) {
    if (!client.open) continue;
    if (sub.sessionId === sessionId) {
      try {
        const view = sessionService.getSessionView(sessionId, {
          viewerPlayerId: sub.playerId,
          revealAll: sub.revealAll,
        });
        client.sendJSON({ type: 'session_view', view });
      } catch {
        // ignore
      }
    }
  }
}

function broadcastRoom(roomCode) {
  const room = rooms.get(roomCode);
  if (!room) return;
  for (const [client, sub] of wsSubscribers.entries()) {
    if (!client.open) continue;
    if (sub.roomCode === roomCode) {
      client.sendJSON({ type: 'room_update', room });
    }
  }
}

sessionService.onSessionUpdated((sessionId) => broadcastSession(sessionId));

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new DomainError(ERROR_CODES.VALIDATION_ERROR, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJSON(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(JSON.stringify(data));
}

function handleError(res, err) {
  if (err instanceof DomainError) {
    const statusMap = {
      [ERROR_CODES.NOT_FOUND]: 404,
      [ERROR_CODES.FORBIDDEN]: 403,
      [ERROR_CODES.STALE_VERSION]: 409,
      [ERROR_CODES.RESULT_ID_CONFLICT]: 409,
      [ERROR_CODES.COMMAND_CONFLICT]: 409,
      [ERROR_CODES.PACK_HASH_CONFLICT]: 409,
    };
    sendJSON(res, statusMap[err.code] || 400, { ok: false, error: err.toJSON() });
    return;
  }
  console.error('[Server Error]', err);
  sendJSON(res, 500, { ok: false, error: { code: 'INTERNAL_ERROR', message: err.message } });
}

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const addrs of Object.values(nets)) {
    for (const a of addrs || []) {
      if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
    }
  }
  return ips;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);
    const method = req.method || 'GET';

    // ---- API Routes ----
    if (pathname === '/api/health' && method === 'GET') {
      return sendJSON(res, 200, {
        ok: true,
        game: 'arkham-lcg',
        port: PORT,
        lan_ips: getLocalIPs(),
        sessions: sessionService.sessions.size,
        campaigns: sessionService.campaigns.size,
      });
    }

    if (pathname === '/content/packs' && method === 'GET') {
      return sendJSON(res, 200, {
        ok: true,
        packs: registry.listPublicPacks(),
        profiles: Object.values(RULE_PROFILES),
        cards: registry.listCards(),
        scenarios: registry.listScenarios(),
        campaigns: registry.listCampaigns(),
        locales: { ko: registry.getLocaleStrings('ko') },
        default_lock: sessionService.defaultLock,
      });
    }

    if (pathname === '/decks/validate' && method === 'POST') {
      const body = await readBody(req);
      const result = sessionService.validateDeckSubmission(body);
      return sendJSON(res, 200, { ok: true, ...result });
    }

    // Campaigns
    if (pathname === '/campaigns' && method === 'GET') {
      return sendJSON(res, 200, { ok: true, campaigns: sessionService.listCampaigns() });
    }

    if (pathname === '/campaigns' && method === 'POST') {
      const body = await readBody(req);
      const cp = sessionService.createCampaign({
        campaign_ref: body.campaign_ref || { id: 'demo:campaign:midnight_signal', revision: '1.0.0' },
        party: body.party,
        difficulty: body.difficulty || 'standard',
        rules_profile: body.rules_profile || 'demo',
      });
      return sendJSON(res, 201, { ok: true, campaign: cp });
    }

    const cpMatch = pathname.match(/^\/campaigns\/([^/]+)(?:\/([^/]+))?$/);
    if (cpMatch) {
      const cpId = cpMatch[1];
      const sub = cpMatch[2];
      if (!sub && method === 'GET') {
        const cp = sessionService.getCampaign(cpId);
        const decks = {};
        for (const [invId, m] of Object.entries(cp.party)) {
          decks[invId] = sessionService.deckSnapshots.get(m.deck_snapshot_id) || null;
        }
        return sendJSON(res, 200, { ok: true, campaign: cp, decks });
      }
      if (sub === 'start' && method === 'POST') {
        const body = await readBody(req);
        const started = sessionService.startCampaignScenario(cpId, body);
        return sendJSON(res, 201, { ok: true, ...started });
      }
      if (sub === 'apply-result' && method === 'POST') {
        const body = await readBody(req);
        const applied = sessionService.applyCampaignResult(cpId, body.session_id);
        return sendJSON(res, 200, { ok: true, ...applied });
      }
      if (sub === 'upgrade' && method === 'POST') {
        const body = await readBody(req);
        const upgraded = sessionService.upgradeCampaignDeck(cpId, body);
        return sendJSON(res, 200, { ok: true, ...upgraded });
      }
      if (sub === 'advance-upgrade' && method === 'POST') {
        const advanced = sessionService.advanceCampaignUpgrade(cpId);
        return sendJSON(res, 200, { ok: true, ...advanced });
      }
    }

    // Sessions
    if (pathname === '/sessions' && method === 'GET') {
      return sendJSON(res, 200, { ok: true, sessions: sessionService.listSessions() });
    }

    if (pathname === '/sessions/standalone' && method === 'POST') {
      const body = await readBody(req);
      const started = sessionService.startStandaloneSession(body);
      return sendJSON(res, 201, { ok: true, ...started });
    }

    const sessMatch = pathname.match(/^\/sessions\/([^/]+)\/(view|commands|events|result)$/);
    if (sessMatch) {
      const sessionId = sessMatch[1];
      const sub = sessMatch[2];
      const actorPlayerId = req.headers['x-player-id'] || urlObj.searchParams.get('player_id') || null;
      const revealAll = urlObj.searchParams.get('reveal_all') === '1';

      if (sub === 'view' && method === 'GET') {
        const view = sessionService.getSessionView(sessionId, { viewerPlayerId: actorPlayerId, revealAll });
        return sendJSON(res, 200, { ok: true, view });
      }
      if (sub === 'events' && method === 'GET') {
        const after = Number(urlObj.searchParams.get('after') || 0);
        const out = sessionService.getSessionEvents(sessionId, { viewerPlayerId: actorPlayerId, revealAll, after });
        return sendJSON(res, 200, { ok: true, ...out });
      }
      if (sub === 'result' && method === 'GET') {
        const result = sessionService.getOrBuildScenarioResult(sessionId);
        return sendJSON(res, 200, { ok: true, result });
      }
      if (sub === 'commands' && method === 'POST') {
        const body = await readBody(req);
        const out = sessionService.submitCommand(sessionId, body, { actorPlayerId });
        const view = sessionService.getSessionView(sessionId, { viewerPlayerId: actorPlayerId, revealAll });
        return sendJSON(res, 200, { ...out, view });
      }
    }

    // Multiplayer Rooms API
    if (pathname === '/rooms' && method === 'POST') {
      const body = await readBody(req);
      const code = generateRoomCode();
      const playerId = body.player_id || `p_${Date.now().toString(36)}`;
      const room = {
        code,
        host_id: playerId,
        mode: body.mode || 'campaign', // 'campaign' | 'standalone'
        difficulty: body.difficulty || 'standard',
        rules_profile: body.rules_profile || 'demo',
        route: body.route || 'normal',
        status: 'lobby',
        session_id: null,
        campaign_id: null,
        members: [
          {
            player_id: playerId,
            name: body.player_name || '조사자 1',
            investigator_id_ref: body.investigator_id_ref || 'demo:card:researcher',
            is_bot: false,
            ready: true,
          },
        ],
      };
      rooms.set(code, room);
      return sendJSON(res, 201, { ok: true, room, player_id: playerId });
    }

    const roomMatch = pathname.match(/^\/rooms\/([^/]+)(?:\/([^/]+))?$/);
    if (roomMatch) {
      const code = roomMatch[1].toUpperCase();
      const sub = roomMatch[2];
      const room = rooms.get(code);
      if (!room) throw new DomainError(ERROR_CODES.NOT_FOUND, `Room ${code} not found`);

      if (!sub && method === 'GET') {
        return sendJSON(res, 200, { ok: true, room });
      }
      if (sub === 'join' && method === 'POST') {
        const body = await readBody(req);
        if (room.status !== 'lobby') throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Room already started');
        if (room.members.length >= 4) throw new DomainError(ERROR_CODES.ILLEGAL_ACTION, 'Room is full (max 4)');
        const playerId = body.player_id || `p_${Date.now().toString(36)}_${room.members.length + 1}`;
        const existing = room.members.find((m) => m.player_id === playerId);
        if (!existing) {
          const defaultInvs = ['demo:card:researcher', 'demo:card:warden', 'demo:card:occultist'];
          const used = new Set(room.members.map((m) => m.investigator_id_ref));
          const pick = defaultInvs.find((id) => !used.has(id)) || defaultInvs[0];
          room.members.push({
            player_id: playerId,
            name: body.player_name || `조사자 ${room.members.length + 1}`,
            investigator_id_ref: body.investigator_id_ref || pick,
            is_bot: Boolean(body.is_bot),
            ready: true,
          });
        }
        broadcastRoom(code);
        return sendJSON(res, 200, { ok: true, room, player_id: playerId });
      }
      if (sub === 'update' && method === 'POST') {
        const body = await readBody(req);
        if (body.difficulty) room.difficulty = body.difficulty;
        if (body.mode) room.mode = body.mode;
        if (body.route) room.route = body.route;
        if (body.rules_profile) room.rules_profile = body.rules_profile;
        if (body.player_id && body.investigator_id_ref) {
          const m = room.members.find((x) => x.player_id === body.player_id);
          if (m) m.investigator_id_ref = body.investigator_id_ref;
        }
        if (body.remove_player_id) {
          room.members = room.members.filter((x) => x.player_id !== body.remove_player_id);
        }
        broadcastRoom(code);
        return sendJSON(res, 200, { ok: true, room });
      }
      if (sub === 'start' && method === 'POST') {
        const party = room.members.map((m, idx) => ({
          investigator_id: `i_${String(idx + 1).padStart(3, '0')}`,
          investigator_ref: { id: m.investigator_id_ref, revision: '1.0.0' },
          owner_player_id: m.player_id,
          is_bot: m.is_bot,
        }));

        if (room.mode === 'campaign') {
          const cp = sessionService.createCampaign({
            campaign_ref: { id: 'demo:campaign:midnight_signal', revision: '1.0.0' },
            party,
            difficulty: room.difficulty,
            rules_profile: room.rules_profile,
          });
          const started = sessionService.startCampaignScenario(cp.campaign_instance_id);
          room.campaign_id = cp.campaign_instance_id;
          room.session_id = started.session_id;
          room.status = 'playing';
        } else {
          const started = sessionService.startStandaloneSession({
            scenario_ref: { id: 'demo:scenario:station', revision: '1.0.0' },
            difficulty: room.difficulty,
            parameters: { route: room.route || 'normal' },
            party,
            rules_profile: room.rules_profile,
          });
          room.session_id = started.session_id;
          room.status = 'playing';
        }
        broadcastRoom(code);
        return sendJSON(res, 200, { ok: true, room });
      }
    }

    // ---- Static Files ----
    let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const fullPath = path.resolve(PUBLIC_DIR, relPath);
    if (!fullPath.startsWith(PUBLIC_DIR)) {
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
  } catch (err) {
    handleError(res, err);
  }
});

attachWebSocketServer(server, (client) => {
  wsSubscribers.set(client, { sessionId: null, playerId: null, revealAll: false, roomCode: null });

  client.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      const sub = wsSubscribers.get(client);
      if (!sub) return;
      if (msg.type === 'subscribe_session') {
        sub.sessionId = msg.session_id;
        sub.playerId = msg.player_id || null;
        sub.revealAll = Boolean(msg.reveal_all);
        const view = sessionService.getSessionView(sub.sessionId, {
          viewerPlayerId: sub.playerId,
          revealAll: sub.revealAll,
        });
        client.sendJSON({ type: 'session_view', view });
      } else if (msg.type === 'subscribe_room') {
        sub.roomCode = (msg.room_code || '').toUpperCase();
        const room = rooms.get(sub.roomCode);
        if (room) client.sendJSON({ type: 'room_update', room });
      }
    } catch (err) {
      client.sendJSON({ type: 'error', error: err.message });
    }
  });

  client.on('close', () => {
    wsSubscribers.delete(client);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPs();
  console.log('==================================================');
  console.log('  아컴호러형 협력 카드게임 (ARKHAM LCG) 서버 가동');
  console.log(`  로컬 접속  : http://localhost:${PORT}`);
  if (ips.length) console.log(`  같은 Wi-Fi : http://${ips[0]}:${PORT}`);
  console.log('==================================================');
});
