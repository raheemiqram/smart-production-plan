"""What-if transforms: each change type rewrites a copy of the planning input.

Adding a scenario type = one function + one entry in ``_HANDLERS``.
"""
from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, TypeAdapter

from app.models.enums import ScenarioChangeType as T
from app.optimizer.inputs import DowntimeIn, OrderIn, PlanningInput


class MachineDowntime(BaseModel):
    type: Literal[T.MACHINE_DOWNTIME] = T.MACHINE_DOWNTIME
    machine_id: uuid.UUID
    start_at: datetime
    end_at: datetime


class ShiftReduction(BaseModel):
    type: Literal[T.SHIFT_REDUCTION] = T.SHIFT_REDUCTION
    shift_id: uuid.UUID
    workers_removed: int = Field(ge=1)


class PriorityChange(BaseModel):
    type: Literal[T.PRIORITY_CHANGE] = T.PRIORITY_CHANGE
    order_id: uuid.UUID
    priority: int = Field(ge=1, le=5)
    due_at: datetime | None = None


class UrgentOrder(BaseModel):
    type: Literal[T.URGENT_ORDER] = T.URGENT_ORDER
    product_id: uuid.UUID
    quantity: int = Field(gt=0)
    due_at: datetime
    priority: int = Field(default=5, ge=1, le=5)
    code: str = "URGENT"


class MaterialDelay(BaseModel):
    type: Literal[T.MATERIAL_DELAY] = T.MATERIAL_DELAY
    material_id: uuid.UUID
    new_incoming_at: datetime


ScenarioChange = Annotated[
    MachineDowntime | ShiftReduction | PriorityChange | UrgentOrder | MaterialDelay,
    Field(discriminator="type"),
]
changes_adapter = TypeAdapter(list[ScenarioChange])


def _downtime(data: PlanningInput, c: MachineDowntime) -> None:
    data.downtimes.append(DowntimeIn(machine_id=c.machine_id, start_at=c.start_at, end_at=c.end_at, source="scenario"))


def _shift(data: PlanningInput, c: ShiftReduction) -> None:
    removed = 0
    for w in data.workers:
        if w.shift_id == c.shift_id and removed < c.workers_removed:
            w.shift_id, removed = None, removed + 1


def _priority(data: PlanningInput, c: PriorityChange) -> None:
    for o in data.orders:
        if o.id == c.order_id:
            o.priority = c.priority
            o.due_at = c.due_at or o.due_at


def _urgent(data: PlanningInput, c: UrgentOrder) -> None:
    data.orders.append(OrderIn(id=uuid.uuid4(), code=f"{c.code}-{len(data.orders) + 1}", product_id=c.product_id,
                               quantity=c.quantity, priority=c.priority, due_at=c.due_at))


def _material(data: PlanningInput, c: MaterialDelay) -> None:
    for m in data.materials:
        if m.id == c.material_id:
            m.incoming_at = c.new_incoming_at


_HANDLERS: dict[T, Callable] = {
    T.MACHINE_DOWNTIME: _downtime,
    T.SHIFT_REDUCTION: _shift,
    T.PRIORITY_CHANGE: _priority,
    T.URGENT_ORDER: _urgent,
    T.MATERIAL_DELAY: _material,
}


def apply_changes(data: PlanningInput, raw_changes: list[dict]) -> PlanningInput:
    """Return a new PlanningInput with every scenario change applied (input untouched)."""
    scenario = data.model_copy(deep=True)
    for change in changes_adapter.validate_python(raw_changes):
        _HANDLERS[change.type](scenario, change)
    return scenario
