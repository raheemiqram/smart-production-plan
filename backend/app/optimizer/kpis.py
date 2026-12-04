"""Projected KPIs for a candidate schedule (SRS 5.7). Values are projections."""
from __future__ import annotations

from collections import defaultdict
from uuid import UUID

from app.optimizer.inputs import PlanningInput
from app.optimizer.solver import SolveResult


def _kpi(key: str, label: str, value: float, unit: str, period: str, *, higher_is_better: bool) -> dict:
    return {
        "key": key, "label": label, "value": round(value, 2), "unit": unit,
        "period": period, "basis": "projected", "higher_is_better": higher_is_better,
    }


def compute_kpis(data: PlanningInput, result: SolveResult) -> dict:
    horizon = data.horizon_minutes
    period = f"{data.horizon_start:%Y-%m-%d} - {data.horizon_end:%Y-%m-%d}"
    orders = {o.id: o for o in data.orders}

    finish: dict[UUID, int] = defaultdict(int)
    busy: dict[UUID, int] = defaultdict(int)
    for a in result.assignments:
        finish[a.order_id] = max(finish[a.order_id], a.end)
        busy[a.machine_id] += a.end - a.start

    lateness = {oid: max(0, end - data.minutes(orders[oid].due_at)) for oid, end in finish.items()}
    late_orders = [oid for oid, mins in lateness.items() if mins > 0]
    throughput = sum(orders[oid].quantity for oid in finish)
    demanded = sum(o.quantity for o in data.orders)
    days = max(horizon / 1440, 1e-9)
    target = data.config.target_units_per_day * days if data.config.target_units_per_day else demanded

    downtime: dict[UUID, int] = defaultdict(int)
    for d in data.downtimes:
        s, e = max(0, data.minutes(d.start_at)), min(horizon, data.minutes(d.end_at))
        downtime[d.machine_id] += max(0, e - s)
    machine_util = []
    for m in data.machines:
        available = max(1, (horizon - downtime[m.id]) * m.capacity)
        machine_util.append({"machine_id": str(m.id), "machine_code": m.code,
                             "utilisation_pct": round(100 * busy[m.id] / available, 1),
                             "busy_hours": round(busy[m.id] / 60, 1)})
    avg_util = sum(u["utilisation_pct"] for u in machine_util) / len(machine_util) if machine_util else 0
    scheduled = len(finish)

    summary = [
        _kpi("throughput", "Scheduled throughput", throughput, "units", period, higher_is_better=True),
        _kpi("on_time_rate", "Projected on-time completion",
             100 * (scheduled - len(late_orders)) / scheduled if scheduled else 0, "%", period,
             higher_is_better=True),
        _kpi("total_lateness", "Projected lateness", sum(lateness.values()) / 60, "hours", period,
             higher_is_better=False),
        _kpi("late_orders", "Late orders", len(late_orders), "orders", period, higher_is_better=False),
        _kpi("utilisation", "Planned machine utilisation", avg_util, "%", period, higher_is_better=True),
        _kpi("target_attainment", "Target attainment", 100 * throughput / target if target else 0, "%",
             period, higher_is_better=True),
        _kpi("makespan", "Makespan", max(finish.values(), default=0) / 60, "hours", period,
             higher_is_better=False),
        _kpi("unscheduled_orders", "Unscheduled orders", len(result.unscheduled), "orders", period,
             higher_is_better=False),
    ]
    return {
        "summary": summary,
        "machines": machine_util,
        "orders": [
            {"order_id": str(oid), "order_code": orders[oid].code, "finish_min": end,
             "lateness_hours": round(lateness[oid] / 60, 2)}
            for oid, end in finish.items()
        ],
        "unscheduled": result.unscheduled,
    }


def compare(baseline: dict, candidate: dict) -> list[dict]:
    """Side-by-side KPI deltas used by scenario/schedule comparison views."""
    base = {k["key"]: k for k in baseline.get("summary", [])}
    rows = []
    for k in candidate.get("summary", []):
        b = base.get(k["key"])
        delta = None if b is None else round(k["value"] - b["value"], 2)
        improved = None
        if delta not in (None, 0):
            improved = (delta > 0) == k["higher_is_better"]
        rows.append({**k, "baseline": b["value"] if b else None, "delta": delta, "improved": improved})
    return rows
