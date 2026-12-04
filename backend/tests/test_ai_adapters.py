"""Provider adapters build the right SDK request and translate SDK errors (no network)."""
from __future__ import annotations

from types import SimpleNamespace

import anthropic
import httpx
import openai
import pytest

from app.ai.providers import AIProviderError, AnthropicAdapter, ChatMessage, OpenAIAdapter, ProviderSettings
from app.models.enums import AIProviderKind


def cfg(kind, model, base_url=None):
    return ProviderSettings(kind, model, "key", base_url, 2000)


def claude_response(text="hello", stop="end_turn"):
    return SimpleNamespace(stop_reason=stop, model="claude-opus-5-5",
                           content=[SimpleNamespace(type="thinking"), SimpleNamespace(type="text", text=text)],
                           usage=SimpleNamespace(input_tokens=10, output_tokens=2))


async def test_claude_request_uses_fallbacks_and_effort(monkeypatch):
    adapter = AnthropicAdapter(cfg(AIProviderKind.ANTHROPIC, "claude-opus-5-5"))
    seen = {}

    async def create(**kwargs):
        seen.update(kwargs)
        return claude_response()

    monkeypatch.setattr(adapter.client.beta.messages, "create", create)
    reply = await adapter.chat("system text", [ChatMessage("user", "hi")])
    assert reply.text == "hello" and reply.input_tokens == 10
    assert seen["fallbacks"] == "default" and seen["betas"] == ["server-side-fallback-2026-07-01"]
    assert seen["output_config"] == {"effort": "low"} and seen["system"] == "system text"
    assert "temperature" not in seen and "thinking" not in seen


async def test_older_claude_model_uses_plain_messages_api(monkeypatch):
    adapter = AnthropicAdapter(cfg(AIProviderKind.ANTHROPIC, "claude-haiku-4-5"))
    seen = {}

    async def create(**kwargs):
        seen.update(kwargs)
        return claude_response()

    monkeypatch.setattr(adapter.client.messages, "create", create)
    await adapter.chat("s", [ChatMessage("user", "hi")])
    assert "fallbacks" not in seen and "output_config" not in seen


async def test_claude_refusal_is_a_polite_answer(monkeypatch):
    adapter = AnthropicAdapter(cfg(AIProviderKind.ANTHROPIC, "claude-opus-5-5"))

    async def create(**_):
        return claude_response(text="", stop="refusal")

    monkeypatch.setattr(adapter.client.beta.messages, "create", create)
    assert (await adapter.chat("s", [ChatMessage("user", "x")])).text == "I can't help with that request."


def _status_error(module, cls, code):
    request = httpx.Request("POST", "https://api.example.com")
    return cls("boom", response=httpx.Response(code, request=request), body=None)


@pytest.mark.parametrize("exc_cls,code,status", [
    (anthropic.AuthenticationError, 401, 502),
    (anthropic.RateLimitError, 429, 429),
    (anthropic.InternalServerError, 500, 502),
])
async def test_claude_errors_are_translated(monkeypatch, exc_cls, code, status):
    adapter = AnthropicAdapter(cfg(AIProviderKind.ANTHROPIC, "claude-opus-5-5"))

    async def create(**_):
        raise _status_error(anthropic, exc_cls, code)

    monkeypatch.setattr(adapter.client.beta.messages, "create", create)
    with pytest.raises(AIProviderError) as err:
        await adapter.chat("s", [ChatMessage("user", "x")])
    assert err.value.status == status and "key" not in str(err.value).lower().replace("api key", "")


@pytest.mark.parametrize("kind,token_arg", [(AIProviderKind.OPENAI, "max_completion_tokens"),
                                            (AIProviderKind.OPENAI_COMPATIBLE, "max_tokens")])
async def test_openai_request_shape(monkeypatch, kind, token_arg):
    adapter = OpenAIAdapter(cfg(kind, "some-model", "http://localhost:11434/v1"))
    seen = {}

    async def create(**kwargs):
        seen.update(kwargs)
        return SimpleNamespace(model="some-model", usage=None,
                               choices=[SimpleNamespace(message=SimpleNamespace(content=" answer "))])

    monkeypatch.setattr(adapter.client.chat.completions, "create", create)
    reply = await adapter.chat("sys", [ChatMessage("user", "q")])
    assert reply.text == "answer"
    assert seen["messages"][0] == {"role": "system", "content": "sys"} and token_arg in seen


async def test_openai_connection_error_is_translated(monkeypatch):
    adapter = OpenAIAdapter(cfg(AIProviderKind.OPENAI, "m"))

    async def create(**_):
        raise openai.APIConnectionError(request=httpx.Request("POST", "https://api.example.com"))

    monkeypatch.setattr(adapter.client.chat.completions, "create", create)
    with pytest.raises(AIProviderError) as err:
        await adapter.chat("s", [ChatMessage("user", "x")])
    assert err.value.status == 504
