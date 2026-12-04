"""Schedule lifecycle, execution, exceptions, dashboards and reports (FR5-FR9, AT1-AT11)."""
from __future__ import annotations

import itertools

import asyncpg
import pytest

from app.core.config import settings
from tests.conftest import publish_new_schedule, run_and_wait, settle


async def test_generate_produces_feasible_candidate_with_kpis(client, as_):
    planner = await as_("planner")
    run = await run_and_wait(client, planner)
    assert run["outcome"] in ("optimal", "feasible")
    detail = (await client.get(f"/schedules/{run['schedule_id']}", headers=planner)).json()
    assert detail["status"] == "generated" and detail["items"]
    keys = {k["key"] for k in detail["kpis"]["summary"]}
    assert {"throughput", "on_time_rate", "utilisation", "late_orders"} <= keys
    # every operation sits inside the horizon and no machine is double-booked
    by_machine: dict[str, list] = {}
    for item in detail["items"]:
        assert item["start_at"] < item["end_at"]
        by_machine.setdefault(item["machine_id"], []).append((item["start_at"], item["end_at"]))
    for slots in by_machine.values():
        slots.sort()
        assert all(a[1] <= b[0] for a, b in itertools.pairwise(slots))


@pytest.mark.parametrize("objective", ["min_lateness", "max_throughput", "balance_utilisation"])
async def test_every_objective_runs(client, as_, objective):
    run = await run_and_wait(client, await as_("planner"), objective=objective)
    assert run["params"]["objective"] == objective


async def test_approval_lifecycle_guards(client, as_):
    planner, manager = await as_("planner"), await as_("manager")
    run = await run_and_wait(client, planner)
    sid = run["schedule_id"]
    lv = (await client.get(f"/schedules/{sid}", headers=planner)).json()["lock_version"]

    # cannot approve something never submitted
    assert (await client.post(f"/schedules/{sid}/approve", json={"lock_version": lv}, headers=manager)).status_code == 409
    submitted = (await client.post(f"/schedules/{sid}/submit", json={"lock_version": lv}, headers=planner)).json()
    assert submitted["status"] == "pending_approval"
    # stale version (FR6.7) and duplicate decision
    assert (await client.post(f"/schedules/{sid}/approve", json={"lock_version": lv}, headers=manager)).status_code == 409
    # a rejection needs a written reason
    res = await client.post(f"/schedules/{sid}/reject", json={"lock_version": submitted["lock_version"]}, headers=manager)
    assert res.status_code == 422
    res = await client.post(f"/schedules/{sid}/reject",
                            json={"lock_version": submitted["lock_version"], "reason": "ORD-1004 is late"}, headers=manager)
    assert res.status_code == 200 and res.json()["status"] == "rejected"
    assert res.json()["approvals"][-1]["reason"] == "ORD-1004 is late"
    notes = (await client.get("/notifications", headers=planner)).json()["items"]
    assert any("reject" in n["title"].lower() for n in notes)


async def test_republish_supersedes_previous_baseline(client, as_):
    """Regression: publishing while another schedule is published must retire the old one, not 409."""
    first = await publish_new_schedule(client, as_)
    second = await publish_new_schedule(client, as_)
    manager = await as_("manager")
    old = (await client.get(f"/schedules/{first['id']}", headers=manager)).json()
    assert old["status"] == "superseded"
    current = (await client.get("/schedules/published", headers=await as_("supervisor"))).json()
    assert current["id"] == second["id"]


async def test_supervisor_execution_updates_and_exceptions(client, as_):
    published = await publish_new_schedule(client, as_)
    supervisor, planner = await as_("supervisor"), await as_("planner")
    item = published["items"][0]

    res = await client.patch(f"/schedules/items/{item['id']}", json={"status": "in_progress"}, headers=supervisor)
    assert res.status_code == 200 and res.json()["actual_start_at"]
    res = await client.patch(f"/schedules/items/{item['id']}", json={"status": "done", "completed_quantity": 999},
                             headers=supervisor)
    assert res.status_code == 422  # more than planned
    res = await client.patch(f"/schedules/items/{item['id']}", json={"status": "done"}, headers=supervisor)
    body = res.json()
    assert body["status"] == "done" and body["actual_end_at"] and body["completed_quantity"] == item["quantity"]

    other = published["items"][1]
    exc = (await client.post("/exceptions", json={"schedule_item_id": other["id"], "type": "machine_breakdown",
                                                  "severity": "high", "title": "Laser head fault"},
                             headers=supervisor)).json()
    assert exc["schedule_id"] == published["id"] and exc["machine_id"] == other["machine_id"]
    current = (await client.get("/schedules/published", headers=supervisor)).json()
    assert next(i for i in current["items"] if i["id"] == other["id"])["status"] == "blocked"
    # the broken machine counts as unavailable on the dashboard
    dash = (await client.get("/dashboard", headers=planner)).json()
    assert dash["machine_availability"]["unavailable"] >= 1

    assert (await client.patch(f"/exceptions/{exc['id']}", json={"status": "resolved"},
                               headers=planner)).status_code == 422  # needs a resolution note
    res = await client.patch(f"/exceptions/{exc['id']}", json={"status": "resolved", "resolution_note": "Head replaced"},
                             headers=planner)
    assert res.status_code == 200
    current = (await client.get("/schedules/published", headers=supervisor)).json()
    assert next(i for i in current["items"] if i["id"] == other["id"])["status"] == "pending"


