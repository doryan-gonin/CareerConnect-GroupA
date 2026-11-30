from datetime import datetime, timedelta, timezone

import pytest
from sqlmodel import select
from test_recruiter_jobs import _headers, _other_recruiter_headers

from backend.models import (
    Application,
    ApplicationStatus,
    Job,
    Notification,
    NotificationType,
    Profile,
)


def test_recruiter_fields_and_candidate_facing_profile(client, recruiter_user, second_user):
    recruiter = _headers(client, recruiter_user)
    candidate = _headers(client, second_user)
    path = f"/api/profiles/recruiters/{recruiter_user['id']}"
    assert client.get(path).status_code == 401
    assert (
        client.get(f"/api/profiles/recruiters/{second_user['id']}", headers=candidate).status_code
        == 404
    )
    assert client.get(path, headers=candidate).json()["display_name"] == "Recruiter"

    edit = {
        "first_name": "Mira",
        "last_name": "Example",
        "company_name": "  Northwind Studio  ",
        "job_title": "Hiring Lead",
        "location": "Montréal",
        "bio": "Hiring for an accessibility team.",
    }
    assert (
        client.put("/api/profiles/me", headers=recruiter, json=edit).json()["company_name"]
        == "Northwind Studio"
    )
    assert (
        client.put("/api/profiles/me", headers=candidate, json=edit).json()["company_name"] is None
    )
    assert (
        client.post(
            "/api/profiles/me/links",
            headers=recruiter,
            json={"link_type": "linkedin", "url": "https://example.com/mira"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/profiles/me/languages",
            headers=recruiter,
            json={"language": "French", "fluency_level": "Native"},
        ).status_code
        == 201
    )
    view = client.get(path, headers=candidate).json()
    assert view == {
        "user_id": recruiter_user["id"],
        "display_name": "Mira Example",
        "company_name": "Northwind Studio",
        "job_title": "Hiring Lead",
        "location": "Montréal",
        "bio": "Hiring for an accessibility team.",
        "links": [
            {
                "id": view["links"][0]["id"],
                "link_type": "linkedin",
                "url": "https://example.com/mira",
            }
        ],
        "experience": [],
    }
    assert (
        client.put("/api/profiles/me", headers=recruiter, json={"bio": "   "}).json()["bio"] is None
    )


@pytest.mark.parametrize(
    "names, expected",
    [
        (("Mira", "Example"), "Mira Example"),
        ((" ", ""), "Recruiter"),
        (("recruiter@example.com", ""), "Recruiter"),
    ],
)
def test_status_attribution_never_uses_login_email(
    client, candidate_application, db_session, names, expected
):
    recruiter = candidate_application["recruiter"]
    recruiter_headers = _headers(client, recruiter)
    candidate_headers = _headers(client, candidate_application["applicant"])
    outsider = _other_recruiter_headers(client)
    application_id = candidate_application["application_id"]
    job_id = candidate_application["job_id"]
    path = f"/api/applications/{application_id}"
    listing = f"/api/jobs/{job_id}/applications"
    db_session.add(Profile(user_id=recruiter["id"], first_name=names[0], last_name=names[1]))
    db_session.commit()
    assert (
        client.patch(f"{path}/status", headers=outsider, json={"status": "Interview"}).status_code
        == 403
    )
    assert client.get(path, headers=outsider).status_code == 403
    assert client.get(listing, headers=outsider).status_code == 403
    assert client.get(path, headers=candidate_headers).json()["updated_by_id"] is None
    before = client.patch(
        f"{path}/status", headers=recruiter_headers, json={"status": "Applied"}
    ).json()
    assert before["updated_by_id"] is None  # A no-op must not attribute legacy history.

    for status, kind in [
        ("Under Review", NotificationType.STATUS_UPDATE),
        ("Interview", NotificationType.INTERVIEW_INVITATION),
    ]:
        response = client.patch(
            f"{path}/status", headers=recruiter_headers, json={"status": status}
        )
        assert response.status_code == 200
        body = response.json()
        repeated = client.patch(
            f"{path}/status", headers=recruiter_headers, json={"status": status}
        ).json()
        assert repeated["updated_at"] == body["updated_at"]
        notification = db_session.exec(
            select(Notification).where(
                Notification.reference_id == application_id, Notification.notification_type == kind
            )
        ).one()
        assert f"Updated by {expected}." in notification.message
        assert recruiter["email_address"] not in notification.message

    responses = [
        body,
        client.get(path, headers=candidate_headers).json(),
        client.get("/api/applications/me", headers=candidate_headers).json()[0],
        client.get(listing, headers=recruiter_headers).json()[0],
    ]
    for result in responses:
        assert result["updated_by_id"] == recruiter["id"]
        assert result["updated_by_name"] == expected
        assert recruiter["email_address"] not in str(result)
        assert "attributed_at" not in result


def test_owned_applicant_query_filters_and_sorts_snapshots(
    client, candidate_application, db_session, second_user
):
    headers = _headers(client, candidate_application["recruiter"])
    applicant_headers = _headers(client, second_user)
    job_id = candidate_application["job_id"]
    first = db_session.get(Application, candidate_application["application_id"])
    first.languages = [{"language": "French", "fluency_level": "Fluent"}]
    first.status = ApplicationStatus.INTERVIEW
    second = Application(
        job_id=job_id,
        applicant_id=second_user["id"],
        status=ApplicationStatus.APPLIED,
        applied_at=first.applied_at + timedelta(seconds=1),
        languages=[{"language": "German", "fluency_level": "Native"}],
    )
    db_session.add_all([first, second])
    db_session.commit()
    path = f"/api/jobs/{job_id}/applications"

    assert client.get(f"{path}?status=Interview", headers=applicant_headers).status_code == 403
    assert client.get(f"{path}?sort_by=unsupported", headers=headers).status_code == 422
    assert [
        item["id"]
        for item in client.get(
            f"{path}?language=%20fREn%20&status=Interview&status=Applied", headers=headers
        ).json()
    ] == [first.id]
    assert client.get(f"{path}?language=french&status=Applied", headers=headers).json() == []
    assert [
        item["id"]
        for item in client.get(f"{path}?sort_by=status&sort_order=desc", headers=headers).json()
    ] == [first.id, second.id]
    assert [
        item["id"]
        for item in client.get(f"{path}?sort_by=applied_at&sort_order=desc", headers=headers).json()
    ] == [second.id, first.id]


def test_posting_activity_uses_latest_submission_and_keeps_empty_jobs_last(
    client, candidate_application, db_session
):
    recruiter = candidate_application["recruiter"]
    headers = _headers(client, recruiter)
    job = db_session.get(Job, candidate_application["job_id"])
    application = db_session.get(Application, candidate_application["application_id"])
    now = datetime.now(timezone.utc)
    job.posted_at = now - timedelta(days=3)
    application.applied_at = now - timedelta(days=1)
    application.updated_at = now
    base = {
        "company_name": "Northwind",
        "description": "Build",
        "location": "Montréal",
        "category": "Engineering",
        "recruiter_id": recruiter["id"],
    }
    newer_posting = Job(**base, title="No applicants", posted_at=now)
    newest_application_job = Job(
        **base, title="Recent applicant", posted_at=now - timedelta(days=2), is_active=False
    )
    db_session.add_all([job, application, newer_posting, newest_application_job])
    db_session.flush()
    db_session.add(
        Application(
            job_id=newest_application_job.id,
            applicant_id=application.applicant_id,
            applied_at=now - timedelta(hours=1),
        )
    )
    db_session.commit()
    response = client.get("/api/jobs/mine", headers=headers)
    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [
        newest_application_job.id,
        job.id,
        newer_posting.id,
    ]
    assert [item["application_count"] for item in response.json()] == [1, 1, 0]
    assert response.json()[0]["latest_application_at"] is not None
    assert response.json()[2]["latest_application_at"] is None
    posted = client.get("/api/jobs/mine?sort_by=posted_at", headers=headers).json()
    assert [item["id"] for item in posted] == [newer_posting.id, newest_application_job.id, job.id]
    assert client.get("/api/jobs/mine?sort_by=invalid", headers=headers).status_code == 422
