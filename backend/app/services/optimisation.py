"""Optimisation run lifecycle: enqueue -> run solver -> persist candidate schedule.

The API only creates a QUEUED run and returns immediately (NFR2.2). The
Celery worker calls ``execute_run``; a failure there never touches the
published baseline (NFR3.2).
"""
from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import ConflictError, ValidationFailedError
from app.models import (
    OptimisationRun,
    PlanningSnapshot,
    ProductionOrder,
    Scenario,
    Schedule,
    ScheduleItem,
)
from app.models.enums import Role, RunStatus, ScheduleStatus, SolverOutcome
from app.optimizer import kpis, scenarios, solver
from app.optimizer.inputs import PlanningInput
from app.optimizer.validation import has_errors, validate
from app.services import audit, notifications
from app.services.context import Actor
from app.services.planning import build_planning_input, save_snapshot
from app.services.unit_of_work import commit, queue_event

logger = logging.getLogger(__name__)
ACTIVE_RUN_STATUSES = (RunStatus.QUEUED, RunStatus.RUNNING)


async def create_run(
    session: AsyncSession,
    actor: Actor,
    *,
    horizon_start: datetime | None = None,
    horizon_days: int | None = None,
    time_limit_seconds: float | None = None,
    scenario: Scenario | None = None,
    trigger: str = "manual",
    name: str | None = None,
    objective: str = "min_lateness",
    min_priority: int = 1,
) -> OptimisationRun:
    """Validate inputs, freeze a snapshot and queue a run. Raises on invalid data (FR3.4)."""
    data = await build_planning_input(session, horizon_start, horizon_days, time_limit_seconds,
                                      objective=objective, min_priority=min_priority)
    if scenario is not None:
        data = scenarios.apply_changes(data, scenario.changes)
    issues = validate(data)
    if has_errors(issues):
        raise ValidationFailedError(
            "Planning data is invalid; fix the errors before optimising",
            details=[i.to_dict() for i in issues if i.severity == "error"],
        )
    snapshot = await save_snapshot(session, data)
    run = OptimisationRun(
        status=RunStatus.QUEUED,
        horizon_start=data.horizon_start,
        horizon_end=data.horizon_end,
        params={"time_limit_seconds": data.config.time_limit_seconds, "name": name, "objective": objective,
                "min_priority": min_priority, "orders": len(data.orders),
                "warnings": [i.to_dict() for i in issues]},
        trigger=trigger,
        snapshot_id=snapshot.id,
        scenario_id=scenario.id if scenario else None,
        initiated_by_id=actor.id,
    )
    session.add(run)
    await session.flush()
    await audit.record(session, actor, "optimisation.queued", "optimisation_run", run.id,
                       summary=f"{trigger} run queued", changes={"scenario_id": run.scenario_id,
                                                                  "snapshot": snapshot.checksum[:12]})
    queue_event(session, "run.updated", {"id": str(run.id), "status": run.status})
    return run


def _stale_cutoff() -> datetime:
    """Runs older than the worker hard time limit are considered dead, not active."""
    return datetime.now(UTC) - timedelta(seconds=settings.SOLVER_TIME_LIMIT_SECONDS * 10 + 180)


async def has_active_run(session: AsyncSession) -> bool:
    return bool(await session.scalar(
        select(func.count()).select_from(OptimisationRun).where(
            OptimisationRun.status.in_(ACTIVE_RUN_STATUSES), OptimisationRun.scenario_id.is_(None),
            OptimisationRun.created_at > _stale_cutoff())
    ))


async def published_schedule(session: AsyncSession, scope: str = "factory") -> Schedule | None:
    return await session.scalar(
        select(Schedule).where(Schedule.scope == scope, Schedule.status == ScheduleStatus.PUBLISHED)
    )


