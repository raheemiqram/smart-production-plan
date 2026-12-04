"""Append-only audit trail (FR8.3-8.6, BR11)."""
from __future__ import annotations

import json
from datetime import date, datetime, time
from enum import Enum
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog
from app.services.context import Actor

_SECRET_FIELDS = {"password", "hashed_password", "token", "secret", "access_token", "refresh_token"}


def _jsonable(value: Any) -> Any:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, (UUID, Enum)):
        return str(value.value if isinstance(value, Enum) else value)
    if isinstance(value, dict):
        return {k: _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_jsonable(v) for v in value]
    try:
        json.dumps(value)
        return value
    except TypeError:
        return str(value)


def scrub(changes: dict[str, Any]) -> dict[str, Any]:
    """Never persist credentials or secrets in audit entries (FR8.6)."""
    return {k: ("***" if k in _SECRET_FIELDS else _jsonable(v)) for k, v in changes.items()}


async def record(
    session: AsyncSession,
    actor: Actor,
    action: str,
    entity_type: str,
    entity_id: Any = None,
    *,
    summary: str | None = None,
    changes: dict[str, Any] | None = None,
) -> None:
    session.add(
        AuditLog(
            actor_id=actor.id,
            actor_label=actor.label,
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id) if entity_id is not None else None,
            summary=summary,
            changes=scrub(changes or {}),
            ip_address=actor.ip,
        )
    )
