from datetime import datetime, timezone
from typing import Annotated, List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, select, col

from backend.database import get_session
from backend.models import (
    User,
    Job,
    Resume,
    Application,
    ApplicationStatus,
    ApplicationResponse,
    ApplicationDetailResponse,
    ApplicationStatusUpdate,
)
from backend.dependencies import get_current_user, get_current_applicant, get_current_recruiter
from backend.routers.profiles import get_recruiter_attribution_map
from backend.services.notification_service import notify_status_change

router = APIRouter(tags=["Applications"])


def _build_application_detail(
    app_record: Application,
    job_record: Job,
    resume_record: Resume | None,
    attribution_map: dict[int, dict[str, str | None]],
) -> ApplicationDetailResponse:
    updater = (
        attribution_map.get(app_record.updated_by_id, {})
        if app_record.updated_by_id is not None
        else {}
    )
    return ApplicationDetailResponse(
        id=app_record.id,
        job_id=app_record.job_id,
        applicant_id=app_record.applicant_id,
        resume_id=app_record.resume_id,
        resume_name=resume_record.file_name if resume_record else None,
        cover_letter=app_record.cover_letter,
        links=app_record.links,
        languages=app_record.languages,
        education=app_record.education,
        experience=app_record.experience,
        status=app_record.status,
        applied_at=app_record.applied_at,
        updated_at=app_record.updated_at,
        updated_by_id=app_record.updated_by_id,
        updated_by_name=updater.get("name"),
        updated_by_company=updater.get("company") or (job_record.company_name if app_record.updated_by_id is not None else None),
        updated_by_title=updater.get("title"),
        job_title=job_record.title,
        company_name=job_record.company_name,
        location=job_record.location,
        category=job_record.category,
        job_type=job_record.job_type,
        job_schedule=job_record.job_schedule,
    )


@router.get("/me", response_model=List[ApplicationDetailResponse])
def list_my_applications(
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
    status_filter: ApplicationStatus | None = Query(default=None, alias="status", description="Filter by status (Applied, Under Review, Interview, Offered, Rejected)"),
):
    """
    List all applications submitted by the logged-in candidate with full job metadata.
    Sorted by application date descending.
    """
    statement = (
        select(Application, Job, Resume)
        .join(Job, Application.job_id == Job.id)
        .outerjoin(Resume, Application.resume_id == Resume.id)
        .where(Application.applicant_id == current_user.id)
    )

    if status_filter:
        statement = statement.where(Application.status == status_filter)

    statement = statement.order_by(col(Application.applied_at).desc())
    results = session.exec(statement).all()

    updater_ids = {
        app_record.updated_by_id
        for app_record, _, _ in results
        if app_record.updated_by_id is not None
    }
    attribution_map = get_recruiter_attribution_map(session, updater_ids)

    return [
        _build_application_detail(app_record, job_record, resume_record, attribution_map)
        for app_record, job_record, resume_record in results
    ]


@router.get("/{application_id}", response_model=ApplicationDetailResponse)
def get_application(
    application_id: int,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_user)],
):
    """
    Retrieve details of a single application.
    Accessible only to the applicant who submitted it or the recruiter who owns the job posting.
    """
    application = session.get(Application, application_id)
    if not application:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Application not found.",
        )

    job = session.get(Job, application.job_id)
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Associated job posting not found.",
        )

    # Authorization check
    if application.applicant_id != current_user.id and job.recruiter_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to view this application.",
        )

    resume = session.get(Resume, application.resume_id) if application.resume_id else None
    updater_ids = {application.updated_by_id} if application.updated_by_id is not None else set()
    attribution_map = get_recruiter_attribution_map(session, updater_ids)

    return _build_application_detail(application, job, resume, attribution_map)


@router.delete("/{application_id}", status_code=status.HTTP_200_OK)
def withdraw_application(
    application_id: int,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
):
    """
    Withdraw a submitted job application.
    Accessible only to the job seeker who created the application.
    """
    application = session.get(Application, application_id)
    if not application:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Application not found.",
        )

    if application.applicant_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to withdraw this application.",
        )

    session.delete(application)
    session.commit()
    return {"message": "Application withdrawn successfully."}


@router.patch("/{application_id}/status", response_model=ApplicationResponse)
def update_application_status(
    application_id: int,
    payload: ApplicationStatusUpdate,
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_recruiter)],
):
    """
    Update the status of an application (e.g. Applied -> Under Review -> Interview -> Offered / Rejected).
    Restricted to the recruiter who posted the job.
    """
    application = session.get(Application, application_id)
    if not application:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Application not found.",
        )

    job = session.get(Job, application.job_id)
    if not job or job.recruiter_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to update status for this application.",
        )

    old_status = application.status
    application.status = payload.status
    application.updated_at = datetime.now(timezone.utc)
    application.updated_by_id = current_user.id
    session.add(application)

    attribution_map = get_recruiter_attribution_map(session, {current_user.id})
    updater = attribution_map.get(current_user.id, {})
    updater_name = updater.get("name")
    updater_company = updater.get("company") or job.company_name
    updater_title = updater.get("title")

    if old_status != payload.status:
        notify_status_change(
            session=session,
            application=application,
            job=job,
            old_status=old_status,
            new_status=payload.status,
            updated_by_name=updater_name,
        )

    session.commit()
    session.refresh(application)

    return ApplicationResponse(
        id=application.id,
        job_id=application.job_id,
        applicant_id=application.applicant_id,
        resume_id=application.resume_id,
        cover_letter=application.cover_letter,
        links=application.links,
        languages=application.languages,
        education=application.education,
        experience=application.experience,
        status=application.status,
        applied_at=application.applied_at,
        updated_at=application.updated_at,
        updated_by_id=application.updated_by_id,
        updated_by_name=updater_name,
        updated_by_company=updater_company,
        updated_by_title=updater_title,
        message=f"Application status updated to '{application.status.value}'.",
    )
