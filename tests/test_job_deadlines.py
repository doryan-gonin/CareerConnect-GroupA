from datetime import datetime, timedelta, timezone

import pytest
from sqlmodel import col, select

from backend.models import Application, Job, JobSuggestion, Notification, NotificationType
from backend.services.deadline_service import process_job_deadlines

JOB_FIELDS = {
    "title": "Deadline role",
    "company_name": "Acme",
    "description": "Build reliable apps",
    "location": "Montreal",
    "category": "Engineering",
}


def login(client, user):
    response = client.post(
        "/api/auth/login",
        json={"email_address": user["email_address"], "password": user["password"]},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_deadline_sort_keeps_undated_postings_last_and_uses_stable_ties(
    client, test_jobs, db_session
):
    now = datetime.now(timezone.utc)
    early, late, tied, undated, expired = test_jobs
    for job, hours in [(early, 1), (late, 2), (tied, 1), (expired, -1)]:
        job.deadline = now + timedelta(hours=hours)
        db_session.add(job)
    db_session.commit()

    for order, expected in [
        ("asc", [early, tied, late, undated]),
        ("desc", [late, tied, early, undated]),
    ]:
        actual = []
        for page in (1, 2):
            response = client.get(
                "/api/jobs",
                params={"sort_by": "deadline", "sort_order": order, "limit": 2, "page": page},
            )
            assert response.status_code == 200
            assert response.json()["total"] == 4
            actual.extend(job["id"] for job in response.json()["jobs"])
        assert actual == [job.id for job in expected]


def test_recruiter_can_set_change_and_clear_deadline(client, recruiter_user):
    headers = login(client, recruiter_user)
    future = (datetime.now(timezone.utc) + timedelta(days=4)).replace(microsecond=0)
    offset = timezone(timedelta(hours=5, minutes=45))
    past = (future - timedelta(days=5)).isoformat()
    assert (
        client.post("/api/jobs", headers=headers, json={**JOB_FIELDS, "deadline": past}).status_code
        == 422
    )
    created = client.post(
        "/api/jobs",
        headers=headers,
        json={**JOB_FIELDS, "deadline": future.astimezone(offset).isoformat()},
    )
    assert created.status_code == 201
    assert datetime.fromisoformat(created.json()["deadline"]) == future
    path = f"/api/jobs/{created.json()['id']}"

    changed = (future + timedelta(days=1)).isoformat()
    assert client.put(path, headers=headers, json={"deadline": changed}).status_code == 200
    assert client.put(path, headers=headers, json={"deadline": past}).status_code == 422
    assert client.put(path, headers=headers, json={"title": "Changed"}).status_code == 200
    assert datetime.fromisoformat(client.get(path).json()["deadline"]) == datetime.fromisoformat(
        changed
    )
    assert client.put(path, headers=headers, json={"deadline": None}).status_code == 200
    assert client.get(path).json()["deadline"] is None


@pytest.mark.parametrize(
    "verb,path",
    [
        ("GET", "/api/jobs/{id}"),
        ("POST", "/api/jobs/{id}/view"),
        ("POST", "/api/jobs/{id}/apply"),
        ("POST", "/api/jobs/{id}/save"),
        ("POST", "/api/saved-jobs/{id}"),
    ],
)
def test_expired_posting_is_unavailable_before_the_sweep(
    client, test_user, test_jobs, db_session, verb, path
):
    job = db_session.get(Job, test_jobs[0].id)
    job.deadline = datetime.now(timezone.utc) - timedelta(minutes=1)
    db_session.commit()
    assert job.is_active is True
    response = client.request(verb, path.format(id=job.id), headers=login(client, test_user))
    assert response.status_code == 404


def test_expired_postings_are_removed_from_search_and_refreshed_suggestions(
    client, test_user, test_jobs, db_session, monkeypatch
):
    monkeypatch.setattr("backend.services.suggestion_service.AI_MOCK_MODE", True)
    headers = login(client, test_user)
    expired_id = test_jobs[0].id
    assert client.post("/api/jobs/suggestions/refresh", headers=headers).json()["count"] == 5
    job = db_session.get(Job, expired_id)
    job.deadline = datetime.now(timezone.utc) - timedelta(minutes=1)
    db_session.commit()
    search = client.get("/api/jobs", headers=headers, params={"ai_suggested": True})
    assert search.status_code == 200
    assert search.json()["total"] == 4
    assert expired_id not in {job["id"] for job in search.json()["jobs"]}
    assert client.post("/api/jobs/suggestions/refresh", headers=headers).json()["count"] == 4
    assert (
        db_session.exec(
            select(col(JobSuggestion.job_id)).where(JobSuggestion.job_id == expired_id)
        ).first()
        is None
    )


def test_sweep_archives_and_retains_bookmark_and_recruiter_history(
    client, recruiter_user, test_user, db_session
):
    recruiter = login(client, recruiter_user)
    candidate = login(client, test_user)
    now = datetime.now(timezone.utc)
    deadline = (now + timedelta(hours=1)).isoformat()
    id = client.post(
        "/api/jobs", headers=recruiter, json={**JOB_FIELDS, "deadline": deadline}
    ).json()["id"]
    path = f"/api/jobs/{id}"
    assert client.post(f"{path}/save", headers=candidate).status_code == 201
    # Set the clock precisely to the deadline: the sweep closes on equality.
    process_job_deadlines(db_session, now=datetime.fromisoformat(deadline))
    assert client.get("/api/jobs/mine", headers=recruiter).json()[0]["is_active"] is False
    saved = client.get("/api/saved-jobs", headers=candidate).json()["saved_jobs"]
    assert [(item["job_id"], item["job"]["is_active"]) for item in saved] == [(id, False)]
    assert db_session.exec(select(Notification)).all() == []
    # Simulate an actual past date so reopen validation uses the request clock.
    job = db_session.get(Job, id)
    job.deadline = now - timedelta(minutes=1)
    db_session.commit()
    assert client.put(path, headers=recruiter, json={"is_active": True}).status_code == 422
    assert client.put(path, headers=recruiter, json={"title": "Historical role"}).status_code == 200
    assert (
        client.put(path, headers=recruiter, json={"deadline": None, "is_active": True}).status_code
        == 200
    )
    assert client.get(path).json()["deadline"] is None


def test_both_deadline_triggers_share_existing_keys_and_preserve_dismissal(
    client, recruiter_user, test_user, second_user, db_session
):
    recruiter = login(client, recruiter_user)
    candidate = login(client, test_user)
    already_applied = login(client, second_user)
    now = datetime.now(timezone.utc)
    deadline = now + timedelta(hours=24)
    created = client.post(
        "/api/jobs", headers=recruiter, json={**JOB_FIELDS, "deadline": deadline.isoformat()}
    )
    assert created.status_code == 201
    id = created.json()["id"]
    for headers in (candidate, already_applied):
        assert client.post(f"/api/jobs/{id}/save", headers=headers).status_code == 201
    db_session.add(Application(job_id=id, applicant_id=second_user["id"]))
    db_session.commit()

    def reminders():
        return client.get("/api/notifications", headers=candidate).json()["notifications"]

    (first,) = reminders()
    assert first["notification_type"] == "deadline_reminder"
    assert first["reference_id"] == id
    process_job_deadlines(db_session, now=now)
    assert reminders() == [first]
    assert client.get("/api/notifications", headers=already_applied).json()["notifications"] == []
    assert client.delete(f"/api/notifications/{first['id']}", headers=candidate).status_code == 200
    process_job_deadlines(db_session, now=now)
    assert reminders() == []

    moved = deadline + timedelta(hours=1)
    assert (
        client.put(
            f"/api/jobs/{id}", headers=recruiter, json={"deadline": moved.isoformat()}
        ).status_code
        == 200
    )
    process_job_deadlines(db_session, now=now)
    stored = db_session.exec(
        select(Notification).where(
            Notification.notification_type == NotificationType.DEADLINE_REMINDER
        )
    ).all()
    assert {row.dedupe_key for row in stored} == {
        f"deadline-reminder:{test_user['id']}:{id}:{instant.isoformat()}"
        for instant in (deadline, moved)
    }
    (second,) = reminders()
    assert second["id"] != first["id"]
