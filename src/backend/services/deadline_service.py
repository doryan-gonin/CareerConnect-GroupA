import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from os import getenv

from sqlalchemy import update
from sqlmodel import Session, col, or_

from backend.config import JOB_DEADLINE_SWEEP_INTERVAL_SECONDS
from backend.database import engine
from backend.models import Job
from backend.services.notification_service import generate_deadline_reminders

logger = logging.getLogger(__name__)


def unexpired_jobs(now: datetime | None = None):
    return or_(col(Job.deadline).is_(None), col(Job.deadline) > (now or datetime.now(timezone.utc)))


def process_job_deadlines(session: Session, *, now: datetime | None = None) -> None:
    """Archive expired jobs and check all saved jobs in a single transaction."""
    now = now or datetime.now(timezone.utc)
    # Keep the deadline predicate on the UPDATE so a concurrent extension is
    # not overwritten by a sweep that saw the previous deadline.
    session.execute(
        update(Job).where(col(Job.is_active), col(Job.deadline) <= now).values(is_active=False)
    )
    generate_deadline_reminders(session, now=now)
    session.commit()


def _sweep_once() -> None:
    with Session(engine) as session:
        process_job_deadlines(session)


async def _sweep_loop(stop: asyncio.Event) -> None:
    while not stop.is_set():
        try:
            await asyncio.to_thread(_sweep_once)
        except Exception:
            logger.exception("Could not process job deadlines; retrying at the next sweep.")
        try:
            await asyncio.wait_for(stop.wait(), timeout=max(1, JOB_DEADLINE_SWEEP_INTERVAL_SECONDS))
        except TimeoutError:
            pass


@asynccontextmanager
async def deadline_scheduler():
    if getenv("TESTING", "").lower() in ("true", "1"):
        yield
        return
    stop = asyncio.Event()
    task = asyncio.create_task(_sweep_loop(stop))
    try:
        yield
    finally:
        # Allow an in-flight database transaction to finish on shutdown.
        stop.set()
        await task
