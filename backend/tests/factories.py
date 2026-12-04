"""Builders for in-memory PlanningInput fixtures (no database needed)."""
from __future__ import annotations

import uuid
from datetime import UTC, datetime, time, timedelta

from app.optimizer.inputs import (
    BomLineIn,
    MachineIn,
    MaterialIn,
    OperationIn,
    OrderIn,
    PlanningInput,
    ProductIn,
    ShiftIn,
    SolverConfig,
    WorkerIn,
)

START = datetime(2026, 12, 7, 0, 0, tzinfo=UTC)  # a Monday


def op(seq: int, machine_type: str, minutes_per_unit: float, setup: int = 0, skill: str | None = None) -> OperationIn:
    return OperationIn(id=uuid.uuid4(), sequence=seq, name=f"Op{seq}-{machine_type}", machine_type=machine_type,
                       setup_minutes=setup, run_minutes_per_unit=minutes_per_unit, required_skill=skill)


def make_input(*, days: int = 3, with_workforce: bool = False, **overrides) -> PlanningInput:
    cut, weld, pack = MachineIn(id=uuid.uuid4(), code="CUT-1", machine_type="cutting"), \
        MachineIn(id=uuid.uuid4(), code="WLD-1", machine_type="welding"), \
        MachineIn(id=uuid.uuid4(), code="PCK-1", machine_type="packing")
    cut2 = MachineIn(id=uuid.uuid4(), code="CUT-2", machine_type="cutting")
    steel = MaterialIn(id=uuid.uuid4(), code="STEEL", on_hand_qty=1000)
    chair = ProductIn(id=uuid.uuid4(), code="CHAIR",
                      operations=[op(1, "cutting", 2, 10), op(2, "welding", 3, 15, "welding"), op(3, "packing", 1)],
                      bom=[BomLineIn(material_id=steel.id, qty_per_unit=2)])
    orders = [
        OrderIn(id=uuid.uuid4(), code=f"PO-{i}", product_id=chair.id, quantity=20 + 10 * i, priority=1 + i % 5,
                due_at=START + timedelta(hours=12 + 8 * i))
        for i in range(4)
    ]
    shifts, workers = [], []
    if with_workforce:
        day = ShiftIn(id=uuid.uuid4(), name="Day", start_time=time(6), end_time=time(14), days_of_week=list(range(7)))
        eve = ShiftIn(id=uuid.uuid4(), name="Evening", start_time=time(14), end_time=time(22), days_of_week=list(range(7)))
        shifts = [day, eve]
        workers = [
            WorkerIn(id=uuid.uuid4(), name=f"W{i}", skills=["welding"] if i % 2 else [], shift_id=s.id)
            for s in shifts for i in range(3)
        ]
    data = PlanningInput(
        horizon_start=START, horizon_end=START + timedelta(days=days),
        config=SolverConfig(time_limit_seconds=5, num_workers=4, enforce_workforce=with_workforce),
        machines=[cut, cut2, weld, pack], products=[chair], materials=[steel], orders=orders,
        shifts=shifts, workers=workers,
    )
    return data.model_copy(update=overrides)
