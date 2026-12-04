"""Optional AI assistant: admin-managed providers, encrypted keys, permission-scoped answers."""
from __future__ import annotations

import json
import re
from typing import ClassVar

import pytest

from app.ai.providers import AIProviderError, ChatReply
from app.core import crypto
from app.services import ai as ai_service

CLAUDE = {"name": "Claude", "kind": "anthropic", "model": "claude-opus-5-5", "api_key": "sk-ant-test-1234567890abcd"}


class FakeAdapter:
    calls: ClassVar[list[dict]] = []
    fail: ClassVar[AIProviderError | None] = None

    def __init__(self, cfg):
        self.cfg = cfg

    async def chat(self, system, messages):
        if FakeAdapter.fail:
            raise FakeAdapter.fail
        FakeAdapter.calls.append({"system": system, "messages": messages, "api_key": self.cfg.api_key})
        return ChatReply("ORD-1001 finishes on time.", self.cfg.model, 120, 12)


@pytest.fixture(autouse=True)
def fake_provider(monkeypatch):
    FakeAdapter.calls, FakeAdapter.fail = [], None
    monkeypatch.setattr(ai_service, "build_adapter", FakeAdapter)


def facts(system_prompt: str) -> dict:
    return json.loads(re.search(r"<factory_data>\n(.*)\n</factory_data>", system_prompt, re.S).group(1))


def test_crypto_round_trip_and_mask():
    token = crypto.encrypt("secret-key-value")
    assert token != "secret-key-value" and crypto.decrypt(token) == "secret-key-value"
    assert crypto.mask("sk-ant-test-1234567890abcd") == "sk-a…abcd"


async def test_assistant_hidden_until_configured(client, as_):
    assert (await client.get("/ai/status", headers=await as_("supervisor"))).json() == {
        "enabled": False, "provider": None, "model": None}
    res = await client.post("/ai/chat", json={"messages": [{"role": "user", "content": "hi"}]},
                            headers=await as_("planner"))
    assert res.status_code == 503


async def test_admin_manages_providers_and_key_is_never_returned(client, as_):
    admin = await as_("admin")
    created = await client.post("/ai/providers", json=CLAUDE, headers=admin)
    assert created.status_code == 201
    body = created.json()
    assert body["is_active"] is True and body["api_key_hint"] == "sk-a…abcd"
    assert "api_key" not in body and CLAUDE["api_key"] not in created.text
    listed = await client.get("/ai/providers", headers=admin)
    assert CLAUDE["api_key"] not in listed.text

    # second provider does not steal the active slot until activated
    local = {"name": "Local Llama", "kind": "openai_compatible", "model": "llama3.1",
             "base_url": "http://localhost:11434/v1"}
    second = (await client.post("/ai/providers", json=local, headers=admin)).json()
    assert second["is_active"] is False
    await client.post(f"/ai/providers/{second['id']}/activate", headers=admin)
    providers = {p["name"]: p["is_active"] for p in (await client.get("/ai/providers", headers=admin)).json()}
    assert providers == {"Claude": False, "Local Llama": True}
    # the active provider cannot be deleted
    assert (await client.delete(f"/ai/providers/{second['id']}", headers=admin)).status_code == 409
    assert (await client.delete(f"/ai/providers/{body['id']}", headers=admin)).status_code == 204
    # audit records the change without the key
    audit = (await client.get("/audit", params={"q": "ai_provider", "limit": 50}, headers=admin)).text
    assert "ai_provider.created" in audit and CLAUDE["api_key"] not in audit


@pytest.mark.parametrize("payload", [
    {"name": "x", "kind": "anthropic", "model": "claude-opus-5-5"},                 # missing key
    {"name": "y", "kind": "openai_compatible", "model": "m", "api_key": "k"},      # missing base_url
    {"name": "z", "kind": "gemini", "model": "m", "api_key": "k"},                 # unknown kind
])
async def test_provider_validation(client, as_, payload):
    assert (await client.post("/ai/providers", json=payload, headers=await as_("admin"))).status_code == 422


