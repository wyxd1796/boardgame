/**
 * Shared Host-Authoritative Multiplayer Room Transport over Supabase Realtime
 *
 * Architecture:
 * - Zero custom backend servers required (runs 100% statically on Vercel + Supabase Realtime).
 * - Channel naming: `boardgame:<gameId>:<roomCode>`
 * - Host runs the game rules engine locally in-browser and broadcasts authoritative state via `h2c`.
 * - Guests send player actions via `c2h` and receive authoritative updates via `h2c`.
 * - Presence tracks online players and detects disconnects / host departures.
 */

import {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_JS_CDN,
} from './supabase-config.js';

let _supabasePromise = null;

export async function getSupabaseClient() {
  if (!_supabasePromise) {
    _supabasePromise = import(SUPABASE_JS_CDN).then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        realtime: {
          params: {
            eventsPerSecond: 20,
          },
        },
      })
    );
  }
  return _supabasePromise;
}

export function generateRoomCode(length = 4) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function generateClientId(prefix = 'p') {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}`;
}

export class SupabaseRoomTransport {
  constructor({ gameId, prefix = 'p' }) {
    this.gameId = gameId;
    this.clientId = generateClientId(prefix);
    this.supabase = null;
    this.channel = null;
    this.roomCode = null;
    this.role = null; // 'host' | 'guest' | null
    this._localHostReceiver = null;
    this._joinRetryTimer = null;
    this._joinTimeoutTimer = null;

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => {
        if (this.channel) {
          try {
            this.channel.untrack();
          } catch {
            // ignore unload errors
          }
        }
      });
    }
  }

  async init() {
    this.supabase = await getSupabaseClient();
    return this.clientId;
  }

  _channelName(code) {
    return `boardgame:${this.gameId}:${String(code).trim().toUpperCase()}`;
  }

  _clearJoinTimers() {
    if (this._joinRetryTimer) {
      clearTimeout(this._joinRetryTimer);
      this._joinRetryTimer = null;
    }
    if (this._joinTimeoutTimer) {
      clearTimeout(this._joinTimeoutTimer);
      this._joinTimeoutTimer = null;
    }
  }

  async leaveRoom() {
    this._clearJoinTimers();
    const ch = this.channel;
    this.channel = null;
    this.roomCode = null;
    this.role = null;
    this._localHostReceiver = null;

    if (ch && this.supabase) {
      try {
        await ch.untrack();
      } catch {
        // ignore
      }
      try {
        await this.supabase.removeChannel(ch);
      } catch {
        // ignore
      }
    }
  }

  /**
   * Create and host a Realtime room channel.
   */
  async hostRoom({
    code = generateRoomCode(4),
    onClientMessage,
    onLocalReceive,
    onMemberLeave,
    onError,
  }) {
    if (!this.supabase) await this.init();
    await this.leaveRoom();

    const normalizedCode = String(code).trim().toUpperCase();
    const topic = this._channelName(normalizedCode);
    const channel = this.supabase.channel(topic, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: this.clientId },
      },
    });

    this.channel = channel;
    this.roomCode = normalizedCode;
    this.role = 'host';
    this._localHostReceiver = onLocalReceive || null;

    channel.on('broadcast', { event: 'c2h' }, ({ payload }) => {
      if (!payload || !payload.from || !payload.msg) return;
      if (this.channel !== channel) return;
      onClientMessage?.(payload.from, payload.msg);
    });

    channel.on('presence', { event: 'leave' }, ({ key }) => {
      if (this.channel !== channel) return;
      if (!key || key === this.clientId) return;
      const state = channel.presenceState();
      if (!state[key] || state[key].length === 0) {
        onMemberLeave?.(key);
      }
    });

    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Supabase Realtime 연결 시간이 초과되었습니다.'));
        }
      }, 10000);

      channel.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            try {
              await channel.track({
                clientId: this.clientId,
                role: 'host',
                joinedAt: Date.now(),
              });
              resolve();
            } catch (trackErr) {
              reject(trackErr);
            }
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err || new Error(`채널 연결 실패 (${status})`));
          } else {
            onError?.('실시간 연결이 불안정합니다.');
          }
        }
      });
    });

    return normalizedCode;
  }

  /**
   * Send a message from the Host to a specific client (or itself).
   */
  sendFromHost(targetClientId, msg) {
    if (targetClientId === this.clientId) {
      queueMicrotask(() => this._localHostReceiver?.(msg));
      return;
    }
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'h2c',
      payload: { to: targetClientId, msg },
    });
  }

  /**
   * Broadcast a message from the Host to every member in the room (including Host).
   */
  broadcastFromHost(msg) {
    queueMicrotask(() => this._localHostReceiver?.(msg));
    if (!this.channel) return;
    this.channel.send({
      type: 'broadcast',
      event: 'h2c',
      payload: { to: '*', msg },
    });
  }

  /**
   * Join an existing room hosted by another player.
   */
  async joinRoom({
    code,
    joinPayload,
    onServerMessage,
    onHostLeft,
    onError,
    timeoutMs = 5000,
    notFoundMessage,
  }) {
    if (!this.supabase) await this.init();
    await this.leaveRoom();

    const normalizedCode = String(code || '').trim().toUpperCase();
    const topic = this._channelName(normalizedCode);
    const channel = this.supabase.channel(topic, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: this.clientId },
      },
    });

    this.channel = channel;
    this.roomCode = normalizedCode;
    this.role = 'guest';

    let receivedAck = false;

    channel.on('broadcast', { event: 'h2c' }, ({ payload }) => {
      if (this.channel !== channel) return;
      if (!payload || !payload.msg) return;
      if (payload.to !== '*' && payload.to !== this.clientId) return;
      if (!receivedAck) {
        receivedAck = true;
        this._clearJoinTimers();
      }
      onServerMessage?.(payload.msg);
    });

    channel.on('presence', { event: 'leave' }, ({ leftPresences }) => {
      if (this.channel !== channel) return;
      const hostWasLeaving = (leftPresences || []).some((p) => p && p.role === 'host');
      if (!hostWasLeaving) return;
      const state = channel.presenceState();
      const stillHasHost = Object.values(state)
        .flat()
        .some((p) => p && p.role === 'host');
      if (!stillHasHost) {
        onHostLeft?.();
      }
    });

    await new Promise((resolve, reject) => {
      let settled = false;
      const subTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Supabase Realtime 연결 시간이 초과되었습니다.'));
        }
      }, 10000);

      channel.subscribe(async (status, err) => {
        if (status === 'SUBSCRIBED') {
          if (!settled) {
            settled = true;
            clearTimeout(subTimer);
            try {
              await channel.track({
                clientId: this.clientId,
                role: 'guest',
                joinedAt: Date.now(),
              });
              resolve();
            } catch (trackErr) {
              reject(trackErr);
            }
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (!settled) {
            settled = true;
            clearTimeout(subTimer);
            reject(err || new Error(`채널 연결 실패 (${status})`));
          } else {
            onError?.('실시간 연결이 끊어졌습니다.');
          }
        }
      });
    });

    const sendJoin = () => {
      if (this.channel !== channel || receivedAck) return;
      channel.send({
        type: 'broadcast',
        event: 'c2h',
        payload: { from: this.clientId, msg: joinPayload },
      });
    };

    sendJoin();

    // Retry once in case channel/presence handshake settled slightly later
    this._joinRetryTimer = setTimeout(() => {
      sendJoin();
    }, 1000);

    this._joinTimeoutTimer = setTimeout(async () => {
      if (this.channel === channel && !receivedAck) {
        await this.leaveRoom();
        onError?.(
          notFoundMessage || `방 코드 [${normalizedCode}]를 찾을 수 없습니다. (방장이 접속 중인지 확인하세요)`
        );
      }
    }, timeoutMs);
  }

  /**
   * Send an action from Guest to Host.
   */
  sendToHost(msg) {
    if (!this.channel || this.role !== 'guest') return false;
    this.channel.send({
      type: 'broadcast',
      event: 'c2h',
      payload: { from: this.clientId, msg },
    });
    return true;
  }
}
