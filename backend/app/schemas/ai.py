from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, HttpUrl, model_validator

from app.models.enums import AIProviderKind
from app.schemas.common import EntityRead


class AIProviderBase(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    kind: AIProviderKind
    model: str = Field(min_length=1, max_length=150)
    base_url: HttpUrl | None = None
    max_output_tokens: int = Field(2000, ge=100, le=16000)
    system_prompt: str | None = Field(default=None, max_length=4000)


class AIProviderCreate(AIProviderBase):
    api_key: str | None = Field(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def _requirements(self):
        if self.kind == AIProviderKind.OPENAI_COMPATIBLE and not self.base_url:
            raise ValueError("base_url is required for an OpenAI-compatible provider")
        if self.kind != AIProviderKind.OPENAI_COMPATIBLE and not self.api_key:
            raise ValueError("api_key is required for this provider")
        return self


class AIProviderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=100)
    model: str | None = Field(default=None, min_length=1, max_length=150)
    base_url: HttpUrl | None = None
    max_output_tokens: int | None = Field(default=None, ge=100, le=16000)
    system_prompt: str | None = Field(default=None, max_length=4000)
    api_key: str | None = Field(default=None, min_length=1, max_length=500)  # omit to keep the stored key


class AIProviderRead(EntityRead):
    name: str
    kind: AIProviderKind
    model: str
    base_url: str | None
    max_output_tokens: int
    system_prompt: str | None
    is_active: bool
    api_key_hint: str | None   # never the key itself


class AIStatus(BaseModel):
    enabled: bool
    provider: str | None = None
    model: str | None = None


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class ChatRequest(BaseModel):
    messages: list[ChatTurn] = Field(min_length=1, max_length=20)
    schedule_id: UUID | None = None

    @model_validator(mode="after")
    def _ends_with_user(self):
        if self.messages[-1].role != "user":
            raise ValueError("the last message must be from the user")
        return self


class ChatResponse(BaseModel):
    reply: str
    provider: str
    model: str


class TestResult(BaseModel):
    ok: bool
    message: str
    model: str | None = None
