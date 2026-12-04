"""Commit helper that defers side effects until the transaction succeeds.

Realtime events and background-job dispatches are queued on the session and
only fired after a successful commit, so clients never see (and workers
never process) work that was rolled back.
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import events
from app.db.tenancy import current_tenant

_EVENTS = "pending_events"
_CALLBACKS = "after_commit"


def queue_event(session: AsyncSession, event: str, data: dict[str, Any], user_ids: list[str] | None = None) -> None:
    session.info.setdefault(_EVENTS, []).append((event, data, user_ids))


def after_commit(session: AsyncSession, callback: Callable[[], Any]) -> None:
    session.info.setdefault(_CALLBACKS, []).append(callback)


async def commit(session: AsyncSession) -> None:
    await session.commit()
    for callback in session.info.pop(_CALLBACKS, []):
        callback()
    organization_id = current_tenant(session)
    for event, data, user_ids in session.info.pop(_EVENTS, []):
        await events.publish(event, data, user_ids=user_ids, organization_id=organization_id)
