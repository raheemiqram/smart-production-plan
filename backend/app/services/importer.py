"""Template-based bulk import (FR3.1-3.3).

Each importable entity is described once by an ``ImportSpec``: CSV columns,
the natural key used for upserts and how ``*_code`` columns resolve to ids.
Rows are validated with the same Pydantic schema the API uses, and every
error is reported with its row number so planners can fix the file.
"""
from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.models import (
    Machine,
    MaintenanceWindow,
    Material,
    Product,
    ProductionOrder,
    ProductMaterial,
    RoutingOperation,
    Shift,
    Worker,
)
from app.schemas import planning as s
from app.services import audit
from app.services.context import Actor


@dataclass(frozen=True)
class Reference:
    column: str      # CSV column, e.g. "product_code"
    target: str      # schema field, e.g. "product_id"
    model: type
    lookup: str = "code"


@dataclass(frozen=True)
class ImportSpec:
    model: type
    schema: type[BaseModel]
    columns: list[str]
    key: tuple[str, ...]
    references: list[Reference] = field(default_factory=list)
    list_fields: tuple[str, ...] = ()
    example: dict[str, Any] = field(default_factory=dict)


SPECS: dict[str, ImportSpec] = {
    "products": ImportSpec(Product, s.ProductCreate, ["code", "name", "unit", "description"], ("code",),
                           example={"code": "CHAIR-STD", "name": "Standard chair", "unit": "pcs"}),
    "machines": ImportSpec(Machine, s.MachineCreate, ["code", "name", "machine_type", "capacity", "is_active"],
                           ("code",), example={"code": "CNC-01", "name": "CNC cutter 1", "machine_type": "cutting",
                                               "capacity": 1, "is_active": "true"}),
    "materials": ImportSpec(Material, s.MaterialCreate,
                            ["code", "name", "unit", "on_hand_qty", "incoming_qty", "incoming_at"], ("code",),
                            example={"code": "STEEL", "name": "Steel tube", "unit": "kg", "on_hand_qty": 500,
                                     "incoming_qty": 0}),
    "shifts": ImportSpec(Shift, s.ShiftCreate, ["name", "start_time", "end_time", "days_of_week"], ("name",),
                         list_fields=("days_of_week",),
                         example={"name": "Day", "start_time": "06:00", "end_time": "14:00",
                                  "days_of_week": "0|1|2|3|4"}),
    "workers": ImportSpec(Worker, s.WorkerCreate, ["code", "name", "skills", "shift_name", "is_active"], ("code",),
                          references=[Reference("shift_name", "shift_id", Shift, "name")], list_fields=("skills",),
                          example={"code": "W-001", "name": "A. Perera", "skills": "welding|assembly",
                                   "shift_name": "Day", "is_active": "true"}),
    "routing-operations": ImportSpec(
        RoutingOperation, s.RoutingOperationCreate,
        ["product_code", "sequence", "name", "machine_type", "setup_minutes", "run_minutes_per_unit", "required_skill"],
        ("product_id", "sequence"), references=[Reference("product_code", "product_id", Product)],
        example={"product_code": "CHAIR-STD", "sequence": 1, "name": "Cut frame", "machine_type": "cutting",
                 "setup_minutes": 15, "run_minutes_per_unit": 2.5, "required_skill": ""}),
    "bom": ImportSpec(ProductMaterial, s.ProductMaterialCreate, ["product_code", "material_code", "qty_per_unit"],
                      ("product_id", "material_id"),
                      references=[Reference("product_code", "product_id", Product),
                                  Reference("material_code", "material_id", Material)],
                      example={"product_code": "CHAIR-STD", "material_code": "STEEL", "qty_per_unit": 1.2}),
    "maintenance": ImportSpec(MaintenanceWindow, s.MaintenanceWindowCreate,
                              ["machine_code", "start_at", "end_at", "kind", "notes"], ("machine_id", "start_at"),
                              references=[Reference("machine_code", "machine_id", Machine)],
                              example={"machine_code": "CNC-01", "start_at": "2026-12-10T08:00:00Z",
                                       "end_at": "2026-12-10T12:00:00Z", "kind": "planned", "notes": ""}),
    "orders": ImportSpec(ProductionOrder, s.ProductionOrderCreate,
                         ["code", "product_code", "quantity", "priority", "due_at", "release_at", "customer"],
                         ("code",), references=[Reference("product_code", "product_id", Product)],
                         example={"code": "PO-1001", "product_code": "CHAIR-STD", "quantity": 120, "priority": 3,
                                  "due_at": "2026-12-12T17:00:00Z", "release_at": "", "customer": "Acme"}),
}


