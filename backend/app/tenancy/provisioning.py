"""Create companies and fill them from an industry template (idempotent: safe to run twice)."""
from __future__ import annotations

import re
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError
from app.core.security import hash_password
from app.db.tenancy import set_tenant, unscoped
from app.models import (
    Machine,
    Material,
    Organization,
    Product,
    ProductionOrder,
    ProductMaterial,
    RoutingOperation,
    Shift,
    User,
    Worker,
)
from app.models.enums import Industry, Role
from app.services.planning import get_factory_config
from app.tenancy.templates import TEMPLATES, IndustryTemplate


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return slug[:60] or "company"


async def _get_or_create(session: AsyncSession, model, lookup: dict, **values):
    obj = await session.scalar(select(model).filter_by(**lookup))
    if obj is None:
        obj = model(**lookup, **values)
        session.add(obj)
        await session.flush()
    return obj


async def email_taken(session: AsyncSession, email: str) -> bool:
    with unscoped(session):
        return await session.scalar(select(func.count()).select_from(User)
                                    .where(func.lower(User.email) == email.lower())) > 0


async def create_organization(session: AsyncSession, *, name: str, industry: Industry, slug: str | None = None,
                              timezone: str = "UTC", country: str | None = None, plan: str = "standard") -> Organization:
    slug = slugify(slug or name)
    with unscoped(session):
        if await session.scalar(select(Organization).where(Organization.slug == slug)):
            raise ConflictError(f"Workspace code '{slug}' is already used")
        org = Organization(name=name, slug=slug, industry=industry, timezone=timezone, country=country, plan=plan)
        session.add(org)
        await session.flush()
    return org


async def add_user(session: AsyncSession, org: Organization, *, email: str, full_name: str, role: Role,
                   password: str, department: str | None = None) -> User:
    if await email_taken(session, email):
        raise ConflictError(f"An account with e-mail {email} already exists")
    set_tenant(session, org.id)
    user = User(email=email.lower(), full_name=full_name, role=role, department=department,
                hashed_password=hash_password(password))
    session.add(user)
    await session.flush()
    return user


async def apply_template(session: AsyncSession, org: Organization, template: IndustryTemplate | None = None,
                         *, sample_orders: bool = True) -> None:
    """Populate the company's factory model. Existing records (matched by code/name) are left untouched."""
    template = template or TEMPLATES[org.industry]
    set_tenant(session, org.id)
    config = await get_factory_config(session)
    config.name, config.timezone = org.name, org.timezone
    config.target_units_per_day = config.target_units_per_day or template.target_units_per_day

    for code, name, machine_type in template.machines:
        await _get_or_create(session, Machine, {"code": code}, name=name, machine_type=machine_type)

    shifts = [await _get_or_create(session, Shift, {"name": s.name}, start_time=time(s.start_hour),
                                   end_time=time(s.end_hour % 24), days_of_week=list(s.days))
              for s in template.shifts]
    for shift in shifts:
        prefix = shift.name[:2].upper()
        for i, skills in enumerate(template.crew, start=1):
            await _get_or_create(session, Worker, {"code": f"{prefix}-{i:02d}"}, name=f"{shift.name} operator {i}",
                                 skills=list(skills), shift_id=shift.id)

    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    materials = {}
    for m in template.materials:
        incoming_at = now + timedelta(days=m.incoming_in_days) if m.incoming_in_days else None
        materials[m.code] = await _get_or_create(session, Material, {"code": m.code}, name=m.name, unit=m.unit,
                                                 on_hand_qty=m.on_hand, incoming_qty=m.incoming,
                                                 incoming_at=incoming_at)
    products = {}
    for p in template.products:
        product = await _get_or_create(session, Product, {"code": p.code}, name=p.name, unit=p.unit)
        products[p.code] = product
        for seq, op in enumerate(p.operations, start=1):
            await _get_or_create(session, RoutingOperation, {"product_id": product.id, "sequence": seq}, name=op.name,
                                 machine_type=op.machine_type, setup_minutes=op.setup_minutes,
                                 run_minutes_per_unit=op.run_minutes_per_unit, required_skill=op.skill)
        for material_code, qty in p.bom:
            await _get_or_create(session, ProductMaterial,
                                 {"product_id": product.id, "material_id": materials[material_code].id},
                                 qty_per_unit=qty)

    if sample_orders:
        for o in template.sample_orders:
            due = (now + timedelta(days=o.due_in_days)).replace(hour=17)
            await _get_or_create(session, ProductionOrder, {"code": o.code}, product_id=products[o.product].id,
                                 quantity=o.quantity, priority=o.priority, due_at=due, customer=o.customer)
