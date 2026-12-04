from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status

from app.api.deps import ActorDep, PageDep, SessionDep, require
from app.core.exceptions import ConflictError
from app.core.permissions import Perm
from app.core.security import hash_password
from app.models import User
from app.models.enums import Role
from app.repositories.base import Repository
from app.schemas.auth import UserCreate, UserRead, UserUpdate
from app.schemas.common import Page
from app.services import audit
from app.services.unit_of_work import commit
from app.tenancy.provisioning import email_taken

router = APIRouter(prefix="/users", tags=["users"], dependencies=[require(Perm.USERS_MANAGE)])


@router.get("", response_model=Page[UserRead])
async def list_users(session: SessionDep, page: PageDep, role: Role | None = None, is_active: bool | None = None):
    items, total = await Repository(User, session).list(
        filters={"role": role, "is_active": is_active}, search=page.q, search_fields=("email", "full_name"),
        order_by=User.full_name, limit=page.limit, offset=page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset)


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
async def create_user(body: UserCreate, session: SessionDep, actor: ActorDep):
    if await email_taken(session, body.email):  # e-mail is the global sign-in identity
        raise ConflictError("A user with this e-mail already exists")
    user = await Repository(User, session).create(
        email=body.email.lower(), full_name=body.full_name, role=body.role, department=body.department,
        hashed_password=hash_password(body.password))
    await audit.record(session, actor, "user.created", "user", user.id, changes=body.model_dump())
    await commit(session)
    return user


@router.patch("/{user_id}", response_model=UserRead)
async def update_user(user_id: UUID, body: UserUpdate, session: SessionDep, actor: ActorDep):
    repo = Repository(User, session)
    user = await repo.get(user_id)
    values = body.model_dump(exclude_unset=True)
    if user.id == actor.id and (values.get("is_active") is False or values.get("role") not in (None, Role.ADMIN)):
        raise ConflictError("You cannot deactivate or demote your own account")
    if password := values.pop("password", None):
        values["hashed_password"] = hash_password(password)
    diff = await repo.update(user, values)
    await audit.record(session, actor, "user.updated", "user", user.id, changes=diff)
    await commit(session)
    return user
