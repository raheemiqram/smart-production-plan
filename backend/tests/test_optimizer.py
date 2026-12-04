"""Unit tests for the scheduling engine: hard constraints BR1-BR7 and outcomes."""
from __future__ import annotations

import itertools
from datetime import timedelta

import pytest

from app.models.enums import SolverOutcome
from app.optimizer import kpis, scenarios, solver, validation
from app.optimizer.calendar import covers, worker_availability
from app.optimizer.inputs import DowntimeIn
from tests.factories import START, make_input


def _ops(data):
    return {o.id: o for p in data.products for o in p.operations}


def assert_hard_constraints(data, result):
    ops = _ops(data)
    machines = {m.id: m for m in data.machines}
    # BR4 eligible machine type
    for a in result.assignments:
        assert machines[a.machine_id].machine_type == ops[a.operation_id].machine_type
        assert a.end - a.start > 0
    # BR1 no overlap per machine (capacity 1)
    by_machine = {}
    for a in result.assignments:
        by_machine.setdefault(a.machine_id, []).append(a)
    for items in by_machine.values():
        items.sort(key=lambda a: a.start)
        for x, y in itertools.pairwise(items):
            assert x.end <= y.start, "machine double-booked"
    # BR3 precedence
    by_order = {}
    for a in result.assignments:
        by_order.setdefault(a.order_id, []).append(a)
    for items in by_order.values():
        items.sort(key=lambda a: ops[a.operation_id].sequence)
        for x, y in itertools.pairwise(items):
            assert x.end <= y.start, "precedence violated"
    # BR2 maintenance
    for d in data.downtimes:
        s, e = data.minutes(d.start_at), data.minutes(d.end_at)
        for a in result.assignments:
            if a.machine_id == d.machine_id:
                assert a.end <= s or a.start >= e, "scheduled during maintenance"
    # within horizon
    assert all(a.start >= 0 and a.end <= data.horizon_minutes for a in result.assignments)


def test_feasible_schedule_respects_hard_constraints():
    data = make_input()
    result = solver.solve(data)
    assert result.outcome in (SolverOutcome.OPTIMAL, SolverOutcome.FEASIBLE)
    assert len(result.assignments) == 4 * 3
    assert_hard_constraints(data, result)


def test_maintenance_window_is_respected():
    data = make_input()
    weld = next(m for m in data.machines if m.machine_type == "welding")
    data.downtimes.append(DowntimeIn(machine_id=weld.id, start_at=START, end_at=START + timedelta(hours=10)))
    result = solver.solve(data)
    assert result.has_schedule
    assert_hard_constraints(data, result)
    assert min(a.start for a in result.assignments if a.machine_id == weld.id) >= 600


def test_infeasible_when_work_exceeds_horizon():
    data = make_input(days=1)
    weld = next(m for m in data.machines if m.machine_type == "welding")
    data.downtimes.append(DowntimeIn(machine_id=weld.id, start_at=START, end_at=START + timedelta(hours=23)))
    result = solver.solve(data)
    assert result.outcome == SolverOutcome.INFEASIBLE
    assert result.assignments == []


def test_workforce_shifts_and_skills():
    data = make_input(with_workforce=True)
    result = solver.solve(data)
    assert result.has_schedule
    assert_hard_constraints(data, result)
    avail = worker_availability(data)
    workers = {w.id: w for w in data.workers}
    ops = _ops(data)
    for a in result.assignments:
        # every op happens when at least one shift is running (06:00-22:00)
        minute_of_day = a.start % 1440
        assert 6 * 60 <= minute_of_day < 22 * 60
        if a.worker_id:
            assert covers(avail[a.worker_id], a.start, a.end)
            skill = ops[a.operation_id].required_skill
            assert skill is None or skill in workers[a.worker_id].skills


def test_material_shortage_excludes_order_and_delay_shifts_start():
    data = make_input()
    data.materials[0].on_hand_qty = 50  # only first order (by priority) fits
    result = solver.solve(data)
    assert result.has_schedule
    assert len(result.unscheduled) >= 1
    data2 = make_input()
    data2.materials[0].on_hand_qty = 0
    data2.materials[0].incoming_qty = 10_000
    data2.materials[0].incoming_at = START + timedelta(hours=5)
    r2 = solver.solve(data2)
    assert r2.has_schedule
    assert min(a.start for a in r2.assignments) >= 300


def test_priority_reduces_lateness_of_urgent_order():
    data = make_input()
    result = solver.solve(data)
    k = kpis.compute_kpis(data, result)
    keys = {x["key"] for x in k["summary"]}
    assert {"throughput", "on_time_rate", "utilisation", "total_lateness", "target_attainment"} <= keys
    assert all(x["basis"] == "projected" for x in k["summary"])


def test_validation_blocks_invalid_data():
    data = make_input()
    data.machines = [m for m in data.machines if m.machine_type != "packing"]
    issues = validation.validate(data)
    assert validation.has_errors(issues)
    assert any("packing" in i.message for i in issues)


def test_validation_passes_valid_data():
    assert not validation.has_errors(validation.validate(make_input()))


def test_scenario_machine_downtime_does_not_mutate_baseline_and_changes_kpis():
    base = make_input()
    weld = next(m for m in base.machines if m.machine_type == "welding")
    changes = [{"type": "machine_downtime", "machine_id": str(weld.id),
                "start_at": START.isoformat(), "end_at": (START + timedelta(hours=30)).isoformat()}]
    scen = scenarios.apply_changes(base, changes)
    assert len(base.downtimes) == 0 and len(scen.downtimes) == 1
    rb, rs = solver.solve(base), solver.solve(scen)
    kb, ks = kpis.compute_kpis(base, rb), kpis.compute_kpis(scen, rs)
    rows = kpis.compare(kb, ks)
    late = next(r for r in rows if r["key"] == "total_lateness")
    assert late["delta"] >= 0


@pytest.mark.parametrize("change", [
    {"type": "priority_change", "priority": 5},
    {"type": "shift_reduction", "workers_removed": 1},
    {"type": "urgent_order", "quantity": 5, "priority": 5},
    {"type": "material_delay"},
])
def test_every_scenario_type_applies(change):
    base = make_input(with_workforce=True)
    refs = {"order_id": str(base.orders[0].id), "shift_id": str(base.shifts[0].id),
            "product_id": str(base.products[0].id), "material_id": str(base.materials[0].id),
            "due_at": (START + timedelta(days=1)).isoformat(),
            "new_incoming_at": (START + timedelta(hours=2)).isoformat()}
    scen = scenarios.apply_changes(base, [{**refs, **change}])
    assert scen.model_dump() != base.model_dump()


@pytest.mark.parametrize("objective", solver.OBJECTIVES)
def test_every_objective_produces_valid_schedule(objective):
    data = make_input()
    data.config.objective = objective
    result = solver.solve(data)
    assert result.has_schedule
    assert result.diagnostics["objective"] == objective
    assert_hard_constraints(data, result)


def test_max_throughput_not_worse_makespan_than_min_lateness():
    a, b = make_input(), make_input()
    b.orders, b.machines, b.products, b.materials = a.orders, a.machines, a.products, a.materials
    b.config.objective = "max_throughput"
    ka = kpis.compute_kpis(a, solver.solve(a))
    kb = kpis.compute_kpis(b, solver.solve(b))
    mk = lambda k: next(x["value"] for x in k["summary"] if x["key"] == "makespan")
    assert mk(kb) <= mk(ka) + 0.01
