"""Schedule review, approval, publication and execution view (deliverables 4 & 5)."""
from __future__ import annotations

import csv
import datetime as dt
import io
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from app.api.deps import (
    ActorDep,
    CurrentUser,
    PageDep,
    SessionDep,
    require,
    require_any,
)
from app.core.exceptions import (
    NotFoundError,
    PermissionDeniedError,
    ValidationFailedError,
)
from app.core.permissions import Perm, has_permission
from app.core.timeutil import local_day_bounds, zone
from app.models import Schedule, ScheduleItem
from app.models.enums import ApprovalAction, ItemStatus, ScheduleStatus
from app.optimizer import kpis
from app.repositories.base import Repository
from app.schemas.common import Page
from app.schemas.scheduling import (
    Comparison,
    DecisionRequest,
    ItemStatusUpdate,
    RejectRequest,
    ScheduleDetail,
    ScheduleItemRead,
    ScheduleSummary,
)
from app.services import approval, audit, optimisation
from app.services.planning import get_factory_config
from app.services.unit_of_work import commit, queue_event

router = APIRouter(prefix="/schedules", tags=["Schedules"])


@router.get("", response_model=Page[ScheduleSummary], dependencies=[require(Perm.SCHEDULES_READ)])
async def list_schedules(session: SessionDep, page: PageDep, status: ScheduleStatus | None = None,
                         include_scenarios: bool = False):
    stmt = select(Schedule)
    if not include_scenarios:
        stmt = stmt.where(Schedule.scenario_id.is_(None))
    items, total = await Repository(Schedule, session).list(
        base=stmt, filters={"status": status}, search=page.q, search_fields=("name",),
        order_by=Schedule.created_at.desc(), limit=page.limit, offset=page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset)


@router.get("/published", response_model=ScheduleDetail | None,
            dependencies=[require(Perm.SCHEDULES_PUBLISHED)])
async def current_published(session: SessionDep, machine_id: UUID | None = None, date: dt.date | None = None):
    """Active execution baseline for web & mobile clients (FR7.1, FR9.5 filters)."""
    current = await optimisation.published_schedule(session)
    if current is None:
        return None
    detail = await approval.load_schedule(session, current.id)
    result = ScheduleDetail.model_validate(detail)
    items = result.items
    if machine_id:
        items = [i for i in items if i.machine_id == machine_id]
    if date:  # a calendar day in the factory's timezone; keep operations overlapping it
        day_start, day_end = local_day_bounds(date, zone((await get_factory_config(session)).timezone))
        items = [i for i in items if i.start_at < day_end and i.end_at > day_start]
    return result.model_copy(update={"items": items})


@router.get("/{schedule_id}", response_model=ScheduleDetail)
async def get_schedule(schedule_id: UUID, session: SessionDep, user: CurrentUser,
                       machine_id: UUID | None = None, order_code: str | None = None):
    schedule = await approval.load_schedule(session, schedule_id)
    if not has_permission(user.role, Perm.SCHEDULES_READ) and not (
        schedule.status == ScheduleStatus.PUBLISHED and has_permission(user.role, Perm.SCHEDULES_PUBLISHED)
    ):
        raise PermissionDeniedError("You can only view the published schedule")
    result = ScheduleDetail.model_validate(schedule)
    items = [i for i in result.items if (not machine_id or i.machine_id == machine_id)
             and (not order_code or i.order_code == order_code)]
    return result.model_copy(update={"items": items})


@router.get("/{schedule_id}/compare", response_model=Comparison, dependencies=[require(Perm.SCHEDULES_READ)])
async def compare(schedule_id: UUID, session: SessionDep, baseline_id: UUID | None = Query(None)):
    """KPI comparison vs. the published baseline (or any other schedule) (FR6.2, AT6)."""
    candidate = await Repository(Schedule, session).get(schedule_id)
    baseline = (await Repository(Schedule, session).get(baseline_id) if baseline_id
                else await optimisation.published_schedule(session))
    rows = kpis.compare(baseline.kpis if baseline else {}, candidate.kpis)
    return Comparison(baseline_schedule_id=baseline.id if baseline else None, candidate_schedule_id=candidate.id,
                      rows=rows)


