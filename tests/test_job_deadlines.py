from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import inspect, text
from sqlmodel import Session, create_engine, select

from backend.database import init_db
from backend.models import (
    Application,
    ApplicationStatus,
    Job,
    JobSchedule,
    JobType,
    Notification,
    NotificationType,
    Resume,
    SavedJob,
)
from backend.services import deadline_service
from backend.services.deadline_service import process_job_deadlines


def _job_payload(**overrides) -> dict:
    payload = {
        "title": "Platform Engineer",
        "company_name": "Acme Corp",
        "description": "Maintain backend services.",
        "location": "Montreal, QC",
        "category": "Engineering",
        "job_type": "Permanent",
        "job_schedule": "Full-time",
    }
    payload.update(overrides)
    return payload


def _create_job_record(session: Session, recruiter_id: int, **overrides) -> Job:
    job = Job(
        recruiter_id=recruiter_id,
        title=overrides.pop("title", "Backend Engineer"),
        company_name=overrides.pop("company_name", "Acme"),
        description=overrides.pop("description", "Build backend services"),
        location=overrides.pop("location", "Montreal, QC"),
        category=overrides.pop("category", "Engineering"),
        job_type=overrides.pop("job_type", JobType.PERMANENT),
        job_schedule=overrides.pop("job_schedule", JobSchedule.FULL_TIME),
        **overrides,
    )
    session.add(job)
    session.commit()
    session.refresh(job)
    return job


class TestJobDeadlineCRUD:
    def test_create_update_clear_and_sort_deadline(self, client, recruiter_user, login_headers):
        headers = login_headers(recruiter_user)
        now = datetime.now(timezone.utc)

        # Create with an offset-aware deadline; backend normalizes to UTC.
        offset_tz = timezone(timedelta(hours=2))
        soon_deadline = (now + timedelta(days=2)).astimezone(offset_tz)
        later_deadline = now + timedelta(days=10)

        res_soon = client.post(
            "/api/jobs",
            json=_job_payload(title="Soon Role", deadline=soon_deadline.isoformat()),
            headers=headers,
        )
        assert res_soon.status_code == 201
        soon_job = res_soon.json()
        expected_utc = soon_deadline.astimezone(timezone.utc).replace(tzinfo=None)
        assert datetime.fromisoformat(soon_job["deadline"]).replace(tzinfo=None) == expected_utc

        res_later = client.post(
            "/api/jobs",
            json=_job_payload(title="Later Role", deadline=later_deadline.isoformat()),
            headers=headers,
        )
        assert res_later.status_code == 201

        res_open = client.post(
            "/api/jobs",
            json=_job_payload(title="Open Role"),
            headers=headers,
        )
        assert res_open.status_code == 201
        assert res_open.json()["deadline"] is None

        # Search endpoint includes deadline and supports sort_by=deadline (nulls last).
        search = client.get("/api/jobs", params={"sort_by": "deadline", "sort_order": "asc"})
        assert search.status_code == 200
        titles = [item["title"] for item in search.json()["jobs"]]
        assert titles == ["Soon Role", "Later Role", "Open Role"]

        # Detail and recruiter dashboard include deadline.
        detail = client.get(f"/api/jobs/{soon_job['id']}")
        assert detail.status_code == 200
        assert detail.json()["deadline"] == soon_job["deadline"]

        mine = client.get("/api/jobs/mine", headers=headers)
        assert mine.status_code == 200
        assert any(item["id"] == soon_job["id"] and item["deadline"] is not None for item in mine.json())

        # Clear deadline via PUT.
        cleared = client.put(
            f"/api/jobs/{soon_job['id']}",
            json={"deadline": None},
            headers=headers,
        )
        assert cleared.status_code == 200
        assert cleared.json()["deadline"] is None

    def test_rejects_past_deadline_and_reactivating_expired_job(
        self, client, db_session, recruiter_user, login_headers
    ):
        headers = login_headers(recruiter_user)
        past = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()

        create_res = client.post(
            "/api/jobs",
            json=_job_payload(deadline=past),
            headers=headers,
        )
        assert create_res.status_code == 422

        future = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
        ok_res = client.post("/api/jobs", json=_job_payload(deadline=future), headers=headers)
        assert ok_res.status_code == 201
        job_id = ok_res.json()["id"]

        bad_update = client.put(f"/api/jobs/{job_id}", json={"deadline": past}, headers=headers)
        assert bad_update.status_code == 422

        # Simulate an archived job whose deadline has already passed.
        job = db_session.get(Job, job_id)
        job.deadline = datetime.now(timezone.utc) - timedelta(minutes=10)
        job.is_active = False
        db_session.add(job)
        db_session.commit()

        reopen_without_extending = client.put(
            f"/api/jobs/{job_id}",
            json={"is_active": True},
            headers=headers,
        )
        assert reopen_without_extending.status_code == 422

        new_future = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()
        reopen_with_extension = client.put(
            f"/api/jobs/{job_id}",
            json={"is_active": True, "deadline": new_future},
            headers=headers,
        )
        assert reopen_with_extension.status_code == 200
        assert reopen_with_extension.json()["is_active"] is True

    @pytest.mark.parametrize("is_active", [True, False])
    def test_editing_other_fields_preserves_an_elapsed_deadline(
        self, client, db_session, recruiter_user, login_headers, is_active
    ):
        deadline = datetime(2020, 1, 1, 12, 0, 42, 789123, tzinfo=timezone.utc)
        job = _create_job_record(
            db_session, recruiter_user["id"], deadline=deadline, is_active=is_active
        )
        headers = login_headers(recruiter_user)
        url = f"/api/jobs/{job.id}"
        updated = client.put(url, json={"title": "Updated title"}, headers=headers)
        assert updated.status_code == 200
        assert updated.json()["title"] == "Updated title"
        assert updated.json()["is_active"] is is_active
        assert datetime.fromisoformat(updated.json()["deadline"]).replace(tzinfo=timezone.utc) == deadline
        same_in_offset = deadline.astimezone(timezone(timedelta(hours=2))).isoformat()
        assert client.put(
            url, json={"deadline": same_in_offset}, headers=headers
        ).status_code == 200
        assert client.put(url, json={"is_active": True}, headers=headers).status_code == 422


