"""Sign-in attempt limit shared by every login route (members, administrators, staff).

Stops password guessing: after too many wrong passwords for one e-mail from one network
address, for one e-mail from anywhere, or from one address for any e-mail, the caller must
wait. A correct sign-in clears the count for that e-mail. Counts are kept in memory per
worker process, like the other request limits of this application.
"""

# ============================================================
# SECTION START: IMPORTS AND LIMITS
# ============================================================
import time
from typing import Dict, List

from fastapi import HTTPException, Request

_failures: Dict[str, List[float]] = {}      # key -> timestamps of wrong passwords
MAX_PER_ACCOUNT = 10                         # one e-mail from one address, per window
MAX_PER_EMAIL = 25                           # one e-mail from any address, per window
MAX_PER_ADDRESS = 60                         # one address, any e-mail, per window
WINDOW_SECONDS = 900                         # 15 minutes
_TRACKED_MAX = 20000                         # memory bound
# ============================================================
# SECTION END: IMPORTS AND LIMITS
# ============================================================


# ============================================================
# SECTION START: ATTEMPT LIMIT
# ============================================================
def client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return getattr(request.client, "host", "unknown")


def _recent(key: str) -> List[float]:
    now = time.time()
    recent = [stamp for stamp in _failures.get(key, []) if now - stamp < WINDOW_SECONDS]
    if recent:
        _failures[key] = recent
    else:
        _failures.pop(key, None)
    return recent


def check(email: str, ip: str) -> None:
    """Raise 429 when this e-mail / address has used up its wrong-password allowance."""
    if (len(_recent(f"a:{email}|{ip}")) >= MAX_PER_ACCOUNT
            or len(_recent(f"e:{email}")) >= MAX_PER_EMAIL
            or len(_recent(f"i:{ip}")) >= MAX_PER_ADDRESS):
        raise HTTPException(
            status_code=429,
            detail="Too many unsuccessful sign-in attempts. Please wait 15 minutes and try again, or reset your password.",
        )


def record_failure(email: str, ip: str) -> None:
    if len(_failures) > _TRACKED_MAX:
        now = time.time()
        for key in [k for k, stamps in _failures.items() if not stamps or now - stamps[-1] >= WINDOW_SECONDS]:
            _failures.pop(key, None)
        if len(_failures) > _TRACKED_MAX:
            _failures.clear()
    for key in (f"a:{email}|{ip}", f"e:{email}", f"i:{ip}"):
        _failures.setdefault(key, []).append(time.time())


def clear(email: str, ip: str) -> None:
    _failures.pop(f"a:{email}|{ip}", None)
    _failures.pop(f"e:{email}", None)
# ============================================================
# SECTION END: ATTEMPT LIMIT
# ============================================================
