"""AI assistant: provider configuration (admins) and chat (any signed-in role with ai:use)."""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, status
from sqlalchemy import select

from app.ai.providers import PROVIDER_PRESETS, AIProviderError
from app.api.deps import ActorDep, CurrentUser, SessionDep, require
from app.core.config import settings
from app.core.events import get_redis
from app.core.exceptions import RateLimitedError
from app.core.permissions import Perm
from app.models import AIProvider
from app.schemas.ai import (
    AIProviderCreate,
    AIProviderRead,
    AIProviderUpdate,
    AIStatus,
    ChatRequest,
    ChatResponse,
    TestResult,
)
from app.services import ai, audit
from app.services.unit_of_work import commit

router = APIRouter(prefix="/ai", tags=["AI assistant"])
_manage = [require(Perm.AI_MANAGE)]


@router.get("/status", response_model=AIStatus)
async def ai_status(session: SessionDep, user: CurrentUser):
    """Lets the UI show or hide the assistant. Every signed-in user may ask."""
    provider = await ai.active_provider(session)
    return AIStatus(enabled=provider is not None, provider=provider.name if provider else None,
                    model=provider.model if provider else None)


@router.get("/presets", dependencies=_manage)
async def presets():
    return PROVIDER_PRESETS


@router.get("/providers", response_model=list[AIProviderRead], dependencies=_manage)
async def list_providers(session: SessionDep):
    return (await session.scalars(select(AIProvider).order_by(AIProvider.created_at))).all()


@router.post("/providers", response_model=AIProviderRead, status_code=status.HTTP_201_CREATED, dependencies=_manage)
async def create_provider(body: AIProviderCreate, session: SessionDep, actor: ActorDep):
    provider = await ai.create(session, actor, body)
    await commit(session)
    return provider


@router.patch("/providers/{provider_id}", response_model=AIProviderRead, dependencies=_manage)
async def update_provider(provider_id: UUID, body: AIProviderUpdate, session: SessionDep, actor: ActorDep):
    provider = await ai.update_provider(session, actor, provider_id, body)
    await commit(session)
    return provider


@router.post("/providers/{provider_id}/activate", response_model=AIProviderRead, dependencies=_manage)
async def activate_provider(provider_id: UUID, session: SessionDep, actor: ActorDep):
    provider = await ai.activate(session, actor, provider_id)
    await commit(session)
    return provider


@router.post("/disable", status_code=status.HTTP_204_NO_CONTENT, dependencies=_manage)
async def disable_assistant(session: SessionDep, actor: ActorDep):
    await ai.deactivate_all(session, actor)
    await commit(session)


@router.delete("/providers/{provider_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=_manage)
async def delete_provider(provider_id: UUID, session: SessionDep, actor: ActorDep):
    await ai.delete(session, actor, provider_id)
    await commit(session)


@router.post("/providers/{provider_id}/test", response_model=TestResult, dependencies=_manage)
async def test_provider(provider_id: UUID, session: SessionDep):
    provider = await ai.get_provider(session, provider_id)
    try:
        reply = await ai.test_connection(provider)
    except AIProviderError as exc:
        return TestResult(ok=False, message=str(exc))
    return TestResult(ok=True, message="Connected", model=reply.model)


async def _chat_rate_limit(user_id: UUID) -> None:
    key = f"devplanner:ai:{user_id}"
    try:
        redis = get_redis()
        count = await redis.incr(key)
        if count == 1:
            await redis.expire(key, 60)
    except Exception:
        return
    if count > settings.AI_CHAT_RATE_LIMIT_PER_MINUTE:
        raise RateLimitedError("Too many assistant requests; wait a minute")


@router.post("/chat", response_model=ChatResponse, dependencies=[require(Perm.AI_USE)])
async def chat(body: ChatRequest, session: SessionDep, user: CurrentUser, actor: ActorDep):
    await _chat_rate_limit(user.id)
    provider, reply = await ai.chat(session, user, body)
    # Audit usage, not content: questions may mention customers or people.
    await audit.record(session, actor, "ai.chat", "ai_provider", provider.id,
                       changes={"model": reply.model, "input_tokens": reply.input_tokens,
                                "output_tokens": reply.output_tokens})
    await commit(session)
    return ChatResponse(reply=reply.text, provider=provider.name, model=reply.model)
