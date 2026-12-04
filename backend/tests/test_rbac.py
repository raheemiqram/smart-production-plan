"""Role-based access (SRS 5.8): the backend, not the UI, decides what each role may do."""
from __future__ import annotations

import uuid

import pytest

from tests.conftest import USERS

ROLES = ("admin", "planner", "manager", "supervisor")
ANY = uuid.uuid4()

# (method, path, json body, roles allowed). A denied role must get 403; an allowed role must NOT get 401/403.
MATRIX = [
    ("GET", "/users", None, {"admin"}),
    ("POST", "/users", {"email": "n@x.io", "full_name": "N", "role": "planner", "password": "Secret@123"}, {"admin"}),
    ("PATCH", "/planning/config", {"name": "Plant"}, {"admin"}),
    ("GET", "/planning/orders", None, set(ROLES)),
    ("POST", "/planning/machines", {"code": "X-1", "name": "X", "machine_type": "cutting"}, {"planner"}),
    ("GET", "/planning/validation", None, {"admin", "planner", "manager", "supervisor"}),
    ("POST", "/runs", {"horizon_days": 1, "time_limit_seconds": 1}, {"planner"}),
    ("GET", "/runs", None, {"admin", "planner", "manager"}),
    ("GET", "/schedules", None, {"planner", "manager"}),
    ("GET", "/schedules/published", None, set(ROLES)),
    ("POST", f"/schedules/{ANY}/submit", {"lock_version": 1}, {"planner"}),
    ("POST", f"/schedules/{ANY}/approve", {"lock_version": 1}, {"manager"}),
    ("POST", f"/schedules/{ANY}/reject", {"lock_version": 1, "reason": "Too late for ORD-1"}, {"manager"}),
    ("POST", f"/schedules/{ANY}/publish", {"lock_version": 1}, {"manager"}),
    ("PATCH", f"/schedules/items/{ANY}", {"status": "done"}, {"planner", "supervisor"}),
    ("POST", "/scenarios", {"name": "S", "changes": []}, {"planner"}),
    ("GET", "/scenarios", None, {"planner", "manager"}),
    ("GET", "/exceptions", None, {"planner", "manager", "supervisor"}),
    ("POST", "/exceptions", {"type": "other", "title": "x"}, {"planner", "manager", "supervisor"}),
    ("PATCH", f"/exceptions/{ANY}", {"status": "acknowledged"}, {"planner", "manager"}),
    ("GET", "/audit", None, set(ROLES)),
    ("GET", "/reports/summary", None, set(ROLES)),
    ("GET", "/ai/providers", None, {"admin"}),
    ("POST", "/ai/providers", {"name": "p", "kind": "anthropic", "model": "m", "api_key": "k"}, {"admin"}),
    ("GET", "/ai/status", None, set(ROLES)),
]


@pytest.mark.parametrize("method,path,body,allowed", MATRIX, ids=[f"{m} {p}" for m, p, *_ in MATRIX])
async def test_role_matrix(client, as_, method, path, body, allowed):
    for role in ROLES:
        res = await client.request(method, path, json=body, headers=await as_(role))
        if role in allowed:
            assert res.status_code not in (401, 403), f"{role} should be allowed: {res.status_code} {res.text}"
        else:
            assert res.status_code == 403, f"{role} should be denied: {res.status_code} {res.text}"


async def test_supervisor_cannot_open_unpublished_schedule(client, as_):
    from tests.conftest import run_and_wait
    run = await run_and_wait(client, await as_("planner"))
    res = await client.get(f"/schedules/{run['schedule_id']}", headers=await as_("supervisor"))
    assert res.status_code == 403


async def test_supervisor_audit_is_limited_to_own_actions(client, as_):
    await as_("planner")
    rows = (await client.get("/audit", params={"limit": 100}, headers=await as_("supervisor"))).json()["items"]
    assert rows and {r["actor_label"] for r in rows} == {USERS["supervisor"][0]}
