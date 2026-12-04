"""Platform (SaaS operator) console: companies, templates, cross-company stats.

Every query here is explicitly unscoped: the platform administrator belongs to no company and
can never open company planning data through the regular endpoints (see deps.get_current_user).
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, status
from sqlalchemy import func, select

from app.api.deps import ActorDep, PageDep, SessionDep, require
from app.core.exceptions import ConflictError, NotFoundError
from app.core.permissions import Perm
from app.db.tenancy import set_tenant, unscoped
from app.models import AuditLog, Machine, OptimisationRun, Organization, ProductionOrder, Schedule, User
from app.models.enums import OrderStatus, Role, ScheduleStatus
from app.schemas.common import Page
from app.schemas.operations import AuditRead
from app.schemas.platform import (
    OrganizationCreate,
    OrganizationRead,
    OrganizationUpdate,
    PlatformStats,
    TemplateRead,
)
from app.services import audit
from app.services.unit_of_work import commit
from app.tenancy.provisioning import add_user, apply_template, create_organization, email_taken
from app.tenancy.templates import TEMPLATES

router = APIRouter(prefix="/platform", tags=["platform"], dependencies=[require(Perm.PLATFORM_MANAGE)])
_OPEN = (OrderStatus.OPEN, OrderStatus.PLANNED, OrderStatus.IN_PROGRESS)


async def _with_stats(session, orgs: list[Organization]) -> list[OrganizationRead]:
    ids = [o.id for o in orgs]
    if not ids:
        return []

    async def counts(model, *conditions) -> dict[UUID, int]:
        rows = await session.execute(select(model.organization_id, func.count())
                                     .where(model.organization_id.in_(ids), *conditions)
                                     .group_by(model.organization_id))
        return dict(rows.all())

    with unscoped(session):
        users = await counts(User)
        active = await counts(User, User.is_active.is_(True))
        orders = await counts(ProductionOrder, ProductionOrder.status.in_(_OPEN))
        machines = await counts(Machine)
        last = dict((await session.execute(select(AuditLog.organization_id, func.max(AuditLog.created_at))
                                           .where(AuditLog.organization_id.in_(ids))
                                           .group_by(AuditLog.organization_id))).all())
    return [OrganizationRead.model_validate(o).model_copy(update={
        "users": users.get(o.id, 0), "active_users": active.get(o.id, 0), "open_orders": orders.get(o.id, 0),
        "machines": machines.get(o.id, 0), "last_activity_at": last.get(o.id)}) for o in orgs]


async def _get_org(session, org_id: UUID) -> Organization:
    with unscoped(session):
        org = await session.get(Organization, org_id)
    if org is None:
        raise NotFoundError("Company not found")
    return org


@router.get("/templates", response_model=list[TemplateRead])
async def list_templates():
    return [TemplateRead(industry=t.industry, label=t.label, description=t.description, machines=len(t.machines),
                         products=len(t.products), sample_orders=len(t.sample_orders)) for t in TEMPLATES.values()]


@router.get("/stats", response_model=PlatformStats)
async def platform_stats(session: SessionDep):
    week_ago = datetime.now(UTC) - timedelta(days=7)
    with unscoped(session):
        def count(model, *conditions):
            return session.scalar(select(func.count()).select_from(model).where(*conditions))
        by_industry = dict((await session.execute(select(Organization.industry, func.count())
                                                  .group_by(Organization.industry))).all())
        return PlatformStats(
            organizations=await count(Organization),
            active_organizations=await count(Organization, Organization.is_active.is_(True)),
            users=await count(User, User.role != Role.PLATFORM_ADMIN),
            pending_users=await count(User, User.is_active.is_(False)),
            schedules_published=await count(Schedule, Schedule.status == ScheduleStatus.PUBLISHED),
            runs_last_7_days=await count(OptimisationRun, OptimisationRun.created_at >= week_ago),
            by_industry={str(k.value if hasattr(k, "value") else k): v for k, v in by_industry.items()},
        )


@router.get("/organizations", response_model=Page[OrganizationRead])
async def list_organizations(session: SessionDep, page: PageDep, is_active: bool | None = None):
    stmt = select(Organization)
    if is_active is not None:
        stmt = stmt.where(Organization.is_active.is_(is_active))
    if page.q:
        pattern = f"%{page.q.strip()}%"
        stmt = stmt.where(Organization.name.ilike(pattern) | Organization.slug.ilike(pattern))
    with unscoped(session):
        total = await session.scalar(select(func.count()).select_from(stmt.subquery()))
        orgs = list(await session.scalars(stmt.order_by(Organization.name).limit(page.limit).offset(page.offset)))
    return Page(items=await _with_stats(session, orgs), total=total or 0, limit=page.limit, offset=page.offset)


@router.post("/organizations", response_model=OrganizationRead, status_code=status.HTTP_201_CREATED)
async def create_company(body: OrganizationCreate, session: SessionDep, actor: ActorDep):
    if await email_taken(session, body.admin_email):
        raise ConflictError(f"An account with e-mail {body.admin_email} already exists")
    org = await create_organization(session, name=body.name, slug=body.slug, industry=body.industry,
                                    timezone=body.timezone, country=body.country, plan=body.plan)
    await apply_template(session, org, sample_orders=body.sample_data)
    await add_user(session, org, email=body.admin_email, full_name=body.admin_name, role=Role.ADMIN,
                   password=body.admin_password)
    # Recorded in the new company's own trail (visible to its admin) ...
    await audit.record(session, actor, "organization.created", "organization", org.id,
                       changes=body.model_dump(exclude={"admin_password"}))
    await commit(session)
    return (await _with_stats(session, [org]))[0]


@router.get("/organizations/{org_id}", response_model=OrganizationRead)
async def get_company(org_id: UUID, session: SessionDep):
    return (await _with_stats(session, [await _get_org(session, org_id)]))[0]


@router.patch("/organizations/{org_id}", response_model=OrganizationRead)
async def update_company(org_id: UUID, body: OrganizationUpdate, session: SessionDep, actor: ActorDep):
    org = await _get_org(session, org_id)
    diff = {}
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is not None and getattr(org, key) != value:
            diff[key] = [getattr(org, key), value]
            setattr(org, key, value)
    if diff:
        set_tenant(session, org.id)  # the change is recorded in that company's own audit trail
        action = "organization.updated"
        if "is_active" in diff:
            action = "organization.activated" if org.is_active else "organization.suspended"
        await audit.record(session, actor, action, "organization", org.id, changes=diff)
        await commit(session)
    return (await _with_stats(session, [org]))[0]


@router.get("/audit", response_model=Page[AuditRead])
async def platform_audit(session: SessionDep, page: PageDep, organization_id: UUID | None = None):
    stmt = select(AuditLog).where(AuditLog.action.like("organization.%") | AuditLog.organization_id.is_(None))
    if organization_id:
        stmt = select(AuditLog).where(AuditLog.organization_id == organization_id,
                                      AuditLog.action.like("organization.%"))
    with unscoped(session):
        total = await session.scalar(select(func.count()).select_from(stmt.subquery()))
        rows = list(await session.scalars(stmt.order_by(AuditLog.created_at.desc())
                                          .limit(page.limit).offset(page.offset)))
    return Page(items=rows, total=total or 0, limit=page.limit, offset=page.offset)