class TestExpiredJobGuards:
    def test_expired_job_hidden_from_search_view_save_and_apply(
        self, client, db_session, recruiter_user, test_user, add_resumes_for_user, login_headers
    ):
        now = datetime.now(timezone.utc)
        expired_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Expired Posting",
            deadline=now - timedelta(minutes=5),
            is_active=True,
        )
        active_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Active Posting",
            deadline=now + timedelta(days=3),
            is_active=True,
        )

        applicant_headers = login_headers(test_user)

        listing = client.get("/api/jobs")
        assert listing.status_code == 200
        assert [item["id"] for item in listing.json()["jobs"]] == [active_job.id]

        assert client.get(f"/api/jobs/{expired_job.id}").status_code == 404
        assert client.post(f"/api/jobs/{expired_job.id}/view", headers=applicant_headers).status_code == 404
        assert client.post(f"/api/saved-jobs/{expired_job.id}", headers=applicant_headers).status_code == 404
        assert client.post(f"/api/jobs/{expired_job.id}/apply", headers=applicant_headers).status_code == 404


class TestDeadlineNotificationsAndArchiving:
    def test_notifies_saved_job_users_once_and_skips_applied_users(
        self, client, db_session, recruiter_user, test_user, second_user, tmp_path, login_headers
    ):
        now = datetime(2026, 11, 1, 12, 0, tzinfo=timezone.utc)
        approaching_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Frontend Lead",
            company_name="Shopify",
            deadline=now + timedelta(hours=24),
        )
        distant_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Distant Role",
            deadline=now + timedelta(days=10),
        )
        open_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Open Role",
            deadline=None,
        )
        inactive_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Closed Approaching Role",
            deadline=now + timedelta(hours=12),
            is_active=False,
        )

        # test_user saved approaching_job, distant_job, open_job, and inactive_job.
        for job in (approaching_job, distant_job, open_job, inactive_job):
            db_session.add(SavedJob(user_id=test_user["id"], job_id=job.id))

        # second_user saved approaching_job AND already applied to it -> should be skipped.
        resume_path = tmp_path / "second_resume.pdf"
        resume_path.write_bytes(b"%PDF-1.4 test")
        resume = Resume(
            user_id=second_user["id"],
            file_name="second_resume.pdf",
            file_path=str(resume_path),
            is_default=True,
        )
        db_session.add(resume)
        db_session.flush()
        db_session.add(SavedJob(user_id=second_user["id"], job_id=approaching_job.id))
        db_session.add(
            Application(
                job_id=approaching_job.id,
                applicant_id=second_user["id"],
                resume_id=resume.id,
                status=ApplicationStatus.APPLIED,
            )
        )
        db_session.commit()

        # First sweep: only test_user receives notification for approaching_job.
        summary = process_job_deadlines(db_session, now=now, reminder_hours=48)
        assert summary == {"archived": 0, "notified": 1}

        test_user_notifs = client.get("/api/notifications", headers=login_headers(test_user)).json()
        assert test_user_notifs["total_count"] == 1
        notif = test_user_notifs["notifications"][0]
        assert notif["notification_type"] == NotificationType.DEADLINE_APPROACHING.value
        assert notif["reference_type"] == "job"
        assert notif["reference_id"] == approaching_job.id
        assert "Frontend Lead" in notif["title"]
        assert "Shopify" in notif["message"]

        second_user_notifs = client.get("/api/notifications", headers=login_headers(second_user)).json()
        assert second_user_notifs["total_count"] == 0

        # Second sweep for the same deadline must not duplicate notifications.
        repeat_summary = process_job_deadlines(db_session, now=now + timedelta(hours=2), reminder_hours=48)
        assert repeat_summary == {"archived": 0, "notified": 0}

        # Extending the deadline lets a new reminder fire when the new deadline approaches.
        new_deadline = now + timedelta(days=5)
        approaching_job.deadline = new_deadline
        db_session.add(approaching_job)
        db_session.commit()

        extended_summary = process_job_deadlines(
            db_session,
            now=(now + timedelta(days=4)),
            reminder_hours=48,
        )
        assert extended_summary == {"archived": 0, "notified": 1}
        assert (
            db_session.exec(
                select(Notification).where(Notification.user_id == test_user["id"])
            ).all()
            and len(
                db_session.exec(
                    select(Notification).where(Notification.user_id == test_user["id"])
                ).all()
            )
            == 2
        )

    def test_resaving_with_a_retained_notification_does_not_repeat_the_same_deadline(
        self, client, db_session, recruiter_user, test_user, login_headers
    ):
        now = datetime.now(timezone.utc)
        deadline = (now + timedelta(hours=24)).replace(second=1, microsecond=123456)
        job = _create_job_record(db_session, recruiter_user["id"], deadline=deadline)
        job_id = job.id
        saved_url = f"/api/saved-jobs/{job_id}"
        applicant_headers = login_headers(test_user)
        recruiter_headers = login_headers(recruiter_user)

        assert client.post(saved_url, headers=applicant_headers).status_code == 201
        assert process_job_deadlines(db_session, now=now) == {"archived": 0, "notified": 1}
        assert client.delete(saved_url, headers=applicant_headers).status_code == 200
        assert client.put(
            f"/api/jobs/{job_id}", json={"title": "Renamed posting"}, headers=recruiter_headers
        ).status_code == 200
        assert client.post(saved_url, headers=applicant_headers).status_code == 201
        assert process_job_deadlines(db_session, now=now) == {"archived": 0, "notified": 0}
        original = client.get("/api/notifications", headers=applicant_headers).json()
        assert original["total_count"] == 1

        # A genuine deadline change, even within the same minute, can send again.
        changed_deadline = (deadline + timedelta(microseconds=1)).isoformat()
        assert client.put(
            f"/api/jobs/{job_id}", json={"deadline": changed_deadline}, headers=recruiter_headers
        ).status_code == 200
        assert process_job_deadlines(db_session, now=now) == {"archived": 0, "notified": 1}
        reminders = client.get("/api/notifications", headers=applicant_headers).json()
        assert reminders["total_count"] == 2
        reminder_id = reminders["notifications"][0]["id"]
        marked = client.patch(f"/api/notifications/{reminder_id}/read", headers=applicant_headers)
        assert marked.status_code == 200 and marked.json()["reference_type"] == "job"
        assert client.delete(f"/api/notifications/{reminder_id}", headers=applicant_headers).status_code == 200
        assert process_job_deadlines(db_session, now=now) == {"archived": 0, "notified": 0}

    def test_auto_archives_expired_job_and_keeps_saved_and_recruiter_visibility(
        self, client, db_session, recruiter_user, test_user, login_headers
    ):
        now = datetime.now(timezone.utc)
        job_to_archive = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Closing Soon",
            deadline=now - timedelta(minutes=30),
        )
        future_job = _create_job_record(
            db_session,
            recruiter_user["id"],
            title="Still Open",
            deadline=now + timedelta(days=7),
        )
        db_session.add(SavedJob(user_id=test_user["id"], job_id=job_to_archive.id))
        db_session.commit()

        # Sweep at current time: job_to_archive should be archived, not notified as approaching.
        summary = process_job_deadlines(
            db_session,
            now=now,
            reminder_hours=48,
        )
        assert summary == {"archived": 1, "notified": 0}

        db_session.refresh(job_to_archive)
        db_session.refresh(future_job)
        assert job_to_archive.is_active is False
        assert future_job.is_active is True

        # Hidden from public search.
        public_jobs = client.get("/api/jobs").json()["jobs"]
        assert [item["id"] for item in public_jobs] == [future_job.id]

        # Still visible in saved jobs (marked inactive) and recruiter dashboard.
        saved = client.get("/api/saved-jobs", headers=login_headers(test_user)).json()
        assert saved["total"] == 1
        assert saved["saved_jobs"][0]["job"]["id"] == job_to_archive.id
        assert saved["saved_jobs"][0]["job"]["is_active"] is False
        assert saved["saved_jobs"][0]["job"]["deadline"] is not None

        mine = client.get("/api/jobs/mine", headers=login_headers(recruiter_user)).json()
        archived_entry = next(item for item in mine if item["id"] == job_to_archive.id)
        assert archived_entry["is_active"] is False


