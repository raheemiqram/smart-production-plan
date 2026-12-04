"""Authentication, access requests and profile (FR1, NFR1)."""
from __future__ import annotations

import pytest

from tests.conftest import FURNITURE, USERS, login

PLANNER, MANAGER, SUPERVISOR = USERS["planner"][0], USERS["manager"][0], USERS["supervisor"][0]


async def test_login_returns_tokens_and_me_has_role_permissions(client):
    headers = await login(client, "planner")
    me = (await client.get("/auth/me", headers=headers)).json()
    assert me["role"] == "planner"
    assert "runs:create" in me["permissions"] and "schedules:decide" not in me["permissions"]
    assert me["last_login_at"] is not None


@pytest.mark.parametrize("email,password", [
    (PLANNER, "wrong-password"),
    ("nobody@furniture.demo", "Password@123"),
])
async def test_bad_credentials_are_rejected_without_revealing_which_part(client, email, password):
    res = await client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 401
    assert res.json()["error"]["message"] == "Incorrect email or password"


async def test_protected_endpoint_requires_token(client):
    assert (await client.get("/dashboard")).status_code == 401
    assert (await client.get("/dashboard", headers={"Authorization": "Bearer junk"})).status_code == 401


async def test_refresh_token_rotates_and_access_token_cannot_refresh(client):
    res = await client.post("/auth/login", json={"email": MANAGER, "password": "Password@123"})
    tokens = res.json()
    refreshed = await client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert refreshed.status_code == 200 and refreshed.json()["access_token"]
    wrong_type = await client.post("/auth/refresh", json={"refresh_token": tokens["access_token"]})
    assert wrong_type.status_code == 401


async def test_register_creates_inactive_account_admin_activates(client, as_):
    body = {"full_name": "Nimal Silva", "email": "nimal@factory.lk", "password": "Secret@123",
            "company_code": FURNITURE.slug, "department": "Assembly Unit", "requested_role": "planner"}
    assert (await client.post("/auth/register", json=body)).status_code == 202
    # duplicate request
    assert (await client.post("/auth/register", json=body)).status_code == 409
    # cannot sign in before approval, and the message says why
    res = await client.post("/auth/login", json={"email": "nimal@factory.lk", "password": "Secret@123"})
    assert res.status_code == 401 and "pending" in res.json()["error"]["message"]

    admin = await as_("admin")
    pending = (await client.get("/users", params={"is_active": False}, headers=admin)).json()["items"]
    user = next(u for u in pending if u["email"] == "nimal@factory.lk")
    assert user["department"] == "Assembly Unit" and user["role"] == "planner"
    notes = (await client.get("/notifications", headers=admin)).json()["items"]
    assert any(n["title"] == "New access request" for n in notes)
    dash = (await client.get("/dashboard", headers=admin)).json()
    assert dash["users"]["pending_requests"] == 1

    assert (await client.patch(f"/users/{user['id']}", json={"is_active": True}, headers=admin)).status_code == 200
    res = await client.post("/auth/login", json={"email": "nimal@factory.lk", "password": "Secret@123"})
    assert res.status_code == 200


async def test_register_cannot_self_grant_admin(client, as_):
    body = {"full_name": "Eve", "email": "eve@x.io", "password": "Secret@123", "requested_role": "admin",
            "company_code": FURNITURE.slug}
    assert (await client.post("/auth/register", json=body)).status_code == 422
    for role in ("admin", "platform_admin"):
        assert (await client.post("/auth/register", json={**body, "requested_role": role})).status_code == 422
    assert (await client.get("/users", params={"q": "eve@x.io"}, headers=await as_("admin"))).json()["total"] == 0


async def test_register_needs_a_real_company_code(client):
    body = {"full_name": "Eve", "email": "eve@x.io", "password": "Secret@123", "requested_role": "planner",
            "company_code": "no-such-company"}
    assert (await client.post("/auth/register", json=body)).status_code == 404


async def test_forgot_password_response_is_identical_for_unknown_email(client, as_):
    known = await client.post("/auth/forgot-password", json={"email": PLANNER})
    unknown = await client.post("/auth/forgot-password", json={"email": "ghost@furniture.demo"})
    assert known.status_code == unknown.status_code == 202
    assert known.json() == unknown.json()
    notes = (await client.get("/notifications", headers=await as_("admin"))).json()["items"]
    assert [n["title"] for n in notes].count("Password reset requested") == 1


async def test_profile_update_requires_current_password(client, as_):
    headers = await as_("supervisor")
    bad = await client.patch("/auth/me", json={"current_password": "nope", "new_password": "NewPass@123"},
                             headers=headers)
    assert bad.status_code == 422
    ok = await client.patch("/auth/me", json={"full_name": "Kasun J", "current_password": "Password@123",
                                              "new_password": "NewPass@123"}, headers=headers)
    assert ok.status_code == 200 and ok.json()["full_name"] == "Kasun J"
    res = await client.post("/auth/login", json={"email": SUPERVISOR, "password": "NewPass@123"})
    assert res.status_code == 200


async def test_admin_cannot_demote_or_deactivate_self(client, as_):
    admin = await as_("admin")
    me = (await client.get("/auth/me", headers=admin)).json()
    assert (await client.patch(f"/users/{me['id']}", json={"role": "planner"}, headers=admin)).status_code in (403, 409, 422)
    assert (await client.patch(f"/users/{me['id']}", json={"is_active": False}, headers=admin)).status_code in (403, 409, 422)


async def test_login_rate_limit(client, monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "LOGIN_RATE_LIMIT_PER_MINUTE", 3)
    codes = [(await client.post("/auth/login", json={"email": "x@y.io", "password": "bad"})).status_code
             for _ in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[-1] == 429
