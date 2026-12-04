"""Activity feeds show plain language, never raw action codes."""
from __future__ import annotations

import pytest

from app.models import AuditLog
from app.services.insights import describe_activity


@pytest.mark.parametrize("action,summary,changes,expected", [
    ("schedule.submit", "Plan v8: generated -> pending_approval", {}, "Plan v8 submitted for approval"),
    ("schedule.publish", "Plan v8: approved -> published", {}, "Plan v8 published"),
    ("optimisation.queued", "manual run queued", {}, "Optimisation run started"),
    ("optimisation.queued", "auto run queued", {}, "Auto re-plan started"),
    ("optimisation.finished", "Outcome: optimal", {}, "Optimisation finished (optimal)"),
    ("maintenance_windows.created", None, {"machine_id": "x"}, "Maintenance window added"),
    ("production_orders.created", None, {"code": "ORD-009"}, "Production order added: ORD-009"),
    ("machines.updated", None, {"name": ["Old", "New"]}, "Machine updated: New"),
    ("exception.reported", "Spray nozzle clogged", {}, "Exception reported: Spray nozzle clogged"),
    ("execution.item_status", "ORD-001 / Cutting", {"status": ["pending", "in_progress"]},
     "ORD-001 / Cutting marked in progress"),
    ("ai_provider.activated", None, {}, "AI provider activated"),
    ("config.updated", None, {"name": ["a", "b"]}, "Factory configuration updated"),
])
def test_describe_activity(action, summary, changes, expected):
    entry = AuditLog(action=action, summary=summary, changes=changes, actor_label="x", entity_type="x")
    assert describe_activity(entry) == expected
