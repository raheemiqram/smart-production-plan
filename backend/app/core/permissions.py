"""Role -> permission matrix (SRS 5.8). The single place to change access rules."""
from __future__ import annotations

from enum import StrEnum

from app.models.enums import Role


class Perm(StrEnum):
    USERS_MANAGE = "users:manage"
    CONFIG_WRITE = "config:write"
    PLANNING_READ = "planning:read"
    PLANNING_WRITE = "planning:write"
    RUNS_CREATE = "runs:create"
    RUNS_READ = "runs:read"
    SCENARIOS_WRITE = "scenarios:write"
    SCENARIOS_READ = "scenarios:read"
    SCHEDULES_READ = "schedules:read"          # all versions / candidates
    SCHEDULES_PUBLISHED = "schedules:published"  # current baseline only
    SCHEDULES_SUBMIT = "schedules:submit"
    SCHEDULES_DECIDE = "schedules:decide"
    SCHEDULES_PUBLISH = "schedules:publish"
    EXECUTION_UPDATE = "execution:update"
    EXCEPTIONS_REPORT = "exceptions:report"
    EXCEPTIONS_READ = "exceptions:read"
    EXCEPTIONS_RESOLVE = "exceptions:resolve"
    AUDIT_READ_ALL = "audit:read_all"
    AUDIT_READ_OWN = "audit:read_own"
    AI_MANAGE = "ai:manage"   # configure AI providers and keys
    AI_USE = "ai:use"         # chat with the assistant (answers are scoped to the caller's own permissions)
    PLATFORM_MANAGE = "platform:manage"  # SaaS operator: create/suspend companies, view usage


_P = Perm
ROLE_PERMISSIONS: dict[Role, frozenset[Perm]] = {
    # Platform admins run the SaaS. They manage companies but cannot open any company's planning data.
    Role.PLATFORM_ADMIN: frozenset({_P.PLATFORM_MANAGE}),
    Role.ADMIN: frozenset({
        _P.USERS_MANAGE, _P.CONFIG_WRITE, _P.PLANNING_READ, _P.SCHEDULES_PUBLISHED, _P.RUNS_READ,
        _P.AUDIT_READ_ALL, _P.AI_MANAGE, _P.AI_USE,
    }),
    Role.PLANNER: frozenset({
        _P.PLANNING_READ, _P.PLANNING_WRITE, _P.RUNS_CREATE, _P.RUNS_READ, _P.SCENARIOS_WRITE,
        _P.SCENARIOS_READ, _P.SCHEDULES_READ, _P.SCHEDULES_PUBLISHED, _P.SCHEDULES_SUBMIT,
        _P.EXCEPTIONS_REPORT, _P.EXCEPTIONS_READ, _P.EXCEPTIONS_RESOLVE, _P.AUDIT_READ_OWN, _P.AI_USE,
    }),
    Role.MANAGER: frozenset({
        _P.PLANNING_READ, _P.RUNS_READ, _P.SCENARIOS_READ, _P.SCHEDULES_READ, _P.SCHEDULES_PUBLISHED,
        _P.SCHEDULES_DECIDE, _P.SCHEDULES_PUBLISH, _P.EXCEPTIONS_REPORT, _P.EXCEPTIONS_READ,
        _P.EXCEPTIONS_RESOLVE, _P.AUDIT_READ_ALL, _P.AI_USE,
    }),
    Role.SUPERVISOR: frozenset({
        _P.PLANNING_READ, _P.SCHEDULES_PUBLISHED, _P.EXECUTION_UPDATE, _P.EXCEPTIONS_REPORT,
        _P.EXCEPTIONS_READ, _P.AUDIT_READ_OWN, _P.AI_USE,
    }),
}


def has_permission(role: Role, perm: Perm) -> bool:
    return perm in ROLE_PERMISSIONS.get(role, frozenset())


def permissions_for(role: Role) -> list[str]:
    return sorted(p.value for p in ROLE_PERMISSIONS.get(role, frozenset()))
