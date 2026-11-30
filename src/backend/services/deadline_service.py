from datetime import datetime, timezone

from sqlalchemy import ColumnElement
from sqlmodel import col, or_

from backend.models import Job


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
