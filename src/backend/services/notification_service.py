from datetime import datetime, timezone
from sqlmodel import Session
from backend.models import (
    Notification,
    NotificationType,
    Application,
    Job,
    SavedJob,
    ApplicationStatus,
    User,
)

# Store the exact timestamp in a versioned job-reference namespace. The API
# still exposes these notifications as ordinary job references.
DEADLINE_REFERENCE_PREFIX = "job:deadline-reminder:v1:"


def deadline_reminder_reference(deadline: datetime) -> str:
    return f"{DEADLINE_REFERENCE_PREFIX}{deadline.astimezone(timezone.utc).isoformat()}"


def public_reference_type(notification: Notification) -> str | None:
    reference = notification.reference_type
    if reference and reference.startswith(DEADLINE_REFERENCE_PREFIX):
        return "job"
    return reference


def create_notification(
    session: Session,
    user_id: int,
    title: str,
    message: str,
    notification_type: NotificationType = NotificationType.STATUS_UPDATE,
    reference_id: int | None = None,
    reference_type: str | None = None,
 ) -> Notification:
    """Create a new notification for a specific user."""
    notification = Notification(
        user_id=user_id,
        title=title,
        message=message,
        notification_type=notification_type,
        is_read=False,
        created_at=datetime.now(timezone.utc),
        reference_id=reference_id,
        reference_type=reference_type,
    )
    session.add(notification)
    return notification


def notify_status_change(
    session: Session,
    application: Application,
    job: Job,
    old_status: ApplicationStatus,
    new_status: ApplicationStatus,
    updated_by_name: str | None = None,
 ) -> Notification | None:
    """
    Generate a notification when an application status updates.
    Sends an INTERVIEW_INVITATION if invited to interview,
    or a generic STATUS_UPDATE otherwise.
    """
    if old_status == new_status:
        return None

    job_title = job.title if job else "your applied position" # Shouldn't happen
    company_name = job.company_name if job else "the company" 
    by_suffix = f" by {updated_by_name}" if updated_by_name else ""

    if new_status == ApplicationStatus.INTERVIEW:
        notification_type = NotificationType.INTERVIEW_INVITATION
        title = f"Interview Invitation: {job_title}"
        message = (
            f"Congratulations! You have been invited for an interview for the {job_title} "
            f"position at {company_name}{by_suffix}."
        )
        
    else:
        notification_type = NotificationType.STATUS_UPDATE
        title = f"Application Update: {job_title}"
        message = (
            f"Your application status for {job_title} at {company_name} "
            f"has been updated to '{new_status.value}'{by_suffix}."
        )

    return create_notification(
        session=session,
        user_id=application.applicant_id,
        title=title,
        message=message,
        notification_type=notification_type,
        reference_id=application.id,
        reference_type="application",
    )

# Only used for recruiter accounts (flag set in "users" DB)
def notify_new_application_received(
    session: Session,
    job: Job,
    application: Application,
    applicant: User,
) -> Notification | None:
    """
    Generate a notification for a recruiter when a new candidate applies to their job posting.
    """
    if not job.recruiter_id or job.recruiter_id == applicant.id:
        return None

    job_title = job.title if job.title else "your job posting"
    return create_notification(
        session=session,
        user_id=job.recruiter_id,
        title=f"New Application: {job_title}",
        message=f"A new candidate has submitted an application for '{job_title}'.",
        notification_type=NotificationType.APPLICATION_RECEIVED,
        reference_id=application.id,
        reference_type="application",
    )


def notify_job_deadline_approaching(
    session: Session,
    saved_job: SavedJob,
    job: Job,
) -> Notification:
    """
    Generate a notification for a user who saved a job whose deadline is approaching.
    Marks `saved_job.deadline_notified_for` so duplicate reminders are not sent for
    the same deadline.
    """
    if job.deadline is None:
        raise ValueError("A deadline reminder requires a deadline")
    deadline_utc = (
        job.deadline.replace(tzinfo=timezone.utc)
        if job.deadline.tzinfo is None
        else job.deadline.astimezone(timezone.utc)
    )
    deadline_text = deadline_utc.strftime("%Y-%m-%d %H:%M UTC")
    message = (
        f"Your saved job '{job.title}' at {job.company_name} has an application "
        f"deadline on {deadline_text}."
    )

    notification = create_notification(
        session=session,
        user_id=saved_job.user_id,
        title=f"Deadline Approaching: {job.title}",
        message=message,
        notification_type=NotificationType.DEADLINE_APPROACHING,
        reference_id=job.id,
        reference_type=deadline_reminder_reference(deadline_utc),
    )
    saved_job.deadline_notified_for = deadline_utc
    session.add(saved_job)
    return notification


