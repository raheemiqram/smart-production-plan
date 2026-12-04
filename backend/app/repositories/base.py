"""Generic async repository: one implementation of CRUD/list/search for all entities."""
from __future__ import annotations

from collections.abc import Sequence
from typing import Any, Generic, TypeVar
from uuid import UUID

from sqlalchemy import Select, String, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundError
from app.db.base import BaseModel

M = TypeVar("M", bound=BaseModel)


class Repository(Generic[M]):
    def __init__(self, model: type[M], session: AsyncSession) -> None:
        self.model = model
        self.session = session

    # --- reads -----------------------------------------------------------
    async def get(self, obj_id: UUID) -> M:
        obj = await self.session.get(self.model, obj_id)
        if obj is None:
            raise NotFoundError(f"{self.model.__name__} {obj_id} not found")
        return obj

    def _filtered(
        self,
        stmt: Select,
        *,
        filters: dict[str, Any] | None = None,
        search: str | None = None,
        search_fields: Sequence[str] = (),
    ) -> Select:
        for field, value in (filters or {}).items():
            if value is not None:
                stmt = stmt.where(getattr(self.model, field) == value)
        if search and search_fields:
            pattern = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(*(cast(getattr(self.model, f), String).ilike(pattern) for f in search_fields))
            )
        return stmt

    async def list(
        self,
        *,
        filters: dict[str, Any] | None = None,
        search: str | None = None,
        search_fields: Sequence[str] = (),
        order_by: Any = None,
        limit: int = 50,
        offset: int = 0,
        base: Select | None = None,
    ) -> tuple[list[M], int]:
        stmt = self._filtered(base if base is not None else select(self.model),
                              filters=filters, search=search, search_fields=search_fields)
        total = await self.session.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
        if order_by is None:  # never test SQL expressions for truthiness
            order_by = [self.model.created_at.desc()]
        elif not isinstance(order_by, (list, tuple)):
            order_by = [order_by]
        stmt = stmt.order_by(*order_by)
        rows = (await self.session.scalars(stmt.limit(limit).offset(offset))).unique().all()
        return list(rows), int(total or 0)

    async def all(self, *conditions: Any) -> list[M]:
        return list((await self.session.scalars(select(self.model).where(*conditions))).unique().all())

    async def get_by(self, **kwargs: Any) -> M | None:
        return await self.session.scalar(select(self.model).filter_by(**kwargs))

    # --- writes ----------------------------------------------------------
    async def create(self, **values: Any) -> M:
        obj = self.model(**values)
        self.session.add(obj)
        await self.session.flush()
        return obj

    async def update(self, obj: M, values: dict[str, Any]) -> dict[str, Any]:
        """Apply ``values`` and return a {field: [old, new]} diff for auditing."""
        diff: dict[str, Any] = {}
        for key, new in values.items():
            old = getattr(obj, key)
            if old != new:
                diff[key] = [old, new]
                setattr(obj, key, new)
        await self.session.flush()
        return diff

    async def delete(self, obj: M) -> None:
        await self.session.delete(obj)
        await self.session.flush()
