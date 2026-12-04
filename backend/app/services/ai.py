"""AI provider management (admins) and assistant chat (every role, scoped by permissions)."""
from __future__ import annotations

from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.context import SYSTEM_PROMPT, build_context
from app.ai.providers import (
    AIProviderError,
    ChatMessage,
    ChatReply,
    ProviderSettings,
    build_adapter,
)
from app.core import crypto
from app.core.exceptions import (
    AppError,
    ConflictError,
    NotFoundError,
    ValidationFailedError,
)
from app.models import AIProvider, User
from app.schemas.ai import AIProviderCreate, AIProviderUpdate, ChatRequest
from app.services import audit
from app.services.context import Actor


class AIUnavailableError(AppError):
    status_code = 503
    code = "ai_unavailable"


def _provider_error(exc: AIProviderError) -> AppError:
    err = AppError(str(exc))
    err.status_code, err.code = exc.status, "ai_provider_error"
    return err


async def get_provider(session: AsyncSession, provider_id: UUID) -> AIProvider:
    provider = await session.get(AIProvider, provider_id)
    if provider is None:
        raise NotFoundError("AI provider not found")
    return provider


async def active_provider(session: AsyncSession) -> AIProvider | None:
    return await session.scalar(select(AIProvider).where(AIProvider.is_active.is_(True)))


def _settings(provider: AIProvider) -> ProviderSettings:
    try:
        key = crypto.decrypt(provider.api_key_encrypted) if provider.api_key_encrypted else None
    except ValueError as exc:
        raise ValidationFailedError(str(exc)) from exc
    return ProviderSettings(provider.kind, provider.model, key, provider.base_url, provider.max_output_tokens)


def _set_key(provider: AIProvider, api_key: str | None) -> None:
    if api_key:
        provider.api_key_encrypted = crypto.encrypt(api_key)
        provider.api_key_hint = crypto.mask(api_key)


async def create(session: AsyncSession, actor: Actor, body: AIProviderCreate) -> AIProvider:
    data = body.model_dump(exclude={"api_key"})
    data["base_url"] = str(body.base_url) if body.base_url else None
    provider = AIProvider(**data)
    _set_key(provider, body.api_key)
    if await active_provider(session) is None:
        provider.is_active = True  # the first provider becomes the active one
    session.add(provider)
    await session.flush()
    await audit.record(session, actor, "ai_provider.created", "ai_provider", provider.id,
                       changes={**data, "api_key": "set" if body.api_key else None, "is_active": provider.is_active})
    return provider


async def update_provider(session: AsyncSession, actor: Actor, provider_id: UUID, body: AIProviderUpdate) -> AIProvider:
    provider = await get_provider(session, provider_id)
    changes = {}
    for field, value in body.model_dump(exclude_unset=True, exclude={"api_key"}).items():
        value = str(value) if field == "base_url" and value else value
        if getattr(provider, field) != value:
            changes[field] = [getattr(provider, field), value]
            setattr(provider, field, value)
    if body.api_key:
        _set_key(provider, body.api_key)
        changes["api_key"] = "changed"
    if changes:
        await audit.record(session, actor, "ai_provider.updated", "ai_provider", provider.id, changes=changes)
    return provider


async def activate(session: AsyncSession, actor: Actor, provider_id: UUID) -> AIProvider:
    provider = await get_provider(session, provider_id)
    await session.execute(update(AIProvider).where(AIProvider.id != provider.id).values(is_active=False))
    await session.flush()
    provider.is_active = True
    await audit.record(session, actor, "ai_provider.activated", "ai_provider", provider.id)
    return provider


async def deactivate_all(session: AsyncSession, actor: Actor) -> None:
    await session.execute(update(AIProvider).values(is_active=False))
    await audit.record(session, actor, "ai_provider.disabled", "ai_provider", None)


async def delete(session: AsyncSession, actor: Actor, provider_id: UUID) -> None:
    provider = await get_provider(session, provider_id)
    if provider.is_active:
        raise ConflictError("Activate another provider or disable the assistant before deleting the active one")
    await session.delete(provider)
    await audit.record(session, actor, "ai_provider.deleted", "ai_provider", provider_id, changes={"name": provider.name})


async def test_connection(provider: AIProvider) -> ChatReply:
    adapter = build_adapter(_settings(provider))
    return await adapter.chat("Reply with the single word OK.", [ChatMessage("user", "Connection test")])


async def chat(session: AsyncSession, user: User, body: ChatRequest) -> tuple[AIProvider, ChatReply]:
    provider = await active_provider(session)
    if provider is None:
        raise AIUnavailableError("The AI assistant is not configured. Ask an administrator to add a provider.")
    facts = await build_context(session, user, body.schedule_id)
    system = SYSTEM_PROMPT.format(role=user.role.value, facts=facts)
    if provider.system_prompt:
        system += f"\n\nOrganisation guidance:\n{provider.system_prompt}"
    adapter = build_adapter(_settings(provider))
    try:
        reply = await adapter.chat(system, [ChatMessage(m.role, m.content) for m in body.messages])
    except AIProviderError as exc:
        raise _provider_error(exc) from exc
    return provider, reply
