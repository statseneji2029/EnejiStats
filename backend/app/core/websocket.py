"""WebSocket connection manager and the real-time channels.

    /ws/member/{user_id}   signed-in dashboards: notifications and "reload this" signals
    /ws/public             public pages: "reload this" signals only, never any data

What is sent on these channels is decided in ``core/realtime.py``.
"""

# ============================================================
# SECTION START: IMPORTS
# ============================================================
import asyncio
import json
from typing import Dict, List

from bson import ObjectId
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from core.config import logger
from core.roles import ROLE_COLLECTION_MAP, normalize_role, role_collection
from core.security import verify_token

router = APIRouter()
# ============================================================
# SECTION END: IMPORTS
# ============================================================


# ============================================================
# SECTION START: CONNECTION MANAGER
# ============================================================
PUBLIC_ROOM = "public"
MAX_PUBLIC_SOCKETS = 5000          # per worker process; further visitors fall back to polling


class ConnectionManager:
    """Sockets grouped by room. A socket may sit in several rooms (its account, its role)."""

    def __init__(self):
        self.active_connections: Dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, room: str):
        await websocket.accept()
        self.join(websocket, room)

    def join(self, websocket: WebSocket, room: str):
        """Add an already accepted socket to one more room."""
        members = self.active_connections.setdefault(room, [])
        if websocket not in members:
            members.append(websocket)

    def disconnect(self, websocket: WebSocket, room: str):
        members = self.active_connections.get(room)
        if members is None:
            return
        try:
            members.remove(websocket)
        except ValueError:
            pass
        if not members:
            self.active_connections.pop(room, None)      # rooms are per account: do not let them pile up

    def count(self, room: str) -> int:
        return len(self.active_connections.get(room) or ())

    async def send_personal_message(self, message: str, websocket: WebSocket):
        try:
            await websocket.send_text(message)
        except Exception:
            pass

    async def broadcast(self, message: str, room: str):
        dead = []
        for ws in list(self.active_connections.get(room) or ()):
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws, room)


ws_manager = ConnectionManager()
# ============================================================
# SECTION END: CONNECTION MANAGER
# ============================================================


# ============================================================
# SECTION START: MEMBER CHANNEL — /ws/member/{user_id}
# ============================================================
async def _may_listen(payload: dict, user_id: str) -> bool:
    try:
        role = normalize_role(payload.get("role"))
        collection = role_collection(role)
        id_field = ROLE_COLLECTION_MAP[role][1]
    except (ValueError, TypeError, KeyError):
        return False
    if role == "admin" and user_id == "admin":
        return True
    reference = str(payload.get("sub") or "")
    canonical = str(payload.get("user_id") or payload.get("unique_id") or "")
    clauses: List[dict] = [{id_field: canonical}, {"user_id": canonical}]
    if ObjectId.is_valid(reference):
        clauses.append({"_id": ObjectId(reference)})
    account = await collection.find_one({"$or": clauses})
    if not account or account.get("is_active") is False:
        return False
    return user_id in {str(account.get(k)) for k in (id_field, "user_id", "unique_id", "_id") if account.get(k)}


async def _serve(websocket: WebSocket) -> None:
    """Keep a socket alive: answer "ping", send a ping after 25 quiet seconds."""
    while True:
        try:
            data = await asyncio.wait_for(websocket.receive_text(), timeout=25.0)
            if data == "ping":
                await websocket.send_text("pong")
            else:
                try:
                    msg = json.loads(data)
                    await websocket.send_json({"type": "ack", "received": msg.get("type", "unknown")})
                except Exception:
                    pass
        except asyncio.TimeoutError:
            try:
                await websocket.send_json({"type": "ping"})
            except Exception:
                break


@router.websocket("/ws/member/{user_id}")
async def websocket_member(websocket: WebSocket, user_id: str, token: str = ""):
    """Real-time channel for every dashboard: notifications and "reload this" signals (realtime.py).
    Signed in by the auth cookie or ?token=. Rejects with 4001/4003; an account can only
    listen on its own identifiers ("admin" is the administrators' shared channel).
    """
    token = token or websocket.cookies.get("auth_token") or ""
    if not token:
        await websocket.close(code=4001, reason="Authentication token required")
        return
    payload = verify_token(token)
    if not payload or not await _may_listen(payload, user_id):
        await websocket.close(code=4003, reason="Invalid or expired token")
        return

    rooms = [f"user:{user_id}"]
    if user_id != "admin":
        # Staff dashboards are also told about platform-wide changes through their role room.
        rooms.append(f"role:{normalize_role(payload.get('role'))}")
    await ws_manager.connect(websocket, rooms[0])
    for room in rooms[1:]:
        ws_manager.join(websocket, room)
    logger.info(f"WebSocket connected: user={user_id} role={payload.get('role','?')}")
    try:
        await websocket.send_json({
            "type": "connected",
            "user_id": user_id,
            "message": "Connected to Enejistats real-time",
        })
        await _serve(websocket)
    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected: user={user_id}")
    except Exception as e:
        logger.warning(f"WebSocket error for user={user_id}: {e}")
    finally:
        for room in rooms:
            ws_manager.disconnect(websocket, room)
# ============================================================
# SECTION END: MEMBER CHANNEL
# ============================================================


# ============================================================
# SECTION START: PUBLIC CHANNEL — /ws/public
# ============================================================
@router.websocket("/ws/public")
async def websocket_public(websocket: WebSocket):
    """Read-only channel for the public pages. It carries only the names of the public
    lists that changed (players, clubs, competitions ...); the page then reloads them
    through the ordinary public API, so nothing private can travel on this socket.
    """
    if ws_manager.count(PUBLIC_ROOM) >= MAX_PUBLIC_SOCKETS:
        await websocket.close(code=1013, reason="Try again later")
        return
    await ws_manager.connect(websocket, PUBLIC_ROOM)
    try:
        await websocket.send_json({"type": "connected", "message": "Connected to Enejistats real-time"})
        await _serve(websocket)
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning(f"Public WebSocket error: {e}")
    finally:
        ws_manager.disconnect(websocket, PUBLIC_ROOM)
# ============================================================
# SECTION END: PUBLIC CHANNEL
# ============================================================
