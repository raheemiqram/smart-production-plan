"""CP-SAT job-shop model with alternative machines, maintenance, workforce
and material constraints.

Decision variables (per order operation):
  start/end (minutes from horizon start) and the chosen eligible machine.

Hard constraints:
  BR1 machine capacity (NoOverlap / Cumulative per machine)
  BR2 maintenance & downtime windows block the machine
  BR3 routing precedence inside each order
  BR4 only machines of the operation's machine type are eligible
  BR5/6 workforce headcount & skill capacity follow the shift calendar
  BR7 material readiness delays the first operation of an order
Objective (BR8): minimise weighted tardiness (priority-weighted) + makespan.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from uuid import UUID

from ortools.sat.python import cp_model

from app.models.enums import SolverOutcome
from app.optimizer.calendar import capacity_profile, covers, worker_availability
from app.optimizer.inputs import OrderIn, PlanningInput

logger = logging.getLogger(__name__)

_STATUS_MAP = {
    cp_model.OPTIMAL: SolverOutcome.OPTIMAL,
    cp_model.FEASIBLE: SolverOutcome.FEASIBLE,
    cp_model.INFEASIBLE: SolverOutcome.INFEASIBLE,
    cp_model.MODEL_INVALID: SolverOutcome.ERROR,
    cp_model.UNKNOWN: SolverOutcome.UNKNOWN,
}


@dataclass(slots=True)
class Assignment:
    order_id: UUID
    operation_id: UUID
    machine_id: UUID
    start: int
    end: int
    worker_id: UUID | None = None


@dataclass(slots=True)
class SolveResult:
    outcome: SolverOutcome
    objective: float | None = None
    assignments: list[Assignment] = field(default_factory=list)
    unscheduled: list[dict] = field(default_factory=list)
    diagnostics: dict = field(default_factory=dict)

    @property
    def has_schedule(self) -> bool:
        return self.outcome in (SolverOutcome.OPTIMAL, SolverOutcome.FEASIBLE)


# --------------------------------------------------------------------------- materials
def material_ready_times(data: PlanningInput) -> tuple[dict[UUID, int], list[dict]]:
    """Allocate stock to orders by (priority desc, due asc).

    Returns the earliest start minute per order and the orders that cannot be
    supplied inside the horizon (excluded from the model and reported).
    """
    ready: dict[UUID, int] = {}
    unscheduled: list[dict] = []
    if not data.config.enforce_materials:
        return ready, unscheduled
    products = data.product_map()
    stock = {m.id: m for m in data.materials}
    used: dict[UUID, float] = {m.id: 0.0 for m in data.materials}
    for order in sorted(data.orders, key=lambda o: (-o.priority, o.due_at)):
        earliest, short = 0, None
        for line in products[order.product_id].bom:
            mat = stock[line.material_id]
            need = used[mat.id] + line.qty_per_unit * order.quantity
            if need <= mat.on_hand_qty + 1e-9:
                continue
            if mat.incoming_at and need <= mat.on_hand_qty + mat.incoming_qty + 1e-9:
                earliest = max(earliest, data.minutes(mat.incoming_at))
            else:
                short = mat.code
                break
        if short or earliest >= data.horizon_minutes:
            unscheduled.append({"order_id": str(order.id), "order_code": order.code,
                                "reason": f"Insufficient material {short or ''} within horizon".strip()})
            continue
        for line in products[order.product_id].bom:
            used[line.material_id] += line.qty_per_unit * order.quantity
        ready[order.id] = max(0, earliest)
    return ready, unscheduled


# --------------------------------------------------------------------------- solver
def solve(data: PlanningInput, *, hint: list[Assignment] | None = None) -> SolveResult:
    t0 = time.perf_counter()
    horizon = data.horizon_minutes
    products = data.product_map()
    machines_by_type: dict[str, list] = {}
    for m in data.machines:
        machines_by_type.setdefault(m.machine_type, []).append(m)

    ready, unscheduled = material_ready_times(data)
    excluded = {u["order_id"] for u in unscheduled}
    orders: list[OrderIn] = [o for o in data.orders if str(o.id) not in excluded]

    model = cp_model.CpModel()
    machine_intervals: dict[UUID, list] = {m.id: [] for m in data.machines}
    machine_demands: dict[UUID, list[int]] = {m.id: [] for m in data.machines}
    machine_load: dict[UUID, list[tuple[cp_model.IntVar, int]]] = {m.id: [] for m in data.machines}
    skill_intervals: dict[str | None, list] = {}
    # (order_id, op_id) -> (start, end, [(machine_id, presence_literal)])
    tasks: dict[tuple[UUID, UUID], tuple] = {}
    order_end: dict[UUID, cp_model.IntVar] = {}

    for order in orders:
        product = products[order.product_id]
        release = max(0, data.minutes(order.release_at)) if order.release_at else 0
        release = max(release, ready.get(order.id, 0))
        prev_end = None
        for op in sorted(product.operations, key=lambda o: o.sequence):
            dur = data.operation_duration(op, order.quantity)
            suffix = f"{order.code}_{op.sequence}"
            start = model.new_int_var(release, horizon, f"s_{suffix}")
            end = model.new_int_var(release, horizon, f"e_{suffix}")
            main = model.new_interval_var(start, dur, end, f"i_{suffix}")
            skill_intervals.setdefault(op.required_skill, []).append(main)
            if prev_end is not None:
                model.add(start >= prev_end)  # BR3
            prev_end = end

            alternatives = []
            for m in machines_by_type.get(op.machine_type, []):  # BR4
                lit = model.new_bool_var(f"x_{suffix}_{m.code}")
                opt = model.new_optional_interval_var(start, dur, end, lit, f"oi_{suffix}_{m.code}")
                machine_intervals[m.id].append(opt)
                machine_demands[m.id].append(1)
                machine_load[m.id].append((lit, dur))
                alternatives.append((m.id, lit))
            model.add_exactly_one(lit for _, lit in alternatives)
            tasks[(order.id, op.id)] = (start, end, alternatives)
        order_end[order.id] = prev_end

    # BR2: downtime windows are fixed, mandatory intervals on the machine.
    for d in data.downtimes:
        if d.machine_id not in machine_intervals:
            continue
        s, e = max(0, data.minutes(d.start_at)), min(horizon, data.minutes(d.end_at))
        if e > s:
            cap = next(m.capacity for m in data.machines if m.id == d.machine_id)
            machine_intervals[d.machine_id].append(model.new_fixed_size_interval_var(s, e - s, "down"))
            machine_demands[d.machine_id].append(cap)

    # BR1: machine capacity.
    for m in data.machines:
        if m.capacity <= 1:
            model.add_no_overlap(machine_intervals[m.id])
        else:
            model.add_cumulative(machine_intervals[m.id], machine_demands[m.id], m.capacity)

    # BR5/BR6: workforce headcount follows shifts; skilled ops need skilled staff.
    workforce_applied = data.config.enforce_workforce and bool(data.workers)
    if workforce_applied:
        availability = worker_availability(data)
        _add_capacity(model, [i for ivs in skill_intervals.values() for i in ivs],
                      list(availability.values()), horizon, "all")
        for skill, intervals in skill_intervals.items():
            if skill is None:
                continue
            skilled = [availability.get(w.id, []) for w in data.workers if skill in w.skills]
            _add_capacity(model, intervals, skilled, horizon, skill)

    # BR8 objective.
    tardiness = []
    for order in orders:
        due = data.minutes(order.due_at)
        late = model.new_int_var(0, horizon + abs(min(due, 0)), f"late_{order.code}")
        model.add_max_equality(late, [0, order_end[order.id] - due])
        tardiness.append(late * order.priority)
    makespan = model.new_int_var(0, horizon, "makespan")
    if order_end:
        model.add_max_equality(makespan, list(order_end.values()))
    model.minimize(_objective(model, data, tardiness, makespan, machine_load))

    if hint:  # warm start from the current baseline keeps re-plans stable
        for a in hint:
            if (key := (a.order_id, a.operation_id)) in tasks:
                model.add_hint(tasks[key][0], a.start)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = data.config.time_limit_seconds
    solver.parameters.num_workers = data.config.num_workers
    status = solver.solve(model)
    outcome = _STATUS_MAP.get(status, SolverOutcome.ERROR)

    result = SolveResult(
        outcome=outcome,
        unscheduled=unscheduled,
        diagnostics={
            "solver_status": solver.status_name(status),
            "wall_time_s": round(time.perf_counter() - t0, 3),
            "orders_modelled": len(orders),
            "operations_modelled": len(tasks),
            "machines": len(data.machines),
            "workforce_constraints": workforce_applied,
            "material_constraints": data.config.enforce_materials,
            "time_limit_s": data.config.time_limit_seconds,
            "objective": data.config.objective,
        },
    )
    if not result.has_schedule:
        return result

    result.objective = solver.objective_value
    result.diagnostics["best_bound"] = solver.best_objective_bound
    for (order_id, op_id), (start, end, alternatives) in tasks.items():
        machine_id = next(mid for mid, lit in alternatives if solver.boolean_value(lit))
        result.assignments.append(
            Assignment(order_id, op_id, machine_id, solver.value(start), solver.value(end))
        )
    result.assignments.sort(key=lambda a: (a.start, str(a.machine_id)))
    if workforce_applied:
        assign_workers(data, result.assignments)
    return result


OBJECTIVES = ("min_lateness", "max_throughput", "balance_utilisation")


def _objective(model: cp_model.CpModel, data: PlanningInput, tardiness: list, makespan: cp_model.IntVar,
               machine_load: dict[UUID, list[tuple[cp_model.IntVar, int]]]) -> cp_model.LinearExprT:
    """Objective for the selected planning goal (SRS 5.4, BR8). Lateness always counts."""
    cfg = data.config
    lateness = sum(tardiness)
    if cfg.objective == "max_throughput":  # finish all work as early as possible
        return 100 * makespan + cfg.weight_tardiness * lateness
    if cfg.objective == "balance_utilisation":  # minimise the busiest machine's load
        peak = model.new_int_var(0, data.horizon_minutes * max((m.capacity for m in data.machines), default=1),
                                 "peak_load")
        for jobs in machine_load.values():
            if jobs:
                model.add(peak >= sum(dur * lit for lit, dur in jobs))
        return 10 * peak + cfg.weight_tardiness * lateness + cfg.weight_makespan * makespan
    return cfg.weight_tardiness * lateness + cfg.weight_makespan * makespan


def _add_capacity(model: cp_model.CpModel, intervals: list, availability: list[list[tuple[int, int]]],
                  horizon: int, label: str) -> None:
    """Time-varying capacity: reserve (max - available) headcount with fixed intervals."""
    if not intervals:
        return
    profile = capacity_profile(availability, horizon)
    peak = max((c for _, _, c in profile), default=0)
    reserved, demands = [], []
    for s, e, count in profile:
        if peak - count > 0:
            reserved.append(model.new_fixed_size_interval_var(s, e - s, f"cap_{label}_{s}"))
            demands.append(peak - count)
    if peak == 0:  # nobody is ever available -> the work cannot be staffed
        model.add(model.new_constant(0) == 1)
        return
    model.add_cumulative(intervals + reserved, [1] * len(intervals) + demands, peak)


def assign_workers(data: PlanningInput, assignments: list[Assignment]) -> None:
    """Greedy post-solve assignment of named workers (skill + shift + no overlap)."""
    products = data.product_map()
    ops = {op.id: op for p in products.values() for op in p.operations}
    availability = worker_availability(data)
    busy: dict[UUID, list[tuple[int, int]]] = {w.id: [] for w in data.workers}
    for a in sorted(assignments, key=lambda x: x.start):
        skill = ops[a.operation_id].required_skill
        for w in sorted(data.workers, key=lambda w: len(w.skills)):  # least-skilled first
            if skill and skill not in w.skills:
                continue
            if not covers(availability.get(w.id, []), a.start, a.end):
                continue
            if any(s < a.end and a.start < e for s, e in busy[w.id]):
                continue
            a.worker_id = w.id
            busy[w.id].append((a.start, a.end))
            break
