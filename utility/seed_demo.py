"""Insert only CareerConnect's synthetic demo fixtures; never reset application data.

Read an environment-specific credentials JSON object on stdin. Run explicitly as
an operator, not at app startup. Developer seeders and legacy restores are separate.
"""

import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import bcrypt
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session, select

# The source checkout and the release image can both resolve backend imports.
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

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


class SeedError(Exception):
    """An operator-facing refusal; the message must not contain credentials."""


def fixture_passwords(credentials: object) -> dict[str, bytes]:
    passwords = {}
    for role in ("candidate", "recruiter"):
        value = credentials.get(role + "Password") if isinstance(credentials, dict) else None
        try:
            password = value.encode() if isinstance(value, str) else b""
        except UnicodeEncodeError:
            password = b""
        if not 24 <= len(password) <= 72:
            raise SeedError("Each fixture account needs a unique random password (24–72 bytes).")
        passwords[role] = password
    if passwords["candidate"] == passwords["recruiter"]:
        raise SeedError("Use different passwords for candidate and recruiter.")
    return passwords


def fixture_email(environment: str, role: str) -> str:
    return f"cc-demo-{environment}-{role}@example.com"


def existing_catalog(session: Session, environment: str, passwords: dict[str, bytes], path: Path) -> bool:
    """Check for an existing installation or a reserved-account collision without writing."""
    from backend.models import Job, Resume, User

    accounts = {}
    for role, password in passwords.items():
        email = fixture_email(environment, role)
        user = session.exec(select(User).where(User.email_address == email)).one_or_none()
        if user is None:
            continue
        try:
            matches = bcrypt.checkpw(password, user.password_hash.encode())
        except ValueError:
            matches = False
        if not matches or user.is_recruiter != (role == "recruiter"):
            raise SeedError("A reserved fixture account does not match the supplied credentials and role.")
        accounts[role] = user
    if not accounts:
        return False
    if len(accounts) != 2:
        raise SeedError("Only one reserved fixture account exists; refusing to seed a partial catalog.")
    titles = {PREFIX + title for title, _, _, _ in JOBS}
    existing_titles = session.exec(
        select(Job.title).where(
            Job.recruiter_id == accounts["recruiter"].id,
            Job.company_name == COMPANY,
            Job.title.in_(titles),
        )
    ).all()
    if set(existing_titles) != titles or len(existing_titles) != len(titles):
        raise SeedError("The fixture catalog has missing or duplicate postings; refusing to modify it.")
    resume = session.exec(
        select(Resume.id).where(
            Resume.user_id == accounts["candidate"].id,
            Resume.file_path == str(path),
        )
    ).first()
    if resume is None or not path.is_file() or path.is_symlink():
        raise SeedError("The fixture resume is missing or not a regular file; refusing to modify it.")
    return True


def seed(environment: str, credentials: object, *, dry_run: bool = False) -> dict:
    passwords = fixture_passwords(credentials)
    # Backend configuration creates UPLOAD_DIR on import. Refuse a missing
    # directory before importing it, so the preview doesn't create one.
    upload_dir = os.environ.get("UPLOAD_DIR")
    if not upload_dir or not Path(upload_dir).is_dir():
        raise SeedError("Set UPLOAD_DIR to the target's existing upload directory.")
    if not os.environ.get("DATABASE_URL"):
        raise SeedError("Set DATABASE_URL explicitly to the target database.")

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

    # Connecting to a missing SQLite path would create an empty DB, even for a dry run.
    if engine.dialect.name == "sqlite" and not Path(engine.url.database or "").is_file():
        raise SeedError("The configured SQLite database file does not exist; initialize the app first.")
    path = UPLOAD_DIR / f"careerconnect-demo-{environment}.pdf"
    created_file = None
    try:
        with Session(engine) as session, session.begin():
            if existing_catalog(session, environment, passwords, path):
                result = {"created": False, "jobs": len(JOBS)}
                if dry_run:
                    result.update(dryRun=True, wouldCreate=False)
                return result

            resume_at_path = session.exec(select(Resume.id).where(Resume.file_path == str(path))).first()
            if resume_at_path is not None or path.exists() or path.is_symlink():
                raise SeedError("The fixture resume path is already in use; refusing to overwrite it.")
            if dry_run:
                return {"created": False, "dryRun": True, "wouldCreate": True, "jobs": len(JOBS)}

            now = datetime.now(timezone.utc)
            accounts = {
                role: User(
                    email_address=fixture_email(environment, role),
                    password_hash=bcrypt.hashpw(password, bcrypt.gensalt()).decode(),
                    is_recruiter=role == "recruiter",
                )
                for role, password in passwords.items()
            }
            candidate, recruiter = accounts["candidate"], accounts["recruiter"]
            session.add_all(accounts.values())
            session.flush()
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
            session.flush()
            with path.open("xb") as file:
                created_file = path
                file.write(synthetic_pdf())
        return {"created": True, "jobs": len(jobs), "accounts": 2, "applications": 1}
    except BaseException:
        if created_file is not None:
            created_file.unlink(missing_ok=True)
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("environment", choices=("main", "beta", "local"))
    parser.add_argument("--dry-run", action="store_true", help="Check the target without inserting fixtures.")
    args = parser.parse_args()
    try:
        credentials = json.load(sys.stdin)
    except (ValueError, UnicodeError):
        raise SystemExit("Expected a credentials JSON object on stdin.") from None
    try:
        result = seed(args.environment, credentials, dry_run=args.dry_run)
    except SeedError as exc:
        raise SystemExit(str(exc)) from None
    except SQLAlchemyError:
        raise SystemExit("Database operation failed; check the target schema and connectivity.") from None
    except OSError:
        raise SystemExit("Upload operation failed; check the target upload directory and permissions.") from None
    print(json.dumps(result))


if __name__ == "__main__":
    main()
