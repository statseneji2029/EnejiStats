"""MongoDB-safe serialisation helpers and the JSON response class built on them."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from bson import ObjectId
from fastapi.responses import JSONResponse
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: MODELS AND CLASSES
# ==============================================================================
class MongoSerializer:
    @staticmethod
    def now_utc() -> datetime:
        return datetime.now(timezone.utc)

    @staticmethod
    def ensure_timezone_aware(dt: datetime) -> datetime:
        if not isinstance(dt, datetime):
            return None
        if dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)

    @staticmethod
    def serialize_value(value: Any) -> Any:
        if isinstance(value, ObjectId):
            return str(value)
        elif isinstance(value, datetime):
            if value.tzinfo is None:
                value = value.replace(tzinfo=timezone.utc)
            return value.isoformat()
        elif isinstance(value, dict):
            return {k: MongoSerializer.serialize_value(v) for k, v in value.items()}
        elif isinstance(value, list):
            return [MongoSerializer.serialize_value(item) for item in value]
        else:
            return value

    @staticmethod
    def serialize_document(doc: Optional[Dict]) -> Dict:
        if not doc:
            return {}
        result = {}
        for key, value in doc.items():
            result[key] = MongoSerializer.serialize_value(value)
        if "_id" in result and isinstance(doc.get("_id"), ObjectId):
            result["_id"] = str(doc["_id"])
        return result

    @staticmethod
    def serialize_documents(docs: List[Dict]) -> List[Dict]:
        if not docs:
            return []
        return [MongoSerializer.serialize_document(d) if isinstance(d, dict) else d for d in docs]

    @staticmethod
    def serialize_list(docs: List[Dict]) -> List[Dict]:
        """Alias for serialize_documents."""
        return MongoSerializer.serialize_documents(docs)

    @staticmethod
    def prepare_for_insert(doc: Dict[str, Any]) -> Dict[str, Any]:
        return {k: MongoSerializer.prepare_value_for_insert(k, v) for k, v in doc.items()}

    @staticmethod
    def prepare_value_for_insert(key: str, value: Any) -> Any:
        if isinstance(value, str) and key in ["_id", "user_id", "unique_id", "player_id", "club_id", "scout_id", "agent_id", "dco_id", "supervisor_id", "co_id", "cc_id", "admin_id", "cm_id", "sub_admin_id"] and len(value) == 24:
            try:
                return ObjectId(value)
            except Exception:
                return value
        elif isinstance(value, str):
            try:
                if "T" in value and ("Z" in value or "+" in value or value.endswith("00:00")):
                    parsed_dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
                    if parsed_dt.tzinfo is None:
                        parsed_dt = parsed_dt.replace(tzinfo=timezone.utc)
                    return parsed_dt
            except Exception:
                pass
            return value
        elif isinstance(value, dict):
            return {k: MongoSerializer.prepare_value_for_insert(k, v) for k, v in value.items()}
        elif isinstance(value, list):
            return [MongoSerializer.prepare_value_for_insert("", item) for item in value]
        return value


class MongoJSONResponse(JSONResponse):
    def __init__(self, content: Any = None, status_code: int = 200, **kwargs):
        if content is not None:
            if isinstance(content, dict):
                content = MongoSerializer.serialize_document(content)
            elif isinstance(content, list):
                content = MongoSerializer.serialize_documents(content)
            else:
                content = MongoSerializer.serialize_value(content)
        super().__init__(content=content, status_code=status_code, **kwargs)
# SECTION END: MODELS AND CLASSES