def test_failed_sweep_rolls_back_and_retries_archive_and_reminder(
    monkeypatch, db_session, recruiter_user, test_user
):
    now = datetime(2026, 11, 1, 12, 0, tzinfo=timezone.utc)
    expired = _create_job_record(db_session, recruiter_user["id"], deadline=now)
    approaching = _create_job_record(
        db_session, recruiter_user["id"], deadline=now + timedelta(hours=1)
    )
    db_session.add(SavedJob(user_id=test_user["id"], job_id=approaching.id))
    db_session.commit()
    expired_id = expired.id
    db_session.rollback()
    target = db_session.get_bind()
    monkeypatch.setattr(deadline_service, "engine", target)
    monkeypatch.setattr(deadline_service, "utc_now", lambda: now)
    notify = deadline_service.notify_job_deadline_approaching

    def fail_after_writing(*args, **kwargs):
        notify(*args, **kwargs)
        kwargs["session"].flush()
        raise RuntimeError("transient sweep failure")

    with monkeypatch.context() as patch:
        patch.setattr(deadline_service, "notify_job_deadline_approaching", fail_after_writing)
        with pytest.raises(RuntimeError, match="transient sweep failure"):
            deadline_service.run_deadline_sweep_once()
    with Session(target) as session:
        assert session.get(Job, expired_id).is_active
        assert session.exec(select(SavedJob)).one().deadline_notified_for is None
        assert session.exec(select(Notification)).all() == []

    assert deadline_service.run_deadline_sweep_once() == {"archived": 1, "notified": 1}
    assert deadline_service.run_deadline_sweep_once() == {"archived": 0, "notified": 0}


