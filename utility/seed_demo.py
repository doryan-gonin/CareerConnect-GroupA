"""Insert only CareerConnect's synthetic demo fixtures; never reset application data.

Read an environment-specific credentials JSON object on stdin. Run explicitly as
an operator, not at app startup. Do not use the legacy seed-reset on live data.
"""

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bcrypt
from sqlmodel import Session, select

# The source checkout and the release image can both resolve backend imports.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from backend.config import UPLOAD_DIR
from backend.database import engine
from backend.models import (
    Application,
    ApplicationStatus,
    FluencyLevel,
    InterviewRole,
    InterviewSession,
    InterviewSessionMessage,
    Job,
    JobSchedule,
    JobSuggestion,
    JobType,
    JobViewLog,
    LinkType,
    Notification,
    NotificationType,
    Profile,
    ProfileEducation,
    ProfileExperience,
    ProfileLanguage,
    ProfileLink,
    Resume,
    SavedJob,
    SearchLog,
    User,
)

PREFIX = "[DEMO] "
COMPANY = "CareerConnect Demo — fictional employer"
JOBS = (
    ("Frontend Developer", "Software Engineering", "Montreal, QC", 72000),
    ("Backend Developer", "Software Engineering", "Toronto, ON", 90000),
    ("Product Designer", "Design", "Montreal, QC", 78000),
    ("Data Analyst", "Data Science & AI", "Remote", 85000),
    ("Support Specialist", "Technical Support", "Vancouver, BC", 56000),
    ("QA Engineer", "Software Engineering", "Ottawa, ON", 74000),
)


def synthetic_pdf() -> bytes:
    stream = (
        b"BT /F1 12 Tf 50 720 Td (Synthetic resume - React, TypeScript, Python and testing.) Tj ET"
    )
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream",
    ]
    result = b"%PDF-1.4\n"
    offsets = []
    for index, item in enumerate(objects, 1):
        offsets.append(len(result))
        result += f"{index} 0 obj\n".encode() + item + b"\nendobj\n"
    xref = len(result)
    result += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    result += b"".join(f"{offset:010} 00000 n \n".encode() for offset in offsets)
    return (
        result
        + f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )


def account(session: Session, environment: str, role: str, credentials: dict) -> User:
    email = f"cc-demo-{environment}-{role}@example.com"
    password = credentials[role + "Password"].encode()
    if not 24 <= len(password) <= 72:
        raise ValueError("Each fixture account needs a unique random password (24–72 bytes).")
    recruiter = role == "recruiter"
    existing = session.exec(select(User).where(User.email_address == email)).one_or_none()
    if existing:
        if existing.is_recruiter != recruiter or not bcrypt.checkpw(
            password, existing.password_hash.encode()
        ):
            raise ValueError(
                "Existing fixture account does not match supplied credentials and role."
            )
        return existing
    user = User(
        email_address=email,
        password_hash=bcrypt.hashpw(password, bcrypt.gensalt()).decode(),
        is_recruiter=recruiter,
    )
    session.add(user)
    session.flush()
    return user


