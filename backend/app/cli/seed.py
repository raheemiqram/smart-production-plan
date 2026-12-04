"""Idempotent bootstrap/demo data.

    python -m app.cli.seed            # admin user + factory config only
    python -m app.cli.seed --demo     # + demo users and a realistic factory dataset
"""
from __future__ import annotations

import argparse
import asyncio
import logging
from datetime import UTC, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import configure_logging
from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import (
    Machine,
    Material,
    Product,
    ProductionOrder,
    ProductMaterial,
    RoutingOperation,
    Shift,
    User,
    Worker,
)
from app.models.enums import Role
from app.services.planning import get_factory_config

logger = logging.getLogger("seed")
DEMO_PASSWORD = "Password@123"
DEMO_USERS = [
    ("planner@devplanner.io", "Priya Planner", Role.PLANNER),
    ("manager@devplanner.io", "Marcus Manager", Role.MANAGER),
    ("supervisor@devplanner.io", "Sam Supervisor", Role.SUPERVISOR),
]


async def _get_or_create(session: AsyncSession, model, lookup: dict, **values):
    obj = await session.scalar(select(model).filter_by(**lookup))
    if obj is None:
        obj = model(**lookup, **values)
        session.add(obj)
        await session.flush()
    return obj


async def seed_admin(session: AsyncSession) -> None:
    await _get_or_create(session, User, {"email": settings.FIRST_ADMIN_EMAIL.lower()}, full_name="System Admin",
                         role=Role.ADMIN, hashed_password=hash_password(settings.FIRST_ADMIN_PASSWORD))
    cfg = await get_factory_config(session)
    cfg.name, cfg.target_units_per_day = "DevPlanner Demo Furniture Plant", 300


async def seed_demo(session: AsyncSession) -> None:
    for email, name, role in DEMO_USERS:
        await _get_or_create(session, User, {"email": email}, full_name=name, role=role,
                             hashed_password=hash_password(DEMO_PASSWORD))

    machines = [("CUT-01", "Laser cutter 1", "cutting"), ("CUT-02", "Laser cutter 2", "cutting"),
                ("WLD-01", "Robot welder 1", "welding"), ("WLD-02", "Robot welder 2", "welding"),
                ("PNT-01", "Powder-coat line", "painting"), ("ASM-01", "Assembly cell 1", "assembly"),
                ("ASM-02", "Assembly cell 2", "assembly"), ("PCK-01", "Packing station", "packing")]
    for code, name, mtype in machines:
        await _get_or_create(session, Machine, {"code": code}, name=name, machine_type=mtype)

    every_day = list(range(7))
    day = await _get_or_create(session, Shift, {"name": "Day"}, start_time=time(6), end_time=time(14),
                               days_of_week=every_day)
    eve = await _get_or_create(session, Shift, {"name": "Evening"}, start_time=time(14), end_time=time(22),
                               days_of_week=every_day)
    skills = [["welding", "assembly"], ["welding"], ["painting"], ["assembly"], ["cutting", "assembly"], []]
    for shift, prefix in ((day, "D"), (eve, "E")):
        for i, skillset in enumerate(skills, start=1):
            await _get_or_create(session, Worker, {"code": f"{prefix}-{i:02d}"}, name=f"{shift.name} operator {i}",
                                 skills=skillset, shift_id=shift.id)

    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
    steel = await _get_or_create(session, Material, {"code": "STEEL-TUBE"}, name="Steel tube 25mm", unit="m",
                                 on_hand_qty=4000, incoming_qty=3000, incoming_at=now + timedelta(days=2))
    powder = await _get_or_create(session, Material, {"code": "POWDER-BLK"}, name="Black powder coat", unit="kg",
                                  on_hand_qty=600)
    wood = await _get_or_create(session, Material, {"code": "OAK-PANEL"}, name="Oak panel", unit="pcs",
                                on_hand_qty=500)

    catalogue = {
        "CHAIR-STD": ("Standard steel chair", [("Cut frame", "cutting", 10, 1.0, None),
                                               ("Weld frame", "welding", 15, 1.5, "welding"),
                                               ("Powder coat", "painting", 20, 0.5, "painting"),
                                               ("Pack", "packing", 5, 0.3, None)],
                      [(steel, 4.0), (powder, 0.3)]),
        "TABLE-OAK": ("Oak dining table", [("Cut legs", "cutting", 15, 1.5, None),
                                           ("Weld base", "welding", 20, 2.0, "welding"),
                                           ("Assemble top", "assembly", 10, 3.0, "assembly"),
                                           ("Pack", "packing", 5, 0.6, None)],
                      [(steel, 6.0), (wood, 1.0)]),
        "STOOL-BAR": ("Bar stool", [("Cut frame", "cutting", 10, 0.8, None),
                                    ("Weld frame", "welding", 10, 1.2, "welding"),
                                    ("Powder coat", "painting", 20, 0.4, "painting"),
                                    ("Assemble seat", "assembly", 5, 1.0, "assembly"),
                                    ("Pack", "packing", 5, 0.3, None)],
                      [(steel, 3.0), (powder, 0.2)]),
    }
    products = {}
    for code, (name, ops, bom) in catalogue.items():
        product = await _get_or_create(session, Product, {"code": code}, name=name, unit="pcs")
        products[code] = product
        for seq, (op_name, mtype, setup, run, skill) in enumerate(ops, start=1):
            await _get_or_create(session, RoutingOperation, {"product_id": product.id, "sequence": seq}, name=op_name,
                                 machine_type=mtype, setup_minutes=setup, run_minutes_per_unit=run,
                                 required_skill=skill)
        for material, qty in bom:
            await _get_or_create(session, ProductMaterial, {"product_id": product.id, "material_id": material.id},
                                 qty_per_unit=qty)

    orders = [("PO-1001", "CHAIR-STD", 120, 3, 2, "Acme Offices"), ("PO-1002", "TABLE-OAK", 40, 4, 3, "Hotel Lanka"),
              ("PO-1003", "STOOL-BAR", 80, 2, 4, "Bistro Co"), ("PO-1004", "CHAIR-STD", 150, 5, 3, "City Schools"),
              ("PO-1005", "TABLE-OAK", 30, 3, 5, "Home Living"), ("PO-1006", "STOOL-BAR", 60, 1, 6, "Pub Group"),
              ("PO-1007", "CHAIR-STD", 90, 2, 6, "Cowork Hub"), ("PO-1008", "TABLE-OAK", 25, 4, 4, "Resort Bay")]
    for code, product_code, qty, priority, due_days, customer in orders:
        await _get_or_create(session, ProductionOrder, {"code": code}, product_id=products[product_code].id,
                             quantity=qty, priority=priority, due_at=now + timedelta(days=due_days, hours=17 - now.hour),
                             customer=customer)


async def main(demo: bool) -> None:
    configure_logging()
    async with SessionLocal() as session:
        await seed_admin(session)
        if demo:
            await seed_demo(session)
        await session.commit()
    logger.info("Seed complete (demo=%s). Admin: %s", demo, settings.FIRST_ADMIN_EMAIL)
    if demo:
        logger.info("Demo users (password %s): %s", DEMO_PASSWORD, ", ".join(u[0] for u in DEMO_USERS))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--demo", action="store_true", help="load demo users and factory data")
    asyncio.run(main(parser.parse_args().demo))
