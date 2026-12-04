"""Background tasks. Each task runs its coroutine on a fresh event loop."""
from __future__ import annotations

import asyncio
import logging
from uuid import UUID

from app.workers import jobs
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(name="optimisation.run", bind=True, max_retries=2, default_retry_delay=10)
def run_optimisation(self, run_id: str) -> str:
    try:
        return asyncio.run(jobs.run_optimisation(UUID(run_id)))
    except ConnectionError as exc:  # transient infra failure -> retry
        raise self.retry(exc=exc) from exc


@celery_app.task(name="optimisation.auto_reoptimise")
def auto_reoptimise(organization_id: str, reason: str) -> str | None:
    return asyncio.run(jobs.auto_reoptimise(UUID(organization_id), reason))
