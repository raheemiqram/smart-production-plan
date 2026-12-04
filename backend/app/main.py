"""FastAPI application factory."""
from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.events import close_redis, get_redis
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging
from app.db.session import engine


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging()
    yield
    await close_redis()
    await engine.dispose()


def create_app() -> FastAPI:
    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description="Smart Production Planning & Schedule Optimisation Platform API",
        lifespan=lifespan,
        docs_url="/docs" if settings.docs_enabled else None,
        redoc_url="/redoc" if settings.docs_enabled else None,
        openapi_url=f"{settings.API_V1_PREFIX}/openapi.json" if settings.docs_enabled else None,
    )
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)
    app.include_router(api_router, prefix=settings.API_V1_PREFIX)

    @app.get("/health", tags=["Health"])
    async def health() -> dict:
        """Liveness + dependency readiness (used by Docker healthchecks)."""
        status = {"status": "ok", "env": settings.APP_ENV, "version": settings.APP_VERSION}
        try:
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            status["database"] = "ok"
        except Exception:
            status.update(status="degraded", database="unavailable")
        try:
            await get_redis().ping()
            status["redis"] = "ok"
        except Exception:
            status.update(status="degraded", redis="unavailable")
        return status

    return app


app = create_app()
