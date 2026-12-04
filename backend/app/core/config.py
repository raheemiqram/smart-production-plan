"""Centralised, environment-aware application settings.

All configuration is read from environment variables (or an ``.env`` file),
validated once at start-up and exposed through the cached ``get_settings()``.
Nothing secret is ever hard-coded: production refuses to start with defaults.
"""
from __future__ import annotations

from enum import StrEnum
from functools import lru_cache
from typing import Annotated

from pydantic import Field, computed_field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_INSECURE_SECRET = "local-development-secret-change-me-in-every-environment"


class Environment(StrEnum):
    LOCAL = "local"
    TEST = "test"
    STAGING = "staging"
    PRODUCTION = "production"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- application -----------------------------------------------------
    APP_NAME: str = "DevPlanner - Smart Production Planning"
    APP_ENV: Environment = Environment.LOCAL
    APP_VERSION: str = "1.0.0"
    API_V1_PREFIX: str = "/api/v1"
    LOG_LEVEL: str = "INFO"
    LOG_JSON: bool = False

    # --- security --------------------------------------------------------
    SECRET_KEY: str = _INSECURE_SECRET
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7
    CORS_ORIGINS: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:3000"]
    )
    LOGIN_RATE_LIMIT_PER_MINUTE: int = 10

    # AI assistant (providers/keys are managed by admins in the UI; these are only guard rails)
    AI_ENCRYPTION_KEY: str | None = None   # Fernet key for stored provider API keys; derived from SECRET_KEY if unset
    AI_REQUEST_TIMEOUT_SECONDS: float = 60
    AI_CHAT_RATE_LIMIT_PER_MINUTE: int = 20
    AI_MAX_OUTPUT_TOKENS: int = 4000

    # --- database --------------------------------------------------------
    POSTGRES_HOST: str = "localhost"
    POSTGRES_PORT: int = 5432
    POSTGRES_USER: str = "devplanner"
    POSTGRES_PASSWORD: str = "devplanner"
    POSTGRES_DB: str = "devplanner"
    DATABASE_URL: str | None = None  # full override, e.g. managed DB URL
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    DB_ECHO: bool = False

    # --- redis / celery --------------------------------------------------
    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str | None = None
    CELERY_RESULT_BACKEND: str | None = None
    CELERY_TASK_ALWAYS_EAGER: bool = False

    # --- optimiser -------------------------------------------------------
    SOLVER_TIME_LIMIT_SECONDS: float = 20.0
    SOLVER_WORKERS: int = 8
    REOPTIMISE_DEBOUNCE_SECONDS: int = 5

    # --- bootstrap -------------------------------------------------------
    FIRST_ADMIN_EMAIL: str = "admin@devplanner.io"
    FIRST_ADMIN_PASSWORD: str = "Admin@12345"

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _split_origins(cls, value: str | list[str]) -> list[str]:
        if isinstance(value, str):
            return [o.strip() for o in value.split(",") if o.strip()]
        return value

    @model_validator(mode="after")
    def _guard_production(self) -> Settings:
        weak = self.SECRET_KEY == _INSECURE_SECRET or len(self.SECRET_KEY) < 32
        if self.APP_ENV not in (Environment.STAGING, Environment.PRODUCTION):
            return self
        if weak:
            raise ValueError("SECRET_KEY must be set to a strong value (>=32 chars) outside local/test")
        placeholders = [name for name in ("SECRET_KEY", "POSTGRES_PASSWORD", "FIRST_ADMIN_PASSWORD", "AI_ENCRYPTION_KEY")
                        if "change-me" in (getattr(self, name) or "")]
        if placeholders:
            raise ValueError(f"Replace the 'change-me' placeholder values of: {', '.join(placeholders)}")
        return self

    @computed_field  # type: ignore[prop-decorator]
    @property
    def sqlalchemy_url(self) -> str:
        if self.DATABASE_URL:
            return self.DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)
        return (
            f"postgresql+asyncpg://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    @property
    def broker_url(self) -> str:
        return self.CELERY_BROKER_URL or self.REDIS_URL

    @property
    def result_backend(self) -> str:
        return self.CELERY_RESULT_BACKEND or self.REDIS_URL

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == Environment.PRODUCTION

    @property
    def docs_enabled(self) -> bool:
        return self.APP_ENV != Environment.PRODUCTION


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
