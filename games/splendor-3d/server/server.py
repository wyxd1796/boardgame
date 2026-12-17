"""
Zero-Dependency Async HTTP Static Server + RFC 6455 WebSocket Multiplayer Server for Splendor 3D.
Run directly with Python 3.10+: `python -m server.server --port 8765`
"""

from __future__ import annotations
import argparse
import asyncio
import base64
import hashlib
import json
import mimetypes
import os
import random
import socket
import string
import struct
import uuid
import webbrowser
from pathlib import Path
from typing import Any, Dict, List, Optional

from .ai import choose_ai_command
from .engine import RuleError, apply_command, create_game, get_player_view

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
PUBLIC_DIR = (Path(__file__).resolve().parent.parent / "public").resolve()

MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


class WebSocketConn:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        self.reader = reader
        self.writer = writer
        self.player_id = f"u-{uuid.uuid4().hex[:8]}"
        self.room_code: Optional[str] = None
        self.closed = False

    async def send_json(self, payload: Dict[str, Any]) -> None:
        if self.closed:
            return
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        await self.send_frame(0x1, data)

    async def send_frame(self, opcode: int, data: bytes) -> None:
        if self.closed:
            return
        header = bytearray()
        header.append(0x80 | opcode)
        length = len(data)
        if length < 126:
            header.append(length)
        elif length < 65536:
            header.append(126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(127)
            header.extend(struct.pack("!Q", length))
        try:
            self.writer.write(bytes(header) + data)
            await self.writer.drain()
        except Exception:
            self.closed = True

    async def read_message(self) -> Optional[str]:
        while not self.closed:
            try:
                head = await self.reader.readexactly(2)
            except (asyncio.IncompleteReadError, ConnectionError, OSError):
                self.closed = True
                return None

            b1, b2 = head[0], head[1]
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F

            if length == 126:
                ext = await self.reader.readexactly(2)
                length = struct.unpack("!H", ext)[0]
            elif length == 127:
                ext = await self.reader.readexactly(8)
                length = struct.unpack("!Q", ext)[0]

            mask_key = await self.reader.readexactly(4) if masked else b""
            payload = await self.reader.readexactly(length) if length > 0 else b""
            if masked:
                payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload))

            if opcode == 0x8:  # Close
                self.closed = True
                await self.send_frame(0x8, b"")
                return None
            if opcode == 0x9:  # Ping
                await self.send_frame(0xA, payload)
                continue
            if opcode == 0xA:  # Pong
                continue
            if opcode == 0x1:  # Text
                return payload.decode("utf-8", errors="replace")
        return None

    async def close(self) -> None:
        self.closed = True
        try:
            self.writer.close()
            await self.writer.wait_closed()
        except Exception:
            pass


class GameRoom:
    def __init__(self, code: str, host_conn: WebSocketConn, host_name: str, max_players: int = 4):
        self.code = code
        self.host_id = host_conn.player_id
        self.max_players = max(2, min(4, max_players))
        self.seats: List[Dict[str, Any]] = [
            {"id": host_conn.player_id, "name": host_name[:14], "isAI": False, "aiLevel": "medium"}
        ]
        self.conns: Dict[str, WebSocketConn] = {host_conn.player_id: host_conn}
        self.state: Optional[Dict[str, Any]] = None
        self.ai_task: Optional[asyncio.Task] = None

    def summary(self) -> Dict[str, Any]:
        return {
            "code": self.code,
            "hostId": self.host_id,
            "maxPlayers": self.max_players,
            "started": self.state is not None,
            "seats": list(self.seats),
        }

    async def broadcast_room(self) -> None:
        msg = {"type": "ROOM_UPDATE", "room": self.summary()}
        for conn in list(self.conns.values()):
            await conn.send_json(msg)

    async def broadcast_state(self, events: List[Dict[str, Any]]) -> None:
        if self.state is None:
            return
        for pid, conn in list(self.conns.items()):
            view = get_player_view(self.state, pid)
            # Sanitize blind reserve cardId inside events for non-owners
            san_events = []
            for ev in events:
                if ev.get("type") == "CARD_RESERVED" and ev.get("isBlind") and ev.get("playerId") != pid:
                    ev_c = dict(ev)
                    ev_c["cardId"] = None
                    san_events.append(ev_c)
                else:
                    san_events.append(ev)
            await conn.send_json({"type": "GAME_STATE", "view": view, "events": san_events})

    def schedule_ai_if_needed(self) -> None:
        if self.ai_task and not self.ai_task.done():
            self.ai_task.cancel()
        if self.state is None or self.state["phase"] == "FINISHED":
            return
        active = self.state["players"][self.state["currentPlayerIndex"]]
        if not active["isAI"]:
            return
        self.ai_task = asyncio.create_task(self._run_ai_loop())

    async def _run_ai_loop(self) -> None:
        try:
            while self.state is not None and self.state["phase"] != "FINISHED":
                active = self.state["players"][self.state["currentPlayerIndex"]]
                if not active["isAI"]:
                    break
                await asyncio.sleep(0.85)
                if self.state is None or self.state["phase"] == "FINISHED":
                    break
                ai_view = get_player_view(self.state, active["id"])
                cmd = choose_ai_command(ai_view, active["id"], active["aiLevel"])
                res = apply_command(self.state, cmd)
                await self.broadcast_state(res["events"])
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            print(f"[Room {self.code}] AI loop error: {exc}")


