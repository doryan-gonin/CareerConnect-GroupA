import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import ColumnElement
from sqlmodel import Session, col, or_, select

from backend.config import (
    JOB_DEADLINE_REMINDER_HOURS,
    JOB_DEADLINE_SWEEP_INTERVAL_SECONDS,
)
from backend.database import engine
from backend.models import Application, Job, SavedJob
from backend.services.notification_service import notify_job_deadline_approaching

logger = logging.getLogger(__name__)


def utc_now() -> datetime:
    """Return the current timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def utc_now_naive() -> datetime:
    """Return the current UTC timestamp without tzinfo for SQL comparisons."""
    return utc_now().replace(tzinfo=None)


def as_utc(value: datetime) -> datetime:
    """Interpret naive datetimes as UTC and normalize aware datetimes to UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def normalize_deadline(value: datetime | None) -> datetime | None:
    """Normalize an optional deadline to naive UTC for consistent DB storage."""
    if value is None:
        return None
    return as_utc(value).replace(tzinfo=None)


def is_job_expired(job: Job, now: datetime | None = None) -> bool:
    """Return True if the job has a deadline that is at or before `now`."""
    if job.deadline is None:
        return False
    reference = as_utc(now) if now is not None else utc_now()
    return as_utc(job.deadline) <= reference


def active_deadline_filter(now: datetime | None = None) -> ColumnElement[bool]:
    """SQL predicate matching jobs that either have no deadline or have not yet expired."""
    cutoff = normalize_deadline(now) if now is not None else utc_now_naive()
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
    reference_naive = reference_utc.replace(tzinfo=None)
    hours = JOB_DEADLINE_REMINDER_HOURS if reminder_hours is None else reminder_hours

    expired_jobs = session.exec(
        select(Job).where(
            Job.is_active == True,
            col(Job.deadline).is_not(None),
            col(Job.deadline) <= reference_naive,
        )
    ).all()

    archived_count = 0
    for job in expired_jobs:
        job.is_active = False
        session.add(job)
        archived_count += 1

    notified_count = 0
    if hours > 0:
        window_end_naive = (reference_utc + timedelta(hours=hours)).replace(tzinfo=None)
        approaching_rows = session.exec(
            select(SavedJob, Job)
            .join(Job, Job.id == SavedJob.job_id)
            .where(
                Job.is_active == True,
                col(Job.deadline).is_not(None),
                col(Job.deadline) > reference_naive,
                col(Job.deadline) <= window_end_naive,
            )
        ).all()

        if approaching_rows:
            job_ids = {job.id for _, job in approaching_rows if job.id is not None}
            applied_pairs = set(
                session.exec(
                    select(Application.job_id, Application.applicant_id).where(
                        col(Application.job_id).in_(job_ids)
                    )
                ).all()
            )

            for saved_job, job in approaching_rows:
                if (job.id, saved_job.user_id) in applied_pairs:
                    continue
                if (
                    saved_job.deadline_notified_for is not None
                    and job.deadline is not None
                    and as_utc(saved_job.deadline_notified_for) == as_utc(job.deadline)
                ):
                    continue
                notify_job_deadline_approaching(session=session, saved_job=saved_job, job=job)
                notified_count += 1

    if archived_count > 0 or notified_count > 0:
        session.commit()

    return {"archived": archived_count, "notified": notified_count}


def run_deadline_sweep_once() -> dict[str, int]:
    """Run one deadline sweep using a fresh database session."""
    with Session(engine) as session:
        return process_job_deadlines(session)


async def deadline_sweep_loop(
    interval_seconds: int | None = None,
) -> None:
    """Periodically archive expired jobs and send approaching-deadline notifications."""
    interval = max(
        1,
        JOB_DEADLINE_SWEEP_INTERVAL_SECONDS
        if interval_seconds is None
        else interval_seconds,
    )
    while True:
        try:
            await asyncio.to_thread(run_deadline_sweep_once)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Error while processing job deadlines.")
        await asyncio.sleep(interval)
