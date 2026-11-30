from datetime import datetime, timezone
from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, col, select

from backend.database import get_session
from backend.dependencies import get_current_applicant, get_current_recruiter, get_current_user
from backend.models import (
    Application,
    ApplicationDetailResponse,
    ApplicationResponse,
    ApplicationStatus,
    ApplicationStatusUpdate,
    Job,
    Profile,
    Resume,
    User,
)
from backend.services.notification_service import notify_status_change
from backend.services.recruiter_profile_service import (
    application_attribution,
    attributed_recruiter_id,
    get_recruiter_profiles,
    recruiter_display_name,
)

router = APIRouter(tags=["Applications"])


def _application_detail(
    application: Application, job: Job, resume: Resume | None, updater: Profile | None
) -> ApplicationDetailResponse:
    return ApplicationDetailResponse.model_validate(
        {
            **application.model_dump(),
            **application_attribution(
                attributed_recruiter_id(application), updater, job.company_name
            ),
            "resume_name": resume.file_name if resume else None,
            "job_title": job.title,
            "company_name": job.company_name,
            "location": job.location,
            "category": job.category,
            "job_type": job.job_type,
            "job_schedule": job.job_schedule,
        }
    )


@router.get("/me", response_model=List[ApplicationDetailResponse])
def list_my_applications(
    session: Annotated[Session, Depends(get_session)],
    current_user: Annotated[User, Depends(get_current_applicant)],
    status_filter: ApplicationStatus | None = Query(
        default=None,
        alias="status",
        description="Filter by status (Applied, Under Review, Interview, Offered, Rejected)",
    ),
):
    """
    List all applications submitted by the logged-in candidate with full job metadata.
    Sorted by application date descending.
    """
    statement = (
        select(Application, Job, Resume)
        .join(Job, Application.job_id == Job.id)
        .outerjoin(
            Resume,
            (Application.resume_id == Resume.id) & (Application.applicant_id == Resume.user_id),
        )
        .where(Application.applicant_id == current_user.id)
    )

    if status_filter:
        statement = statement.where(Application.status == status_filter)

    statement = statement.order_by(col(Application.applied_at).desc())
    results = session.exec(statement).all()

    profiles = get_recruiter_profiles(
        session,
        {
            recruiter_id
            for app, _, _ in results
            if (recruiter_id := attributed_recruiter_id(app)) is not None
        },
    )
    return [
        _application_detail(app, job, resume, profiles.get(attributed_recruiter_id(app)))
        for app, job, resume in results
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
    if resume and resume.user_id != application.applicant_id:
        resume = None
    updater_id = attributed_recruiter_id(application)
    profiles = get_recruiter_profiles(session, {updater_id} if updater_id is not None else set())
    return _application_detail(application, job, resume, profiles.get(updater_id))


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
    application = session.get(Application, application_id, with_for_update=True)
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
    if old_status != payload.status:
        application.status = payload.status
        application.updated_at = datetime.now(timezone.utc)
        application.attributed_at = application.updated_at
        application.updated_by_id = current_user.id
        session.add(application)
        notify_status_change(
            session=session,
            application=application,
            job=job,
            old_status=old_status,
            new_status=payload.status,
            updated_by_name=recruiter_display_name(current_user.profile),
        )

    updater_id = attributed_recruiter_id(application)
    profiles = get_recruiter_profiles(session, {updater_id} if updater_id is not None else set())
    response = ApplicationResponse.model_validate(
        {
            **application.model_dump(),
            **application_attribution(updater_id, profiles.get(updater_id), job.company_name),
            "message": f"Application status updated to '{application.status.value}'.",
        }
    )
    session.commit()
    return response
