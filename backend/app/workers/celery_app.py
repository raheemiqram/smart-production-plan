"""Celery application (Redis broker). Start with: celery -A app.workers.celery_app worker"""
from celery import Celery

from app.core.config import settings
from app.core.logging import configure_logging

configure_logging()

celery_app = Celery("devplanner", broker=settings.broker_url, backend=settings.result_backend,
                    include=["app.workers.tasks"])
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    timezone="UTC",
    task_acks_late=True,               # re-deliver if a worker dies mid-run (NFR3.2)
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,      # long CPU-bound solver tasks: fair dispatch
    task_time_limit=int(settings.SOLVER_TIME_LIMIT_SECONDS * 10 + 120),
    result_expires=3600,
    broker_connection_retry_on_startup=True,
)
