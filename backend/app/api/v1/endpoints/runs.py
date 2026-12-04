"""Schedule optimisation engine API (deliverable 2)."""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status
from sqlalchemy import select

from app.api.deps import ActorDep, PageDep, SessionDep, require
from app.core.permissions import Perm
from app.models import OptimisationRun, Schedule
from app.models.enums import RunStatus
from app.repositories.base import Repository
from app.schemas.common import Page
from app.schemas.scheduling import RunCreate, RunRead
from app.services import optimisation
from app.services.unit_of_work import after_commit, commit
from app.workers.jobs import dispatch_run

router = APIRouter(prefix="/runs", tags=["Optimisation"])


async def to_read(session, runs: list[OptimisationRun]) -> list[RunRead]:
    ids = [r.id for r in runs]
    schedule_by_run = dict((await session.execute(
        select(Schedule.run_id, Schedule.id).where(Schedule.run_id.in_(ids)))).all()) if ids else {}
    return [RunRead.model_validate(r, from_attributes=True).model_copy(update={"schedule_id": schedule_by_run.get(r.id)})
            for r in runs]


@router.post("", response_model=RunRead, status_code=status.HTTP_202_ACCEPTED,
             dependencies=[require(Perm.RUNS_CREATE)])
async def start_run(body: RunCreate, session: SessionDep, actor: ActorDep):
    """Validate inputs, snapshot them and queue the solver. Returns immediately (NFR2.2)."""
    optimisation.ensure_no_conflict(await optimisation.has_active_run(session))
    run = await optimisation.create_run(session, actor, horizon_start=body.horizon_start,
                                        horizon_days=body.horizon_days,
                                        time_limit_seconds=body.time_limit_seconds, name=body.name,
                                        objective=body.objective, min_priority=body.min_priority)
    after_commit(session, lambda: dispatch_run(run.id))
    await commit(session)
    return (await to_read(session, [run]))[0]


@router.get("", response_model=Page[RunRead], dependencies=[require(Perm.RUNS_READ)])
async def list_runs(session: SessionDep, page: PageDep, status_filter: RunStatus | None = None,
                    include_scenarios: bool = False):
    stmt = select(OptimisationRun)
    if not include_scenarios:
        stmt = stmt.where(OptimisationRun.scenario_id.is_(None))
    items, total = await Repository(OptimisationRun, session).list(
        base=stmt, filters={"status": status_filter}, limit=page.limit, offset=page.offset)
    return Page(items=await to_read(session, items), total=total, limit=page.limit, offset=page.offset)


@router.get("/{run_id}", response_model=RunRead, dependencies=[require(Perm.RUNS_READ)])
async def get_run(run_id: UUID, session: SessionDep):
    return (await to_read(session, [await Repository(OptimisationRun, session).get(run_id)]))[0]


@router.post("/{run_id}/retry", response_model=RunRead, status_code=status.HTTP_202_ACCEPTED,
             dependencies=[require(Perm.RUNS_CREATE)])
async def retry_run(run_id: UUID, session: SessionDep, actor: ActorDep):
    """Re-run a failed/unknown run with the same horizon (AT11). Baseline is untouched."""
    old = await Repository(OptimisationRun, session).get(run_id)
    optimisation.ensure_no_conflict(await optimisation.has_active_run(session))
    run = await optimisation.create_run(session, actor, horizon_start=old.horizon_start,
                                        horizon_days=max(1, (old.horizon_end - old.horizon_start).days),
                                        time_limit_seconds=old.params.get("time_limit_seconds"),
                                        name=old.params.get("name"), trigger="retry",
                                        objective=old.params.get("objective", "min_lateness"),
                                        min_priority=old.params.get("min_priority", 1))
    after_commit(session, lambda: dispatch_run(run.id))
    await commit(session)
    return (await to_read(session, [run]))[0]
