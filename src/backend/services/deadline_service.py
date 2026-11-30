import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from sqlalchemy import ColumnElement, text, update
from sqlmodel import Session, and_, col, or_, select

from backend.config import (
    JOB_DEADLINE_REMINDER_HOURS,
    JOB_DEADLINE_SWEEP_INTERVAL_SECONDS,
)
from backend.database import engine
from backend.models import Application, Job, Notification, NotificationType, SavedJob
from backend.services.notification_service import (
    DEADLINE_REFERENCE_PREFIX,
    deadline_reminder_reference,
    notify_job_deadline_approaching,
)

logger = logging.getLogger(__name__)


def utc_now() -> datetime:
    """Return the current timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def as_utc(value: datetime) -> datetime:
    """Interpret naive datetimes as UTC and normalize aware datetimes to UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def normalize_deadline(value: datetime | None) -> datetime | None:
    """Normalize an optional deadline to timezone-aware UTC for consistent DB storage."""
    if value is None:
        return None
    return as_utc(value)


def is_job_expired(job: Job, now: datetime | None = None) -> bool:
    """Return True if the job has a deadline that is at or before `now`."""
    if job.deadline is None:
        return False
    reference = as_utc(now) if now is not None else utc_now()
    return as_utc(job.deadline) <= reference


def active_deadline_filter(now: datetime | None = None) -> ColumnElement[bool]:
    """SQL predicate matching jobs that either have no deadline or have not yet expired."""
    cutoff = as_utc(now) if now is not None else utc_now()
    return or_(col(Job.deadline).is_(None), col(Job.deadline) > cutoff)


def process_job_deadlines(
    session: Session,
    now: datetime | None = None,
    reminder_hours: int | None = None,
) -> dict[str, int]:
    """
    Archive jobs past their deadline and notify saved-job users whose deadlines are approaching.

    Users who have already applied to a saved job are skipped for deadline reminders.
    """
    reference_utc = as_utc(now) if now is not None else utc_now()
    hours = JOB_DEADLINE_REMINDER_HOURS if reminder_hours is None else reminder_hours

    postgres = session.get_bind().dialect.name == "postgresql"
    if postgres:
        # Bound contention with API writers and serialize sweeps across workers
        # without requiring another service, table, or database grant.
        session.exec(text("SET LOCAL lock_timeout = '2s'"))
        session.exec(text("SET LOCAL statement_timeout = '5s'"))
        if not session.exec(text("SELECT pg_try_advisory_xact_lock(677114, 1)")).scalar_one():
            return {"archived": 0, "notified": 0}

    # An atomic update rechecks the deadline if a concurrent edit wins the row.
    archived_count = session.exec(
        update(Job)
        .where(Job.is_active == True, col(Job.deadline) <= reference_utc)
        .values(is_active=False)
    ).rowcount

    notified_count = 0
    if hours > 0:
        window_end = reference_utc + timedelta(hours=hours)
        approaching = (
            select(SavedJob, Job)
            .join(Job, Job.id == SavedJob.job_id)
            .where(
                Job.is_active == True,
                col(Job.deadline) > reference_utc,
                col(Job.deadline) <= window_end,
                col(SavedJob.deadline_notified_for).is_distinct_from(Job.deadline),
            )
        )
        if postgres:
            # Keep the deadline and saved row stable. The job lock also orders
            # the sweep against an application insert's foreign-key lock.
            approaching = approaching.with_for_update(of=(SavedJob, Job))
        approaching_rows = session.exec(approaching).all()
        if approaching_rows:
            # At PostgreSQL's default READ COMMITTED this is a new snapshot,
            # including applications that committed while we waited for locks.
            job_ids = {job.id for _, job in approaching_rows}
            applied_pairs = set(session.exec(
                select(Application.job_id, Application.applicant_id).where(
                    col(Application.job_id).in_(job_ids)
                )
            ).all())
            retained = set(session.exec(
                select(Notification.reference_id, Notification.user_id, Notification.reference_type)
                .join(SavedJob, and_(
                    SavedJob.job_id == Notification.reference_id,
                    SavedJob.user_id == Notification.user_id,
                ))
                .where(
                    col(SavedJob.job_id).in_(job_ids),
                    col(Notification.reference_type).startswith(DEADLINE_REFERENCE_PREFIX),
                    # The rollback preserves the reference but converts its type.
                    col(Notification.notification_type).in_(
                        (NotificationType.DEADLINE_APPROACHING, NotificationType.SYSTEM)
                    ),
                )
            ).all())
            for saved_job, job in approaching_rows:
                if (job.id, saved_job.user_id) in applied_pairs:
                    continue
                deadline = as_utc(job.deadline)
                if (job.id, saved_job.user_id, deadline_reminder_reference(deadline)) in retained:
                    # Resaving lost the marker; restore it from the retained reminder.
                    saved_job.deadline_notified_for = deadline
                else:
                    notify_job_deadline_approaching(session=session, saved_job=saved_job, job=job)
                    notified_count += 1

    session.commit()

    return {"archived": archived_count, "notified": notified_count}


def run_deadline_sweep_once() -> dict[str, int]:
    """Run one deadline sweep using a fresh database session."""
    with Session(engine) as session:
        return process_job_deadlines(session)


async def deadline_sweep_loop(stop: asyncio.Event, interval_seconds: int) -> None:
    """Run immediately, then retry at the configured interval until shutdown."""
    while not stop.is_set():
        try:
            await asyncio.to_thread(run_deadline_sweep_once)
        except Exception:
            logger.exception("Error while processing job deadlines; will retry.")
        try:
            await asyncio.wait_for(stop.wait(), timeout=max(1, interval_seconds))
        except TimeoutError:
            pass


@asynccontextmanager
async def deadline_scheduler(*, enabled: bool):
    """Own the background task without cancelling an in-flight database thread."""
    if not enabled:
        yield
        return
    stop = asyncio.Event()
    task = asyncio.create_task(deadline_sweep_loop(stop, JOB_DEADLINE_SWEEP_INTERVAL_SECONDS))
    try:
        yield
    finally:
        stop.set()
        await task