async def test_candidate_operations_cannot_be_updated(client, as_):
    run = await run_and_wait(client, await as_("planner"))
    detail = (await client.get(f"/schedules/{run['schedule_id']}", headers=await as_("planner"))).json()
    res = await client.patch(f"/schedules/items/{detail['items'][0]['id']}", json={"status": "done"},
                             headers=await as_("supervisor"))
    assert res.status_code == 403


@pytest.mark.parametrize("role,sections", [
    ("planner", {"machine_availability", "performance", "recent_runs", "pending_approvals", "upcoming_maintenance"}),
    ("manager", {"pending_approvals", "performance", "open_exceptions"}),
    ("supervisor", {"today", "schedule_preview"}),
    ("admin", {"users", "recent_activity"}),
])
async def test_role_dashboards(client, as_, role, sections):
    await publish_new_schedule(client, as_)
    dash = (await client.get("/dashboard", headers=await as_(role))).json()
    assert dash["role"] == role
    may_be_empty = {"open_exceptions", "pending_approvals", "upcoming_maintenance"}
    for section in sections:
        assert dash[section] not in (None, []) or section in may_be_empty, section
    assert dash["counters"]["active_orders"] == 8
    if role == "supervisor":
        assert dash["pending_approvals"] == [] and dash["users"] is None  # not visible to supervisors
    if role == "admin":
        assert dash["users"]["role_distribution"] == {"admin": 1, "planner": 1, "manager": 1, "supervisor": 1}


async def test_reports_summary_reflects_execution(client, as_):
    published = await publish_new_schedule(client, as_)
    supervisor = await as_("supervisor")
    await client.patch(f"/schedules/items/{published['items'][0]['id']}", json={"status": "done"}, headers=supervisor)
    report = (await client.get("/reports/summary", params={"days": 7}, headers=await as_("manager"))).json()
    assert len(report["trend"]) == 7
    assert report["kpis"]["completed_operations"] == 1
    assert report["kpis"]["throughput_units"] == published["items"][0]["quantity"]
    mix = report["order_status_mix"]
    assert mix["total"] == sum(mix[k] for k in ("on_track", "at_risk", "late", "pending")) == 8


async def test_csv_export_of_published_schedule(client, as_):
    published = await publish_new_schedule(client, as_)
    res = await client.get(f"/schedules/{published['id']}/export.csv", headers=await as_("supervisor"))
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/csv")
    lines = res.text.strip().splitlines()
    assert lines[0].startswith("order,") and len(lines) == len(published["items"]) + 1


async def test_audit_log_is_append_only_in_the_database(client, as_):
    await as_("planner")  # creates an audit row
    conn = await asyncpg.connect(host=settings.POSTGRES_HOST, port=settings.POSTGRES_PORT, user=settings.POSTGRES_USER,
                                 password=settings.POSTGRES_PASSWORD, database=settings.POSTGRES_DB)
    try:
        with pytest.raises(asyncpg.RaiseError):
            await conn.execute("UPDATE audit_logs SET action = 'tampered'")
        with pytest.raises(asyncpg.RaiseError):
            await conn.execute("DELETE FROM audit_logs")
    finally:
        await conn.close()


async def test_auto_reoptimisation_after_maintenance_change(client, as_, monkeypatch):
    await publish_new_schedule(client, as_)
    admin = await as_("admin")
    await client.patch("/planning/config", json={"auto_reoptimise": True}, headers=admin)
    planner = await as_("planner")
    machine = (await client.get("/planning/machines", headers=planner)).json()["items"][0]
    published = (await client.get("/schedules/published", headers=planner)).json()
    start = published["items"][0]["start_at"]
    res = await client.post("/planning/maintenance", json={"machine_id": machine["id"], "start_at": start,
                                                          "end_at": published["horizon_end"], "kind": "breakdown"},
                            headers=planner)
    assert res.status_code == 201, res.text
    await settle()
    runs = (await client.get("/runs", headers=planner)).json()["items"]
    assert runs[0]["trigger"] == "auto" and runs[0]["status"] == "succeeded"
