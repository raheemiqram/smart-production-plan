"""Planning data integration API (deliverable 1): CRUD, validation, import, config."""

from datetime import datetime

from fastapi import APIRouter, File, Query, UploadFile
from fastapi.responses import PlainTextResponse

from app.api.crud import Resource, build_crud_router
from app.api.deps import ActorDep, SessionDep, require
from app.core.exceptions import ValidationFailedError
from app.core.permissions import Perm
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
from app.repositories.base import Repository
from app.schemas import planning as s
from app.services import audit, importer
from app.services.planning import get_factory_config, validation_report
from app.services.unit_of_work import after_commit, commit
from app.workers.jobs import request_auto_reoptimise, spawn

RESOURCES = [
    Resource("products", Product, s.ProductCreate, s.ProductRead, s.partial(s.ProductCreate), "Products"),
    Resource("routing-operations", RoutingOperation, s.RoutingOperationCreate, s.RoutingOperationRead,
             s.partial(s.RoutingOperationCreate), "Routing operations", search_fields=("name", "machine_type"),
             filter_fields=("product_id", "machine_type"), order_by=("product_id", "sequence")),
    Resource("bom", ProductMaterial, s.ProductMaterialCreate, s.ProductMaterialRead,
             s.partial(s.ProductMaterialCreate), "Bill of materials", search_fields=(),
             filter_fields=("product_id", "material_id"), order_by=("product_id",)),
    Resource("machines", Machine, s.MachineCreate, s.MachineRead, s.partial(s.MachineCreate), "Machines",
             search_fields=("code", "name", "machine_type"), filter_fields=("machine_type", "is_active")),
    Resource("shifts", Shift, s.ShiftCreate, s.ShiftRead, s.partial(s.ShiftCreate), "Shifts",
             search_fields=("name",), order_by=("start_time",)),
    Resource("workers", Worker, s.WorkerCreate, s.WorkerRead, s.partial(s.WorkerCreate), "Workers",
             filter_fields=("shift_id", "is_active")),
    Resource("maintenance", MaintenanceWindow, s.MaintenanceWindowCreate, s.MaintenanceWindowRead,
             s.partial(s.MaintenanceWindowCreate), "Maintenance windows", search_fields=("notes",),
             filter_fields=("machine_id", "kind"), order_by=("start_at",)),
    Resource("materials", Material, s.MaterialCreate, s.MaterialRead, s.partial(s.MaterialCreate), "Materials"),
    Resource("orders", ProductionOrder, s.ProductionOrderCreate, s.ProductionOrderRead,
             s.partial(s.ProductionOrderCreate), "Production orders", search_fields=("code", "customer"),
             filter_fields=("status", "product_id", "priority"), order_by=("due_at",)),
]

router = APIRouter(prefix="/planning")
for resource in RESOURCES:
    router.include_router(build_crud_router(resource))

meta = APIRouter(prefix="/planning", tags=["Planning data"])


@meta.get("/validation", response_model=s.ValidationReport, dependencies=[require(Perm.PLANNING_READ)])
async def validate_inputs(session: SessionDep, horizon_start: datetime | None = None,
                          horizon_days: int | None = Query(None, ge=1, le=60)):
    """Check completeness & consistency of planning data (FR2.8, FR3.7)."""
    return await validation_report(session, horizon_start=horizon_start, horizon_days=horizon_days)


@meta.get("/import/entities", dependencies=[require(Perm.PLANNING_READ)])
async def import_entities() -> list[dict]:
    return [{"entity": k, "columns": v.columns} for k, v in importer.SPECS.items()]


@meta.get("/import/{entity}/template", response_class=PlainTextResponse,
          dependencies=[require(Perm.PLANNING_READ)])
async def import_template(entity: str):
    return PlainTextResponse(importer.template_csv(entity), media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{entity}_template.csv"'})


@meta.post("/import/{entity}", response_model=s.ImportResult, dependencies=[require(Perm.PLANNING_WRITE)])
async def import_file(entity: str, session: SessionDep, actor: ActorDep, file: UploadFile = File(...),
                      dry_run: bool = Query(False)):
    if not (file.filename or "").lower().endswith(".csv"):
        raise ValidationFailedError("Upload a .csv file created from the template")
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise ValidationFailedError("File too large (max 5 MB)")
    result = await importer.import_rows(session, actor, entity, importer.parse_csv(content), dry_run=dry_run)
    if result["created"] or result["updated"]:
        after_commit(session, lambda: spawn(request_auto_reoptimise(f"{entity} imported")))
    await commit(session)
    return result


@meta.post("/import/{entity}/json", response_model=s.ImportResult, dependencies=[require(Perm.PLANNING_WRITE)])
async def import_json(entity: str, rows: list[dict], session: SessionDep, actor: ActorDep,
                      dry_run: bool = Query(False)):
    """Same validation pipeline for system-to-system (API) ingestion."""
    result = await importer.import_rows(session, actor, entity, rows, dry_run=dry_run)
    await commit(session)
    return result


@meta.get("/config", response_model=s.FactoryConfigRead, dependencies=[require(Perm.PLANNING_READ)])
async def get_config(session: SessionDep):
    config = await get_factory_config(session)
    await commit(session)
    return config


@meta.patch("/config", response_model=s.FactoryConfigRead, dependencies=[require(Perm.CONFIG_WRITE)])
async def update_config(body: s.FactoryConfigUpdate, session: SessionDep, actor: ActorDep):  # type: ignore[valid-type]
    config = await get_factory_config(session)
    diff = await Repository(type(config), session).update(config, body.model_dump(exclude_unset=True))
    await audit.record(session, actor, "config.updated", "factory_config", config.id, changes=diff)
    await commit(session)
    await session.refresh(config)
    return config
