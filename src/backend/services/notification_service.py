from datetime import datetime, timedelta, timezone

from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlmodel import Session, col, select

from backend.config import JOB_DEADLINE_REMINDER_HOURS
from backend.models import (
    Application,
    ApplicationStatus,
    Job,
    Notification,
    NotificationType,
    SavedJob,
    User,
    as_utc,
)


def create_notification(
    session: Session,
    user_id: int,
    title: str,
    message: str,
    notification_type: NotificationType = NotificationType.STATUS_UPDATE,
    reference_id: int | None = None,
    reference_type: str | None = None,
    dedupe_key: str | None = None,
) -> Notification:
    """Create a notification, reusing an existing keyed event when present.

    Trigger handlers may be retried after a network timeout.  A stable key
    makes those retries safe while the unique database index handles races
    between workers.  Unkeyed notifications retain the historical behavior.
    """
    if dedupe_key:
        existing = session.exec(
            select(Notification).where(Notification.dedupe_key == dedupe_key)
        ).first()
        if existing is not None:
            return existing

    notification = Notification(
        user_id=user_id,
        title=title,
        message=message,
        notification_type=notification_type,
        is_read=False,
        created_at=datetime.now(timezone.utc),
        reference_id=reference_id,
        reference_type=reference_type,
        dedupe_key=dedupe_key,
    )
    session.add(notification)
    return notification


def notify_status_change(
    session: Session,
    application: Application,
    job: Job,
    old_status: ApplicationStatus,
    new_status: ApplicationStatus,
    *,
    updated_by_name: str | None = None,
) -> Notification | None:
    """
    Generate a notification when an application status updates.
    Sends an INTERVIEW_INVITATION if invited to interview,
    or a generic STATUS_UPDATE otherwise.
    """
    if (
        old_status == new_status
        or application is None
        or job is None
        or application.id is None
        or application.job_id != job.id
        or application.applicant_id is None
    ):
        return None

    applicant = session.get(User, application.applicant_id)
    if applicant is None or applicant.is_recruiter:
        return None

    job_title = job.title
    company_name = job.company_name

    if new_status == ApplicationStatus.INTERVIEW:
        notification_type = NotificationType.INTERVIEW_INVITATION
        title = f"Interview Invitation: {job_title}"
        message = (
            f"Congratulations! You have been invited for an interview for the {job_title} "
            f"position at {company_name}."
        )

    else:
        notification_type = NotificationType.STATUS_UPDATE
        title = f"Application Update: {job_title}"
        message = (
            f"Your application status for {job_title} at {company_name} "
            f"has been updated to '{new_status.value}'."
        )

    if updated_by_name:
        message += f" Updated by {updated_by_name}."

    # ``updated_at`` identifies the actual transition in the API transaction.
    # The status fallback keeps direct/service retries idempotent for legacy
    # callers that do not populate that timestamp.
    transition_key = (
        application.updated_at.isoformat()
        if application.updated_at is not None
        else new_status.value
    )
    dedupe_key = (
        f"application-status:{application.id}:{transition_key}"
        if application.id is not None
        else None
    )
    return create_notification(
        session=session,
        user_id=application.applicant_id,
        title=title,
        message=message,
        notification_type=notification_type,
        reference_id=application.id,
        reference_type="application",
        dedupe_key=dedupe_key,
    )


def generate_deadline_reminders(
    session: Session,
    user_id: int | None = None,
    *,
    now: datetime | None = None,
) -> list[Notification]:
    """Check one candidate's bookmarks on read, or all bookmarks in a sweep.

    The caller owns the transaction. Both paths use beta's original UTC
    dedupe key, including for reminders issued before the sweep existed.
    """
    current = as_utc(now or datetime.now(timezone.utc))
    upper_bound = current + timedelta(hours=JOB_DEADLINE_REMINDER_HOURS)
    already_applied = (
        select(col(Application.id))
        .where(Application.job_id == Job.id, Application.applicant_id == SavedJob.user_id)
        .correlate(Job, SavedJob)
        .exists()
    )
    query = (
        select(SavedJob.user_id, col(Job.id), col(Job.deadline), Job.title, Job.company_name)
        .join(Job, SavedJob.job_id == Job.id)
        .where(Job.is_active, col(Job.deadline) > current, col(Job.deadline) <= upper_bound)
        .where(~already_applied)
        .order_by(SavedJob.user_id, SavedJob.job_id)
    )
    if user_id is not None:
        query = query.where(SavedJob.user_id == user_id)
    insert = postgres_insert if session.get_bind().dialect.name == "postgresql" else sqlite_insert

    reminders: list[Notification] = []
    for candidate_id, job_id, deadline, title, company in session.exec(query).all():
        deadline = as_utc(deadline)
        key = f"deadline-reminder:{candidate_id}:{job_id}:{deadline.isoformat()}"
        if session.exec(select(Notification.id).where(Notification.dedupe_key == key)).first():
            continue
        # Concurrent reads and sweeps can both miss the SELECT. The existing
        # unique index arbitrates the insert without rolling back other work.
        statement = (
            insert(Notification)
            .values(
                user_id=candidate_id,
                title=f"Upcoming deadline: {title}",
                message=(
                    f"The application deadline for {title} at {company} "
                    f"is {deadline.strftime('%Y-%m-%d %H:%M UTC')}."
                ),
                notification_type=NotificationType.DEADLINE_REMINDER,
                is_read=False,
                created_at=current,
                reference_id=job_id,
                reference_type="job_deadline",
                dedupe_key=key,
            )
            .on_conflict_do_nothing(index_elements=[col(Notification.dedupe_key)])
            .returning(Notification)
        )
        reminder = session.scalars(statement).one_or_none()
        if reminder is not None:
            reminders.append(reminder)

    return reminders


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
    if (
        not job.recruiter_id
        or not applicant
        or applicant.id != application.applicant_id
        or job.id != application.job_id
        or job.recruiter_id == applicant.id
    ):
        return None

    # The job owner is the notification recipient.  Job creation is already
    # restricted to recruiter accounts; relying on ownership also keeps legacy
    # rows (created before the role flag existed) working safely.
    recruiter = session.get(User, job.recruiter_id)
    if recruiter is None:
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
        dedupe_key=(
            f"application-received:{application.id}:{job.recruiter_id}"
            if application.id is not None
            else None
        ),
    )