async def _baseline_hint(session: AsyncSession) -> list[solver.Assignment]:
    """Warm-start from the published schedule so re-plans change as little as needed."""
    baseline = await published_schedule(session)
    if baseline is None:
        return []
    items = await session.scalars(select(ScheduleItem).where(ScheduleItem.schedule_id == baseline.id))
    start = baseline.horizon_start
    return [
        solver.Assignment(i.order_id, i.operation_id, i.machine_id,
                          int((i.start_at - start).total_seconds() // 60), int((i.end_at - start).total_seconds() // 60))
        for i in items
    ]


async def execute_run(session: AsyncSession, run_id: UUID) -> OptimisationRun:
    """Worker entrypoint. Idempotent: a finished run is returned untouched."""
    run = await session.get(OptimisationRun, run_id, with_for_update=True)
    if run is None:
        raise LookupError(f"Run {run_id} not found")
    if run.status not in ACTIVE_RUN_STATUSES:
        return run
    run.status, run.started_at = RunStatus.RUNNING, datetime.now(UTC)
    queue_event(session, "run.updated", {"id": str(run.id), "status": run.status})
    await commit(session)

    system = Actor.system("optimiser")
    try:
        snapshot = await session.get(PlanningSnapshot, run.snapshot_id)
        data = PlanningInput.model_validate(snapshot.payload)
        hint = await _baseline_hint(session) if run.scenario_id is None else []
        # CPU-bound: keep the event loop responsive (matters in inline/eager mode)
        result = await asyncio.to_thread(solver.solve, data, hint=hint)
        run.outcome = result.outcome
        run.diagnostics = {**result.diagnostics, "unscheduled": result.unscheduled}
        run.objective_value = result.objective
        run.status = RunStatus.SUCCEEDED
        schedule = await _persist_schedule(session, run, data, result) if result.has_schedule else None
        run.finished_at = datetime.now(UTC)
        await audit.record(session, system, "optimisation.finished", "optimisation_run", run.id,
                           summary=f"Outcome: {result.outcome}",
                           changes={"outcome": result.outcome, "schedule_id": schedule.id if schedule else None})
        await _notify_finished(session, run, schedule)
    except Exception as exc:
        logger.exception("Optimisation run %s failed", run_id)
        await session.rollback()
        return await mark_failed(session, run_id, str(exc))
    queue_event(session, "run.updated", {"id": str(run.id), "status": run.status, "outcome": run.outcome})
    await commit(session)
    return run


async def mark_failed(session: AsyncSession, run_id: UUID, error: str) -> OptimisationRun:
    """Record a failed run (NFR3.2): inputs and the published baseline stay untouched."""
    run = await session.get(OptimisationRun, run_id)
    run.status, run.outcome = RunStatus.FAILED, SolverOutcome.ERROR
    run.error, run.finished_at = error[:2000], datetime.now(UTC)
    await audit.record(session, Actor.system("optimiser"), "optimisation.failed", "optimisation_run", run.id,
                       summary=run.error)
    await notifications.notify(session, type="run.failed", title="Optimisation failed", message=run.error,
                               link=f"/optimisation/{run.id}",
                               user_ids=[run.initiated_by_id] if run.initiated_by_id else [])
    queue_event(session, "run.updated", {"id": str(run.id), "status": run.status, "outcome": run.outcome})
    await commit(session)
    return run


async def _persist_schedule(session: AsyncSession, run: OptimisationRun, data: PlanningInput,
                            result: solver.SolveResult) -> Schedule:
    scope = "factory"
    version = (await session.scalar(select(func.max(Schedule.version)).where(Schedule.scope == scope)) or 0) + 1
    label = run.params.get("name") or (f"Scenario run v{version}" if run.scenario_id else f"Plan v{version}")
    schedule = Schedule(
        name=label, version=version, scope=scope, status=ScheduleStatus.GENERATED, run_id=run.id,
        scenario_id=run.scenario_id, horizon_start=data.horizon_start, horizon_end=data.horizon_end,
        kpis=kpis.compute_kpis(data, result), created_by_id=run.initiated_by_id,
    )
    session.add(schedule)
    await session.flush()

    products = data.product_map()
    ops = {op.id: op for p in products.values() for op in p.operations}
    orders = {o.id: o for o in data.orders}
    machines = {m.id: m for m in data.machines}
    workers = {w.id: w for w in data.workers}
    existing_orders = set(await session.scalars(select(ProductionOrder.id).where(ProductionOrder.id.in_(orders))))
    as_dt = lambda minute: data.horizon_start + timedelta(minutes=minute)
    session.add_all(
        ScheduleItem(
            schedule_id=schedule.id, order_id=a.order_id, operation_id=a.operation_id, machine_id=a.machine_id,
            worker_id=a.worker_id, start_at=as_dt(a.start), end_at=as_dt(a.end),
            order_code=orders[a.order_id].code, product_code=products[orders[a.order_id].product_id].code,
            operation_name=ops[a.operation_id].name, machine_code=machines[a.machine_id].code,
            worker_name=workers[a.worker_id].name if a.worker_id else None, quantity=orders[a.order_id].quantity,
        )
        for a in result.assignments
        # Hypothetical scenario orders exist only in KPIs, not as DB rows.
        if a.order_id in existing_orders
    )
    await session.flush()
    return schedule


async def _notify_finished(session: AsyncSession, run: OptimisationRun, schedule: Schedule | None) -> None:
    if schedule:
        title, msg, link = "New candidate schedule", f"{schedule.name} is ready for review ({run.outcome}).", \
            f"/schedules/{schedule.id}"
    else:
        title = "Optimisation found no schedule"
        msg = ("No feasible schedule exists under the active constraints." if run.outcome == SolverOutcome.INFEASIBLE
               else "The solver hit its time limit before finding a schedule; try a longer limit.")
        link = f"/optimisation/{run.id}"
    await notifications.notify(session, type="run.finished", title=title, message=msg, link=link,
                               user_ids=[run.initiated_by_id] if run.initiated_by_id else [],
                               roles=[Role.PLANNER] if run.trigger == "auto" else [])


def ensure_no_conflict(active: bool) -> None:
    if active:
        raise ConflictError("An optimisation run is already queued or running")
