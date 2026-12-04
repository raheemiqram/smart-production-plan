"""Shared FastAPI dependencies: DB session, current user, permission guards."""
from __future__ import annotations

from typing import Annotated

import jwt
from fastapi import Depends, Query, Request
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AuthenticationError, PermissionDeniedError
from app.core.permissions import Perm, has_permission
from app.core.security import decode_token
from app.db.session import get_session
from app.models import User
from app.services.context import Actor

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_PREFIX}/auth/login/form", auto_error=False)

SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def _user_from_token(session: AsyncSession, token: str | None) -> User:
    if not token:
        raise AuthenticationError("Not authenticated")
    try:
        payload = decode_token(token, "access")
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid or expired token") from exc
    user = await session.get(User, payload["sub"])
    if user is None or not user.is_active:
        raise AuthenticationError("User inactive or not found")
    return user


async def get_current_user(session: SessionDep, token: Annotated[str | None, Depends(oauth2_scheme)]) -> User:
    return await _user_from_token(session, token)


async def get_current_user_sse(session: SessionDep, access_token: Annotated[str, Query()]) -> User:
    """EventSource cannot send headers, so the SSE stream takes the token as a query param."""
    return await _user_from_token(session, access_token)


CurrentUser = Annotated[User, Depends(get_current_user)]


def client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    return forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else None)


def get_actor(user: CurrentUser, request: Request) -> Actor:
    return Actor(id=user.id, label=user.email, role=user.role, name=user.full_name, ip=client_ip(request))


ActorDep = Annotated[Actor, Depends(get_actor)]


def require(*perms: Perm):
    """Dependency factory: the user must hold *all* listed permissions (FR1.4)."""

    async def _guard(user: CurrentUser) -> User:
        missing = [p for p in perms if not has_permission(user.role, p)]
        if missing:
            raise PermissionDeniedError(f"Missing permission: {', '.join(missing)}")
        return user

    return Depends(_guard)


def require_any(*perms: Perm):
    async def _guard(user: CurrentUser) -> User:
        if not any(has_permission(user.role, p) for p in perms):
            raise PermissionDeniedError("Not permitted")
        return user

    return Depends(_guard)


class Pagination:
    def __init__(self, limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0),
                 q: str | None = Query(None, max_length=100)) -> None:
        self.limit, self.offset, self.q = limit, offset, q


PageDep = Annotated[Pagination, Depends()]
