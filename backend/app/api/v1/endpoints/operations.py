"""Exceptions, notifications, audit trail, dashboards and realtime stream."""
from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select

from app.api.deps import (
    ActorDep,
    CurrentUser,
    PageDep,
    SessionDep,
    get_current_user_sse,
    require,
)
from app.core import events
from app.core.permissions import Perm, has_permission
from app.core.timeutil import local_day_bounds, local_today, zone
from app.models import (
    AuditLog,
    ExecutionException,
    Notification,
    OptimisationRun,
    ProductionOrder,
    Schedule,
    ScheduleItem,
    User,
)
from app.models.enums import (
    ExceptionStatus,
    ExceptionType,
    ItemStatus,
    ScheduleStatus,
)
from app.repositories.base import Repository
from app.schemas.common import Page
from app.schemas.operations import (
    AuditRead,
    DashboardStats,
    ExceptionCreate,
    ExceptionRead,
    ExceptionUpdate,
    NotificationRead,
    ReportSummary,
)
from app.services import exceptions_svc, insights, notifications, optimisation
from app.services.planning import get_factory_config
from app.services.unit_of_work import commit

router = APIRouter()

# ------------------------------------------------------------------ exceptions
exc_router = APIRouter(prefix="/exceptions", tags=["Execution exceptions"])


@exc_router.get("", response_model=Page[ExceptionRead], dependencies=[require(Perm.EXCEPTIONS_READ)])
async def list_exceptions(session: SessionDep, page: PageDep, status: ExceptionStatus | None = None,
                          type: ExceptionType | None = None, schedule_id: UUID | None = None):
    items, total = await Repository(ExecutionException, session).list(
        filters={"status": status, "type": type, "schedule_id": schedule_id}, search=page.q,
        search_fields=("title", "description"), limit=page.limit, offset=page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset)


@exc_router.post("", response_model=ExceptionRead, status_code=status.HTTP_201_CREATED,
                 dependencies=[require(Perm.EXCEPTIONS_REPORT)])
async def report_exception(body: ExceptionCreate, session: SessionDep, actor: ActorDep):
    exc = await exceptions_svc.report(session, actor, body)
    await commit(session)
    return exc


@exc_router.patch("/{exc_id}", response_model=ExceptionRead, dependencies=[require(Perm.EXCEPTIONS_RESOLVE)])
async def update_exception(exc_id: UUID, body: ExceptionUpdate, session: SessionDep, actor: ActorDep):
    exc = await exceptions_svc.update(session, actor, exc_id, body)
    await commit(session)
    return exc


# --------------------------------------------------------------- notifications
notif_router = APIRouter(prefix="/notifications", tags=["Notifications"])


@notif_router.get("", response_model=Page[NotificationRead])
async def my_notifications(session: SessionDep, user: CurrentUser, page: PageDep, unread_only: bool = False):
    filters = {"recipient_id": user.id, "is_read": False if unread_only else None}
    items, total = await Repository(Notification, session).list(filters=filters, limit=page.limit, offset=page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset)


@notif_router.get("/unread-count")
async def unread_count(session: SessionDep, user: CurrentUser) -> dict[str, int]:
    count = await session.scalar(select(func.count()).select_from(Notification).where(
        Notification.recipient_id == user.id, Notification.is_read.is_(False)))
    return {"count": int(count or 0)}


@notif_router.post("/read", status_code=204)
async def mark_read(session: SessionDep, user: CurrentUser, ids: list[UUID] | None = Body(None, embed=True)) -> None:
    await notifications.mark_read(session, user.id, ids)
    await commit(session)


# ----------------------------------------------------------------------- audit
audit_router = APIRouter(prefix="/audit", tags=["Audit"])


@audit_router.get("", response_model=Page[AuditRead])
async def search_audit(session: SessionDep, user: CurrentUser, page: PageDep, entity_type: str | None = None,
                       entity_id: str | None = None, action: str | None = None, actor_id: UUID | None = None,
                       since: datetime | None = None, until: datetime | None = None):
    """Read-only audit search, scoped to the caller's permissions (FR8.5, NFR6.3)."""
    if has_permission(user.role, Perm.AUDIT_READ_ALL):
        scope_actor = actor_id
    elif has_permission(user.role, Perm.AUDIT_READ_OWN):
        scope_actor = user.id
    else:
        from app.core.exceptions import PermissionDeniedError

        raise PermissionDeniedError("Not permitted to view audit history")
    stmt = select(AuditLog)
    if since:
        stmt = stmt.where(AuditLog.created_at >= since)
    if until:
        stmt = stmt.where(AuditLog.created_at <= until)
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"{action}%"))
    items, total = await Repository(AuditLog, session).list(
        base=stmt, filters={"entity_type": entity_type, "entity_id": entity_id, "actor_id": scope_actor},
        search=page.q, search_fields=("summary", "actor_label", "action"), limit=page.limit, offset=page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset)


