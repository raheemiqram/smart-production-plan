"""Integration-test harness: a real PostgreSQL database (migrated with Alembic) and Redis.

Environment is fixed *before* the app is imported so every module sees test settings.
Each test starts from a freshly seeded demo factory.
"""
from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from pathlib import Path

os.environ.update({
    "APP_ENV": "test",
    "POSTGRES_DB": os.environ.get("TEST_POSTGRES_DB", "devplanner_test"),
    "REDIS_URL": os.environ.get("TEST_REDIS_URL", "redis://localhost:6379/15"),
    "CELERY_TASK_ALWAYS_EAGER": "true",
    "SOLVER_TIME_LIMIT_SECONDS": "5",
    "SOLVER_WORKERS": "4",
    "REOPTIMISE_DEBOUNCE_SECONDS": "0",
    "LOGIN_RATE_LIMIT_PER_MINUTE": "1000",
    "AI_CHAT_RATE_LIMIT_PER_MINUTE": "1000",
})
os.environ.pop("DATABASE_URL", None)

import asyncpg
import httpx
import pytest
from sqlalchemy import text

from app.cli.seed import DEMO_COMPANIES, DEMO_PASSWORD, demo_email, seed_demo_company, seed_platform_admin
from app.core.config import settings
from app.core.events import get_redis
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.main import create_app
from app.workers import jobs

BACKEND = Path(__file__).resolve().parents[1]
API = settings.API_V1_PREFIX
FURNITURE, STEEL = DEMO_COMPANIES[0], DEMO_COMPANIES[1]
# Default actors are the furniture company's staff; "steel_*" are a second, unrelated company.
USERS = {
    "platform": (settings.FIRST_ADMIN_EMAIL, settings.FIRST_ADMIN_PASSWORD),
    **{role.value: (demo_email(FURNITURE, role), DEMO_PASSWORD) for role, _ in FURNITURE.people},
    **{f"steel_{role.value}": (demo_email(STEEL, role), DEMO_PASSWORD) for role, _ in STEEL.people},
}


async def _ensure_database() -> None:
    conn = await asyncpg.connect(host=settings.POSTGRES_HOST, port=settings.POSTGRES_PORT,
                                 user=settings.POSTGRES_USER, password=settings.POSTGRES_PASSWORD, database="postgres")
    try:
        if not await conn.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", settings.POSTGRES_DB):
            await conn.execute(f'CREATE DATABASE "{settings.POSTGRES_DB}"')
    finally:
        await conn.close()


@pytest.fixture(scope="session", autouse=True)
async def database() -> AsyncIterator[None]:
    await _ensure_database()
    # Migrations are part of what is tested: the schema comes from Alembic, never create_all().
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=BACKEND, check=True, env=os.environ.copy())
    yield
    await engine.dispose()


@pytest.fixture(autouse=True)
async def fresh_data(database) -> AsyncIterator[None]:
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    async with engine.begin() as conn:
        await conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    await get_redis().flushdb()
    async with SessionLocal() as session:
        await seed_platform_admin(session)
        for company in (FURNITURE, STEEL):
            await seed_demo_company(session, company)
        await session.commit()
    yield
    await settle()


async def settle() -> None:
    """Wait for in-process background jobs (optimisation runs, auto re-plans) to finish."""
    while jobs._background:
        await asyncio.gather(*list(jobs._background), return_exceptions=True)


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=create_app())
    async with httpx.AsyncClient(transport=transport, base_url=f"http://test{API}") as c:
        yield c


async def login(client: httpx.AsyncClient, role: str) -> dict[str, str]:
    email, password = USERS[role]
    res = await client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.fixture
async def as_(client):
    """as_["planner"] -> auth headers for that role (cached per test)."""
    cache: dict[str, dict[str, str]] = {}

    class Headers:
        async def __call__(self, role: str) -> dict[str, str]:
            if role not in cache:
                cache[role] = await login(client, role)
            return cache[role]

    return Headers()


async def run_and_wait(client, headers, **body) -> dict:
    res = await client.post("/runs", json={"horizon_days": 7, "time_limit_seconds": 5, **body}, headers=headers)
    assert res.status_code == 202, res.text
    await settle()
    run = (await client.get(f"/runs/{res.json()['id']}", headers=headers)).json()
    assert run["status"] == "succeeded", run
    return run


async def publish_new_schedule(client, as_) -> dict:
    """Generate -> submit -> approve & publish. Returns the published schedule detail."""
    planner, manager = await as_("planner"), await as_("manager")
    run = await run_and_wait(client, planner)
    sid = run["schedule_id"]
    detail = (await client.get(f"/schedules/{sid}", headers=planner)).json()
    res = await client.post(f"/schedules/{sid}/submit", json={"lock_version": detail["lock_version"]}, headers=planner)
    assert res.status_code == 200, res.text
    res = await client.post(f"/schedules/{sid}/approve?publish=true", json={"lock_version": res.json()["lock_version"]},
                            headers=manager)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "published"
    return res.json()
