"""Declarative base and reusable column mixins (single source of truth for ids/timestamps)."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import DateTime, Enum, ForeignKey, MetaData, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, declared_attr, mapped_column

# Deterministic constraint names keep Alembic autogenerate diffs stable.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class UUIDPkMixin:
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # Python-side onupdate keeps the new value loaded after flush (a server-side onupdate would expire
    # the attribute and force a lazy load, which async sessions cannot do implicitly).
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=lambda: datetime.now(UTC), nullable=False
    )


class BaseModel(Base, UUIDPkMixin, TimestampMixin):
    """Abstract base for every domain entity."""

    __abstract__ = True


def pg_enum(enum_cls: type[StrEnum], name: str) -> Enum:
    """Store enum *values* (lowercase) in a named PostgreSQL enum type."""
    return Enum(enum_cls, name=name, values_callable=lambda e: [m.value for m in e])


class TenantMixin:
    """Marks a table as owned by one company (organisation).

    Rows are filtered and stamped automatically by app.db.tenancy; application code never has to
    remember a WHERE organization_id = ... clause.
    """

    __tenant_nullable__ = False  # True only where platform-level rows exist (platform admins, platform audit)

    @declared_attr
    def organization_id(cls) -> Mapped[uuid.UUID]:
        return mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"),
                             index=True, nullable=cls.__tenant_nullable__)
