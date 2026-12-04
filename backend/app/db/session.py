"""Async engine/session factory shared by the API and background workers."""
from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app.core.config import settings


def build_engine(*, pooled: bool = True) -> AsyncEngine:
    kwargs: dict = {"echo": settings.DB_ECHO, "pool_pre_ping": True}
    if pooled:
        kwargs.update(pool_size=settings.DB_POOL_SIZE, max_overflow=settings.DB_MAX_OVERFLOW)
    else:  # workers create a fresh event loop per task -> no cross-loop pooling
        kwargs["poolclass"] = NullPool
    return create_async_engine(settings.sqlalchemy_url, **kwargs)


engine = build_engine()
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency: one session per request, rolled back on error."""
    async with SessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise


@asynccontextmanager
async def worker_session() -> AsyncIterator[AsyncSession]:
    """Session for Celery tasks (isolated engine per event loop)."""
    worker_engine = build_engine(pooled=False)
    factory = async_sessionmaker(worker_engine, expire_on_commit=False, class_=AsyncSession)
    try:
        async with factory() as session:
            yield session
    finally:
        await worker_engine.dispose()