# ------------------------------------------------------------------- dashboard
dash_router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


def _schedule_ref(schedule: Schedule | None) -> dict | None:
    if schedule is None:
        return None
    return {"id": str(schedule.id), "name": schedule.name, "version": schedule.version, "status": schedule.status,
            "published_at": schedule.published_at, "submitted_at": schedule.submitted_at,
            "kpis": (schedule.kpis or {}).get("summary", []),
            "horizon_start": schedule.horizon_start, "horizon_end": schedule.horizon_end}


def _item(i: ScheduleItem) -> dict:
    return {"id": str(i.id), "order_code": i.order_code, "product_code": i.product_code,
            "operation_name": i.operation_name, "machine_code": i.machine_code, "machine_id": str(i.machine_id),
            "worker_name": i.worker_name, "quantity": i.quantity, "completed_quantity": i.completed_quantity,
            "start_at": i.start_at, "end_at": i.end_at, "status": i.status}


def _kpi_value(schedule: Schedule | None, key: str) -> float | None:
    for k in (schedule.kpis or {}).get("summary", []) if schedule else []:
        if k["key"] == key:
            return k["value"]
    return None


@dash_router.get("", response_model=DashboardStats)
async def dashboard(session: SessionDep, user: CurrentUser):
    """Role-aware summary for the landing page (FR9.1-9.4). Every figure is computed from live data."""
    can = lambda perm: has_permission(user.role, perm)
    count = lambda model, *where: insights._count(session, model, *where)
    now = datetime.now(UTC)
    tz = zone((await get_factory_config(session)).timezone)
    today = local_today(tz, now)
    day_start, day_end = local_day_bounds(today, tz)            # the factory's "today", as UTC instants
    month_start, _ = local_day_bounds(today.replace(day=1), tz)
    published = await optimisation.published_schedule(session)
    risky = insights.late_order_codes(published)

    counters: dict = {
        "open_exceptions": await count(ExecutionException, ExecutionException.status != ExceptionStatus.RESOLVED),
        "pending_approvals": await count(Schedule, Schedule.status == ScheduleStatus.PENDING_APPROVAL),
        "candidates": await count(Schedule, Schedule.status == ScheduleStatus.GENERATED, Schedule.scenario_id.is_(None)),
        "active_runs": await count(OptimisationRun, OptimisationRun.status.in_(optimisation.ACTIVE_RUN_STATUSES)),
        "active_orders": await count(ProductionOrder, insights.OPEN_ORDER),
        "new_orders_this_week": await count(ProductionOrder, ProductionOrder.created_at >= day_start - timedelta(days=7)),
        "orders_at_risk": len(risky),
        "utilisation": _kpi_value(published, "utilisation"),
        "on_time_rate": _kpi_value(published, "on_time_rate"),
        "target_attainment": _kpi_value(published, "target_attainment"),
    }
    stats = DashboardStats(role=user.role.value, generated_at=now, counters=counters,
                           published_schedule=_schedule_ref(published), at_risk_orders=sorted(risky)[:20])

    if published:
        counters["scheduled_operations"] = await count(ScheduleItem, ScheduleItem.schedule_id == published.id)
        counters["operations_today"] = await count(ScheduleItem, ScheduleItem.schedule_id == published.id,
                                                   ScheduleItem.start_at >= day_start,
                                                   ScheduleItem.start_at < day_end)
    if can(Perm.PLANNING_READ):
        stats.machine_availability = await insights.machine_availability(session, now)
        stats.upcoming_maintenance = await insights.upcoming_maintenance(session, now)
    if can(Perm.SCHEDULES_PUBLISHED):
        preview = await insights.schedule_window(session, published, day_start, day_end, 60)
        first_start = published and await session.scalar(
            select(func.min(ScheduleItem.start_at)).where(ScheduleItem.schedule_id == published.id))
        if not preview and first_start:
            # Nothing on today's calendar (weekend, or a plan starting later): show its first working day.
            first_day = max(first_start.astimezone(tz).date(), today)
            preview = await insights.schedule_window(session, published, *local_day_bounds(first_day, tz), 60)
        stats.schedule_preview = [_item(i) for i in preview]
        stats.performance = await insights.performance(session, published, 7, today, tz)
    if can(Perm.RUNS_READ):
        runs = (await session.scalars(select(OptimisationRun).order_by(OptimisationRun.created_at.desc()).limit(5))).all()
        stats.recent_runs = [{"id": str(r.id), "status": r.status, "outcome": r.outcome, "trigger": r.trigger,
                              "created_at": r.created_at, "name": r.params.get("name")} for r in runs]
    if can(Perm.EXCEPTIONS_READ):
        open_exc = (await session.scalars(select(ExecutionException).where(
            ExecutionException.status != ExceptionStatus.RESOLVED)
            .order_by(ExecutionException.created_at.desc()).limit(5))).all()
        stats.open_exceptions = [{"id": str(e.id), "title": e.title, "type": e.type, "severity": e.severity,
                                  "status": e.status, "reported_by_name": e.reported_by_name,
                                  "created_at": e.created_at} for e in open_exc]
    if can(Perm.SCHEDULES_READ):
        pending = (await session.scalars(select(Schedule).where(Schedule.status == ScheduleStatus.PENDING_APPROVAL)
                                         .order_by(Schedule.submitted_at))).all()
        stats.pending_approvals = [_schedule_ref(s) for s in pending]
        decisions = await insights.decisions_since(session, month_start)
        counters["approved_this_month"], counters["rejected_this_month"] = decisions["approved"], decisions["rejected"]
    if can(Perm.AUDIT_READ_ALL) or can(Perm.AUDIT_READ_OWN):
        stats.recent_activity = await insights.recent_activity(
            session, None if can(Perm.AUDIT_READ_ALL) else user.id)
    if can(Perm.EXECUTION_UPDATE):
        todays = await insights.schedule_window(session, published, day_start, day_end)
        done = sum(1 for i in todays if i.status == ItemStatus.DONE)
        current = next((i for i in todays if i.status == ItemStatus.IN_PROGRESS), None) \
            or next((i for i in todays if i.status == ItemStatus.PENDING and i.start_at <= now), None)
        upcoming = [i for i in todays if i.status == ItemStatus.PENDING and i is not current][:5]
        stats.today = {"total": len(todays), "done": done,
                       "progress_pct": round(100 * done / len(todays), 1) if todays else None,
                       "current_task": _item(current) if current else None,
                       "up_next": [_item(i) for i in upcoming]}
    if can(Perm.USERS_MANAGE):
        stats.users = await insights.user_overview(session, now)
        counters["users"], counters["active_users"] = stats.users["total"], stats.users["active"]
    stats.counters = counters  # validation copied the dict above; publish the counters added since
    return stats


