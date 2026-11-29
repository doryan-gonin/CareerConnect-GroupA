"""Recruiter ownership rules for job management and applicant review."""

from sqlmodel import select

from backend.models import JobViewLog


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
