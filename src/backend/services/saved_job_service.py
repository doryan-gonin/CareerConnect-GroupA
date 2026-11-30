"""Shared bookmark storage for the two saved-job APIs."""

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import contains_eager
from sqlmodel import Session, col, select

from backend.models import Job, SavedJob


def list_bookmarks(session: Session, user_id: int):
    return session.exec(
        select(SavedJob)
        .join(Job, SavedJob.job_id == Job.id)
        .options(contains_eager(SavedJob.job))
        .where(SavedJob.user_id == user_id)
        .order_by(col(SavedJob.saved_at).desc(), col(SavedJob.id).desc())
    ).all()


def _find_bookmark(session: Session, user_id: int, job_id: int) -> SavedJob | None:
    return session.exec(
        select(SavedJob).where(SavedJob.user_id == user_id, SavedJob.job_id == job_id)
    ).first()


def save_bookmark(session: Session, user_id: int, job_id: int) -> tuple[SavedJob, bool] | None:
    """Return the bookmark and whether it was newly created."""
    job = session.get(Job, job_id)
    if not job or not job.is_open():
        return None

    saved = _find_bookmark(session, user_id, job_id)
    if saved is not None:
        return saved, False

    saved = SavedJob(user_id=user_id, job_id=job_id)
    session.add(saved)
    try:
        session.commit()
    except IntegrityError:
        # A concurrent save may have won the race to insert this bookmark.
        session.rollback()
        existing = _find_bookmark(session, user_id, job_id)
        if existing is None:
            raise
        return existing, False
    session.refresh(saved)
    return saved, True


def remove_bookmark(session: Session, user_id: int, job_id: int) -> bool:
    saved = _find_bookmark(session, user_id, job_id)
    if saved is None:
        return False
    session.delete(saved)
    session.commit()
    return True
