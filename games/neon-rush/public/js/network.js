// Online Multiplayer WebSocket Client Manager

export class NetworkClient {
  constructor() {
    this.ws = null;
    this.clientId = null;
    this.connected = false;
    this.handlers = new Map();
    this._reconnectTimer = null;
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

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${location.host}`;

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.connected = false;
      this.emit('status', { connected: false });
      return;
    }

    this.ws.addEventListener('open', () => {
      this.connected = true;
      this.emit('status', { connected: true });
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.clientId = msg.clientId;
      }
      this.emit(msg.type, msg);
    });

    this.ws.addEventListener('close', () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.emit('status', { connected: false, dropped: wasConnected });
      this._scheduleReconnect();
    });

    this.ws.addEventListener('error', () => {
      this.connected = false;
      this.emit('status', { connected: false });
    });
  }

  _scheduleReconnect() {
    if (this._reconnectTimer) return;
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this.connect();
    }, 2500);
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(obj));
    return true;
  }
}
