r"""Schedule lifecycle state machine (SRS 5.5).

generated --submit--> pending_approval --approve--> approved --publish--> published --(newer)--> superseded
                                     \--reject(reason)--> rejected
"""
from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictError, NotFoundError, ValidationFailedError
from app.models import ApprovalRecord, OptimisationRun, Schedule
from app.models.enums import ApprovalAction, Role, ScheduleStatus, SolverOutcome
from app.services import audit, notifications
from app.services.context import Actor
from app.services.unit_of_work import queue_event

S, A = ScheduleStatus, ApprovalAction
TRANSITIONS: dict[ApprovalAction, tuple[frozenset[ScheduleStatus], ScheduleStatus]] = {
    A.SUBMIT: (frozenset({S.GENERATED}), S.PENDING_APPROVAL),
    A.APPROVE: (frozenset({S.PENDING_APPROVAL}), S.APPROVED),
    A.REJECT: (frozenset({S.PENDING_APPROVAL}), S.REJECTED),
    A.PUBLISH: (frozenset({S.APPROVED}), S.PUBLISHED),
}


def next_status(current: ScheduleStatus, action: ApprovalAction) -> ScheduleStatus:
    allowed, target = TRANSITIONS[action]
    if current not in allowed:
        raise ConflictError(f"Cannot {action.value} a schedule that is {current.value}")
    return target


async def load_schedule(session: AsyncSession, schedule_id: UUID, *, lock: bool = False) -> Schedule:
    stmt = select(Schedule).where(Schedule.id == schedule_id).options(
        selectinload(Schedule.items), selectinload(Schedule.approvals)
    ).execution_options(populate_existing=True)  # always return fresh state after a transition
    if lock:
        stmt = stmt.with_for_update(of=Schedule)
    schedule = await session.scalar(stmt)
    if schedule is None:
        raise NotFoundError("Schedule not found")
    return schedule


async def transition(
    session: AsyncSession,
    actor: Actor,
    schedule_id: UUID,
    action: ApprovalAction,
    *,
    lock_version: int,
    reason: str | None = None,
) -> Schedule:
    schedule = await load_schedule(session, schedule_id, lock=True)
    if schedule.lock_version != lock_version:  # FR6.7 stale/duplicate decision guard
        raise ConflictError("Schedule changed since you loaded it; refresh and try again")
    if action == A.REJECT and not (reason and reason.strip()):
        raise ValidationFailedError("A written reason is required to reject a schedule")
    if action == A.SUBMIT:
        run = await session.get(OptimisationRun, schedule.run_id)
        if run is None or run.outcome not in (SolverOutcome.OPTIMAL, SolverOutcome.FEASIBLE):
            raise ConflictError("Only feasible candidate schedules can be submitted")
        if schedule.scenario_id is not None and _has_hypothetical_orders(schedule):
            raise ConflictError("Scenario schedules with hypothetical orders are for comparison only")

    previous = schedule.status
    new_status = next_status(previous, action)
    if action == A.PUBLISH:
        # Supersede first: the partial unique index allows one published schedule per scope, and the
        # status change below must not be autoflushed before the old baseline is retired.
        await _supersede_current(session, actor, schedule)
    schedule.status = new_status
    now = datetime.now(UTC)
    if action == A.SUBMIT:
        schedule.submitted_at = now
    elif action in (A.APPROVE, A.REJECT):
        schedule.decided_at = now
    elif action == A.PUBLISH:
        schedule.published_at = now

    session.add(ApprovalRecord(schedule_id=schedule.id, actor_id=actor.id, actor_name=actor.name or actor.label,
                               action=action, reason=reason))
    await session.flush()  # bumps lock_version; unique index guards one published per scope
    await audit.record(session, actor, f"schedule.{action.value}", "schedule", schedule.id,
                       summary=f"{schedule.name}: {previous.value} -> {schedule.status.value}",
                       changes={"status": [previous, schedule.status], "reason": reason})
    await _notify(session, actor, schedule, action, reason)
    queue_event(session, "schedule.updated", {"id": str(schedule.id), "status": schedule.status,
                                              "action": action})
    return schedule


def _has_hypothetical_orders(schedule: Schedule) -> bool:
    scheduled = {str(i.order_id) for i in schedule.items}
    return any(o["order_id"] not in scheduled for o in schedule.kpis.get("orders", []))


async def _supersede_current(session: AsyncSession, actor: Actor, schedule: Schedule) -> None:
    current = await session.scalar(
        select(Schedule)
        .where(Schedule.scope == schedule.scope, Schedule.status == S.PUBLISHED, Schedule.id != schedule.id)
        .with_for_update()
    )
    if current is not None:
        current.status = S.SUPERSEDED
        await session.flush()
        await audit.record(session, actor, "schedule.superseded", "schedule", current.id,
                           summary=f"{current.name} superseded by {schedule.name}")


async def _notify(session: AsyncSession, actor: Actor, schedule: Schedule, action: ApprovalAction,
                  reason: str | None) -> None:
    link = f"/schedules/{schedule.id}"
    match action:
        case A.SUBMIT:
            await notifications.notify(session, type="schedule.submitted", title="Schedule awaiting approval",
                                       message=f"{schedule.name} was submitted by {actor.name}.", link=link,
                                       roles=[Role.MANAGER], exclude=actor.id)
        case A.APPROVE | A.REJECT:
            verb = "approved" if action == A.APPROVE else "rejected"
            await notifications.notify(session, type=f"schedule.{verb}", title=f"Schedule {verb}",
                                       message=f"{schedule.name} was {verb} by {actor.name}."
                                       + (f" Reason: {reason}" if reason else ""),
                                       link=link, roles=[Role.PLANNER], exclude=actor.id)
        case A.PUBLISH:
            await notifications.notify(session, type="schedule.published", title="New schedule published",
                                       message=f"{schedule.name} is now the active production plan.",
                                       link="/m", roles=[Role.SUPERVISOR, Role.PLANNER, Role.MANAGER],
                                       exclude=actor.id)
