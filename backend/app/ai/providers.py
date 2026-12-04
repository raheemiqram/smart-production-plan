"""Adapters that turn one chat request into a call to the configured provider.

Each adapter uses the provider's official SDK. Adding a provider = one adapter + one enum value.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol

import anthropic
import openai

from app.core.config import settings
from app.models.enums import AIProviderKind

Role = Literal["user", "assistant"]


@dataclass(frozen=True)
class ChatMessage:
    role: Role
    content: str


@dataclass(frozen=True)
class ProviderSettings:
    kind: AIProviderKind
    model: str
    api_key: str | None
    base_url: str | None
    max_output_tokens: int


@dataclass(frozen=True)
class ChatReply:
    text: str
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None


class AIProviderError(Exception):
    """Provider failure translated to a message safe to show an end user (no keys, no raw payloads)."""

    def __init__(self, message: str, *, status: int = 502):
        super().__init__(message)
        self.status = status


class ChatAdapter(Protocol):
    async def chat(self, system: str, messages: list[ChatMessage]) -> ChatReply: ...


# Claude models that accept output_config.effort and the server-side refusal fallback.
_CLAUDE_EFFORT_PREFIXES = ("claude-opus-5", "claude-sonnet-5", "claude-haiku-5", "claude-fable-5", "claude-opus-4-8",
                           "claude-opus-4-7")
_CLAUDE_FALLBACK_PREFIXES = ("claude-opus-5", "claude-sonnet-5-5", "claude-fable-5")


class AnthropicAdapter:
    def __init__(self, cfg: ProviderSettings):
        self.cfg = cfg
        self.client = anthropic.AsyncAnthropic(api_key=cfg.api_key, base_url=cfg.base_url or None,
                                               timeout=settings.AI_REQUEST_TIMEOUT_SECONDS, max_retries=2)

    async def chat(self, system: str, messages: list[ChatMessage]) -> ChatReply:
        model = self.cfg.model
        params: dict = {
            "model": model,
            "max_tokens": min(self.cfg.max_output_tokens, settings.AI_MAX_OUTPUT_TOKENS),
            "system": system,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
        }
        if model.startswith(_CLAUDE_EFFORT_PREFIXES):
            params["output_config"] = {"effort": "low"}  # short operational answers; keeps latency and cost down
        try:
            if model.startswith(_CLAUDE_FALLBACK_PREFIXES):
                # A declined request is re-run on a fallback model inside the same call.
                response = await self.client.beta.messages.create(
                    **params, betas=["server-side-fallback-2026-07-01"], fallbacks="default")
            else:
                response = await self.client.messages.create(**params)
        except anthropic.AuthenticationError as exc:
            raise AIProviderError("The AI provider rejected the API key", status=502) from exc
        except anthropic.NotFoundError as exc:
            raise AIProviderError(f"Model '{model}' is not available for this API key", status=502) from exc
        except anthropic.RateLimitError as exc:
            raise AIProviderError("The AI provider is rate limiting requests; try again shortly", status=429) from exc
        except anthropic.APIStatusError as exc:
            raise AIProviderError(f"The AI provider returned an error ({exc.status_code})") from exc
        except anthropic.APIConnectionError as exc:
            raise AIProviderError("Could not reach the AI provider", status=504) from exc

        if response.stop_reason == "refusal":
            return ChatReply("I can't help with that request.", response.model)
        text = "".join(b.text for b in response.content if b.type == "text").strip()
        usage = response.usage
        return ChatReply(text or "(no answer)", response.model, usage.input_tokens, usage.output_tokens)


class OpenAIAdapter:
    def __init__(self, cfg: ProviderSettings):
        self.cfg = cfg
        # Compatible servers such as Ollama accept any key; the SDK still requires a value.
        self.client = openai.AsyncOpenAI(api_key=cfg.api_key or "not-required", base_url=cfg.base_url or None,
                                         timeout=settings.AI_REQUEST_TIMEOUT_SECONDS, max_retries=2)

    async def chat(self, system: str, messages: list[ChatMessage]) -> ChatReply:
        limit = min(self.cfg.max_output_tokens, settings.AI_MAX_OUTPUT_TOKENS)
        # OpenAI's newer models only accept max_completion_tokens; most compatible servers only max_tokens.
        token_arg = {"max_completion_tokens": limit} if self.cfg.kind == AIProviderKind.OPENAI else {"max_tokens": limit}
        try:
            response = await self.client.chat.completions.create(
                model=self.cfg.model,
                messages=[{"role": "system", "content": system}, *({"role": m.role, "content": m.content} for m in messages)],
                **token_arg,
            )
        except openai.AuthenticationError as exc:
            raise AIProviderError("The AI provider rejected the API key", status=502) from exc
        except openai.NotFoundError as exc:
            raise AIProviderError(f"Model '{self.cfg.model}' is not available at this endpoint", status=502) from exc
        except openai.RateLimitError as exc:
            raise AIProviderError("The AI provider is rate limiting requests; try again shortly", status=429) from exc
        except openai.APIStatusError as exc:
            raise AIProviderError(f"The AI provider returned an error ({exc.status_code})") from exc
        except openai.APIConnectionError as exc:
            raise AIProviderError("Could not reach the AI provider", status=504) from exc

        choice = response.choices[0] if response.choices else None
        text = (choice.message.content or "").strip() if choice else ""
        usage = response.usage
        return ChatReply(text or "(no answer)", response.model or self.cfg.model,
                         usage.prompt_tokens if usage else None, usage.completion_tokens if usage else None)


_ADAPTERS: dict[AIProviderKind, type[ChatAdapter]] = {
    AIProviderKind.ANTHROPIC: AnthropicAdapter,
    AIProviderKind.OPENAI: OpenAIAdapter,
    AIProviderKind.OPENAI_COMPATIBLE: OpenAIAdapter,
}


def build_adapter(cfg: ProviderSettings) -> ChatAdapter:
    return _ADAPTERS[cfg.kind](cfg)


# Sensible defaults the admin UI pre-fills; admins can type any model the provider offers.
PROVIDER_PRESETS = [
    {"kind": AIProviderKind.ANTHROPIC, "label": "Anthropic (Claude)", "model": "claude-opus-5-5", "base_url": None,
     "models": ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]},
    {"kind": AIProviderKind.OPENAI, "label": "OpenAI", "model": "", "base_url": None, "models": []},
    {"kind": AIProviderKind.OPENAI_COMPATIBLE, "label": "OpenAI-compatible (Azure, Gemini, Groq, OpenRouter, Ollama)",
     "model": "", "base_url": "http://localhost:11434/v1", "models": []},
]
