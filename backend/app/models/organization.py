"""A company (tenant) using the platform."""
from __future__ import annotations

from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import BaseModel, pg_enum
from app.models.enums import Industry


class Organization(BaseModel):
    __tablename__ = "organizations"

    name: Mapped[str] = mapped_column(String(150))
    slug: Mapped[str] = mapped_column(String(60), unique=True, index=True)
    industry: Mapped[Industry] = mapped_column(pg_enum(Industry, "industry"), default=Industry.BLANK)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    country: Mapped[str | None] = mapped_column(String(80))
    plan: Mapped[str] = mapped_column(String(30), default="standard")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
