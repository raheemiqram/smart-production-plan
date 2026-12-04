"""Pre-solve data validation. Errors block a run; warnings are informative."""
from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

from app.optimizer.inputs import PlanningInput


@dataclass(slots=True)
class Issue:
    severity: Literal["error", "warning"]
    entity: str
    entity_ref: str
    message: str

    def to_dict(self) -> dict:
        return asdict(self)


def validate(data: PlanningInput) -> list[Issue]:
    issues: list[Issue] = []
    err = lambda ent, ref, msg: issues.append(Issue("error", ent, ref, msg))
    warn = lambda ent, ref, msg: issues.append(Issue("warning", ent, ref, msg))

    if data.horizon_end <= data.horizon_start:
        err("horizon", "-", "Horizon end must be after horizon start")
        return issues
    if not data.orders:
        err("order", "-", "No open production orders inside the planning horizon")
    if not data.machines:
        err("machine", "-", "No active machines are configured")

    products = data.product_map()
    machine_types = {m.machine_type for m in data.machines}
    skills = {s for w in data.workers for s in w.skills}
    materials = {m.id for m in data.materials}
    seen_codes: set[str] = set()

    for order in data.orders:
        if order.code in seen_codes:
            err("order", order.code, "Duplicate order code")
        seen_codes.add(order.code)
        product = products.get(order.product_id)
        if product is None:
            err("order", order.code, "References an unknown product")
            continue
        if not product.operations:
            err("product", product.code, f"Product has no routing; order {order.code} cannot be scheduled")
        if order.quantity <= 0:
            err("order", order.code, "Quantity must be positive")
        if order.due_at < data.horizon_start:
            warn("order", order.code, "Due date is already in the past; order will be late")
        total = sum(data.operation_duration(op, order.quantity) for op in product.operations)
        if total > data.horizon_minutes:
            err("order", order.code, f"Needs {total} min of processing, longer than the horizon")
        for line in product.bom:
            if line.material_id not in materials:
                err("product", product.code, "Bill of materials references an unknown material")

    for product in products.values():
        sequences = [op.sequence for op in product.operations]
        if len(sequences) != len(set(sequences)):
            err("product", product.code, "Routing has duplicate sequence numbers")
        for op in product.operations:
            if op.machine_type not in machine_types:
                err("operation", f"{product.code}/{op.name}", f"No active machine of type '{op.machine_type}'")
            if data.config.enforce_workforce and data.workers and op.required_skill and op.required_skill not in skills:
                err("operation", f"{product.code}/{op.name}", f"No worker has required skill '{op.required_skill}'")

    if data.config.enforce_workforce and not data.workers:
        warn("workforce", "-", "No workers defined; workforce constraints will be skipped")
    for w in data.workers:
        if w.shift_id is None:
            warn("worker", w.name, "Worker has no shift and will not be scheduled")
    for d in data.downtimes:
        if d.end_at <= d.start_at:
            err("maintenance", str(d.machine_id), "Maintenance window ends before it starts")
    return issues


def has_errors(issues: list[Issue]) -> bool:
    return any(i.severity == "error" for i in issues)