# --------------------------------------------------------------------- reports
reports_router = APIRouter(prefix="/reports", tags=["Reports"])


@reports_router.get("/summary", response_model=ReportSummary, dependencies=[require(Perm.SCHEDULES_PUBLISHED)])
async def report_summary(session: SessionDep, days: int = Query(7, ge=1, le=90)):
    """Reports & KPIs page (FR9.5-9.7): adherence, utilisation, delivery, throughput, trend and order mix."""
    now = datetime.now(UTC)
    tz = zone((await get_factory_config(session)).timezone)
    published = await optimisation.published_schedule(session)
    trend = await insights.performance(session, published, days, local_today(tz, now), tz)
    window_start = now - timedelta(days=days)
    completed_units = await session.scalar(select(func.coalesce(func.sum(ScheduleItem.completed_quantity), 0)).where(
        ScheduleItem.status == ItemStatus.DONE, ScheduleItem.actual_end_at >= window_start))
    return ReportSummary(
        generated_at=now, period_days=days,
        kpis={
            "schedule_adherence": await insights.adherence(session, published, now),
            "utilisation": _kpi_value(published, "utilisation"),
            "on_time_delivery": _kpi_value(published, "on_time_rate"),
            "throughput_units": int(completed_units or 0),
            "planned_operations": sum(d["planned"] for d in trend),
            "completed_operations": sum(d["completed"] for d in trend),
        },
        trend=trend,
        order_status_mix=await insights.order_status_mix(session, published, now),
        machine_utilisation=(published.kpis or {}).get("machines", []) if published else [],
        published_schedule=_schedule_ref(published),
    )


# -------------------------------------------------------------------- realtime
stream_router = APIRouter(prefix="/events", tags=["Realtime"])


@stream_router.get("/stream")
async def stream(request: Request, user: User = Depends(get_current_user_sse)):
    """Server-Sent Events: pushes schedule/run/exception/notification events to web & mobile."""
    uid, org = str(user.id), str(user.organization_id)

    async def gen():
        yield "retry: 3000\n\n"
        queue: asyncio.Queue = asyncio.Queue(maxsize=100)

        async def pump():
            async for msg in events.subscribe():
                if msg.get("organization_id") != org:  # never leak another company's events
                    continue
                if msg.get("user_ids") is None or uid in msg["user_ids"]:
                    await queue.put(msg)

        task = asyncio.create_task(pump())
        try:
            while not await request.is_disconnected():
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15)
                    yield f"event: {msg['event']}\ndata: {json.dumps(msg['data'], default=str)}\n\n"
                except TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            task.cancel()

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


for r in (exc_router, notif_router, audit_router, dash_router, reports_router, stream_router):
    router.include_router(r)
