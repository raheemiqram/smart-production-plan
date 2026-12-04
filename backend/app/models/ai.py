"""AI provider configuration managed by administrators."""
from __future__ import annotations

from sqlalchemy import Boolean, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import BaseModel, pg_enum
from app.models.enums import AIProviderKind


class AIProvider(BaseModel):
    __tablename__ = "ai_providers"
    __table_args__ = (
        # at most one provider answers assistant requests at a time
        Index("uq_one_active_ai_provider", "is_active", unique=True, postgresql_where=text("is_active")),
    )

    name: Mapped[str] = mapped_column(String(100), unique=True)
    kind: Mapped[AIProviderKind] = mapped_column(pg_enum(AIProviderKind, "ai_provider_kind"))
    model: Mapped[str] = mapped_column(String(150))
    base_url: Mapped[str | None] = mapped_column(String(500))
    api_key_encrypted: Mapped[str | None] = mapped_column(Text)
    api_key_hint: Mapped[str | None] = mapped_column(String(20))
    max_output_tokens: Mapped[int] = mapped_column(Integer, default=2000)
    system_prompt: Mapped[str | None] = mapped_column(Text)   # optional organisation-specific guidance
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
