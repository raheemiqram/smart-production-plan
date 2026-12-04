from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field

from app.models.enums import Role
from app.schemas.common import EntityRead


def _company_role(role: Role) -> Role:
    if role == Role.PLATFORM_ADMIN:
        raise ValueError("platform_admin is not a company role")
    return role


def _requestable_role(role: Role) -> Role:
    if role in (Role.PLATFORM_ADMIN, Role.ADMIN):
        raise ValueError("administrator access is granted by an existing administrator, not requested")
    return role


CompanyRole = Annotated[Role, AfterValidator(_company_role)]
RequestableRole = Annotated[Role, AfterValidator(_requestable_role)]


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class UserBase(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=150)
    role: Role


class UserCreate(UserBase):
    role: CompanyRole
    password: str = Field(min_length=8, max_length=128)
    department: str | None = Field(default=None, max_length=150)


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=150)
    role: CompanyRole | None = None
    is_active: bool | None = None
    department: str | None = Field(default=None, max_length=150)
    password: str | None = Field(default=None, min_length=8, max_length=128)


class UserRead(EntityRead, UserBase):
    is_active: bool
    organization_id: UUID | None = None
    department: str | None = None
    last_login_at: datetime | None = None


class OrganizationRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str
    industry: str
    timezone: str


class Me(UserRead):
    permissions: list[str]
    organization: OrganizationRef | None = None


class UserRef(BaseModel):
    id: UUID
    full_name: str


class RegisterRequest(BaseModel):
    """Self-service access request; the account stays inactive until an admin approves."""

    full_name: str = Field(min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    company_code: str = Field(min_length=2, max_length=60, description="Workspace code given by your company")
    department: str | None = Field(default=None, max_length=150)
    requested_role: RequestableRole = Role.SUPERVISOR


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=150)
    current_password: str | None = None
    new_password: str | None = Field(default=None, min_length=8, max_length=128)
