"""Who/where is acting: passed to every service call for authorisation & audit."""
from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from app.models.enums import Role


@dataclass(frozen=True, slots=True)
class Actor:
    id: UUID | None
    label: str  # e-mail, or "system:<process>"
    role: Role | None = None
    name: str = ""
    ip: str | None = None

    @classmethod
    def system(cls, process: str) -> Actor:
        return cls(id=None, label=f"system:{process}", name=f"System ({process})")
