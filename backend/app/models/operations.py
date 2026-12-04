"""Execution exceptions, notifications and the immutable audit log."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import BaseModel, TenantMixin, pg_enum
from app.models.enums import ExceptionStatus, ExceptionType, Severity


class ExecutionException(TenantMixin, BaseModel):
    __tablename__ = "execution_exceptions"

    schedule_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("schedules.id", ondelete="SET NULL"), index=True)
    schedule_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("schedule_items.id", ondelete="SET NULL"), index=True
    )
    machine_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("machines.id", ondelete="SET NULL"))
    type: Mapped[ExceptionType] = mapped_column(pg_enum(ExceptionType, "exception_type"))
    severity: Mapped[Severity] = mapped_column(pg_enum(Severity, "severity"), default=Severity.MEDIUM)
    status: Mapped[ExceptionStatus] = mapped_column(
        pg_enum(ExceptionStatus, "exception_status"), default=ExceptionStatus.OPEN, index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text)
    reported_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reported_by_name: Mapped[str] = mapped_column(String(150))
    resolved_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    resolution_note: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Notification(TenantMixin, BaseModel):
    __tablename__ = "notifications"

    recipient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    type: Mapped[str] = mapped_column(String(50))
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(300))
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class AuditLog(TenantMixin, BaseModel):
    """Append-only: a DB trigger (see migration) rejects UPDATE/DELETE (FR8.6)."""

    __tablename__ = "audit_logs"
    __tenant_nullable__ = True  # platform-level actions (e.g. company created) have no company

    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    actor_label: Mapped[str] = mapped_column(String(150))  # user email or "system:<process>"
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str] = mapped_column(String(60), index=True)
    entity_id: Mapped[str | None] = mapped_column(String(64), index=True)
    summary: Mapped[str | None] = mapped_column(Text)
    changes: Mapped[dict] = mapped_column(JSONB, default=dict)
    ip_address: Mapped[str | None] = mapped_column(INET)
