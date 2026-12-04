from fastapi import APIRouter

from app.api.v1.endpoints import (
    ai,
    auth,
    operations,
    planning,
    platform,
    runs,
    scenarios,
    schedules,
    users,
)

api_router = APIRouter()
for module_router in (auth.router, users.router, planning.router, planning.meta, runs.router,
                      schedules.router, scenarios.router, operations.router, ai.router,
                      platform.router):
    api_router.include_router(module_router)
