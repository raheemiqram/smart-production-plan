from __future__ import annotations

from datetime import UTC, datetime

import jwt
from fastapi import APIRouter, Depends, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func, select

from app.api.deps import CurrentUser, SessionDep, client_ip
from app.core.config import settings
from app.core.events import get_redis
from app.core.exceptions import (
    AuthenticationError,
    ConflictError,
    RateLimitedError,
    ValidationFailedError,
)
from app.core.permissions import permissions_for
from app.core.security import create_token, decode_token, hash_password, verify_password
from app.models import User
from app.models.enums import Role
from app.schemas.auth import (
    ForgotPasswordRequest,
    LoginRequest,
    Me,
    ProfileUpdate,
    RefreshRequest,
    RegisterRequest,
    TokenPair,
    UserRead,
)
from app.schemas.common import Message
from app.services import audit, notifications
from app.services.context import Actor
from app.services.unit_of_work import commit

router = APIRouter(prefix="/auth", tags=["auth"])


async def _rate_limit(ip: str | None, email: str) -> None:
    """Fixed-window login throttle per IP+email (NFR1.6). Fails open if Redis is down."""
    key = f"devplanner:login:{ip}:{email.lower()}"
    try:
        redis = get_redis()
        attempts = await redis.incr(key)
        if attempts == 1:
            await redis.expire(key, 60)
    except Exception:
        return
    if attempts > settings.LOGIN_RATE_LIMIT_PER_MINUTE:
        raise RateLimitedError("Too many login attempts; wait a minute and try again")


async def _login(session, request: Request, email: str, password: str) -> TokenPair:
    ip = client_ip(request)
    await _rate_limit(ip, email)
    user = await session.scalar(select(User).where(func.lower(User.email) == email.lower()))
    if user is None or not verify_password(password, user.hashed_password):
        await audit.record(session, Actor(None, email, ip=ip), "auth.login_failed", "user", None)
        await commit(session)
        raise AuthenticationError("Incorrect email or password")
    if not user.is_active:
        raise AuthenticationError("Your account is pending administrator approval or has been deactivated")
    user.last_login_at = datetime.now(UTC)
    await audit.record(session, Actor(user.id, user.email, user.role, user.full_name, ip), "auth.login", "user", user.id)
    await commit(session)
    return TokenPair(access_token=create_token(user.id, "access", {"role": user.role.value}),
                     refresh_token=create_token(user.id, "refresh"))


@router.post("/login", response_model=TokenPair)
async def login(body: LoginRequest, request: Request, session: SessionDep):
    return await _login(session, request, body.email, body.password)


@router.post("/login/form", response_model=TokenPair, include_in_schema=False)
async def login_form(request: Request, session: SessionDep, form: OAuth2PasswordRequestForm = Depends()):
    """OAuth2 password flow used by the Swagger 'Authorize' button."""
    return await _login(session, request, form.username, form.password)


@router.post("/refresh", response_model=TokenPair)
async def refresh(body: RefreshRequest, session: SessionDep):
    try:
        payload = decode_token(body.refresh_token, "refresh")
    except jwt.PyJWTError as exc:
        raise AuthenticationError("Invalid refresh token") from exc
    user = await session.get(User, payload["sub"])
    if user is None or not user.is_active:
        raise AuthenticationError("User inactive or not found")
    return TokenPair(access_token=create_token(user.id, "access", {"role": user.role.value}),
                     refresh_token=create_token(user.id, "refresh"))


@router.post("/logout", status_code=204)
async def logout(user: CurrentUser, request: Request, session: SessionDep) -> None:
    """Stateless JWT: the client discards its tokens; the event is audited (FR1.2)."""
    await audit.record(session, Actor(user.id, user.email, user.role, user.full_name, client_ip(request)),
                       "auth.logout", "user", user.id)
    await commit(session)


@router.get("/me", response_model=Me)
async def me(user: CurrentUser):
    return Me(**UserRead.model_validate(user).model_dump(), permissions=permissions_for(user.role))


@router.post("/register", response_model=Message, status_code=202)
async def register(body: RegisterRequest, request: Request, session: SessionDep):
    """Request access: creates an INACTIVE account; administrators approve and assign the role."""
    await _rate_limit(client_ip(request), body.email)
    if await session.scalar(select(User).where(func.lower(User.email) == body.email.lower())):
        raise ConflictError("An account with this e-mail already exists")
    role = Role.SUPERVISOR if body.requested_role == Role.ADMIN else body.requested_role  # never self-grant admin
    user = User(email=body.email.lower(), full_name=body.full_name, role=role, is_active=False,
                organization=body.organization,
                hashed_password=hash_password(body.password))
    session.add(user)
    await session.flush()
    await audit.record(session, Actor(None, body.email, ip=client_ip(request)), "auth.registered", "user", user.id,
                       changes={"requested_role": role, "organization": body.organization})
    await notifications.notify(session, type="user.requested", title="New access request",
                               message=f"{body.full_name} ({body.email}) requested {role.value} access.",
                               link="/users?status=pending", roles=[Role.ADMIN])
    await commit(session)
    return Message(message="Request received. An administrator will review your access.")


@router.post("/forgot-password", response_model=Message, status_code=202)
async def forgot_password(body: ForgotPasswordRequest, request: Request, session: SessionDep):
    """No e-mail service is in scope: administrators are notified to reset the password.

    The response is identical whether or not the account exists (no user enumeration).
    """
    await _rate_limit(client_ip(request), body.email)
    user = await session.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    if user is not None:
        await notifications.notify(session, type="user.password_reset", title="Password reset requested",
                                   message=f"{user.full_name} ({user.email}) asked for a password reset.",
                                   link=f"/users?q={user.email}", roles=[Role.ADMIN])
        await audit.record(session, Actor(user.id, user.email, ip=client_ip(request)), "auth.reset_requested",
                           "user", user.id)
        await commit(session)
    return Message(message="If the account exists, an administrator has been asked to reset the password.")


@router.patch("/me", response_model=Me)
async def update_profile(body: ProfileUpdate, user: CurrentUser, request: Request, session: SessionDep):
    changes = {}
    if body.full_name and body.full_name != user.full_name:
        changes["full_name"] = [user.full_name, body.full_name]
        user.full_name = body.full_name
    if body.new_password:
        if not body.current_password or not verify_password(body.current_password, user.hashed_password):
            raise ValidationFailedError("Current password is incorrect")
        user.hashed_password = hash_password(body.new_password)
        changes["password"] = "changed"
    if changes:
        await audit.record(session, Actor(user.id, user.email, user.role, user.full_name, client_ip(request)),
                           "user.profile_updated", "user", user.id, changes=changes)
        await commit(session)
    return Me(**UserRead.model_validate(user).model_dump(), permissions=permissions_for(user.role))
