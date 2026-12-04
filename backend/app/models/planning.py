"""Planning master data: factory config, products, routings, machines,
workforce, maintenance, materials and production orders."""
from __future__ import annotations

import uuid
from datetime import datetime, time

from sqlalchemy import (
    ARRAY,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import BaseModel, pg_enum
from app.models.enums import DowntimeKind, OrderStatus


class FactoryConfig(BaseModel):
    """Single-row, admin-managed factory configuration (FR2.10)."""

    __tablename__ = "factory_config"

    name: Mapped[str] = mapped_column(String(150), default="Main Factory")
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    default_horizon_days: Mapped[int] = mapped_column(Integer, default=7)
    solver_time_limit_seconds: Mapped[float] = mapped_column(Float, default=20.0)
    # Objective weights: higher = more important.
    weight_tardiness: Mapped[int] = mapped_column(Integer, default=10)
    weight_makespan: Mapped[int] = mapped_column(Integer, default=1)
    enforce_workforce: Mapped[bool] = mapped_column(Boolean, default=True)
    enforce_materials: Mapped[bool] = mapped_column(Boolean, default=True)
    auto_reoptimise: Mapped[bool] = mapped_column(Boolean, default=True)
    target_units_per_day: Mapped[int] = mapped_column(Integer, default=0)
    extra: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}")


class Product(BaseModel):
    __tablename__ = "products"

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(150))
    unit: Mapped[str] = mapped_column(String(20), default="pcs")
    description: Mapped[str | None] = mapped_column(Text)

    operations: Mapped[list[RoutingOperation]] = relationship(
        back_populates="product", order_by="RoutingOperation.sequence", cascade="all, delete-orphan"
    )
    materials: Mapped[list[ProductMaterial]] = relationship(
        back_populates="product", cascade="all, delete-orphan"
    )


class RoutingOperation(BaseModel):
    """One manufacturing step; operations run in ``sequence`` order (BR3)."""

    __tablename__ = "routing_operations"
    __table_args__ = (
        UniqueConstraint("product_id", "sequence", name="uq_routing_product_sequence"),
        CheckConstraint("setup_minutes >= 0 AND run_minutes_per_unit >= 0", name="durations_positive"),
    )

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    sequence: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(150))
    machine_type: Mapped[str] = mapped_column(String(50), index=True)
    setup_minutes: Mapped[int] = mapped_column(Integer, default=0)
    run_minutes_per_unit: Mapped[float] = mapped_column(Float)
    required_skill: Mapped[str | None] = mapped_column(String(50))

    product: Mapped[Product] = relationship(back_populates="operations")


class Machine(BaseModel):
    __tablename__ = "machines"

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(150))
    machine_type: Mapped[str] = mapped_column(String(50), index=True)
    capacity: Mapped[int] = mapped_column(Integer, default=1)  # parallel operations
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)


class Shift(BaseModel):
    """Recurring daily shift. ``end_time`` < ``start_time`` means overnight."""

    __tablename__ = "shifts"

    name: Mapped[str] = mapped_column(String(80), unique=True)
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)
    days_of_week: Mapped[list[int]] = mapped_column(ARRAY(Integer), default=lambda: [0, 1, 2, 3, 4])

    workers: Mapped[list[Worker]] = relationship(back_populates="shift")


class Worker(BaseModel):
    """Workforce member; only planning-relevant fields are stored (NFR6.4)."""

    __tablename__ = "workers"

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(150))
    skills: Mapped[list[str]] = mapped_column(ARRAY(String(50)), default=list)
    shift_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("shifts.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)

    shift: Mapped[Shift | None] = relationship(back_populates="workers")


class MaintenanceWindow(BaseModel):
    __tablename__ = "maintenance_windows"
    __table_args__ = (CheckConstraint("end_at > start_at", name="window_order"),)

    machine_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("machines.id", ondelete="CASCADE"), index=True)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    kind: Mapped[DowntimeKind] = mapped_column(pg_enum(DowntimeKind, "downtime_kind"), default=DowntimeKind.PLANNED)
    notes: Mapped[str | None] = mapped_column(Text)


class Material(BaseModel):
    __tablename__ = "materials"

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(150))
    unit: Mapped[str] = mapped_column(String(20), default="kg")
    on_hand_qty: Mapped[float] = mapped_column(Float, default=0)
    incoming_qty: Mapped[float] = mapped_column(Float, default=0)
    incoming_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ProductMaterial(BaseModel):
    """Bill of materials line: quantity of material consumed per product unit."""

    __tablename__ = "product_materials"
    __table_args__ = (UniqueConstraint("product_id", "material_id", name="uq_bom_line"),)

    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    material_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("materials.id", ondelete="CASCADE"), index=True)
    qty_per_unit: Mapped[float] = mapped_column(Float)

    product: Mapped[Product] = relationship(back_populates="materials")


class ProductionOrder(BaseModel):
    __tablename__ = "production_orders"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("priority BETWEEN 1 AND 5", name="priority_range"),
    )

    code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="RESTRICT"), index=True)
    quantity: Mapped[int] = mapped_column(Integer)
    priority: Mapped[int] = mapped_column(Integer, default=3)  # 1 = lowest, 5 = most urgent
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    release_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[OrderStatus] = mapped_column(
        pg_enum(OrderStatus, "order_status"), default=OrderStatus.OPEN, index=True
    )
    customer: Mapped[str | None] = mapped_column(String(150))

    product: Mapped[Product] = relationship(lazy="joined")