def get_spec(entity: str) -> ImportSpec:
    if entity not in SPECS:
        raise NotFoundError(f"Unknown import entity '{entity}'. Options: {', '.join(SPECS)}")
    return SPECS[entity]


def template_csv(entity: str) -> str:
    spec = get_spec(entity)
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=spec.columns)
    writer.writeheader()
    writer.writerow({c: spec.example.get(c, "") for c in spec.columns})
    return buf.getvalue()


def parse_csv(content: bytes) -> list[dict[str, Any]]:
    text = content.decode("utf-8-sig")  # tolerate Excel BOM
    return [
        {k.strip(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k}
        for row in csv.DictReader(io.StringIO(text))
    ]


async def _reference_maps(session: AsyncSession, spec: ImportSpec) -> dict[str, dict[str, Any]]:
    maps = {}
    for ref in spec.references:
        rows = await session.execute(select(getattr(ref.model, ref.lookup), ref.model.id))
        maps[ref.column] = {str(k): v for k, v in rows.all()}
    return maps


async def import_rows(session: AsyncSession, actor: Actor, entity: str, rows: list[dict[str, Any]],
                      *, dry_run: bool = False) -> dict[str, Any]:
    spec = get_spec(entity)
    refs = await _reference_maps(session, spec)
    errors: list[dict[str, Any]] = []
    valid: list[dict[str, Any]] = []
    seen_keys: set[tuple] = set()

    for line, raw in enumerate(rows, start=2):  # header is line 1
        row = {k: (None if v in ("", None) else v) for k, v in raw.items()}
        row_errors = []
        for ref in spec.references:
            value = row.pop(ref.column, None)
            if value is None:
                continue
            if (resolved := refs[ref.column].get(str(value))) is None:
                row_errors.append(f"{ref.column} '{value}' does not exist")
            row[ref.target] = resolved
        for name in spec.list_fields:
            if isinstance(row.get(name), str):
                row[name] = [x.strip() for x in row[name].split("|") if x.strip()]
        try:
            data = spec.schema.model_validate(row).model_dump()
        except ValidationError as exc:
            row_errors += [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()]
            data = None
        if data is not None:
            key = tuple(data.get(k) for k in spec.key)
            if key in seen_keys:
                row_errors.append(f"Duplicate {'/'.join(spec.key)} in file")
            seen_keys.add(key)
        if row_errors:
            errors.append({"line": line, "errors": row_errors, "row": raw})
        else:
            valid.append(data)

    created = updated = 0
    if not errors and not dry_run:  # all-or-nothing: never import a partially valid file
        for data in valid:
            existing = await session.scalar(select(spec.model).filter_by(**{k: data[k] for k in spec.key}))
            if existing:
                for k, v in data.items():
                    setattr(existing, k, v)
                updated += 1
            else:
                session.add(spec.model(**data))
                created += 1
        await session.flush()
        await audit.record(session, actor, "planning.imported", entity, None,
                           summary=f"Imported {created} new / {updated} updated {entity}",
                           changes={"created": created, "updated": updated})
    return {"entity": entity, "created": created, "updated": updated, "errors": errors,
            "dry_run": dry_run or bool(errors), "valid_rows": len(valid)}
