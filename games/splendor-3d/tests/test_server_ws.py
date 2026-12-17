"""
End-to-end HTTP Static + RFC 6455 WebSocket Multiplayer Integration Test.
Verifies HTTP asset serving, room creation/joining, live turn broadcast, and T30 privacy over WebSocket.
"""

import asyncio
import base64
import json
import os
import struct
import unittest

from server.server import SplendorServer


async def ws_connect(host: str, port: int):
    reader, writer = await asyncio.open_connection(host, port)
    key = base64.b64encode(os.urandom(16)).decode("ascii")
    req = (
        f"GET /ws HTTP/1.1\r\n"
        f"Host: {host}:{port}\r\n"
        f"Upgrade: websocket\r\n"
        f"Connection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\n"
        f"Sec-WebSocket-Version: 13\r\n\r\n"
    ).encode("ascii")
    writer.write(req)
    await writer.drain()
    # Read HTTP 101 response headers
    status = await reader.readline()
    assert b"101" in status, f"Unexpected WS handshake: {status}"
    while True:
        line = await reader.readline()
        if line in (b"\r\n", b"\n", b""):
            break
    return reader, writer


async def ws_send_json(writer: asyncio.StreamWriter, obj: dict):
    payload = json.dumps(obj).encode("utf-8")
    mask = os.urandom(4)
    header = bytearray([0x81])
    length = len(payload)
    if length < 126:
        header.append(0x80 | length)
    else:
        header.append(0x80 | 126)
        header.extend(struct.pack("!H", length))
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    writer.write(bytes(header) + mask + masked)
    await writer.drain()


async def ws_recv_json(reader: asyncio.StreamReader) -> dict:
    head = await asyncio.wait_for(reader.readexactly(2), timeout=5)
    length = head[1] & 0x7F
    if length == 126:
        length = struct.unpack("!H", await reader.readexactly(2))[0]
    elif length == 127:
        length = struct.unpack("!Q", await reader.readexactly(8))[0]
    data = await reader.readexactly(length)
    return json.loads(data.decode("utf-8"))


class TestMultiplayerServer(unittest.IsolatedAsyncioTestCase):
    async def test_http_and_websocket_multiplayer_flow(self):
        srv = SplendorServer()
        server = await asyncio.start_server(srv.handle_client, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]

        try:
            # 1. Verify HTTP static file serving
            r, w = await asyncio.open_connection("127.0.0.1", port)
            w.write(b"GET / HTTP/1.1\r\nHost: localhost\r\n\r\n")
            await w.drain()
            resp = await r.read()
            w.close()
            self.assertIn(b"200 OK", resp)
            self.assertIn(b"SPLENDOR", resp)

            # 2. Connect Player 1 & Player 2 over WebSocket
            r1, w1 = await ws_connect("127.0.0.1", port)
            r2, w2 = await ws_connect("127.0.0.1", port)

            m1 = await ws_recv_json(r1)
            m2 = await ws_recv_json(r2)
            self.assertEqual(m1["type"], "WELCOME")
            self.assertEqual(m2["type"], "WELCOME")
            p1_id, p2_id = m1["playerId"], m2["playerId"]

            # 3. Create & Join Room
            await ws_send_json(w1, {"type": "CREATE_ROOM", "name": "Alice", "maxPlayers": 2})
            room_msg = await ws_recv_json(r1)
            self.assertEqual(room_msg["type"], "ROOM_UPDATE")
            code = room_msg["room"]["code"]

            await ws_send_json(w2, {"type": "JOIN_ROOM", "code": code, "name": "Bob"})
            ru1 = await ws_recv_json(r1)
            ru2 = await ws_recv_json(r2)
            self.assertEqual(len(ru1["room"]["seats"]), 2)
            self.assertEqual(len(ru2["room"]["seats"]), 2)

            # 4. Start Game
            await ws_send_json(w1, {"type": "START_GAME"})
            gs1 = await ws_recv_json(r1)
            gs2 = await ws_recv_json(r2)
            self.assertEqual(gs1["type"], "GAME_STATE")
            self.assertEqual(gs2["type"], "GAME_STATE")

            # 5. Active player performs blind deck reserve -> verify privacy (T30) over live WS!
            active_idx = gs1["view"]["currentPlayerIndex"]
            active_id = gs1["view"]["players"][active_idx]["id"]
            active_w = w1 if active_id == p1_id else w2
            await ws_send_json(
                active_w,
                {
                    "type": "GAME_COMMAND",
                    "command": {
                        "type": "RESERVE_DECK",
                        "tier": 2,
                        "version": gs1["view"]["version"],
                        "commandId": "ws-test-1",
                    },
                },
            )
            after1 = await ws_recv_json(r1)
            after2 = await ws_recv_json(r2)
            owner_view = after1["view"] if active_id == p1_id else after2["view"]
            other_view = after2["view"] if active_id == p1_id else after1["view"]

            self.assertIsNotNone(owner_view["players"][active_idx]["reserved"][0]["cardId"])
            self.assertIsNone(other_view["players"][active_idx]["reserved"][0]["cardId"])

            # 6. Verify real-time CHAT and EMOJI broadcasts across both clients
            await ws_send_json(w1, {"type": "CHAT", "text": "안녕하세요!"})
            c1 = await ws_recv_json(r1)
            c2 = await ws_recv_json(r2)
            self.assertEqual(c1["type"], "CHAT")
            self.assertEqual(c2["text"], "안녕하세요!")
            self.assertEqual(c2["senderName"], "Alice")

            await ws_send_json(w2, {"type": "EMOJI", "emoji": "💎"})
            e1 = await ws_recv_json(r1)
            e2 = await ws_recv_json(r2)
            self.assertEqual(e1["type"], "EMOJI")
            self.assertEqual(e1["emoji"], "💎")
            self.assertEqual(e2["senderName"], "Bob")

            w1.close()
            w2.close()
        finally:
            server.close()
            await server.wait_closed()


if __name__ == "__main__":
    unittest.main()
