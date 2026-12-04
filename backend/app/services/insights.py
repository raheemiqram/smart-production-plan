"""Read models for dashboards and reports (FR9). All figures come from live data; nothing is mocked.

Definitions (also shown in the UI tooltips):
- planned operations / day: operations of the published schedule starting that day
- completed operations / day: operations marked done that day (actual end time)
- schedule adherence: share of published operations due so far that finished no later than planned (+ grace)
- orders at risk: open orders the published schedule finishes after their due date, or cannot schedule
"""
from __future__ import annotations

from collections import Counter
from datetime import UTC, date, datetime, time, timedelta
from uuid import UUID

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    ApprovalRecord,
    AuditLog,
    ExecutionException,
    Machine,
    MaintenanceWindow,
    ProductionOrder,
    Schedule,
    ScheduleItem,
    User,
)
from app.models.enums import (
    ApprovalAction,
    ExceptionStatus,
    ExceptionType,
    ItemStatus,
    OrderStatus,
    Role,
)

ADHERENCE_GRACE = timedelta(minutes=15)
OPEN_ORDER = ProductionOrder.status.notin_([OrderStatus.COMPLETED, OrderStatus.CANCELLED])


def _day_bounds(day: date) -> tuple[datetime, datetime]:
    start = datetime.combine(day, time.min, tzinfo=UTC)
    return start, start + timedelta(days=1)


async def _count(session: AsyncSession, model, *where) -> int:
    return int(await session.scalar(select(func.count()).select_from(model).where(*where)) or 0)


def late_order_codes(published: Schedule | None) -> set[str]:
    if not published:
        return set()
    kpis = published.kpis or {}
    late = {o["order_code"] for o in kpis.get("orders", []) if o.get("lateness_hours", 0) > 0}
    return late | set(kpis.get("unscheduled", []))


async def machine_availability(session: AsyncSession, now: datetime) -> dict:
    machines = (await session.scalars(select(Machine))).all()
    in_maintenance = set((await session.scalars(select(MaintenanceWindow.machine_id).where(
        MaintenanceWindow.start_at <= now, MaintenanceWindow.end_at > now))).all())
    broken = set((await session.scalars(select(ExecutionException.machine_id).where(
        ExecutionException.type == ExceptionType.MACHINE_BREAKDOWN,
        ExecutionException.status != ExceptionStatus.RESOLVED,
        ExecutionException.machine_id.is_not(None)))).all())
    states = Counter()
    for m in machines:
        if not m.is_active or m.id in broken:
            states["unavailable"] += 1
        elif m.id in in_maintenance:
            states["maintenance"] += 1
        else:
            states["available"] += 1
    return {"total": len(machines), "available": states["available"], "maintenance": states["maintenance"],
            "unavailable": states["unavailable"]}


async def performance(session: AsyncSession, published: Schedule | None, days: int, today: date) -> list[dict]:
    """Planned vs completed operations per day for the last `days` days (including today)."""
    first = today - timedelta(days=days - 1)
    start, _ = _day_bounds(first)
    _, end = _day_bounds(today)
    planned: Counter = Counter()
    if published:
        rows = (await session.scalars(select(ScheduleItem.start_at).where(
            ScheduleItem.schedule_id == published.id, ScheduleItem.start_at >= start,
            ScheduleItem.start_at < end))).all()
        planned.update(r.astimezone(UTC).date() for r in rows)
    done = (await session.scalars(select(ScheduleItem.actual_end_at).where(
        ScheduleItem.status == ItemStatus.DONE, ScheduleItem.actual_end_at >= start,
        ScheduleItem.actual_end_at < end))).all()
    completed = Counter(r.astimezone(UTC).date() for r in done)
    return [{"date": d.isoformat(), "planned": planned[d], "completed": completed[d]}
            for d in (first + timedelta(days=i) for i in range(days))]


async def adherence(session: AsyncSession, published: Schedule | None, now: datetime) -> float | None:
    if not published:
        return None
    due = (await session.scalars(select(ScheduleItem).where(
        ScheduleItem.schedule_id == published.id, ScheduleItem.end_at <= now))).all()
    if not due:
        return None
    on_time = sum(1 for i in due if i.status == ItemStatus.DONE and i.actual_end_at
                  and i.actual_end_at <= i.end_at + ADHERENCE_GRACE)
    return round(100 * on_time / len(due), 1)


