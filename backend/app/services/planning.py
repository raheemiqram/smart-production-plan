"""Planning data integration: snapshot building, validation and input-change hooks."""
from __future__ import annotations

import hashlib
import json
import logging
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.models import (
    FactoryConfig,
    Machine,
    MaintenanceWindow,
    Material,
    PlanningSnapshot,
    Product,
    ProductionOrder,
    Shift,
    Worker,
)
from app.models.enums import OrderStatus
from app.optimizer.inputs import PlanningInput, SolverConfig
from app.optimizer.validation import validate

logger = logging.getLogger(__name__)
SCHEDULABLE_ORDER_STATUSES = (OrderStatus.OPEN, OrderStatus.PLANNED)


async def get_factory_config(session: AsyncSession) -> FactoryConfig:
    config = await session.scalar(select(FactoryConfig).limit(1))
    if config is None:
        config = FactoryConfig(name="Main Factory", solver_time_limit_seconds=settings.SOLVER_TIME_LIMIT_SECONDS)
        session.add(config)
        await session.flush()
    return config


def default_horizon_start(now: datetime | None = None) -> datetime:
    """Start of the next whole hour (UTC) - avoids scheduling work in the past."""
    now = now or datetime.now(UTC)
    return now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)


async def build_planning_input(
    session: AsyncSession,
    horizon_start: datetime | None = None,
    horizon_days: int | None = None,
    time_limit_seconds: float | None = None,
    objective: str = "min_lateness",
    min_priority: int = 1,
) -> PlanningInput:
    """Load live master data into a self-contained, typed planning input."""
    cfg = await get_factory_config(session)
    start = horizon_start or default_horizon_start()
    if start.tzinfo is None:
        start = start.replace(tzinfo=UTC)
    end = start + timedelta(days=horizon_days or cfg.default_horizon_days)

    machines = (await session.scalars(select(Machine).where(Machine.is_active.is_(True)))).all()
    products = (
        await session.scalars(select(Product).options(selectinload(Product.operations), selectinload(Product.materials)))
    ).all()
    orders = (
        await session.scalars(
            select(ProductionOrder).where(
                ProductionOrder.status.in_(SCHEDULABLE_ORDER_STATUSES),
                ProductionOrder.priority >= min_priority,
                (ProductionOrder.release_at.is_(None)) | (ProductionOrder.release_at < end),
            )
        )
    ).all()
    downtimes = (
        await session.scalars(
            select(MaintenanceWindow).where(MaintenanceWindow.end_at > start, MaintenanceWindow.start_at < end)
        )
    ).all()
    shifts = (await session.scalars(select(Shift))).all()
    workers = (await session.scalars(select(Worker).where(Worker.is_active.is_(True)))).all()
    materials = (await session.scalars(select(Material))).all()

    return PlanningInput.model_validate(
        {
            "horizon_start": start,
            "horizon_end": end,
            "timezone": cfg.timezone or "UTC",
            "config": SolverConfig(
                objective=objective,
                weight_tardiness=cfg.weight_tardiness,
                weight_makespan=cfg.weight_makespan,
                enforce_workforce=cfg.enforce_workforce,
                enforce_materials=cfg.enforce_materials,
                time_limit_seconds=time_limit_seconds or cfg.solver_time_limit_seconds,
                num_workers=settings.SOLVER_WORKERS,
                target_units_per_day=cfg.target_units_per_day,
            ),
            "machines": machines,
            "downtimes": downtimes,
            "shifts": shifts,
            "workers": workers,
            "materials": materials,
            "products": [
                {"id": p.id, "code": p.code, "operations": p.operations,
                 "bom": [{"material_id": b.material_id, "qty_per_unit": b.qty_per_unit} for b in p.materials]}
                for p in products
            ],
            "orders": orders,
        },
        from_attributes=True,
    )


async def save_snapshot(session: AsyncSession, data: PlanningInput) -> PlanningSnapshot:
    payload = data.model_dump(mode="json")
    checksum = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
    snapshot = PlanningSnapshot(checksum=checksum, payload=payload)
    session.add(snapshot)
    await session.flush()
    return snapshot


async def validation_report(session: AsyncSession, **kwargs) -> dict:
    issues = validate(await build_planning_input(session, **kwargs))
    errors = sum(1 for i in issues if i.severity == "error")
    return {
        "valid": errors == 0,
        "errors": errors,
        "warnings": len(issues) - errors,
        "issues": [i.to_dict() for i in issues],
    }
