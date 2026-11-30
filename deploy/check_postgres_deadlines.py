"""Synthetic checks run in the disposable container by check-postgres.sh."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import sys
from time import monotonic, sleep
from urllib.request import Request, urlopen

from sqlalchemy import text
from sqlmodel import Session, select

from backend.database import engine
from backend.models import Job, Notification, NotificationType, SavedJob
from backend.routers.auth import create_access_token
from backend.services.deadline_service import run_deadline_sweep_once


def check_old_rows(session):
    job = session.get(Job, 1)
    saved = session.get(SavedJob, 1)
    notification = session.get(Notification, 1)
    assert job.title == "Synthetic old job" and job.is_active and job.deadline is None
    assert (saved.user_id, saved.job_id, saved.deadline_notified_for) == (1, 1, None)
    assert notification.is_read and notification.notification_type == NotificationType.STATUS_UPDATE


def add_deadline_job(session, deadline):
    job = Job(
        title="Synthetic deadline job", company_name="Example", description="Fixture",
        location="Montreal", category="Engineering", deadline=deadline,
    )
    session.add(job)
    session.flush()
    session.add(SavedJob(user_id=1, job_id=job.id))
    return job.id


def check_notification_api():
    import json

    token = create_access_token({"sub": "1"})
    request = Request("http://127.0.0.1:8080/api/notifications",
                      headers={"Authorization": f"Bearer {token}"})
    with urlopen(request, timeout=5) as response:
        notifications = json.load(response)["notifications"]
    assert {item["notification_type"] for item in notifications} == {
        "status_update", "deadline_approaching",
    }
    reminder = next(item for item in notifications if item["notification_type"] == "deadline_approaching")
    assert (reminder["reference_type"], reminder["reference_id"]) == ("job", 2)


def main(mode):
    now = datetime.now(timezone.utc)
    with Session(engine) as session:
        check_old_rows(session)
        if mode == "before-opt-in":
            assert add_deadline_job(session, now + timedelta(hours=12)) == 2
            assert add_deadline_job(session, now - timedelta(hours=1)) == 3
            session.commit()
        elif mode == "default-off":
            assert session.get(Job, 3).is_active
            assert len(session.exec(select(Notification)).all()) == 1
        elif mode == "enabled":
            until = monotonic() + 10
            while session.get(Job, 3).is_active:
                assert monotonic() < until, "The running Shipyard app did not archive the expired job"
                session.rollback()
                sleep(0.1)
            assert run_deadline_sweep_once() == {"archived": 0, "notified": 0}
            reminders = session.exec(select(Notification).where(
                Notification.notification_type == NotificationType.DEADLINE_APPROACHING
            )).all()
            assert [row.reference_id for row in reminders] == [2]
            assert session.get(SavedJob, 2).deadline_notified_for == session.get(Job, 2).deadline
            check_notification_api()
        elif mode == "concurrent":
            job_id = add_deadline_job(session, now + timedelta(hours=6))
            session.commit()
            # Hold the sweep lock to prove an overlapping worker does not write.
            session.exec(text("SELECT pg_advisory_xact_lock(677114, 1)"))
            assert run_deadline_sweep_once() == {"archived": 0, "notified": 0}
            session.rollback()
            with ThreadPoolExecutor(max_workers=2) as pool:
                sweeps = list(pool.map(lambda _: run_deadline_sweep_once(), range(2)))
            assert sum(result["notified"] for result in sweeps) == 1
            reminders = session.exec(select(Notification).where(
                Notification.reference_id == job_id,
                Notification.notification_type == NotificationType.DEADLINE_APPROACHING,
            )).all()
            assert len(reminders) == 1
        elif mode == "after-rollback":
            # Re-upgrading with a retained, reclassified reminder still dedupes
            # even if the saved job was removed and recreated by the old app.
            session.delete(session.get(SavedJob, 2))
            session.commit()
            session.add(SavedJob(user_id=1, job_id=2))
            session.commit()
            assert run_deadline_sweep_once() == {"archived": 0, "notified": 0}
            saved = session.exec(select(SavedJob).where(SavedJob.job_id == 2)).one()
            assert saved.deadline_notified_for == session.get(Job, 2).deadline
            assert len(session.exec(select(Notification)).all()) == 3
        else:
            raise ValueError(f"Unsupported check: {mode}")


main(sys.argv[1])
