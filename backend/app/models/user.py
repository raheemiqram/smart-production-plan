from datetime import datetime

from sqlalchemy import Boolean, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import BaseModel, TenantMixin, pg_enum
from app.models.enums import Role


class User(TenantMixin, BaseModel):
    """E-mail is the global sign-in identity; each user belongs to one company (none for platform admins)."""

    __tablename__ = "users"
    __tenant_nullable__ = True

    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(150))
    hashed_password: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(pg_enum(Role, "user_role"), index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    department: Mapped[str | None] = mapped_column(String(150))  # free text, e.g. 'Assembly unit'
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