async def _decide(session, actor, schedule_id: UUID, action: ApprovalAction, body: DecisionRequest):
    schedule = await approval.transition(session, actor, schedule_id, action, lock_version=body.lock_version,
                                         reason=body.reason)
    await commit(session)
    return ScheduleDetail.model_validate(await approval.load_schedule(session, schedule.id))


@router.post("/{schedule_id}/submit", response_model=ScheduleDetail, dependencies=[require(Perm.SCHEDULES_SUBMIT)])
async def submit(schedule_id: UUID, body: DecisionRequest, session: SessionDep, actor: ActorDep):
    return await _decide(session, actor, schedule_id, ApprovalAction.SUBMIT, body)


@router.post("/{schedule_id}/approve", response_model=ScheduleDetail, dependencies=[require(Perm.SCHEDULES_DECIDE)])
async def approve(schedule_id: UUID, body: DecisionRequest, session: SessionDep, actor: ActorDep,
                  publish: bool = Query(False, description="Approve and publish in one step")):
    result = await _decide(session, actor, schedule_id, ApprovalAction.APPROVE, body)
    if publish:
        result = await _decide(session, actor, schedule_id, ApprovalAction.PUBLISH,
                               DecisionRequest(lock_version=result.lock_version))
    return result


@router.post("/{schedule_id}/reject", response_model=ScheduleDetail, dependencies=[require(Perm.SCHEDULES_DECIDE)])
async def reject(schedule_id: UUID, body: RejectRequest, session: SessionDep, actor: ActorDep):
    return await _decide(session, actor, schedule_id, ApprovalAction.REJECT, body)


@router.post("/{schedule_id}/publish", response_model=ScheduleDetail,
             dependencies=[require(Perm.SCHEDULES_PUBLISH)])
async def publish(schedule_id: UUID, body: DecisionRequest, session: SessionDep, actor: ActorDep):
    return await _decide(session, actor, schedule_id, ApprovalAction.PUBLISH, body)


@router.patch("/items/{item_id}", response_model=ScheduleItemRead,
              dependencies=[require_any(Perm.EXECUTION_UPDATE, Perm.SCHEDULES_SUBMIT)])
async def update_item_status(item_id: UUID, body: ItemStatusUpdate, session: SessionDep, actor: ActorDep):
    """Supervisor progress update on the published plan."""
    item = await session.get(ScheduleItem, item_id)
    if item is None:
        raise NotFoundError("Scheduled operation not found")
    schedule = await session.get(Schedule, item.schedule_id)
    if schedule.status != ScheduleStatus.PUBLISHED:
        raise PermissionDeniedError("Only operations of the published schedule can be updated")
    if body.completed_quantity is not None and body.completed_quantity > item.quantity:
        raise ValidationFailedError("Completed quantity cannot exceed the planned quantity")
    previous, item.status = item.status, body.status
    now = datetime.now(UTC)
    if body.status in (ItemStatus.IN_PROGRESS, ItemStatus.DONE) and item.actual_start_at is None:
        item.actual_start_at = now
    if body.status == ItemStatus.DONE:
        item.actual_end_at = now
        item.completed_quantity = item.quantity if body.completed_quantity is None else body.completed_quantity
    else:
        item.actual_end_at = None
        if body.completed_quantity is not None:
            item.completed_quantity = body.completed_quantity
    await audit.record(session, actor, "execution.item_status", "schedule_item", item.id,
                       summary=f"{item.order_code} / {item.operation_name}", changes={"status": [previous, body.status]})
    queue_event(session, "schedule.item", {"id": str(item.id), "schedule_id": str(item.schedule_id),
                                           "status": body.status})
    await commit(session)
    return item


@router.get("/{schedule_id}/export.csv", dependencies=[require(Perm.SCHEDULES_PUBLISHED)])
async def export_csv(schedule_id: UUID, session: SessionDep, user: CurrentUser):
    """Export a schedule to CSV (FR9.7)."""
    detail = await get_schedule(schedule_id, session, user)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["order", "product", "operation", "machine", "worker", "quantity", "start", "end", "status"])
    for i in detail.items:
        writer.writerow([i.order_code, i.product_code, i.operation_name, i.machine_code, i.worker_name or "",
                         i.quantity, i.start_at.isoformat(), i.end_at.isoformat(), i.status.value])
    filename = f"schedule_v{detail.version}.csv"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"'})
