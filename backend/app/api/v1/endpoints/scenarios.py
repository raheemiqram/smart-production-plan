"""Scenario simulation service (deliverable 3)."""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status
from sqlalchemy import select

from app.api.deps import ActorDep, PageDep, SessionDep, require
from app.api.v1.endpoints.runs import to_read
from app.core.permissions import Perm
from app.models import OptimisationRun, Scenario, Schedule
from app.optimizer import kpis
from app.repositories.base import Repository
from app.schemas.common import Page
from app.schemas.scheduling import (
    Comparison,
    RunCreate,
    RunRead,
    ScenarioCreate,
    ScenarioRead,
)
from app.services import audit, optimisation
from app.services.unit_of_work import after_commit, commit
from app.workers.jobs import dispatch_run

router = APIRouter(prefix="/scenarios", tags=["Scenarios"])


async def _with_latest_run(session, scenarios: list[Scenario]) -> list[ScenarioRead]:
    out = []
    for sc in scenarios:
        run = await session.scalar(select(OptimisationRun).where(OptimisationRun.scenario_id == sc.id)
                                   .order_by(OptimisationRun.created_at.desc()).limit(1))
        latest = (await to_read(session, [run]))[0] if run else None
        out.append(ScenarioRead.model_validate(sc, from_attributes=True).model_copy(update={"latest_run": latest}))
    return out


@router.get("", response_model=Page[ScenarioRead], dependencies=[require(Perm.SCENARIOS_READ)])
async def list_scenarios(session: SessionDep, page: PageDep):
    items, total = await Repository(Scenario, session).list(search=page.q, search_fields=("name",),
                                                            limit=page.limit, offset=page.offset)
    return Page(items=await _with_latest_run(session, items), total=total, limit=page.limit, offset=page.offset)


@router.post("", response_model=ScenarioRead, status_code=status.HTTP_201_CREATED,
             dependencies=[require(Perm.SCENARIOS_WRITE)])
async def create_scenario(body: ScenarioCreate, session: SessionDep, actor: ActorDep):
    baseline = await optimisation.published_schedule(session)
    scenario = await Repository(Scenario, session).create(
        **body.model_dump(), base_schedule_id=baseline.id if baseline else None, created_by_id=actor.id)
    await audit.record(session, actor, "scenario.created", "scenario", scenario.id, changes=body.model_dump())
    await commit(session)
    return (await _with_latest_run(session, [scenario]))[0]


@router.get("/{scenario_id}", response_model=ScenarioRead, dependencies=[require(Perm.SCENARIOS_READ)])
async def get_scenario(scenario_id: UUID, session: SessionDep):
    return (await _with_latest_run(session, [await Repository(Scenario, session).get(scenario_id)]))[0]


@router.delete("/{scenario_id}", status_code=204, dependencies=[require(Perm.SCENARIOS_WRITE)])
async def delete_scenario(scenario_id: UUID, session: SessionDep, actor: ActorDep) -> None:
    repo = Repository(Scenario, session)
    await repo.delete(await repo.get(scenario_id))
    await audit.record(session, actor, "scenario.deleted", "scenario", scenario_id)
    await commit(session)


@router.post("/{scenario_id}/run", response_model=RunRead, status_code=status.HTTP_202_ACCEPTED,
             dependencies=[require(Perm.SCENARIOS_WRITE)])
async def run_scenario(scenario_id: UUID, body: RunCreate, session: SessionDep, actor: ActorDep):
    """Optimise live inputs + scenario changes into a separate candidate (never the baseline, BR9)."""
    scenario = await Repository(Scenario, session).get(scenario_id)
    run = await optimisation.create_run(session, actor, horizon_start=body.horizon_start,
                                        horizon_days=body.horizon_days, time_limit_seconds=body.time_limit_seconds,
                                        scenario=scenario, trigger="scenario", name=f"Scenario: {scenario.name}",
                                        objective=body.objective, min_priority=body.min_priority)
    await audit.record(session, actor, "scenario.run", "scenario", scenario.id, changes={"run_id": run.id})
    after_commit(session, lambda: dispatch_run(run.id))
    await commit(session)
    return (await to_read(session, [run]))[0]


@router.get("/{scenario_id}/comparison", response_model=Comparison | None,
            dependencies=[require(Perm.SCENARIOS_READ)])
async def comparison(scenario_id: UUID, session: SessionDep):
    """Projected KPI deltas: latest scenario result vs. the published baseline."""
    candidate = await session.scalar(select(Schedule).where(Schedule.scenario_id == scenario_id)
                                     .order_by(Schedule.created_at.desc()).limit(1))
    if candidate is None:
        return None
    baseline = await optimisation.published_schedule(session)
    return Comparison(baseline_schedule_id=baseline.id if baseline else None, candidate_schedule_id=candidate.id,
                      rows=kpis.compare(baseline.kpis if baseline else {}, candidate.kpis))
