"""Idempotent bootstrap / demo data.

    python -m app.cli.seed            # platform administrator only
    python -m app.cli.seed --demo     # + four demo companies (one per industry template)

Demo companies (password for every demo user: Password@123):

    workspace code        industry            users (admin@ / planner@ / manager@ / supervisor@ + domain)
    moratuwa-furniture    furniture           furniture.demo
    colombo-steelworks    metal fabrication   steel.demo
    ceylon-bakehouse      food & beverage     bakery.demo
    kandy-apparel         apparel             apparel.demo
"""
from __future__ import annotations

import argparse
import asyncio
import logging
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import configure_logging
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.db.tenancy import unscoped
from app.models import Organization, User
from app.models.enums import Industry, Role
from app.tenancy.provisioning import add_user, apply_template, create_organization, email_taken

logger = logging.getLogger("seed")
DEMO_PASSWORD = "Password@123"


@dataclass(frozen=True)
class DemoCompany:
    slug: str
    name: str
    industry: Industry
    domain: str
    people: tuple[tuple[Role, str], ...]
    timezone: str = "Asia/Colombo"


DEMO_COMPANIES = (
    DemoCompany("moratuwa-furniture", "Moratuwa Furniture Works", Industry.FURNITURE, "furniture.demo",
                ((Role.ADMIN, "Kasun Jayasinghe"), (Role.PLANNER, "Amaya Perera"),
                 (Role.MANAGER, "Sara Fernando"), (Role.SUPERVISOR, "Nimal Silva"))),
    DemoCompany("colombo-steelworks", "Colombo Steelworks", Industry.METAL_FABRICATION, "steel.demo",
                ((Role.ADMIN, "Ruwan Bandara"), (Role.PLANNER, "Dilini Wickrama"),
                 (Role.MANAGER, "Arjun Mendis"), (Role.SUPERVISOR, "Chamara Silva"))),
    DemoCompany("ceylon-bakehouse", "Ceylon Bakehouse", Industry.FOOD_BEVERAGE, "bakery.demo",
                ((Role.ADMIN, "Ishara Gunawardena"), (Role.PLANNER, "Tharindu Perera"),
                 (Role.MANAGER, "Nadeesha Rajapaksa"), (Role.SUPERVISOR, "Saman Kumara"))),
    DemoCompany("kandy-apparel", "Kandy Apparel", Industry.APPAREL, "apparel.demo",
                ((Role.ADMIN, "Malini Herath"), (Role.PLANNER, "Hiruni Dissanayake"),
                 (Role.MANAGER, "Pradeep Senanayake"), (Role.SUPERVISOR, "Kumari Ekanayake"))),
)


def demo_email(company: DemoCompany, role: Role) -> str:
    return f"{role.value}@{company.domain}"


async def seed_platform_admin(session: AsyncSession) -> None:
    if not await email_taken(session, settings.FIRST_ADMIN_EMAIL):
        with unscoped(session):
            session.add(User(email=settings.FIRST_ADMIN_EMAIL.lower(), full_name="Platform Administrator",
                             role=Role.PLATFORM_ADMIN, organization_id=None,
                             hashed_password=hash_password(settings.FIRST_ADMIN_PASSWORD)))
            await session.flush()


async def seed_demo_company(session: AsyncSession, company: DemoCompany) -> Organization:
    with unscoped(session):
        org = await session.scalar(select(Organization).where(Organization.slug == company.slug))
    if org is None:
        org = await create_organization(session, name=company.name, slug=company.slug, industry=company.industry,
                                        timezone=company.timezone, country="Sri Lanka")
    await apply_template(session, org)
    for role, name in company.people:
        email = demo_email(company, role)
        if not await email_taken(session, email):
            await add_user(session, org, email=email, full_name=name, role=role, password=DEMO_PASSWORD)
    return org


async def main(demo: bool) -> None:
    configure_logging()
    async with SessionLocal() as session:
        await seed_platform_admin(session)
        if demo:
            for company in DEMO_COMPANIES:
                await seed_demo_company(session, company)
        await session.commit()
    logger.info("Seed complete (demo=%s). Platform admin: %s", demo, settings.FIRST_ADMIN_EMAIL)
    if demo:
        for c in DEMO_COMPANIES:
            logger.info("  %-22s %s  (password %s)", c.slug, ", ".join(demo_email(c, r) for r, _ in c.people),
                        DEMO_PASSWORD)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--demo", action="store_true", help="also create the four demo companies")
    asyncio.run(main(parser.parse_args().demo))
