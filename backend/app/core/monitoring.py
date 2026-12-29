"""Keep-alive pings to the monitoring addresses configured through PING_PLATFORMS / MONITORING_URLS."""

# ==============================================================================
# SECTION START: IMPORTS
# ==============================================================================
import asyncio
from datetime import timedelta

import httpx

from core.config import logger, MONITORING_URLS
from core.serialization import MongoSerializer
# SECTION END: IMPORTS


# ==============================================================================
# SECTION START: HELPERS
# ==============================================================================
async def ping_platform(name: str, url: str):
    now = MongoSerializer.now_utc()
    last_log = MONITORING_URLS[name].get("last_log")
    try:
        async with httpx.AsyncClient(timeout=10) as c:
            await c.get(url)
        if not last_log or (now - last_log) >= timedelta(minutes=10):
            logger.info(f"Auto-pinged '{name}' at {now.isoformat()} UTC")
            MONITORING_URLS[name]["last_log"] = now
    except Exception as e:
        logger.warning(f"Failed to ping '{name}': {e}")


async def auto_ping_task():
    while True:
        now = MongoSerializer.now_utc()
        tasks = []
        for name, info in MONITORING_URLS.items():
            last_ping = info.get("last_ping")
            interval = info.get("interval", 300)
            if not last_ping or (now - last_ping).total_seconds() >= interval:
                tasks.append(ping_platform(name, info["url"]))
                MONITORING_URLS[name]["last_ping"] = now
        if tasks:
            await asyncio.gather(*tasks)
        await asyncio.sleep(5)
# SECTION END: HELPERS