def seed(environment: str, credentials: dict) -> dict:
    if credentials["candidatePassword"] == credentials["recruiterPassword"]:
        raise ValueError("Use different passwords for candidate and recruiter.")
    now = datetime.now(timezone.utc)
    created_file = None
    try:
        with Session(engine) as session, session.begin():
            candidate = account(session, environment, "candidate", credentials)
            recruiter = account(session, environment, "recruiter", credentials)
            jobs = session.exec(select(Job).where(Job.recruiter_id == recruiter.id)).all()
            if jobs:
                by_title = {job.title: job for job in jobs if job.company_name == COMPANY}
                if any(PREFIX + title not in by_title for title, _, _, _ in JOBS):
                    raise ValueError("The fixture catalog is incomplete; refusing to overwrite it.")
                return {"created": False, "jobs": len(JOBS)}

            profile = Profile(user_id=candidate.id, first_name="Demo", last_name="Candidate")
            session.add_all(
                [profile, Profile(user_id=recruiter.id, first_name="Demo", last_name="Recruiter")]
            )
            session.flush()
            session.add_all(
                [
                    ProfileLink(
                        profile_id=profile.id,
                        link_type=LinkType.PERSONAL_WEBSITE,
                        url="https://example.com",
                    ),
                    ProfileLanguage(
                        profile_id=profile.id, language="French", fluency_level=FluencyLevel.FLUENT
                    ),
                    ProfileEducation(
                        profile_id=profile.id, institution="Demo Academy", degree="Diploma"
                    ),
                    ProfileExperience(
                        profile_id=profile.id, company_name=COMPANY, job_title="QA Intern"
                    ),
                ]
            )
            jobs = []
            for i, (title, category, location, salary) in enumerate(JOBS):
                job = Job(
                    recruiter_id=recruiter.id,
                    title=PREFIX + title,
                    description="Fictional posting for demonstration and automated tests. Not a real vacancy.\n\nPractice skills: React, Python and testing.",
                    company_name=COMPANY,
                    category=category,
                    location=location,
                    salary_min=salary,
                    salary_max=salary + 15000,
                    min_hours_per_week=20 if i == 4 else 35,
                    max_hours_per_week=25 if i == 4 else 40,
                    job_type=JobType.CONTRACT if i == 4 else JobType.PERMANENT,
                    job_schedule=JobSchedule.PART_TIME if i == 4 else JobSchedule.FULL_TIME,
                    posted_at=now - timedelta(days=i),
                    is_active=i != 5,
                )
                # Deadline reminders are shipped on beta, not main.
                if i == 1 and "deadline" in Job.model_fields:
                    job.deadline = now + timedelta(days=2)
                jobs.append(job)
                session.add(job)
            session.flush()

            path = UPLOAD_DIR / f"careerconnect-demo-{environment}.pdf"
            with path.open("xb") as file:
                created_file = path
                file.write(synthetic_pdf())
            resume = Resume(
                user_id=candidate.id,
                file_name="demo-resume.pdf",
                file_path=str(path),
                is_default=True,
            )
            session.add(resume)
            session.flush()
            application = Application(
                applicant_id=candidate.id,
                job_id=jobs[0].id,
                resume_id=resume.id,
                status=ApplicationStatus.INTERVIEW,
                languages=[{"language": "French", "fluency_level": "Fluent"}],
            )
            interview = InterviewSession(
                user_id=candidate.id, job_id=jobs[0].id, resume_id=resume.id
            )
            session.add_all([application, interview])
            session.flush()
            session.add_all(
                [
                    SavedJob(user_id=candidate.id, job_id=jobs[1].id),
                    SavedJob(user_id=candidate.id, job_id=jobs[5].id),
                    JobViewLog(user_id=candidate.id, job_id=jobs[0].id),
                    SearchLog(
                        user_id=candidate.id,
                        keyword="frontend",
                        location="Montreal",
                        category=None,
                        job_type=None,
                        job_schedule=None,
                        salary_min=None,
                        result_count=1,
                    ),
                    Notification(
                        user_id=candidate.id,
                        title="Demo interview invitation",
                        message="Synthetic application status.",
                        notification_type=NotificationType.INTERVIEW_INVITATION,
                        reference_type="application",
                        reference_id=application.id,
                    ),
                    Notification(
                        user_id=recruiter.id,
                        title="Demo application received",
                        message="Synthetic applicant.",
                        notification_type=NotificationType.APPLICATION_RECEIVED,
                        reference_type="application",
                        reference_id=application.id,
                    ),
                    InterviewSessionMessage(
                        session_id=interview.id,
                        role=InterviewRole.ASSISTANT,
                        content="Demo prompt: tell me about a project you tested.",
                    ),
                ]
            )
            for i, job in enumerate(jobs[:-1]):
                session.add(
                    JobSuggestion(
                        user_id=candidate.id,
                        job_id=job.id,
                        score=0.9 - i * 0.1,
                        justification="Synthetic match: this posting fits the demo profile.",
                    )
                )
        return {"created": True, "jobs": len(jobs), "accounts": 2, "applications": 1}
    except BaseException:
        if created_file is not None:
            created_file.unlink(missing_ok=True)
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("environment", choices=("main", "beta", "local"))
    args = parser.parse_args()
    print(json.dumps(seed(args.environment, json.load(sys.stdin))))


if __name__ == "__main__":
    main()
