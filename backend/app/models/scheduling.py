"""Optimisation runs, scenarios, schedule versions and approval history."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import BaseModel, TenantMixin, pg_enum
from app.models.enums import (
    ApprovalAction,
    ItemStatus,
    RunStatus,
    ScheduleStatus,
    SolverOutcome,
)


class PlanningSnapshot(TenantMixin, BaseModel):
    """Frozen, self-contained copy of every input used by a run (FR3.6, 6.3)."""

    __tablename__ = "planning_snapshots"

    checksum: Mapped[str] = mapped_column(String(64), index=True)
    payload: Mapped[dict] = mapped_column(JSONB)


class Scenario(TenantMixin, BaseModel):
    """A what-if experiment: a list of typed changes applied on top of live inputs."""

    __tablename__ = "scenarios"

    name: Mapped[str] = mapped_column(String(150))
    description: Mapped[str | None] = mapped_column(Text)
    changes: Mapped[list[dict]] = mapped_column(JSONB, default=list)
    base_schedule_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("schedules.id", ondelete="SET NULL", use_alter=True)  # breaks the scenario<->schedule cycle
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class OptimisationRun(TenantMixin, BaseModel):
    __tablename__ = "optimisation_runs"

    status: Mapped[RunStatus] = mapped_column(pg_enum(RunStatus, "run_status"), default=RunStatus.QUEUED, index=True)
    outcome: Mapped[SolverOutcome | None] = mapped_column(pg_enum(SolverOutcome, "solver_outcome"))
    horizon_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    horizon_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    params: Mapped[dict] = mapped_column(JSONB, default=dict)
    trigger: Mapped[str] = mapped_column(String(30), default="manual")  # manual | auto | scenario
    snapshot_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("planning_snapshots.id"))
    scenario_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("scenarios.id", ondelete="SET NULL"), index=True)
    initiated_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    objective_value: Mapped[float | None] = mapped_column(Float)
    diagnostics: Mapped[dict] = mapped_column(JSONB, default=dict)
    error: Mapped[str | None] = mapped_column(Text)
    celery_task_id: Mapped[str | None] = mapped_column(String(64))


class Schedule(TenantMixin, BaseModel):
    """A versioned schedule candidate. Exactly one PUBLISHED per scope (NFR3.3)."""

    __tablename__ = "schedules"
    __table_args__ = (
        Index(
            "uq_one_published_per_scope",
            "organization_id",
            "scope",
            unique=True,
            postgresql_where=text("status = 'published'"),
        ),
    )

    name: Mapped[str] = mapped_column(String(150))
    version: Mapped[int] = mapped_column(Integer)
    scope: Mapped[str] = mapped_column(String(50), default="factory", index=True)
    status: Mapped[ScheduleStatus] = mapped_column(
        pg_enum(ScheduleStatus, "schedule_status"), default=ScheduleStatus.GENERATED, index=True
    )
    run_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("optimisation_runs.id"), index=True)
    scenario_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("scenarios.id", ondelete="SET NULL"))
    horizon_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    horizon_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    kpis: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Optimistic locking prevents duplicate/stale approvals (FR6.7).
    lock_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    items: Mapped[list[ScheduleItem]] = relationship(
        back_populates="schedule", cascade="all, delete-orphan", order_by="ScheduleItem.start_at"
    )
    approvals: Mapped[list[ApprovalRecord]] = relationship(
        back_populates="schedule", order_by="ApprovalRecord.created_at"
    )

    __mapper_args__: ClassVar[dict] = {"version_id_col": lock_version}


class ScheduleItem(TenantMixin, BaseModel):
    __tablename__ = "schedule_items"

    schedule_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("schedules.id", ondelete="CASCADE"), index=True)
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("production_orders.id", ondelete="CASCADE"), index=True)
    operation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("routing_operations.id", ondelete="CASCADE"))
    machine_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("machines.id", ondelete="CASCADE"), index=True)
    worker_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("workers.id", ondelete="SET NULL"))
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Denormalised labels keep schedule views fast and history stable.
    order_code: Mapped[str] = mapped_column(String(50))
    product_code: Mapped[str] = mapped_column(String(50))
    operation_name: Mapped[str] = mapped_column(String(150))
    machine_code: Mapped[str] = mapped_column(String(50))
    worker_name: Mapped[str | None] = mapped_column(String(150))
    quantity: Mapped[int] = mapped_column(Integer)
    status: Mapped[ItemStatus] = mapped_column(pg_enum(ItemStatus, "item_status"), default=ItemStatus.PENDING)
    # Execution tracking (supervisor updates); drives adherence and planned-vs-completed reports.
    actual_start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    actual_end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_quantity: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    schedule: Mapped[Schedule] = relationship(back_populates="items")


class ApprovalRecord(TenantMixin, BaseModel):
    __tablename__ = "approval_records"

    schedule_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("schedules.id", ondelete="CASCADE"), index=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    actor_name: Mapped[str] = mapped_column(String(150))
    action: Mapped[ApprovalAction] = mapped_column(pg_enum(ApprovalAction, "approval_action"))
    reason: Mapped[str | None] = mapped_column(Text)

    schedule: Mapped[Schedule] = relationship(back_populates="approvals")
