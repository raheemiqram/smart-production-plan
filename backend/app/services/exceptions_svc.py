"""Supervisor-reported execution exceptions (FR7.3-7.7)."""
from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError, ValidationFailedError
from app.models import ExecutionException, ScheduleItem
from app.models.enums import ExceptionStatus, ExceptionType, ItemStatus, Role, Severity
from app.schemas.operations import ExceptionCreate, ExceptionUpdate
from app.services import audit, notifications
from app.services.context import Actor
from app.services.optimisation import published_schedule
from app.services.unit_of_work import queue_event


async def report(session: AsyncSession, actor: Actor, body: ExceptionCreate) -> ExecutionException:
    schedule_id, machine_id = None, body.machine_id
    if body.schedule_item_id:
        item = await session.get(ScheduleItem, body.schedule_item_id)
        if item is None:
            raise NotFoundError("Scheduled operation not found")
        schedule_id, machine_id = item.schedule_id, machine_id or item.machine_id
        item.status = ItemStatus.BLOCKED
    else:
        current = await published_schedule(session)
        schedule_id = current.id if current else None

    exc = ExecutionException(
        **body.model_dump(exclude={"machine_id"}), machine_id=machine_id, schedule_id=schedule_id,
        reported_by_id=actor.id, reported_by_name=actor.name or actor.label,
    )
    session.add(exc)
    await session.flush()
    await audit.record(session, actor, "exception.reported", "execution_exception", exc.id,
                       summary=exc.title, changes=body.model_dump())
    important = body.severity in (Severity.HIGH, Severity.CRITICAL) or body.type == ExceptionType.MACHINE_BREAKDOWN
    await notifications.notify(
        session, type="exception.reported",
        title=f"{'Important ' if important else ''}exception: {exc.title}",
        message=f"{actor.name} reported a {body.type.value.replace('_', ' ')} ({body.severity.value}).",
        link=f"/exceptions?id={exc.id}", roles=[Role.PLANNER, Role.MANAGER], exclude=actor.id,
    )
    queue_event(session, "exception.updated", {"id": str(exc.id), "status": exc.status})
    return exc


async def update(session: AsyncSession, actor: Actor, exc_id: UUID, body: ExceptionUpdate) -> ExecutionException:
    exc = await session.get(ExecutionException, exc_id)
    if exc is None:
        raise NotFoundError("Exception not found")
    if body.status == ExceptionStatus.RESOLVED and not body.resolution_note:
        raise ValidationFailedError("A resolution note is required to resolve an exception")
    previous = exc.status
    exc.status = body.status
    if body.resolution_note:
        exc.resolution_note = body.resolution_note
    if body.status == ExceptionStatus.RESOLVED:
        exc.resolved_by_id, exc.resolved_at = actor.id, datetime.now(UTC)
        item = await session.get(ScheduleItem, exc.schedule_item_id) if exc.schedule_item_id else None
        if item is not None and item.status == ItemStatus.BLOCKED:
            item.status = ItemStatus.PENDING
    await session.flush()
    await audit.record(session, actor, f"exception.{body.status.value}", "execution_exception", exc.id,
                       changes={"status": [previous, body.status], "note": body.resolution_note})
    if exc.reported_by_id and exc.reported_by_id != actor.id:
        await notifications.notify(session, type="exception.updated", title=f"Exception {body.status.value}",
                                   message=f"'{exc.title}' was marked {body.status.value} by {actor.name}.",
                                   link="/m", user_ids=[exc.reported_by_id])
    queue_event(session, "exception.updated", {"id": str(exc.id), "status": exc.status})
    return exc
