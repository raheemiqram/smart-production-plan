"""What-if scenarios never touch the baseline (FR6, BR9)."""
from __future__ import annotations

from datetime import datetime, timedelta

from tests.conftest import publish_new_schedule, settle


async def test_scenario_runs_separately_and_compares_to_baseline(client, as_):
    published = await publish_new_schedule(client, as_)
    planner = await as_("planner")
    machine = published["items"][0]
    product = (await client.get("/planning/products", headers=planner)).json()["items"][0]
    start = datetime.fromisoformat(published["horizon_start"])
    changes = [
        {"type": "machine_downtime", "machine_id": machine["machine_id"], "start_at": start.isoformat(),
         "end_at": (start + timedelta(days=1)).isoformat()},
        {"type": "urgent_order", "product_id": product["id"], "quantity": 20,
         "due_at": (start + timedelta(days=3)).isoformat()},
    ]
    scenario = (await client.post("/scenarios", json={"name": "M down + rush", "changes": changes},
                                  headers=planner)).json()
    assert (await client.post(f"/scenarios/{scenario['id']}/run", json={"horizon_days": 7, "time_limit_seconds": 5},
                              headers=planner)).status_code == 202
    await settle()
    comparison = (await client.get(f"/scenarios/{scenario['id']}/comparison", headers=planner)).json()
    assert comparison["baseline_schedule_id"] == published["id"]
    assert {r["key"] for r in comparison["rows"]} >= {"throughput", "late_orders"}

    # the published baseline is unchanged, and the scenario candidate cannot be submitted (hypothetical order)
    current = (await client.get("/schedules/published", headers=planner)).json()
    assert current["id"] == published["id"] and current["lock_version"] == published["lock_version"]
    candidate = (await client.get(f"/schedules/{comparison['candidate_schedule_id']}", headers=planner)).json()
    assert candidate["scenario_id"] == scenario["id"]
    res = await client.post(f"/schedules/{candidate['id']}/submit", json={"lock_version": candidate["lock_version"]},
                            headers=planner)
    assert res.status_code == 409


async def test_invalid_scenario_change_is_rejected(client, as_):
    res = await client.post("/scenarios", json={"name": "bad", "changes": [{"type": "teleport"}]},
                            headers=await as_("planner"))
    assert res.status_code == 422
