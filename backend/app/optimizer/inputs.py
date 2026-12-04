"""Typed planning snapshot. Serialised as JSON into ``planning_snapshots``."""
from __future__ import annotations

from datetime import datetime, time
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=False, extra="ignore")


class SolverConfig(_Frozen):
    objective: str = "min_lateness"  # min_lateness | max_throughput | balance_utilisation
    weight_tardiness: int = 10
    weight_makespan: int = 1
    enforce_workforce: bool = True
    enforce_materials: bool = True
    time_limit_seconds: float = 20.0
    num_workers: int = 8
    target_units_per_day: int = 0


class MachineIn(_Frozen):
    id: UUID
    code: str
    machine_type: str
    capacity: int = 1


class DowntimeIn(_Frozen):
    machine_id: UUID
    start_at: datetime
    end_at: datetime
    source: str = "maintenance"


class ShiftIn(_Frozen):
    id: UUID
    name: str
    start_time: time
    end_time: time
    days_of_week: list[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])


class WorkerIn(_Frozen):
    id: UUID
    name: str
    skills: list[str] = Field(default_factory=list)
    shift_id: UUID | None = None


class OperationIn(_Frozen):
    id: UUID
    sequence: int
    name: str
    machine_type: str
    setup_minutes: int = 0
    run_minutes_per_unit: float
    required_skill: str | None = None


class BomLineIn(_Frozen):
    material_id: UUID
    qty_per_unit: float


class ProductIn(_Frozen):
    id: UUID
    code: str
    operations: list[OperationIn] = Field(default_factory=list)
    bom: list[BomLineIn] = Field(default_factory=list)


class MaterialIn(_Frozen):
    id: UUID
    code: str
    on_hand_qty: float = 0
    incoming_qty: float = 0
    incoming_at: datetime | None = None


class OrderIn(_Frozen):
    id: UUID
    code: str
    product_id: UUID
    quantity: int
    priority: int = 3
    due_at: datetime
    release_at: datetime | None = None


class PlanningInput(_Frozen):
    horizon_start: datetime
    horizon_end: datetime
    timezone: str = "UTC"  # factory timezone: shift times are local wall-clock times
    config: SolverConfig = Field(default_factory=SolverConfig)
    machines: list[MachineIn] = Field(default_factory=list)
    downtimes: list[DowntimeIn] = Field(default_factory=list)
    shifts: list[ShiftIn] = Field(default_factory=list)
    workers: list[WorkerIn] = Field(default_factory=list)
    products: list[ProductIn] = Field(default_factory=list)
    materials: list[MaterialIn] = Field(default_factory=list)
    orders: list[OrderIn] = Field(default_factory=list)

    # ---- helpers ------------------------------------------------------
    def minutes(self, moment: datetime) -> int:
        """Offset of ``moment`` from horizon start in whole minutes."""
        return int((moment - self.horizon_start).total_seconds() // 60)

    @property
    def horizon_minutes(self) -> int:
        return self.minutes(self.horizon_end)

    def product_map(self) -> dict[UUID, ProductIn]:
        return {p.id: p for p in self.products}

    def operation_duration(self, op: OperationIn, quantity: int) -> int:
        return max(1, round(op.setup_minutes + op.run_minutes_per_unit * quantity))
