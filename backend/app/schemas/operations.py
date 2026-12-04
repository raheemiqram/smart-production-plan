from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from app.models.enums import ExceptionStatus, ExceptionType, Severity
from app.schemas.common import EntityRead, ORMModel


class ExceptionCreate(BaseModel):
    schedule_item_id: UUID | None = None
    machine_id: UUID | None = None
    type: ExceptionType
    severity: Severity = Severity.MEDIUM
    title: str = Field(min_length=3, max_length=200)
    description: str | None = Field(default=None, max_length=4000)


class ExceptionUpdate(BaseModel):
    status: ExceptionStatus
    resolution_note: str | None = Field(default=None, max_length=4000)


class ExceptionRead(EntityRead, ExceptionCreate):
    schedule_id: UUID | None
    status: ExceptionStatus
    reported_by_id: UUID | None
    reported_by_name: str
    resolved_by_id: UUID | None
    resolution_note: str | None
    resolved_at: datetime | None


class NotificationRead(ORMModel):
    id: UUID
    type: str
    title: str
    message: str
    link: str | None
    is_read: bool
    created_at: datetime


class AuditRead(ORMModel):
    id: UUID
    actor_id: UUID | None
    actor_label: str
    action: str
    entity_type: str
    entity_id: str | None
    summary: str | None
    changes: dict[str, Any]
    ip_address: Any | None = None
    created_at: datetime


class DashboardStats(BaseModel):
    """Role-aware landing data; sections the caller may not see are left empty/null."""

    role: str
    generated_at: datetime
    counters: dict[str, int | float | None]
    published_schedule: dict[str, Any] | None
    recent_runs: list[dict[str, Any]] = []
    open_exceptions: list[dict[str, Any]] = []
    pending_approvals: list[dict[str, Any]] = []
    machine_availability: dict[str, int] | None = None
    schedule_preview: list[dict[str, Any]] = []
    performance: list[dict[str, Any]] = []
    upcoming_maintenance: list[dict[str, Any]] = []
    recent_activity: list[dict[str, Any]] = []
    at_risk_orders: list[str] = []
    today: dict[str, Any] | None = None        # supervisor: progress, current task, up next
    users: dict[str, Any] | None = None        # admin: totals, role distribution, pending requests


class ReportSummary(BaseModel):
    generated_at: datetime
    period_days: int
    kpis: dict[str, float | int | None]
    trend: list[dict[str, Any]]
    order_status_mix: dict[str, int]
    machine_utilisation: list[dict[str, Any]]
    published_schedule: dict[str, Any] | None
