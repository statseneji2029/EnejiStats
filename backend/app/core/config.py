"""Environment configuration, logging and filesystem paths shared by the whole backend.

Every setting is read from the environment once, here. Nothing in this module talks to
the database or the network.
"""

# ============================================================
# SECTION START: IMPORTS
# ============================================================
import hashlib
import hmac
import logging
import os
from pathlib import Path
from typing import Any, Dict

from fastapi.security import HTTPBearer

# Optional dependency — uploads are refused with a clear message when it is absent.
try:
    import cloudinary
    import cloudinary.uploader
    import cloudinary.api
    _cloudinary_available = True
except ImportError:
    cloudinary = None
    _cloudinary_available = False
# ============================================================
# SECTION END: IMPORTS
# ============================================================


# ============================================================
# SECTION START: LOCAL SETTINGS FILE
# ============================================================
# backend/.env is read when present (local runs). Values already set by the host win.
try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), ".env"), override=False)
except ImportError:
    pass
# ============================================================
# SECTION END: LOCAL SETTINGS FILE
# ============================================================


# ============================================================
# SECTION START: RUNTIME ENVIRONMENT
# ============================================================
# ENVIRONMENT=production (the default) keeps logs at INFO and hides the interactive
# API documentation. ENVIRONMENT=development restores DEBUG logs and /docs.
ENVIRONMENT = os.getenv("ENVIRONMENT", os.getenv("APP_ENV", "production")).strip().lower() or "production"
IS_PRODUCTION = ENVIRONMENT not in ("development", "dev", "local", "test")


def _flag(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


API_DOCS_ENABLED = _flag("ENABLE_API_DOCS", not IS_PRODUCTION)
# ============================================================
# SECTION END: RUNTIME ENVIRONMENT
# ============================================================


# ============================================================
# SECTION START: LOGGING
# ============================================================
_LOG_LEVEL_NAME = os.getenv("LOG_LEVEL", "INFO" if IS_PRODUCTION else "DEBUG").strip().upper()
LOG_LEVEL = getattr(logging, _LOG_LEVEL_NAME, logging.INFO)

logging.basicConfig(
    level=LOG_LEVEL,
    format="%(asctime)s — %(name)s — %(levelname)s — %(message)s",
)
logger = logging.getLogger("enejistats")
logger.setLevel(LOG_LEVEL)

leaderboard_logger = logging.getLogger("leaderboard_debug")
leaderboard_logger.setLevel(LOG_LEVEL)
_lb_handler = logging.StreamHandler()
_lb_formatter = logging.Formatter("[%(asctime)s] [%(levelname)s] %(message)s")
_lb_handler.setFormatter(_lb_formatter)
if not leaderboard_logger.handlers:
    leaderboard_logger.addHandler(_lb_handler)
# ============================================================
# SECTION END: LOGGING
# ============================================================


# ============================================================
# SECTION START: DATABASE AND TOKEN SIGNING
# ============================================================
MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/enejistats")

# The key that signs every access token. Set SECRET_KEY on every deployment.
# A publicly known fallback key would let anyone forge an administrator token, so when
# SECRET_KEY is missing the key is derived from the database address instead: it is
# private to the deployment, identical in every worker and stable across restarts.
LEGACY_DEFAULT_SECRET_KEY = "enejistats-secret-key-change-in-production"
_configured_secret = os.getenv("SECRET_KEY", "").strip()
SECRET_KEY_CONFIGURED = bool(_configured_secret) and _configured_secret != LEGACY_DEFAULT_SECRET_KEY
if SECRET_KEY_CONFIGURED:
    SECRET_KEY = _configured_secret
else:
    SECRET_KEY = hmac.new(MONGO_URI.encode("utf-8"), b"enejistats-access-token-key", hashlib.sha256).hexdigest()
    logger.warning(
        "SECRET_KEY is not set (or still has the published default value). A key derived from "
        "MONGO_URI is used instead; set SECRET_KEY to a long random value on this deployment."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 24
security = HTTPBearer(auto_error=False)
# ============================================================
# SECTION END: DATABASE AND TOKEN SIGNING
# ============================================================


# ============================================================
# SECTION START: THIRD-PARTY SERVICES
# ============================================================
cloudinary_url = os.getenv("CLOUDINARY_URL", "")
openai_api_key = os.getenv("OPENAI_API_KEY", "")

FLUTTERWAVE_PUBLIC_KEY = os.getenv("FLUTTERWAVE_PUBLIC_KEY", "")
FLUTTERWAVE_SECRET_KEY = os.getenv("FLUTTERWAVE_SECRET_KEY", "")
FLUTTERWAVE_BASE_URL = "https://api.flutterwave.com/v3"

if cloudinary_url and _cloudinary_available:
    cloudinary.config(secure=True, cloudinary_url=cloudinary_url)
# ============================================================
# SECTION END: THIRD-PARTY SERVICES
# ============================================================


# ============================================================
# SECTION START: UPTIME MONITORING TARGETS
# ============================================================
# Env format: "name=url;interval,name2=url2;interval2"
MONITORING_URLS: Dict[str, Any] = {}
_ping_env = os.getenv("PING_PLATFORMS", os.getenv("MONITORING_URLS", ""))
if _ping_env:
    for _entry in _ping_env.split(","):
        try:
            _url_part, _interval = _entry.split(";", 1)
            _interval = int(_interval.strip())
            _name, _url = _url_part.split("=", 1)
            MONITORING_URLS[_name.strip()] = {
                "url": _url.strip(),
                "interval": _interval,
                "last_log": None,
                "last_ping": None,
            }
        except Exception:
            if _entry.strip():
                MONITORING_URLS[_entry.strip()] = {
                    "url": _entry.strip(),
                    "interval": 300,
                    "last_log": None,
                    "last_ping": None,
                }
# ============================================================
# SECTION END: UPTIME MONITORING TARGETS
# ============================================================


# ============================================================
# SECTION START: CROSS-ORIGIN ACCESS
# ============================================================
# Explicit origins only; comma-separated values are accepted through CORS_ORIGINS.
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ORIGINS",
        "https://enejistats.onrender.com,http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]
# ============================================================
# SECTION END: CROSS-ORIGIN ACCESS
# ============================================================


# ============================================================
# SECTION START: FILESYSTEM PATHS
# ============================================================
_APP_DIR = Path(__file__).resolve().parent.parent          # backend/app
_BASE_DIR = _APP_DIR.parent                                 # backend
_TEMPLATES_DIR = (_BASE_DIR / "templates").resolve()
_STATIC_DIR = (_BASE_DIR / "static").resolve()

try:
    _STATIC_DIR.mkdir(parents=True, exist_ok=True)
except Exception as e:
    logger.error(f"Failed to create static directory: {e}")
# ============================================================
# SECTION END: FILESYSTEM PATHS
# ============================================================