async def order_status_mix(session: AsyncSession, published: Schedule | None, now: datetime) -> dict:
    orders = (await session.scalars(select(ProductionOrder).where(OPEN_ORDER))).all()
    scheduled = set()
    if published:
        scheduled = set((await session.scalars(select(ScheduleItem.order_code).where(
            ScheduleItem.schedule_id == published.id).distinct())).all())
    risky = late_order_codes(published)
    mix = Counter()
    for o in orders:
        if o.due_at <= now:
            mix["late"] += 1
        elif o.code in risky:
            mix["at_risk"] += 1
        elif o.code in scheduled:
            mix["on_track"] += 1
        else:
            mix["pending"] += 1
    return {"total": len(orders), **{k: mix[k] for k in ("on_track", "at_risk", "late", "pending")}}


async def upcoming_maintenance(session: AsyncSession, now: datetime, limit: int = 5) -> list[dict]:
    rows = (await session.execute(select(MaintenanceWindow, Machine.code, Machine.name).join(Machine).where(
        MaintenanceWindow.end_at > now).order_by(MaintenanceWindow.start_at).limit(limit))).all()
    return [{"id": str(w.id), "machine_code": code, "machine_name": name, "kind": w.kind, "notes": w.notes,
             "start_at": w.start_at, "end_at": w.end_at, "active": w.start_at <= now} for w, code, name in rows]


async def recent_activity(session: AsyncSession, actor_id: UUID | None = None, limit: int = 6) -> list[dict]:
    query = select(AuditLog).where(AuditLog.action.notin_(["auth.login", "auth.login_failed", "ai.chat"]))
    if actor_id:
        query = query.where(AuditLog.actor_id == actor_id)
    rows = (await session.scalars(query.order_by(AuditLog.created_at.desc()).limit(limit))).all()
    return [{"id": str(a.id), "action": a.action, "actor": a.actor_label, "entity_type": a.entity_type,
             "entity_id": a.entity_id, "summary": a.summary, "created_at": a.created_at} for a in rows]


async def schedule_window(session: AsyncSession, published: Schedule | None, start: datetime, end: datetime,
                          limit: int = 200) -> list[ScheduleItem]:
    if not published:
        return []
    return list((await session.scalars(select(ScheduleItem).where(
        ScheduleItem.schedule_id == published.id, ScheduleItem.start_at < end, ScheduleItem.end_at > start)
        .order_by(ScheduleItem.start_at).limit(limit))).all())


async def decisions_since(session: AsyncSession, since: datetime) -> dict:
    rows = (await session.execute(select(ApprovalRecord.action, func.count()).where(
        ApprovalRecord.created_at >= since,
        ApprovalRecord.action.in_([ApprovalAction.APPROVE, ApprovalAction.REJECT]))
        .group_by(ApprovalRecord.action))).all()
    counts = dict(rows)
    return {"approved": int(counts.get(ApprovalAction.APPROVE, 0)), "rejected": int(counts.get(ApprovalAction.REJECT, 0))}


async def user_overview(session: AsyncSession, now: datetime) -> dict:
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    roles = dict((await session.execute(select(User.role, func.count()).where(User.is_active.is_(True))
                                        .group_by(User.role))).all())
    pending = (await session.scalars(select(User).where(User.is_active.is_(False), User.last_login_at.is_(None))
                                     .order_by(User.created_at.desc()).limit(10))).all()
    return {
        "total": await _count(session, User),
        "active": await _count(session, User, User.is_active.is_(True)),
        "new_this_month": await _count(session, User, User.created_at >= month_start),
        "pending_requests": await _count(session, User, and_(User.is_active.is_(False), User.last_login_at.is_(None))),
        "role_distribution": {r.value: int(roles.get(r, 0)) for r in Role if r != Role.PLATFORM_ADMIN},
        "pending_list": [{"id": str(u.id), "full_name": u.full_name, "email": u.email, "role": u.role,
                          "department": u.department, "created_at": u.created_at} for u in pending],
    }
