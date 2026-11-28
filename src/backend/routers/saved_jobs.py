from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select

from backend.database import get_session
from backend.dependencies import get_current_applicant
from backend.models import SavedJob, SavedJobListResponse, SavedJobResponse, User
from backend.services.saved_job_service import list_bookmarks, remove_bookmark, save_bookmark

router = APIRouter(tags=["Saved Jobs"])


@router.get("", response_model=SavedJobListResponse)
def list_saved_jobs(
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
):
    """
    Return every job the current user has saved, most recently saved first.
    Jobs that were closed after being saved are still returned (with is_active=False)
    so the user can see what happened to them and remove them.
    """
    saved = list_bookmarks(session, current_user.id)
    return SavedJobListResponse(total=len(saved), saved_jobs=saved)


@router.get("/ids", response_model=List[int])
def list_saved_job_ids(
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
):
    """Return only the IDs of saved jobs, so the UI can mark bookmarked postings cheaply."""
    return session.exec(select(SavedJob.job_id).where(SavedJob.user_id == current_user.id)).all()


@router.post("/{job_id}", response_model=SavedJobResponse, status_code=status.HTTP_201_CREATED)
def save_job(
    job_id: int,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
):
    """Bookmark an active job posting for the current user."""
    result = save_bookmark(session, current_user.id, job_id)
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job posting not found.",
        )

    saved, created = result
    if not created:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Job is already saved.",
        )
    return saved


@router.delete("/{job_id}", status_code=status.HTTP_200_OK)
def unsave_job(
    job_id: int,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
):
    """Remove a job from the current user's saved list."""
    if not remove_bookmark(session, current_user.id, job_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job is not in your saved list.",
        )
    return {"message": "Job removed from saved list."}
