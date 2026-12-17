// Zero-dependency RFC 6455 WebSocket Server for Node.js
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

export class WSClient extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.open = true;
    this._buffer = Buffer.alloc(0);
    this._fragments = [];
    this._fragOpcode = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('end', () => this._handleClose());
    socket.on('error', () => this._handleClose());
  }

  send(data) {
    if (!this.open || this.socket.destroyed) return;
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    this._sendFrame(0x1, payload);
  }

  sendJSON(obj) {
    this.send(JSON.stringify(obj));
  }

  ping() {
    if (!this.open || this.socket.destroyed) return;
    this._sendFrame(0x9, Buffer.alloc(0));
  }

  close(code = 1000) {
    if (!this.open) return;
    const buf = Buffer.alloc(2);
    buf.writeUInt16BE(code, 0);
    try {
      this._sendFrame(0x8, buf);
    } catch {
      // ignore
    }
    this._handleClose();
    try {
      this.socket.end();
    } catch {
      // ignore
    }
  }

  _sendFrame(opcode, payload) {
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payload]));
    } catch {
      this._handleClose();
    }
  }

  _onData(chunk) {
    this._buffer = Buffer.concat([this._buffer, chunk]);
    // Guard against abusive frame sizes (> 1MB)
    if (this._buffer.length > 1024 * 1024) {
      this.close(1009);
      return;
    }

    while (this._buffer.length >= 2) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < 4) return;
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) return;
        const bigLen = this._buffer.readBigUInt64BE(2);
        if (bigLen > 1024n * 1024n) {
          this.close(1009);
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this._buffer.length < offset + maskLen + payloadLen) return;

      let payload;
      if (masked) {
        const maskKey = this._buffer.subarray(offset, offset + 4);
        const raw = this._buffer.subarray(offset + 4, offset + 4 + payloadLen);
        payload = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = raw[i] ^ maskKey[i & 3];
        }
      } else {
        payload = Buffer.from(this._buffer.subarray(offset, offset + payloadLen));
      }

      this._buffer = this._buffer.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        // Close
        this.close(1000);
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        this._sendFrame(0xa, payload);
      } else if (opcode === 0xa) {
        // Pong
        this.emit('pong');
      } else if (opcode === 0x0) {
        // Continuation
        if (this._fragOpcode !== null) {
          this._fragments.push(payload);
          if (fin) {
            const full = Buffer.concat(this._fragments);
            const op = this._fragOpcode;
            this._fragments = [];
            this._fragOpcode = null;
            if (op === 0x1) this.emit('message', full.toString('utf8'));
          }
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (fin) {
          if (opcode === 0x1) this.emit('message', payload.toString('utf8'));
        } else {
          this._fragOpcode = opcode;
          this._fragments = [payload];
        }
      }
    }
  }

  _handleClose() {
    if (!this.open) return;
    this.open = false;
    this.emit('close');
  }
}

export function attachWebSocketServer(httpServer, onConnection) {
  const clients = new Set();

  httpServer.on('upgrade', (req, socket) => {
    const upgradeHeader = (req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgradeHeader !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ];
    socket.write(headers.join('\r\n'));

    const client = new WSClient(socket);
    clients.add(client);
    client.on('close', () => clients.delete(client));
    onConnection(client, req);
  });

  // Periodic keepalive ping
  const interval = setInterval(() => {
    for (const c of clients) {
      c.ping();
    }
  }, 25000);
  interval.unref?.();

  return { clients };
}
