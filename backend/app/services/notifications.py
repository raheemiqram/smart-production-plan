"""In-app notifications (SRS 5.9) + realtime push via the event bus."""
from __future__ import annotations

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Notification, User
from app.models.enums import Role
from app.services.unit_of_work import queue_event


async def notify(
    session: AsyncSession,
    *,
    type: str,
    title: str,
    message: str,
    link: str | None = None,
    roles: Iterable[Role] = (),
    user_ids: Iterable[UUID] = (),
    exclude: UUID | None = None,
) -> int:
    recipients = set(user_ids)
    roles = list(roles)
    if roles:
        recipients |= set(
            await session.scalars(select(User.id).where(User.role.in_(roles), User.is_active.is_(True)))
        )
    recipients.discard(exclude)  # type: ignore[arg-type]
    for uid in recipients:
        session.add(Notification(recipient_id=uid, type=type, title=title, message=message, link=link))
    if recipients:
        queue_event(session, "notification", {"type": type, "title": title, "message": message, "link": link},
                    user_ids=[str(u) for u in recipients])
    return len(recipients)


async def mark_read(session: AsyncSession, user_id: UUID, ids: list[UUID] | None) -> None:
    stmt = update(Notification).where(Notification.recipient_id == user_id, Notification.is_read.is_(False))
    if ids:
        stmt = stmt.where(Notification.id.in_(ids))
    await session.execute(stmt.values(is_read=True))