def test_init_db_migrates_legacy_sqlite_schema(tmp_path):
    db_path = tmp_path / "legacy.db"
    legacy_engine = create_engine(f"sqlite:///{db_path}")
    try:
        with Session(legacy_engine) as session:
            session.exec(
                text(
                    "CREATE TABLE user (id INTEGER PRIMARY KEY, email_address VARCHAR NOT NULL, "
                    "password_hash VARCHAR NOT NULL, created_at DATETIME NOT NULL, "
                    "failed_attempts INTEGER NOT NULL, locked_until DATETIME)"
                )
            )
            session.exec(
                text(
                    "CREATE TABLE job (id INTEGER PRIMARY KEY, recruiter_id INTEGER, "
                    "title VARCHAR NOT NULL, company_name VARCHAR NOT NULL, "
                    "description VARCHAR NOT NULL, location VARCHAR NOT NULL, "
                    "category VARCHAR NOT NULL, job_type VARCHAR NOT NULL, "
                    "job_schedule VARCHAR NOT NULL, min_hours_per_week INTEGER, "
                    "max_hours_per_week INTEGER, salary_min INTEGER, salary_max INTEGER, "
                    "is_active BOOLEAN NOT NULL, posted_at DATETIME NOT NULL)"
                )
            )
            session.exec(
                text(
                    "CREATE TABLE savedjob (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, "
                    "job_id INTEGER NOT NULL, saved_at DATETIME NOT NULL)"
                )
            )
            session.commit()

        init_db(legacy_engine)

        inspector = inspect(legacy_engine)
        job_cols = {col["name"] for col in inspector.get_columns("job")}
        saved_cols = {col["name"] for col in inspector.get_columns("savedjob")}
        assert "deadline" in job_cols
        assert "deadline_notified_for" in saved_cols
    finally:
        legacy_engine.dispose()
