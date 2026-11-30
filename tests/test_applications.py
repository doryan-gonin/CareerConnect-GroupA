"""Applicant and recruiter API contracts for submitted applications."""

import pytest

from backend.models import ApplicationStatus


def test_applicant_can_list_and_view_their_application(
    client, candidate_application, login_headers
):
    application_id = candidate_application["application_id"]
    headers = login_headers(candidate_application["applicant"])

    listed = client.get("/api/applications/me", headers=headers)
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()] == [application_id]
    assert listed.json()[0]["job_title"] == candidate_application["job"].title

    detail = client.get(f"/api/applications/{application_id}", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["resume_name"] == "applicant_resume.pdf"


def test_apply_snapshots_profile_without_changing_it(
    client, candidate_application, recruiter_job, login_headers
):
    applicant_headers = login_headers(candidate_application["applicant"])
    recruiter_headers = login_headers(candidate_application["recruiter"])
    profile_sections = {
        "links": {"link_type": "github", "url": "https://github.com/candidate"},
        "languages": {"language": "French", "fluency_level": "Native"},
        "education": {"institution": "McGill", "degree": "B.Eng", "start_date": "2020-09-01"},
        "experience": {"company_name": "Acme", "job_title": "Developer"},
    }
    for section, item in profile_sections.items():
        added = client.post(f"/api/profiles/me/{section}", json=item, headers=applicant_headers)
        assert added.status_code == 201

    # Empty means opt out; explicit items override profile data; omitted sections use the profile.
    overrides = {"links": [], "languages": [{"language": "English", "fluency_level": "Fluent"}]}
    applied = client.post(
        f"/api/jobs/{recruiter_job['id']}/apply", json=overrides, headers=applicant_headers
    )
    assert applied.status_code == 201
    application_id = applied.json()["id"]

    profile = client.get("/api/profiles/me", headers=applicant_headers)
    assert profile.status_code == 200
    profile = profile.json()
    assert profile["languages"][0]["language"] == "French"
    assert profile["links"][0]["url"] == profile_sections["links"]["url"]
    removed = client.delete(
        f"/api/profiles/me/education/{profile['education'][0]['id']}", headers=applicant_headers
    )
    assert removed.status_code == 204

    applicant_list = client.get("/api/applications/me", headers=applicant_headers)
    recruiter_detail = client.get(f"/api/applications/{application_id}", headers=recruiter_headers)
    assert applicant_list.status_code == recruiter_detail.status_code == 200
    applicant_item = next(item for item in applicant_list.json() if item["id"] == application_id)
    for item in (applied.json(), applicant_item, recruiter_detail.json()):
        assert item["links"] == []
        assert item["languages"] == overrides["languages"]
        assert item["education"][0]["institution"] == "McGill"
        assert item["education"][0]["start_date"] == "2020-09-01"
        assert item["experience"][0]["job_title"] == "Developer"


def test_recruiter_status_update_filters_applicant_list_and_applicant_can_withdraw(
    client, candidate_application, login_headers
):
    applicant_headers = login_headers(candidate_application["applicant"])
    recruiter_headers = login_headers(candidate_application["recruiter"])
    application_id = candidate_application["application_id"]
    url = f"/api/applications/{application_id}"

    updated = client.patch(
        f"{url}/status",
        json={"status": ApplicationStatus.INTERVIEW.value},
        headers=recruiter_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == ApplicationStatus.INTERVIEW.value
    for status, expected in (
        (ApplicationStatus.APPLIED, []),
        (ApplicationStatus.INTERVIEW, [application_id]),
    ):
        result = client.get(
            "/api/applications/me", params={"status": status.value}, headers=applicant_headers
        )
        assert result.status_code == 200
        assert [item["id"] for item in result.json()] == expected

    assert client.delete(url, headers=applicant_headers).status_code == 200
    assert client.get("/api/applications/me", headers=applicant_headers).json() == []
    assert client.get(url, headers=applicant_headers).status_code == 404
    assert client.delete(url, headers=applicant_headers).status_code == 404
    assert (
        client.get(
            f"/api/jobs/{candidate_application['job_id']}/applications", headers=recruiter_headers
        ).json()
        == []
    )


def test_only_applicant_or_owning_recruiter_can_access_application(
    client, candidate_application, test_user, login_headers, other_recruiter_headers
):
    recruiter_headers = login_headers(candidate_application["recruiter"])
    applicant_headers = login_headers(candidate_application["applicant"])
    stranger_headers = login_headers(test_user)
    url = f"/api/applications/{candidate_application['application_id']}"

    assert client.get(url, headers=recruiter_headers).status_code == 200
    for headers in (stranger_headers, other_recruiter_headers):
        assert client.get(url, headers=headers).status_code == 403
    for headers in (recruiter_headers, stranger_headers):
        assert client.delete(url, headers=headers).status_code == 403
    for headers in (applicant_headers, other_recruiter_headers):
        assert (
            client.patch(f"{url}/status", json={"status": "Rejected"}, headers=headers).status_code
            == 403
        )
    assert (
        client.patch(
            "/api/applications/99999/status", json={"status": "Rejected"}, headers=recruiter_headers
        ).status_code
        == 404
    )
    assert client.get(url, headers=applicant_headers).json()["status"] == "Applied"


def test_apply_requires_own_resume_and_rejects_duplicates_and_cover_letters(
    client, recruiter_job, test_user, second_user, add_resumes_for_user, login_headers
):
    headers = login_headers(second_user)
    url = f"/api/jobs/{recruiter_job['id']}/apply"
    assert client.post(url, headers=headers).status_code == 400
    assert client.post("/api/jobs/99999/apply", headers=headers).status_code == 404

    upload = client.post(
        "/api/profiles/me/resumes",
        files={"file": ("candidate.pdf", b"%PDF-1.4 candidate", "application/pdf")},
        headers=headers,
    )
    assert upload.status_code == 201
    resume_id = upload.json()["id"]
    # A resume ID does not grant permission to use another candidate's file.
    assert add_resumes_for_user[0].user_id == test_user["id"]
    foreign_resume = client.post(
        url, json={"resume_id": add_resumes_for_user[0].id}, headers=headers
    )
    assert foreign_resume.status_code == 404
    cover_letter = client.post(
        url, json={"resume_id": resume_id, "cover_letter": "Hello"}, headers=headers
    )
    assert cover_letter.status_code == 418
    assert client.get("/api/applications/me", headers=headers).json() == []

    applied = client.post(url, json={"resume_id": resume_id}, headers=headers)
    assert applied.status_code == 201
    assert applied.json()["resume_id"] == resume_id
    assert applied.json()["cover_letter"] is None
    assert client.post(url, json={"resume_id": resume_id}, headers=headers).status_code == 409
    assert [item["id"] for item in client.get("/api/applications/me", headers=headers).json()] == [
        applied.json()["id"]
    ]


@pytest.mark.parametrize("blank_profile", [False, True], ids=["no-profile", "blank-name"])
def test_candidate_attribution_omits_recruiter_without_a_public_name(
    client, candidate_application, login_headers, blank_profile
):
    recruiter = candidate_application["recruiter"]
    recruiter_headers = login_headers(recruiter)
    applicant_headers = login_headers(candidate_application["applicant"])
    url = f"/api/applications/{candidate_application['application_id']}"

    if blank_profile:
        profile = client.put(
            "/api/profiles/me",
            json={"first_name": " ", "last_name": "\t"},
            headers=recruiter_headers,
        )
        assert profile.status_code == 200

    updated = client.patch(
        f"{url}/status",
        json={"status": ApplicationStatus.UNDER_REVIEW.value},
        headers=recruiter_headers,
    )
    assert updated.status_code == 200

    listed = client.get("/api/applications/me", headers=applicant_headers)
    detail = client.get(url, headers=applicant_headers)
    assert listed.status_code == detail.status_code == 200
    for application in (listed.json()[0], detail.json()):
        assert application["updated_by_id"] == recruiter["id"]
        assert application["updated_by_name"] is None


def test_status_update_records_and_exposes_recruiter_attribution(
    client, candidate_application, login_headers
):
    recruiter = candidate_application["recruiter"]
    applicant = candidate_application["applicant"]
    app_id = candidate_application["application_id"]
    recruiter_headers = login_headers(recruiter)
    applicant_headers = login_headers(applicant)

    profile = client.put(
        "/api/profiles/me",
        json={
            "first_name": "Alex",
            "last_name": "Rivera",
            "company_name": "Summit Talent",
            "job_title": "Hiring Manager",
        },
        headers=recruiter_headers,
    )

    assert profile.status_code == 200

    updated = client.patch(
        f"/api/applications/{app_id}/status",
        json={"status": ApplicationStatus.INTERVIEW.value},
        headers=recruiter_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["updated_by_id"] == recruiter["id"]
    assert updated.json()["updated_by_name"] == "Alex Rivera"
    assert updated.json()["updated_by_company"] == "Summit Talent"
    assert updated.json()["updated_by_title"] == "Hiring Manager"

    my_apps = client.get("/api/applications/me", headers=applicant_headers)
    assert my_apps.status_code == 200
    assert my_apps.json()[0]["updated_by_id"] == recruiter["id"]
    assert my_apps.json()[0]["updated_by_name"] == "Alex Rivera"
    assert my_apps.json()[0]["updated_by_company"] == "Summit Talent"
    assert my_apps.json()[0]["updated_by_title"] == "Hiring Manager"

    detail = client.get(f"/api/applications/{app_id}", headers=applicant_headers)
    assert detail.status_code == 200
    assert detail.json()["updated_by_name"] == "Alex Rivera"
