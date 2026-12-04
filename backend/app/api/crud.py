"""Router factory: one generic CRUD implementation for every planning entity.

Each resource is declared once in ``endpoints/planning.py``; list/get/create/
update/delete, permission checks, audit logging and the input-changed hook
(auto re-optimisation, FR4.11) come for free.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query, status
from pydantic import BaseModel

from app.api.deps import ActorDep, PageDep, SessionDep, require
from app.core.permissions import Perm
from app.db.base import BaseModel as Entity
from app.repositories.base import Repository
from app.schemas.common import Page
from app.services import audit
from app.services.unit_of_work import after_commit, commit


@dataclass(frozen=True)
class Resource:
    path: str
    model: type[Entity]
    create: type[BaseModel]
    read: type[BaseModel]
    update: type[BaseModel]
    label: str
    search_fields: Sequence[str] = ("code", "name")
    filter_fields: Sequence[str] = ()
    order_by: Sequence[str] = ("code",)
    read_perm: Perm = Perm.PLANNING_READ
    write_perm: Perm = Perm.PLANNING_WRITE
    affects_plan: bool = True  # changes trigger re-validation / re-optimisation
    extra: dict[str, Any] = field(default_factory=dict)


def _on_input_changed(resource: Resource, verb: str):
    """After-commit callback: ask for a (debounced) re-optimisation."""
    from app.workers.jobs import request_auto_reoptimise, spawn

    reason = f"{resource.label} {verb}"
    return lambda: spawn(request_auto_reoptimise(reason))


def build_crud_router(res: Resource) -> APIRouter:
    router = APIRouter(prefix=f"/{res.path}", tags=[res.label])
    entity = res.model.__tablename__

    def repo(session) -> Repository:
        return Repository(res.model, session)

    async def _changed(session, verb: str) -> None:
        if res.affects_plan:
            after_commit(session, _on_input_changed(res, verb))
        await commit(session)

    @router.get("", response_model=Page[res.read], dependencies=[require(res.read_perm)])
    async def list_items(session: SessionDep, page: PageDep, filter_by: str | None = Query(None, alias="filter",
                         description="field:value, e.g. machine_type:cutting")):
        filters = {}
        if filter_by and ":" in filter_by:
            key, value = filter_by.split(":", 1)
            if key in res.filter_fields:
                filters[key] = value
        order = [getattr(res.model, f) for f in res.order_by]
        items, total = await repo(session).list(filters=filters, search=page.q, search_fields=res.search_fields,
                                                order_by=order, limit=page.limit, offset=page.offset)
        return Page(items=items, total=total, limit=page.limit, offset=page.offset)

    @router.get("/{item_id}", response_model=res.read, dependencies=[require(res.read_perm)])
    async def get_item(item_id: UUID, session: SessionDep):
        return await repo(session).get(item_id)

    @router.post("", response_model=res.read, status_code=status.HTTP_201_CREATED,
                 dependencies=[require(res.write_perm)])
    async def create_item(body: res.create, session: SessionDep, actor: ActorDep):  # type: ignore[valid-type]
        obj = await repo(session).create(**body.model_dump())
        await audit.record(session, actor, f"{entity}.created", entity, obj.id, changes=body.model_dump())
        await _changed(session, "created")
        return obj

    @router.patch("/{item_id}", response_model=res.read, dependencies=[require(res.write_perm)])
    async def update_item(item_id: UUID, body: res.update, session: SessionDep, actor: ActorDep):  # type: ignore[valid-type]
        r = repo(session)
        obj = await r.get(item_id)
        diff = await r.update(obj, body.model_dump(exclude_unset=True))
        if diff:
            await audit.record(session, actor, f"{entity}.updated", entity, obj.id, changes=diff)
            await _changed(session, "updated")
        await session.refresh(obj)
        return obj

    @router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[require(res.write_perm)])
    async def delete_item(item_id: UUID, session: SessionDep, actor: ActorDep) -> None:
        r = repo(session)
        obj = await r.get(item_id)
        await r.delete(obj)
        await audit.record(session, actor, f"{entity}.deleted", entity, item_id)
        await _changed(session, "deleted")

    return router
