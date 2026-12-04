from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models.enums import Industry

SLUG = r"^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])?$"


class TemplateRead(BaseModel):
    industry: Industry
    label: str
    description: str
    machines: int
    products: int
    sample_orders: int


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    slug: str | None = Field(default=None, pattern=SLUG, description="Workspace code; derived from the name if empty")
    industry: Industry = Industry.BLANK
    timezone: str = Field(default="UTC", max_length=64)
    country: str | None = Field(default=None, max_length=80)
    plan: str = Field(default="standard", max_length=30)
    sample_data: bool = True
    admin_email: EmailStr
    admin_name: str = Field(min_length=2, max_length=150)
    admin_password: str = Field(min_length=8, max_length=128)


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    timezone: str | None = Field(default=None, max_length=64)
    country: str | None = Field(default=None, max_length=80)
    plan: str | None = Field(default=None, max_length=30)
    is_active: bool | None = None


class OrganizationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    slug: str
    industry: Industry
    timezone: str
    country: str | None
    plan: str
    is_active: bool
    created_at: datetime
    users: int = 0
    active_users: int = 0
    open_orders: int = 0
    machines: int = 0
    last_activity_at: datetime | None = None


class PlatformStats(BaseModel):
    organizations: int
    active_organizations: int
    users: int
    pending_users: int
    schedules_published: int
    runs_last_7_days: int
    by_industry: dict[str, int]