async def test_key_update_replaces_stored_key(client, as_):
    admin = await as_("admin")
    provider = (await client.post("/ai/providers", json=CLAUDE, headers=admin)).json()
    updated = await client.patch(f"/ai/providers/{provider['id']}", json={"api_key": "sk-new-key-0000000099"},
                                 headers=admin)
    assert updated.json()["api_key_hint"] == "sk-n…0099"
    await client.post("/ai/chat", json={"messages": [{"role": "user", "content": "hi"}]}, headers=admin)
    assert FakeAdapter.calls[-1]["api_key"] == "sk-new-key-0000000099"


async def test_chat_context_is_scoped_to_the_callers_role(client, as_):
    from tests.conftest import run_and_wait
    await client.post("/ai/providers", json=CLAUDE, headers=await as_("admin"))
    planner = await as_("planner")
    run = await run_and_wait(client, planner)
    detail = (await client.get(f"/schedules/{run['schedule_id']}", headers=planner)).json()
    await client.post(f"/schedules/{detail['id']}/submit", json={"lock_version": detail["lock_version"]}, headers=planner)

    question = {"messages": [{"role": "user", "content": "Which orders are late?"}]}
    res = await client.post("/ai/chat", json=question, headers=await as_("manager"))
    assert res.status_code == 200 and res.json() == {"reply": "ORD-1001 finishes on time.", "provider": "Claude",
                                                     "model": "claude-opus-5-5"}
    manager_facts = facts(FakeAdapter.calls[-1]["system"])
    assert manager_facts["user"]["role"] == "manager" and len(manager_facts["pending_approvals"]) == 1

    await client.post("/ai/chat", json=question, headers=await as_("supervisor"))
    supervisor_facts = facts(FakeAdapter.calls[-1]["system"])
    assert "pending_approvals" not in supervisor_facts  # supervisors cannot see candidates in the UI either
    assert "open_orders" in supervisor_facts

    # usage is audited, the question text is not
    audit = (await client.get("/audit", params={"q": "ai.chat", "limit": 50}, headers=await as_("manager"))).text
    assert "ai.chat" in audit and "Which orders are late" not in audit


async def test_provider_errors_are_reported_cleanly(client, as_):
    await client.post("/ai/providers", json=CLAUDE, headers=await as_("admin"))
    FakeAdapter.fail = AIProviderError("The AI provider rejected the API key", status=502)
    res = await client.post("/ai/chat", json={"messages": [{"role": "user", "content": "hi"}]},
                            headers=await as_("planner"))
    assert res.status_code == 502 and res.json()["error"]["message"] == "The AI provider rejected the API key"


async def test_connection_test_endpoint(client, as_):
    admin = await as_("admin")
    provider = (await client.post("/ai/providers", json=CLAUDE, headers=admin)).json()
    ok = (await client.post(f"/ai/providers/{provider['id']}/test", headers=admin)).json()
    assert ok == {"ok": True, "message": "Connected", "model": "claude-opus-5-5"}
    FakeAdapter.fail = AIProviderError("Could not reach the AI provider", status=504)
    bad = (await client.post(f"/ai/providers/{provider['id']}/test", headers=admin)).json()
    assert bad["ok"] is False and "reach" in bad["message"]


async def test_chat_request_validation(client, as_):
    await client.post("/ai/providers", json=CLAUDE, headers=await as_("admin"))
    planner = await as_("planner")
    ends_with_assistant = {"messages": [{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}]}
    assert (await client.post("/ai/chat", json=ends_with_assistant, headers=planner)).status_code == 422
    assert (await client.post("/ai/chat", json={"messages": []}, headers=planner)).status_code == 422


async def test_disable_hides_assistant(client, as_):
    admin = await as_("admin")
    await client.post("/ai/providers", json=CLAUDE, headers=admin)
    assert (await client.post("/ai/disable", headers=admin)).status_code == 204
    assert (await client.get("/ai/status", headers=await as_("planner"))).json()["enabled"] is False
