"""Multi-tenant SaaS: companies are isolated from each other, the platform console manages them."""
from __future__ import annotations

import pytest
from sqlalchemy import select

from app.cli.seed import DEMO_COMPANIES, DEMO_PASSWORD, demo_email, seed_demo_company
from app.db.session import SessionLocal
from app.db.tenancy import TenantViolationError, set_tenant, unscoped
from app.models import Machine, Organization
from app.models.enums import Role
from app.tenancy.templates import TEMPLATES
from tests.conftest import FURNITURE, STEEL, USERS, publish_new_schedule, run_and_wait

NEW_COMPANY = {"name": "Galle Ceramics", "industry": "blank", "timezone": "Asia/Colombo", "sample_data": False,
               "admin_email": "owner@galle.demo", "admin_name": "Owner", "admin_password": "Owner@1234"}


async def _codes(client, headers, path):
    return {row["code"] for row in (await client.get(path, params={"limit": 200}, headers=headers)).json()["items"]}


async def test_each_company_sees_only_its_own_master_data(client, as_):
    furniture = await _codes(client, await as_("planner"), "/planning/machines")
    steel = await _codes(client, await as_("steel_planner"), "/planning/machines")
    assert furniture and steel and not furniture & steel
    assert "M01" in furniture
    assert await _codes(client, await as_("planner"), "/planning/orders") == {"ORD-001", "ORD-002", "ORD-003",
                                                                              "ORD-004", "ORD-005", "ORD-006"}


async def test_other_companys_records_are_invisible_by_id(client, as_):
    steel = await as_("steel_planner")
    machine = (await client.get("/planning/machines", headers=steel)).json()["items"][0]
    order = (await client.get("/planning/orders", headers=steel)).json()["items"][0]
    furniture = await as_("planner")
    assert (await client.get(f"/planning/machines/{machine['id']}", headers=furniture)).status_code == 404
    assert (await client.patch(f"/planning/machines/{machine['id']}", json={"name": "Hacked"},
                               headers=furniture)).status_code == 404
    assert (await client.delete(f"/planning/orders/{order['id']}", headers=furniture)).status_code == 404
    still = (await client.get(f"/planning/machines/{machine['id']}", headers=steel)).json()
    assert still["name"] == machine["name"]


async def test_same_codes_are_allowed_in_different_companies(client, as_):
    body = {"code": "SHARED-1", "name": "Shared code", "machine_type": "cutting"}
    assert (await client.post("/planning/machines", json=body, headers=await as_("planner"))).status_code == 201
    assert (await client.post("/planning/machines", json=body, headers=await as_("steel_planner"))).status_code == 201
    # ...but still unique inside one company
    assert (await client.post("/planning/machines", json=body, headers=await as_("planner"))).status_code == 409


async def test_schedules_users_audit_and_dashboards_are_per_company(client, as_):
    published = await publish_new_schedule(client, as_)
    steel_mgr = await as_("steel_manager")
    assert (await client.get("/schedules/published", headers=steel_mgr)).json() is None
    assert (await client.get(f"/schedules/{published['id']}", headers=steel_mgr)).status_code == 404
    emails = {u["email"] for u in (await client.get("/users", params={"limit": 200},
                                                     headers=await as_("steel_admin"))).json()["items"]}
    assert emails and all(e.endswith("@steel.demo") for e in emails)
    labels = {r["actor_label"] for r in (await client.get("/audit", params={"limit": 200},
                                                           headers=await as_("steel_admin"))).json()["items"]}
    assert not any(label.endswith("@furniture.demo") for label in labels)
    dash = (await client.get("/dashboard", headers=steel_mgr)).json()
    assert dash["published_schedule"] is None or dash["published_schedule"]["id"] != published["id"]


async def test_one_published_schedule_per_company_not_per_platform(client, as_):
    await publish_new_schedule(client, as_)
    steel = {"planner": "steel_planner", "manager": "steel_manager"}

    class SteelAs:
        async def __call__(self, role):
            return await as_(steel[role])

    second = await publish_new_schedule(client, SteelAs())
    assert second["status"] == "published"


async def test_ai_provider_is_configured_per_company(client, as_):
    from tests.test_ai import CLAUDE
    assert (await client.post("/ai/providers", json=CLAUDE, headers=await as_("admin"))).status_code == 201
    assert (await client.get("/ai/status", headers=await as_("planner"))).json()["enabled"] is True
    assert (await client.get("/ai/status", headers=await as_("steel_planner"))).json()["enabled"] is False
    assert (await client.get("/ai/providers", headers=await as_("steel_admin"))).json() == []


async def test_session_guard_fails_closed_and_blocks_cross_company_writes():
    async with SessionLocal() as session:
        assert list(await session.scalars(select(Machine))) == []  # no company bound -> nothing visible
        with unscoped(session):
            orgs = {o.slug: o.id for o in await session.scalars(select(Organization))}
        set_tenant(session, orgs[FURNITURE.slug])
        machine = await session.scalar(select(Machine).limit(1))
        set_tenant(session, orgs[STEEL.slug])
        machine.name = "moved"
        with pytest.raises(TenantViolationError):
            await session.flush()
        await session.rollback()


