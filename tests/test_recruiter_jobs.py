"""Recruiter ownership rules for job management and applicant review."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import text
from sqlmodel import Session, create_engine, select

from backend.database import init_db
from backend.models import Application, Job, JobViewLog


def test_recruiter_can_review_applications_and_resume(
    client, candidate_application, login_headers, other_recruiter_headers, recruiter_job
):
    recruiter_headers = login_headers(candidate_application["recruiter"])
    applicant_headers = login_headers(candidate_application["applicant"])
    job_id = candidate_application["job_id"]
    application_id = candidate_application["application_id"]
    listing_url = f"/api/jobs/{job_id}/applications"
    resume_url = f"{listing_url}/{application_id}/resume"

    listing = client.get(listing_url, headers=recruiter_headers)
    assert listing.status_code == 200
    assert [item["id"] for item in listing.json()] == [application_id]
    assert (
        listing.json()[0]["applicant_email"] == candidate_application["applicant"]["email_address"]
    )
    assert listing.json()[0]["resume_name"] == "applicant_resume.pdf"

    download = client.get(resume_url, headers=recruiter_headers)
    assert download.status_code == 200
    assert download.headers["content-type"] == "application/pdf"
    assert download.content == b"%PDF-1.4 test resume"

    for headers in (applicant_headers, other_recruiter_headers):
        assert client.get(listing_url, headers=headers).status_code == 403
        assert client.get(resume_url, headers=headers).status_code == 403
    assert client.get("/api/jobs/99999/applications", headers=recruiter_headers).status_code == 404
    # Even the owning recruiter must use the job attached to the application.
    wrong_job_url = f"/api/jobs/{recruiter_job['id']}/applications/{application_id}/resume"
    assert client.get(wrong_job_url, headers=recruiter_headers).status_code == 404


def test_only_owner_can_edit_or_close_a_job_and_closed_job_stays_in_dashboard(
    client, recruiter_user, recruiter_job, login_headers, other_recruiter_headers
):
    owner_headers = login_headers(recruiter_user)
    job_id = recruiter_job["id"]
    url = f"/api/jobs/{job_id}"

    assert client.get("/api/jobs/mine", headers=other_recruiter_headers).json() == []
    assert (
        client.put(url, json={"title": "Not yours"}, headers=other_recruiter_headers).status_code
        == 403
    )
    assert client.delete(url, headers=other_recruiter_headers).status_code == 403

    update = {"title": "Senior backend developer", "salary_min": 60000}
    updated = client.put(url, json=update, headers=owner_headers)
    assert updated.status_code == 200
    detail = client.get(url)
    assert detail.status_code == 200
    assert {key: detail.json()[key] for key in update} == update
    assert detail.json()["company_name"] == recruiter_job["company_name"]
    assert client.put("/api/jobs/99999", json=update, headers=owner_headers).status_code == 404

    assert client.delete(url, headers=owner_headers).status_code == 200
    assert client.get(url).status_code == 404
    assert job_id not in [item["id"] for item in client.get("/api/jobs").json()["jobs"]]
    dashboard = client.get("/api/jobs/mine", headers=owner_headers)
    assert dashboard.status_code == 200
    assert [(item["id"], item["is_active"]) for item in dashboard.json()] == [(job_id, False)]


def test_job_view_is_recorded_once_across_detail_and_explicit_view_requests(
    client, recruiter_job, second_user, login_headers, db_session
):
    headers = login_headers(second_user)
    url = f"/api/jobs/{recruiter_job['id']}"
    assert client.get(url).status_code == 200
    for _ in range(2):
        assert client.get(url, headers=headers).status_code == 200
        assert client.post(f"{url}/view", headers=headers).status_code == 204
    assert client.post("/api/jobs/99999/view", headers=headers).status_code == 404

    views = db_session.exec(select(JobViewLog)).all()
    assert [(view.user_id, view.job_id) for view in views] == [
        (second_user["id"], recruiter_job["id"])
    ]


def test_recruiter_sees_full_applicant_profile_details(
    client, recruiter_user, second_user, recruiter_job, login_headers
):
    applicant_headers = login_headers(second_user)
    recruiter_headers = login_headers(recruiter_user)

    client.put(
        "/api/profiles/me",
        json={"first_name": "Sam", "last_name": "Patel"},
        headers=applicant_headers,
    )
    upload = client.post(
        "/api/profiles/me/resumes",
        files={"file": ("sam_resume.pdf", b"%PDF-1.4 sam", "application/pdf")},
        headers=applicant_headers,
    )
    assert upload.status_code == 201

    apply_res = client.post(
        f"/api/jobs/{recruiter_job['id']}/apply",
        json={
            "resume_id": upload.json()["id"],
            "links": [{"link_type": "github", "url": "https://github.com/sampatel"}],
            "languages": [{"language": "French", "fluency_level": "Fluent"}],
            "education": [{"institution": "Concordia", "degree": "B.CompSc"}],
            "experience": [{"company_name": "Orbital", "job_title": "Intern", "description": "Built APIs"}],
        },
        headers=applicant_headers,
    )
    assert apply_res.status_code == 201

    listing = client.get(f"/api/jobs/{recruiter_job['id']}/applications", headers=recruiter_headers)
    assert listing.status_code == 200
    applicant = listing.json()[0]
    assert applicant["applicant_name"] == "Sam Patel"
    assert applicant["links"] == [{"link_type": "github", "url": "https://github.com/sampatel"}]
    assert applicant["languages"] == [{"language": "French", "fluency_level": "Fluent"}]
    assert applicant["education"] == [{"institution": "Concordia", "degree": "B.CompSc"}]
    assert applicant["experience"] == [
        {"company_name": "Orbital", "job_title": "Intern", "description": "Built APIs"}
    ]


def test_my_jobs_ordered_by_most_recent_application(
    client, db_session, recruiter_user, test_user, second_user, login_headers
):
    recruiter_headers = login_headers(recruiter_user)
    now = datetime(2026, 7, 1, 12, 0, tzinfo=timezone.utc)

    created = []
    for idx, title in enumerate(["Old Job Newest App", "Middle Job Older App", "Newest Job No Apps"]):
        res = client.post(
            "/api/jobs",
            json={
                "title": title,
                "company_name": "Acme",
                "description": "Role description",
                "location": "Montreal",
                "category": "Engineering",
            },
            headers=recruiter_headers,
        )
        assert res.status_code == 201
        created.append(res.json())

    # Set distinct posted_at timestamps and add applications with controlled applied_at.
    j0, j1, j2 = created
    for job_id, offset_hours in [(j0["id"], 1), (j1["id"], 2), (j2["id"], 3)]:
        job_row = db_session.get(Job, job_id)
        job_row.posted_at = now + timedelta(hours=offset_hours)
        db_session.add(job_row)

    app_old = Application(
        job_id=j1["id"],
        applicant_id=test_user["id"],
        applied_at=now + timedelta(hours=5),
    )
    app_new = Application(
        job_id=j0["id"],
        applicant_id=second_user["id"],
        applied_at=now + timedelta(hours=10),
    )
    db_session.add(app_old)
    db_session.add(app_new)
    db_session.commit()

    mine_recent = client.get("/api/jobs/mine", headers=recruiter_headers)
    assert mine_recent.status_code == 200
    assert [item["id"] for item in mine_recent.json()] == [j0["id"], j1["id"], j2["id"]]
    assert mine_recent.json()[0]["application_count"] == 1
    assert mine_recent.json()[0]["latest_application_at"] is not None
    assert mine_recent.json()[2]["application_count"] == 0
    assert mine_recent.json()[2]["latest_application_at"] is None

    mine_posted = client.get(
        "/api/jobs/mine", params={"sort_by": "posted_at"}, headers=recruiter_headers
    )
    assert mine_posted.status_code == 200
    assert [item["id"] for item in mine_posted.json()] == [j2["id"], j1["id"], j0["id"]]


def test_init_db_adds_recruiter_profile_and_application_attribution_columns(tmp_path):
    db_path = tmp_path / "legacy_recruiter.db"
    legacy_engine = create_engine(f"sqlite:///{db_path}")
    try:
        with Session(legacy_engine) as session:
            session.exec(
                text(
                    "CREATE TABLE user (id INTEGER PRIMARY KEY, email_address VARCHAR NOT NULL, "
                    "password_hash VARCHAR NOT NULL, is_recruiter BOOLEAN NOT NULL, "
                    "created_at DATETIME NOT NULL, failed_attempts INTEGER NOT NULL, locked_until DATETIME)"
                )
            )
            session.exec(
                text(
                    "CREATE TABLE profile (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, "
                    "first_name VARCHAR NOT NULL, last_name VARCHAR NOT NULL, last_updated DATETIME)"
                )
            )
            session.exec(
                text(
                    "CREATE TABLE job (id INTEGER PRIMARY KEY, recruiter_id INTEGER, "
                    "title VARCHAR NOT NULL, company_name VARCHAR NOT NULL, "
                    "description VARCHAR NOT NULL, location VARCHAR NOT NULL, "
                    "category VARCHAR NOT NULL, job_type VARCHAR NOT NULL, "
                    "job_schedule VARCHAR NOT NULL, is_active BOOLEAN NOT NULL, "
                    "posted_at DATETIME NOT NULL, deadline DATETIME)"
                )
            )
            session.exec(
                text(
                    "CREATE TABLE application (id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, "
                    "applicant_id INTEGER NOT NULL, resume_id INTEGER, status VARCHAR NOT NULL, "
                    "applied_at DATETIME NOT NULL, updated_at DATETIME)"
                )
            )
            session.commit()

        init_db(legacy_engine)

        with Session(legacy_engine) as session:
            profile_cols = {
                row[1] for row in session.exec(text("PRAGMA table_info(profile)")).all()
            }
            app_cols = {
                row[1] for row in session.exec(text("PRAGMA table_info(application)")).all()
            }
        assert {"company_name", "job_title", "location", "bio"} <= profile_cols
        assert "updated_by_id" in app_cols
    finally:
        legacy_engine.dispose()
