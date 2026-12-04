"""Symmetric encryption for secrets stored in the database (AI provider API keys)."""
from __future__ import annotations

import base64
import hashlib
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings


@lru_cache
def _fernet() -> Fernet:
    key = settings.AI_ENCRYPTION_KEY
    if not key:  # derive a stable key from SECRET_KEY so local setups work without extra config
        key = base64.urlsafe_b64encode(hashlib.sha256(f"devplanner-ai:{settings.SECRET_KEY}".encode()).digest()).decode()
    return Fernet(key.encode())


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken as exc:  # key rotated without re-entering secrets
        raise ValueError("Stored secret cannot be decrypted; re-enter the API key") from exc


def mask(value: str | None) -> str | None:
    """Show only enough to recognise a key: 'sk-a…9f2c'."""
    if not value:
        return None
    return f"{value[:4]}…{value[-4:]}" if len(value) > 10 else "••••"
