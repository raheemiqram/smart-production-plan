"""Real-time event bus on Redis pub/sub.

Services publish domain events (schedule published, notification created,
run finished...). The SSE endpoint fans them out to connected web/mobile
clients so every screen stays in sync without polling.
"""
from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import redis.asyncio as aioredis

from app.core.config import settings

logger = logging.getLogger(__name__)
CHANNEL = "devplanner:events"

_client: aioredis.Redis | None = None


def get_redis() -> aioredis.Redis:
    global _client
    if _client is None:
        _client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
    return _client


async def close_redis() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def publish(event: str, data: dict[str, Any], *, user_ids: list[str] | None = None,
                  organization_id: Any = None) -> None:
    """Fire-and-forget publish; failures never break the business transaction."""
    message = json.dumps({"event": event, "data": data, "user_ids": user_ids,
                          "organization_id": str(organization_id) if organization_id else None}, default=str)
    try:
        await get_redis().publish(CHANNEL, message)
    except Exception:
        logger.warning("Realtime publish failed for %s", event, exc_info=True)


async def subscribe() -> AsyncIterator[dict[str, Any]]:
    pubsub = get_redis().pubsub()
    await pubsub.subscribe(CHANNEL)
    try:
        async for raw in pubsub.listen():
            if raw.get("type") == "message":
                yield json.loads(raw["data"])
    finally:
        await pubsub.unsubscribe(CHANNEL)
        await pubsub.aclose()
