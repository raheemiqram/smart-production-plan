"""Create/Update/Read schemas for planning master data.

Update schemas are derived automatically (all fields optional) via
``partial()`` so each entity is described exactly once.
"""
from __future__ import annotations

from datetime import datetime, time
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, create_model, model_validator

from app.models.enums import DowntimeKind, OrderStatus
from app.schemas.common import EntityRead


def partial(model: type[BaseModel]) -> type[BaseModel]:
    """Build an 'all fields optional' variant of ``model`` for PATCH requests."""
    fields: dict[str, Any] = {
        name: (f.annotation | None, None) for name, f in model.model_fields.items()
    }
    return create_model(f"{model.__name__}Update", **fields)


# ---- factory config -------------------------------------------------------
class FactoryConfigBase(BaseModel):
    name: str = Field(max_length=150)
    timezone: str = "UTC"
    default_horizon_days: int = Field(7, ge=1, le=60)
    solver_time_limit_seconds: float = Field(20, gt=0, le=600)
    weight_tardiness: int = Field(10, ge=0, le=1000)
    weight_makespan: int = Field(1, ge=0, le=1000)
    enforce_workforce: bool = True
    enforce_materials: bool = True
    auto_reoptimise: bool = True
    target_units_per_day: int = Field(0, ge=0)


class FactoryConfigRead(EntityRead, FactoryConfigBase):
    pass


FactoryConfigUpdate = partial(FactoryConfigBase)


# ---- products & routing ---------------------------------------------------
class ProductCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=150)
    unit: str = "pcs"
    description: str | None = None


class ProductRead(EntityRead, ProductCreate):
    pass


class RoutingOperationCreate(BaseModel):
    product_id: UUID
    sequence: int = Field(ge=1)
    name: str = Field(min_length=1, max_length=150)
    machine_type: str = Field(min_length=1, max_length=50)
    setup_minutes: int = Field(0, ge=0)
    run_minutes_per_unit: float = Field(gt=0)
    required_skill: str | None = None


class RoutingOperationRead(EntityRead, RoutingOperationCreate):
    pass


class ProductMaterialCreate(BaseModel):
    product_id: UUID
    material_id: UUID
    qty_per_unit: float = Field(gt=0)


class ProductMaterialRead(EntityRead, ProductMaterialCreate):
    pass


# ---- resources ------------------------------------------------------------
class MachineCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=150)
    machine_type: str = Field(min_length=1, max_length=50)
    capacity: int = Field(1, ge=1, le=100)
    is_active: bool = True


class MachineRead(EntityRead, MachineCreate):
    pass


class ShiftCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    start_time: time
    end_time: time
    days_of_week: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])

    @model_validator(mode="after")
    def _check(self) -> ShiftCreate:
        if not self.days_of_week or any(d < 0 or d > 6 for d in self.days_of_week):
            raise ValueError("days_of_week must contain values 0 (Mon) .. 6 (Sun)")
        if self.start_time == self.end_time:
            raise ValueError("Shift start and end cannot be equal")
        return self


class ShiftRead(EntityRead, ShiftCreate):
    pass


class WorkerCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=150)
    skills: list[str] = Field(default_factory=list)
    shift_id: UUID | None = None
    is_active: bool = True


class WorkerRead(EntityRead, WorkerCreate):
    pass


class MaintenanceWindowCreate(BaseModel):
    machine_id: UUID
    start_at: datetime
    end_at: datetime
    kind: DowntimeKind = DowntimeKind.PLANNED
    notes: str | None = None

    @model_validator(mode="after")
    def _order(self) -> MaintenanceWindowCreate:
        if self.end_at <= self.start_at:
            raise ValueError("end_at must be after start_at")
        return self


class MaintenanceWindowRead(EntityRead, MaintenanceWindowCreate):
    pass


class MaterialCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=150)
    unit: str = "kg"
    on_hand_qty: float = Field(0, ge=0)
    incoming_qty: float = Field(0, ge=0)
    incoming_at: datetime | None = None


class MaterialRead(EntityRead, MaterialCreate):
    pass


class ProductionOrderCreate(BaseModel):
    code: str = Field(min_length=1, max_length=50)
    product_id: UUID
    quantity: int = Field(gt=0)
    priority: int = Field(3, ge=1, le=5)
    due_at: datetime
    release_at: datetime | None = None
    status: OrderStatus = OrderStatus.OPEN
    customer: str | None = None


class ProductionOrderRead(EntityRead, ProductionOrderCreate):
    pass


class ValidationIssue(BaseModel):
    severity: str
    entity: str
    entity_ref: str
    message: str


class ValidationReport(BaseModel):
    valid: bool
    errors: int
    warnings: int
    issues: list[ValidationIssue]


class ImportResult(BaseModel):
    entity: str
    created: int
    updated: int
    errors: list[dict]
    dry_run: bool
    valid_rows: int = 0