class SplendorServer:
    def __init__(self) -> None:
        self.rooms: Dict[str, GameRoom] = {}

    def _gen_room_code(self) -> str:
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        for _ in range(100):
            code = "".join(random.choice(alphabet) for _ in range(4))
            if code not in self.rooms:
                return code
        return uuid.uuid4().hex[:4].upper()

    async def handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            req_line_raw = await asyncio.wait_for(reader.readline(), timeout=15)
            if not req_line_raw:
                writer.close()
                return
            req_line = req_line_raw.decode("latin-1").strip()
            parts = req_line.split(" ")
            if len(parts) < 2:
                writer.close()
                return
            method, raw_path = parts[0], parts[1]

            headers: Dict[str, str] = {}
            while True:
                line = await reader.readline()
                if not line or line in (b"\r\n", b"\n"):
                    break
                decoded = line.decode("latin-1").strip()
                if ":" in decoded:
                    k, v = decoded.split(":", 1)
                    headers[k.strip().lower()] = v.strip()

            path = raw_path.split("?", 1)[0]

            if path == "/ws" and headers.get("upgrade", "").lower() == "websocket":
                await self._handle_websocket(reader, writer, headers)
            elif method in ("GET", "HEAD"):
                await self._handle_http_static(writer, path, head_only=(method == "HEAD"))
            else:
                await self._send_http_error(writer, 405, "Method Not Allowed")
        except Exception:
            try:
                writer.close()
            except Exception:
                pass

    async def _handle_http_static(self, writer: asyncio.StreamWriter, path: str, head_only: bool = False) -> None:
        if path == "/":
            path = "/index.html"
        rel = path.lstrip("/")
        target = (PUBLIC_DIR / rel).resolve()
        if not str(target).startswith(str(PUBLIC_DIR)) or not target.is_file():
            await self._send_http_error(writer, 404, "Not Found")
            return

        ext = target.suffix.lower()
        ctype = MIME_OVERRIDES.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        body = target.read_bytes()
        resp = (
            f"HTTP/1.1 200 OK\r\n"
            f"Content-Type: {ctype}\r\n"
            f"Content-Length: {len(body)}\r\n"
            f"Cache-Control: no-cache\r\n"
            f"Connection: close\r\n\r\n"
        ).encode("latin-1")
        writer.write(resp if head_only else resp + body)
        await writer.drain()
        writer.close()

    async def _send_http_error(self, writer: asyncio.StreamWriter, code: int, text: str) -> None:
        body = f"{code} {text}".encode("utf-8")
        resp = (
            f"HTTP/1.1 {code} {text}\r\n"
            f"Content-Type: text/plain; charset=utf-8\r\n"
            f"Content-Length: {len(body)}\r\n"
            f"Connection: close\r\n\r\n"
        ).encode("latin-1")
        writer.write(resp + body)
        await writer.drain()
        writer.close()

    async def _handle_websocket(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, headers: Dict[str, str]
    ) -> None:
        key = headers.get("sec-websocket-key")
        if not key:
            await self._send_http_error(writer, 400, "Missing Sec-WebSocket-Key")
            return
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode("ascii")).digest()).decode("ascii")
        handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        ).encode("latin-1")
        writer.write(handshake)
        await writer.drain()

        conn = WebSocketConn(reader, writer)
        await conn.send_json({"type": "WELCOME", "playerId": conn.player_id})

        try:
            while True:
                raw = await conn.read_message()
                if raw is None:
                    break
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    await conn.send_json({"type": "ERROR", "message": "잘못된 JSON 메시지"})
                    continue
                await self._dispatch_ws_message(conn, msg)
        finally:
            await self._leave_room(conn)
            await conn.close()

    async def _dispatch_ws_message(self, conn: WebSocketConn, msg: Dict[str, Any]) -> None:
        mtype = msg.get("type")

        if mtype == "CREATE_ROOM":
            await self._leave_room(conn)
            name = str(msg.get("name") or "방장").strip()[:14] or "방장"
            max_p = int(msg.get("maxPlayers") or 4)
            code = self._gen_room_code()
            room = GameRoom(code, conn, name, max_p)
            self.rooms[code] = room
            conn.room_code = code
            await room.broadcast_room()

        elif mtype == "JOIN_ROOM":
            await self._leave_room(conn)
            code = str(msg.get("code") or "").strip().upper()
            name = str(msg.get("name") or "참가자").strip()[:14] or "참가자"
            room = self.rooms.get(code)
            if not room:
                await conn.send_json({"type": "ERROR", "message": f"방 코드 '{code}'를 찾을 수 없습니다."})
                return
            if room.state is not None:
                await conn.send_json({"type": "ERROR", "message": "이미 게임이 시작된 방입니다."})
                return
            if len(room.seats) >= room.max_players:
                await conn.send_json({"type": "ERROR", "message": "방 인원이 가득 찼습니다."})
                return
            room.seats.append({"id": conn.player_id, "name": name, "isAI": False, "aiLevel": "medium"})
            room.conns[conn.player_id] = conn
            conn.room_code = code
            await room.broadcast_room()

        elif mtype == "LEAVE_ROOM":
            await self._leave_room(conn)

        elif mtype == "ADD_AI":
            room = self.rooms.get(conn.room_code or "")
            if not room or room.host_id != conn.player_id or room.state is not None:
                return
            if len(room.seats) >= room.max_players:
                await conn.send_json({"type": "ERROR", "message": "더 이상 AI를 추가할 수 없습니다."})
                return
            ai_level = str(msg.get("aiLevel") or "medium")
            ai_idx = sum(1 for s in room.seats if s["isAI"]) + 1
            ai_names = ["코시모 AI", "이사벨라 AI", "로렌초 AI"]
            room.seats.append(
                {
                    "id": f"ai-{uuid.uuid4().hex[:6]}",
                    "name": ai_names[(ai_idx - 1) % len(ai_names)],
                    "isAI": True,
                    "aiLevel": ai_level,
                }
            )
            await room.broadcast_room()

        elif mtype == "REMOVE_AI":
            room = self.rooms.get(conn.room_code or "")
            if not room or room.host_id != conn.player_id or room.state is not None:
                return
            target_id = msg.get("seatId")
            room.seats = [s for s in room.seats if not (s["id"] == target_id and s["isAI"])]
            await room.broadcast_room()

        elif mtype == "START_GAME":
            room = self.rooms.get(conn.room_code or "")
            if not room or room.host_id != conn.player_id:
                return
            if len(room.seats) < 2:
                await conn.send_json({"type": "ERROR", "message": "최소 2명 이상 모여야 시작할 수 있습니다."})
                return
            first_idx = random.randrange(len(room.seats))
            room.state = create_game(room.seats, first_player_index=first_idx)
            await room.broadcast_state([])
            room.schedule_ai_if_needed()

        elif mtype == "GAME_COMMAND":
            room = self.rooms.get(conn.room_code or "")
            if not room or room.state is None:
                return
            cmd = dict(msg.get("command") or {})
            # Authoritatively stamp playerId from authenticated socket identity!
            cmd["playerId"] = conn.player_id
            try:
                res = apply_command(room.state, cmd)
                await room.broadcast_state(res["events"])
                room.schedule_ai_if_needed()
            except RuleError as err:
                await conn.send_json({"type": "ERROR", "code": err.code, "message": err.message})

        elif mtype == "CHAT":
            room = self.rooms.get(conn.room_code or "")
            if not room:
                return
            text = str(msg.get("text") or "").strip()[:140]
            if not text:
                return
            seat = next((s for s in room.seats if s["id"] == conn.player_id), None)
            sender_name = seat["name"] if seat else "플레이어"
            payload = {
                "type": "CHAT",
                "senderId": conn.player_id,
                "senderName": sender_name,
                "text": text,
            }
            for c in list(room.conns.values()):
                await c.send_json(payload)

        elif mtype == "EMOJI":
            room = self.rooms.get(conn.room_code or "")
            if not room:
                return
            emoji = str(msg.get("emoji") or "").strip()[:8]
            if not emoji:
                return
            seat = next((s for s in room.seats if s["id"] == conn.player_id), None)
            sender_name = seat["name"] if seat else "플레이어"
            payload = {
                "type": "EMOJI",
                "senderId": conn.player_id,
                "senderName": sender_name,
                "emoji": emoji,
            }
            for c in list(room.conns.values()):
                await c.send_json(payload)

    async def _leave_room(self, conn: WebSocketConn) -> None:
        code = conn.room_code
        if not code:
            return
        conn.room_code = None
        room = self.rooms.get(code)
        if not room:
            return
        room.conns.pop(conn.player_id, None)
        if room.state is None:
            room.seats = [s for s in room.seats if s["id"] != conn.player_id]
            if not room.conns:
                del self.rooms[code]
                return
            if room.host_id == conn.player_id:
                room.host_id = next(iter(room.conns.keys()))
            await room.broadcast_room()
        else:
            if not room.conns:
                if room.ai_task:
                    room.ai_task.cancel()
                del self.rooms[code]


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


async def run_server(host: str, port: int, open_browser: bool = False) -> None:
    app = SplendorServer()
    server = await asyncio.start_server(app.handle_client, host, port)
    lan_ip = get_lan_ip()
    print("=" * 60)
    print("  SPLENDOR 3D TABLETOP SERVER RUNNING")
    print(f"  Local URL : http://localhost:{port}")
    print(f"  LAN URL   : http://{lan_ip}:{port}")
    print("=" * 60)
    if open_browser:
        webbrowser.open(f"http://localhost:{port}")
    async with server:
        await server.serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(description="Splendor 3D Tabletop HTTP+WebSocket Server")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="Open browser automatically after server starts")
    args = parser.parse_args()
    try:
        asyncio.run(run_server(args.host, args.port, open_browser=args.open))
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
