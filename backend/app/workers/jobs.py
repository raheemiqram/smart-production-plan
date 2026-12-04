"""Async job bodies shared by Celery tasks and the inline (no-worker) dispatcher."""
from __future__ import annotations

import asyncio
import logging
from uuid import UUID

from sqlalchemy import select

from app.core.config import settings
from app.core.events import get_redis
from app.core.exceptions import ValidationFailedError
from app.db.session import worker_session
from app.db.tenancy import current_tenant, set_tenant, unscoped
from app.models import OptimisationRun
from app.models.enums import Role
from app.services import notifications, optimisation
from app.services.context import Actor
from app.services.planning import get_factory_config
from app.services.unit_of_work import after_commit, commit

logger = logging.getLogger(__name__)
_DEBOUNCE_KEY = "devplanner:auto-reoptimise:{org}"


async def run_optimisation(run_id: UUID) -> str:
    async with worker_session() as session:
        with unscoped(session):  # bootstrap: find which company the run belongs to
            org_id = await session.scalar(select(OptimisationRun.organization_id).where(OptimisationRun.id == run_id))
        if org_id is None:
            logger.error("Run %s not found", run_id)
            return "missing"
        set_tenant(session, org_id)
        try:
            run = await optimisation.execute_run(session, run_id)
        except Exception as exc:  # last-resort guard: never leave a run stuck in QUEUED/RUNNING
            logger.exception("Run %s crashed outside the solver", run_id)
            await session.rollback()
            run = await optimisation.mark_failed(session, run_id, f"Worker error: {exc}")
        return str(run.status)


async def auto_reoptimise(organization_id: UUID, reason: str) -> str | None:
    """Create and execute a re-optimisation after a company's planning inputs changed."""
    async with worker_session() as session:
        set_tenant(session, organization_id)
        if not (await get_factory_config(session)).auto_reoptimise or await optimisation.has_active_run(session):
            return None
        actor = Actor.system("auto-reoptimise")
        try:
            run = await optimisation.create_run(session, actor, trigger="auto",
                                                name=f"Auto re-plan ({reason})"[:150])
        except ValidationFailedError as exc:
            await notifications.notify(session, type="run.blocked", title="Re-optimisation blocked",
                                       message=f"Inputs changed ({reason}) but data is invalid: {exc.message}",
                                       link="/planning/validation", roles=[Role.PLANNER])
            await commit(session)
            return None
        await commit(session)
        run = await optimisation.execute_run(session, run.id)
        return str(run.id)


# ----------------------------------------------------------------- dispatch
_background: set[asyncio.Task] = set()


def spawn(coro) -> None:
    """Run a coroutine in the background, keeping a strong reference until done."""
    task = asyncio.get_running_loop().create_task(coro)
    _background.add(task)
    task.add_done_callback(_background.discard)


def dispatch_run(run_id: UUID) -> None:
    """Queue a run on Celery, or run it in-process when no worker is used (eager mode)."""
    if settings.CELERY_TASK_ALWAYS_EAGER:
        spawn(run_optimisation(run_id))
        return
    from app.workers.tasks import run_optimisation as task

    task.delay(str(run_id))


def schedule_reoptimise(session, reason: str) -> None:
    """After the current transaction commits, ask for a (debounced) re-plan of this session's company."""
    organization_id = current_tenant(session)
    if organization_id is not None:
        after_commit(session, lambda: spawn(request_auto_reoptimise(organization_id, reason)))


async def request_auto_reoptimise(organization_id: UUID, reason: str) -> None:
    """Debounced per company: bursts of edits within the window collapse into one re-plan."""
    try:
        key = _DEBOUNCE_KEY.format(org=organization_id)
        if not await get_redis().set(key, "1", nx=True, ex=settings.REOPTIMISE_DEBOUNCE_SECONDS):
            return
    except Exception:
        logger.warning("Debounce unavailable; dispatching re-optimisation directly")
    if settings.CELERY_TASK_ALWAYS_EAGER:
        async def _delayed() -> None:
            await asyncio.sleep(settings.REOPTIMISE_DEBOUNCE_SECONDS)
            await auto_reoptimise(organization_id, reason)

        spawn(_delayed())
        return
    from app.workers.tasks import auto_reoptimise as task

    task.apply_async(args=[str(organization_id), reason], countdown=settings.REOPTIMISE_DEBOUNCE_SECONDS)
