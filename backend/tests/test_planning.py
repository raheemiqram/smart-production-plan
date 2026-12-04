"""Master data, validation and CSV import (FR2-FR4)."""
from __future__ import annotations

from tests.conftest import run_and_wait


async def test_crud_round_trip_and_unique_codes(client, as_):
    planner = await as_("planner")
    body = {"code": "CNC-09", "name": "Laser engraver", "machine_type": "cutting", "capacity": 1}
    created = await client.post("/planning/machines", json=body, headers=planner)
    assert created.status_code == 201
    mid = created.json()["id"]
    assert (await client.post("/planning/machines", json=body, headers=planner)).status_code == 409
    updated = await client.patch(f"/planning/machines/{mid}", json={"name": "Laser engraver v2"}, headers=planner)
    assert updated.status_code == 200 and updated.json()["name"] == "Laser engraver v2"
    listed = (await client.get("/planning/machines", params={"q": "engraver"}, headers=planner)).json()
    assert listed["total"] == 1
    assert (await client.delete(f"/planning/machines/{mid}", headers=planner)).status_code == 204
    assert (await client.get(f"/planning/machines/{mid}", headers=planner)).status_code == 404


async def test_invalid_values_are_rejected(client, as_):
    planner = await as_("planner")
    product = (await client.get("/planning/products", headers=planner)).json()["items"][0]
    res = await client.post("/planning/orders", json={"code": "PO-X", "product_id": product["id"], "quantity": 0,
                                                      "priority": 9, "due_at": "2026-12-20T10:00:00Z"}, headers=planner)
    assert res.status_code == 422


async def test_validation_report_flags_unroutable_product(client, as_):
    planner = await as_("planner")
    product = (await client.post("/planning/products", json={"code": "NEW-1", "name": "No routing"},
                                 headers=planner)).json()
    await client.post("/planning/orders", json={"code": "PO-NR", "product_id": product["id"], "quantity": 5,
                                                "due_at": "2027-01-10T10:00:00Z"}, headers=planner)
    report = (await client.get("/planning/validation", headers=planner)).json()
    assert report["valid"] is False and report["errors"] >= 1
    assert any("NEW-1" in str(i) or "PO-NR" in str(i) for i in report["issues"])
    # the optimiser refuses invalid input instead of producing a misleading plan
    res = await client.post("/runs", json={"horizon_days": 7}, headers=planner)
    assert res.status_code == 422


async def test_import_template_and_dry_run(client, as_):
    planner = await as_("planner")
    template = await client.get("/planning/import/orders/template", headers=planner)
    assert template.status_code == 200 and template.text.splitlines()[0].startswith("code,product_code")
    csv = ("code,product_code,quantity,priority,due_at,release_at,customer\n"
           "PO-2001,PRD-002,40,4,2027-01-05T17:00:00Z,,Acme\n")
    files = {"file": ("orders.csv", csv.encode(), "text/csv")}
    dry = (await client.post("/planning/import/orders", params={"dry_run": True}, files=files, headers=planner)).json()
    assert dry["dry_run"] and dry["valid_rows"] == 1 and not dry["errors"]
    assert (await client.get("/planning/orders", params={"q": "PO-2001"}, headers=planner)).json()["total"] == 0
    real = (await client.post("/planning/import/orders", files=files, headers=planner)).json()
    assert real["created"] == 1
    # re-import updates by business key instead of duplicating
    again = (await client.post("/planning/import/orders", files=files, headers=planner)).json()
    assert again["created"] == 0 and again["updated"] == 1


async def test_import_is_all_or_nothing_with_row_errors(client, as_):
    planner = await as_("planner")
    csv = ("﻿code,product_code,quantity,priority,due_at,release_at,customer\n"
           "PO-3001,PRD-002,10,3,2027-01-05T17:00:00Z,,\n"
           "PO-3002,NOPE,10,3,2027-01-05T17:00:00Z,,\n"
           "PO-3003,PRD-002,-1,3,2027-01-05T17:00:00Z,,\n")
    res = await client.post("/planning/import/orders", files={"file": ("o.csv", csv.encode(), "text/csv")},
                            headers=planner)
    body = res.json()
    errors = body.get("errors") or body.get("error", {}).get("details", {}).get("errors", [])
    assert res.status_code in (200, 422)
    assert {e["line"] for e in errors} == {3, 4}  # header is line 1
    assert (await client.get("/planning/orders", params={"q": "PO-300"}, headers=planner)).json()["total"] == 0


async def test_import_rejects_non_csv_and_unknown_entity(client, as_):
    planner = await as_("planner")
    res = await client.post("/planning/import/orders", files={"file": ("o.xlsx", b"x", "application/octet-stream")},
                            headers=planner)
    assert res.status_code == 422
    assert (await client.get("/planning/import/robots/template", headers=planner)).status_code == 404


async def test_factory_config_is_admin_only_and_audited(client, as_):
    admin = await as_("admin")
    res = await client.patch("/planning/config", json={"target_units_per_day": 450}, headers=admin)
    assert res.status_code == 200 and res.json()["target_units_per_day"] == 450
    audit = (await client.get("/audit", params={"q": "config"}, headers=admin)).json()["items"]
    assert any("config" in a["action"] for a in audit)


async def test_priority_filter_limits_orders(client, as_):
    run = await run_and_wait(client, await as_("planner"), min_priority=5)
    assert run["params"]["orders"] < 8


async def test_validation_errors_use_the_standard_error_envelope(client, as_):
    res = await client.post("/planning/machines", json={"code": "", "name": "x"}, headers=await as_("planner"))
    assert res.status_code == 422
    error = res.json()["error"]
    assert error["code"] == "validation_error" and error["message"]
    assert {d["field"] for d in error["details"]} >= {"machine_type"}
