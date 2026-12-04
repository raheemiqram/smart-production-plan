from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.models.enums import (
    ApprovalAction,
    ItemStatus,
    RunStatus,
    ScheduleStatus,
    SolverOutcome,
)
from app.schemas.common import EntityRead, ORMModel

Objective = Literal["min_lateness", "max_throughput", "balance_utilisation"]


class RunCreate(BaseModel):
    objective: Objective = "min_lateness"
    min_priority: int = Field(default=1, ge=1, le=5, description="Only schedule orders with priority >= this")
    horizon_start: datetime | None = None
    horizon_days: int | None = Field(default=None, ge=1, le=60)
    time_limit_seconds: float | None = Field(default=None, gt=0, le=600)
    name: str | None = Field(default=None, max_length=150)


class RunRead(EntityRead):
    status: RunStatus
    outcome: SolverOutcome | None
    horizon_start: datetime
    horizon_end: datetime
    params: dict[str, Any]
    trigger: str
    scenario_id: UUID | None
    initiated_by_id: UUID | None
    started_at: datetime | None
    finished_at: datetime | None
    objective_value: float | None
    diagnostics: dict[str, Any]
    error: str | None
    schedule_id: UUID | None = None


class ScheduleItemRead(ORMModel):
    id: UUID
    order_id: UUID
    operation_id: UUID
    machine_id: UUID
    worker_id: UUID | None
    start_at: datetime
    end_at: datetime
    order_code: str
    product_code: str
    operation_name: str
    machine_code: str
    worker_name: str | None
    quantity: int
    status: ItemStatus
    actual_start_at: datetime | None = None
    actual_end_at: datetime | None = None
    completed_quantity: int = 0


class ApprovalRead(ORMModel):
    id: UUID
    actor_id: UUID | None
    actor_name: str
    action: ApprovalAction
    reason: str | None
    created_at: datetime


class ScheduleSummary(EntityRead):
    name: str
    version: int
    scope: str
    status: ScheduleStatus
    run_id: UUID
    scenario_id: UUID | None
    horizon_start: datetime
    horizon_end: datetime
    kpis: dict[str, Any]
    submitted_at: datetime | None
    decided_at: datetime | None
    published_at: datetime | None
    lock_version: int


class ScheduleDetail(ScheduleSummary):
    items: list[ScheduleItemRead]
    approvals: list[ApprovalRead]


class DecisionRequest(BaseModel):
    """``lock_version`` guards against stale or duplicate approvals (FR6.7)."""

    lock_version: int
    reason: str | None = Field(default=None, max_length=2000)


class RejectRequest(DecisionRequest):
    reason: str = Field(min_length=5, max_length=2000)  # FR6.4 / BR10


class ItemStatusUpdate(BaseModel):
    status: ItemStatus
    completed_quantity: int | None = Field(default=None, ge=0)


class ScenarioCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    description: str | None = None
    changes: list[dict[str, Any]] = Field(min_length=1)

    @model_validator(mode="after")
    def _validate_changes(self) -> ScenarioCreate:
        from app.optimizer.scenarios import changes_adapter

        changes_adapter.validate_python(self.changes)
        return self


class ScenarioRead(EntityRead):
    name: str
    description: str | None
    changes: list[dict[str, Any]]
    base_schedule_id: UUID | None
    created_by_id: UUID | None
    latest_run: RunRead | None = None


class ComparisonRow(BaseModel):
    key: str
    label: str
    unit: str
    baseline: float | None
    value: float
    delta: float | None
    improved: bool | None
    higher_is_better: bool


class Comparison(BaseModel):
    baseline_schedule_id: UUID | None
    candidate_schedule_id: UUID
    rows: list[ComparisonRow]