# ------------------------------------------------------------------ platform console
async def test_platform_admin_cannot_open_company_data(client, as_):
    platform = await as_("platform")
    me = (await client.get("/auth/me", headers=platform)).json()
    assert me["role"] == "platform_admin" and me["organization"] is None
    for path in ("/planning/orders", "/dashboard", "/users", "/schedules/published", "/audit"):
        assert (await client.get(path, headers=platform)).status_code == 403, path


async def test_company_users_cannot_use_platform_console(client, as_):
    for role in ("admin", "planner", "manager", "supervisor"):
        assert (await client.get("/platform/organizations", headers=await as_(role))).status_code == 403


async def test_platform_lists_companies_with_stats(client, as_):
    platform = await as_("platform")
    page = (await client.get("/platform/organizations", headers=platform)).json()
    by_slug = {o["slug"]: o for o in page["items"]}
    assert set(by_slug) == {FURNITURE.slug, STEEL.slug}
    assert by_slug[FURNITURE.slug]["users"] == 4 and by_slug[FURNITURE.slug]["open_orders"] == 6
    stats = (await client.get("/platform/stats", headers=platform)).json()
    assert stats["organizations"] == 2 and stats["users"] == 8
    templates = {t["industry"] for t in (await client.get("/platform/templates", headers=platform)).json()}
    assert templates == {"furniture", "metal_fabrication", "food_beverage", "apparel", "blank"}


@pytest.mark.parametrize("industry,machines,orders", [("blank", 0, 0), ("food_beverage", None, None)])
async def test_platform_creates_company_from_template(client, as_, industry, machines, orders):
    platform = await as_("platform")
    body = {**NEW_COMPANY, "industry": industry, "sample_data": orders is None}
    res = await client.post("/platform/organizations", json=body, headers=platform)
    assert res.status_code == 201, res.text
    org = res.json()
    assert org["slug"] == "galle-ceramics" and org["users"] == 1
    if machines is not None:
        assert org["machines"] == machines and org["open_orders"] == orders
    else:
        assert org["machines"] > 0 and org["open_orders"] > 0
    # the new company's admin can sign in and only sees the new company
    login = await client.post("/auth/login", json={"email": "owner@galle.demo", "password": "Owner@1234"})
    assert login.status_code == 200
    owner = {"Authorization": f"Bearer {login.json()['access_token']}"}
    me = (await client.get("/auth/me", headers=owner)).json()
    assert me["role"] == "admin" and me["organization"]["slug"] == "galle-ceramics"
    assert (await client.get("/users", headers=owner)).json()["total"] == 1
    # duplicates are refused
    assert (await client.post("/platform/organizations", json=body, headers=platform)).status_code == 409
    again = {**body, "name": "Other", "admin_email": USERS["planner"][0]}
    assert (await client.post("/platform/organizations", json=again, headers=platform)).status_code == 409


async def test_suspended_company_cannot_sign_in_or_use_tokens(client, as_):
    planner = await as_("planner")
    platform = await as_("platform")
    org_id = (await client.get("/auth/me", headers=planner)).json()["organization"]["id"]
    res = await client.patch(f"/platform/organizations/{org_id}", json={"is_active": False}, headers=platform)
    assert res.status_code == 200 and res.json()["is_active"] is False
    assert (await client.get("/planning/orders", headers=planner)).status_code == 401
    email, password = USERS["manager"]
    assert (await client.post("/auth/login", json={"email": email, "password": password})).status_code == 401
    # other companies are unaffected
    assert (await client.get("/planning/orders", headers=await as_("steel_planner"))).status_code == 200
    audit = (await client.get("/platform/audit", headers=platform)).json()["items"]
    assert audit[0]["action"] == "organization.suspended"
    await client.patch(f"/platform/organizations/{org_id}", json={"is_active": True}, headers=platform)
    assert (await client.post("/auth/login", json={"email": email, "password": password})).status_code == 200


# ------------------------------------------------------------------ industry templates
@pytest.mark.parametrize("company", DEMO_COMPANIES, ids=[c.industry.value for c in DEMO_COMPANIES])
async def test_every_demo_company_validates_and_optimises(client, company):
    async with SessionLocal() as session:
        await seed_demo_company(session, company)  # idempotent for the two pre-seeded companies
        await session.commit()
    res = await client.post("/auth/login", json={"email": demo_email(company, Role.PLANNER), "password": DEMO_PASSWORD})
    planner = {"Authorization": f"Bearer {res.json()['access_token']}"}
    report = (await client.get("/planning/validation", headers=planner)).json()
    assert report["valid"], report["issues"]
    run = await run_and_wait(client, planner)
    schedule = (await client.get(f"/schedules/{run['schedule_id']}", headers=planner)).json()
    assert {i["order_code"] for i in schedule["items"]} == {o.code for o in TEMPLATES[company.industry].sample_orders}
    assert all(i["machine_code"] for i in schedule["items"])
