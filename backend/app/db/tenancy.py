"""Tenant isolation enforced at the ORM session level (defence in depth for a shared database).

* Every SELECT/UPDATE/DELETE touching a TenantMixin model is restricted to the session's organisation.
* Every new TenantMixin row gets the session's organisation, and may not be written for another one.
* A session with no organisation sees no tenant rows at all (fail closed). Code that must cross
  tenants (login lookup, platform administration, background job bootstrap) opts out explicitly
  with ``unscoped(session)``.
"""
from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from sqlalchemy import event, false
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria

from app.db.base import TenantMixin

_ORG = "organization_id"
_BYPASS = "tenant_bypass"


class TenantViolationError(RuntimeError):
    """Raised when code tries to write a row for a different (or no) organisation."""


def set_tenant(session, organization_id: UUID | None) -> None:
    """Bind a session (sync or async wrapper) to one organisation."""
    _sync(session).info[_ORG] = organization_id


def current_tenant(session) -> UUID | None:
    return _sync(session).info.get(_ORG)


@contextmanager
def unscoped(session) -> Iterator[None]:
    """Temporarily allow cross-tenant access. Keep the block as small as possible."""
    info = _sync(session).info
    previous = info.get(_BYPASS, False)
    info[_BYPASS] = True
    try:
        yield
    finally:
        info[_BYPASS] = previous


def _sync(session) -> Session:
    return getattr(session, "sync_session", session)


@event.listens_for(Session, "do_orm_execute")
def _filter_by_tenant(state: ORMExecuteState) -> None:
    if not (state.is_select or state.is_update or state.is_delete) or state.session.info.get(_BYPASS):
        return
    org = state.session.info.get(_ORG)
    criteria = (lambda cls: cls.organization_id == org) if org else (lambda cls: false())
    state.statement = state.statement.options(
        with_loader_criteria(TenantMixin, criteria, include_aliases=True)
    )


@event.listens_for(Session, "before_flush")
def _stamp_tenant(session: Session, _ctx, _instances) -> None:
    if session.info.get(_BYPASS):
        return
    org = session.info.get(_ORG)
    for obj in list(session.new) + list(session.dirty):
        if not isinstance(obj, TenantMixin):
            continue
        if obj.organization_id is None:
            if org is None and type(obj).__tenant_nullable__:
                continue  # platform-level row (platform admin, platform audit entry)
            if org is None:
                raise TenantViolationError(f"No organisation bound to the session for new {type(obj).__name__}")
            obj.organization_id = org
        elif org is not None and obj.organization_id != org:
            raise TenantViolationError(f"{type(obj).__name__} belongs to another organisation")
