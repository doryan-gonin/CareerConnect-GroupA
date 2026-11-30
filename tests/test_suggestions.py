"""Acceptance tests for the cached AI suggested postings flow."""

import json

import httpx
import pytest
from sqlmodel import select

from backend.models import JobSuggestion
from backend.services import suggestion_service


@pytest.fixture
def stub_suggestions_provider(monkeypatch):
    def configure(content):
        monkeypatch.setattr(suggestion_service, "AI_API_BASE_URL", "https://api.example.test/v1")
        monkeypatch.setattr(suggestion_service, "AI_API_KEY", "test-key")
        monkeypatch.setattr(suggestion_service, "AI_MODEL", "test-model")
        calls = []

        def post(url, *, json, headers, timeout):
            calls.append(json)
            request = httpx.Request("POST", url)
            if content is None:
                raise httpx.ConnectError("provider unavailable", request=request)
            return httpx.Response(
                200, request=request, json={"choices": [{"message": {"content": content}}]}
            )

        monkeypatch.setattr(httpx, "post", post)
        return calls

    return configure


def test_ai_filter_includes_explanation(client, test_user, test_jobs, login_headers):
    headers = login_headers(test_user)
    response = client.get("/api/jobs", params={"ai_suggested": True}, headers=headers)

    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == len(test_jobs)
    assert all(job["ai_suggested"] for job in payload["jobs"])
    assert all(job["suggestion_justification"] for job in payload["jobs"])


def test_refresh_clears_stale_rows_only_for_the_current_applicant(
    client,
    recruiter_user,
    recruiter_job,
    test_user,
    second_user,
    test_jobs,
    db_session,
    login_headers,
):
    job_id = recruiter_job["id"]
    first_headers = login_headers(test_user)
    second_headers = login_headers(second_user)
    for headers in (first_headers, second_headers):
        suggestions = client.get("/api/jobs", params={"ai_suggested": True}, headers=headers)
        assert suggestions.status_code == 200
        assert job_id in {job["id"] for job in suggestions.json()["jobs"]}

    close = client.delete(f"/api/jobs/{job_id}", headers=login_headers(recruiter_user))
    assert close.status_code == 200
    refresh = client.post("/api/jobs/suggestions/refresh", headers=first_headers)
    assert refresh.status_code == 200
    assert refresh.json()["count"] == len(test_jobs)

    # Closed jobs never appear in public results. Inspect the cache itself to
    # verify the stale row was pruned only from the applicant who refreshed.
    stale_rows = db_session.exec(select(JobSuggestion).where(JobSuggestion.job_id == job_id)).all()
    assert [row.user_id for row in stale_rows] == [second_user["id"]]


def test_refresh_requires_applicant(client, recruiter_user, login_headers):
    url = "/api/jobs/suggestions/refresh"
    assert client.post(url).status_code == 401
    assert client.post(url, headers=login_headers(recruiter_user)).status_code == 403


def test_ai_filter_requires_authentication(client, test_jobs):
    response = client.get("/api/jobs", params={"ai_suggested": "true"})
    assert response.status_code == 401


def test_candidate_login_skips_provider_and_suggestions_generate_on_demand(
    client, test_user, test_jobs, login_headers, stub_suggestions_provider
):
    first, second, third = test_jobs[:3]
    provider_calls = stub_suggestions_provider(
        json.dumps(
            {
                "suggestions": [
                    {"job_id": first.id, "score": 1.4, "justification": "Strong match"},
                    {"job_id": second.id, "score": 0.9, "justification": " "},
                    {"job_id": third.id, "score": "not numeric", "justification": "Invalid score"},
                    {"job_id": 99999, "score": 0.99, "justification": "Unknown job"},
                ]
            }
        )
    )

    headers = login_headers(test_user)
    assert len(provider_calls) == 0

    params = {"sort_by": "suggestion"}
    response = client.get("/api/jobs", params=params, headers=headers)
    assert response.status_code == 200
    assert len(provider_calls) == 1

    cached = client.get("/api/jobs", params=params, headers=headers)
    assert cached.status_code == 200
    assert len(provider_calls) == 1
    assert cached.json() == response.json()

    ranked = response.json()["jobs"]
    assert ranked[0]["id"] == first.id
    assert ranked[0]["suggestion_score"] == 1.0
    assert ranked[0]["suggestion_justification"] == "Strong match"
    assert {item["id"] for item in ranked} == {job.id for job in test_jobs}
    assert all(item["suggestion_score"] == 0.0 for item in ranked[1:])


@pytest.mark.parametrize("content", [None, "not JSON", '{"suggestions": "not a list"}'])
def test_refresh_falls_back_to_candidate_preferences_on_provider_failure(
    client, test_user, test_jobs, login_headers, stub_suggestions_provider, content
):
    headers = login_headers(test_user)
    match = test_jobs[0]
    assert client.get(f"/api/jobs/{match.id}", headers=headers).status_code == 200
    search = client.get(
        "/api/jobs", params={"location": match.location, "min_salary": 50000}, headers=headers
    )
    assert search.status_code == 200
    provider_calls = stub_suggestions_provider(content)

    refreshed = client.get(
        "/api/jobs", params={"sort_by": "suggestion", "refresh_suggestions": True}, headers=headers
    )
    assert refreshed.status_code == 200
    assert len(provider_calls) == 1
    ranked = refreshed.json()["jobs"]
    assert len(ranked) == len(test_jobs)
    assert ranked[0]["id"] == match.id
    assert ranked[0]["suggestion_score"] > ranked[1]["suggestion_score"]
    for explanation in ("salary preference", "location from your searches", "typical weekly hours"):
        assert explanation in ranked[0]["suggestion_justification"]
