"""Synthetic HTTP checks for the disposable beta PostgreSQL upgrade rehearsal."""

import json
import sys
from pathlib import Path
from urllib.request import Request, urlopen

FIXTURE = Path("/data/beta-upgrade-fixture.json")
PASSWORD = "Synthetic-Only1!"
PDF = b"%PDF-1.4 synthetic upgrade fixture\n%%EOF"


def request(path, *, token=None, method="GET", payload=None, pdf=False):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    if pdf:
        headers["Content-Type"] = "multipart/form-data; boundary=fixture"
        body = (
            b'--fixture\r\nContent-Disposition: form-data; name="file"; filename="upgrade.pdf"\r\n'
            b"Content-Type: application/pdf\r\n\r\n" + PDF + b"\r\n--fixture--\r\n"
        )
    elif payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode()
    else:
        body = None
    with urlopen(
        Request(f"http://127.0.0.1:8080{path}", data=body, headers=headers, method=method),
        timeout=15,
    ) as response:
        result = response.read()
        return (
            json.loads(result)
            if response.headers.get_content_type() == "application/json"
            else result
        )


def login(email):
    return request(
        "/api/auth/login", method="POST", payload={"email_address": email, "password": PASSWORD}
    )["access_token"]


def register(email, is_recruiter=False):
    return request(
        "/api/auth/register",
        method="POST",
        payload={
            "email_address": email,
            "password": PASSWORD,
            "is_recruiter": is_recruiter,
        },
    )


def seed():
    recruiter_email = "prior-recruiter@example.com"
    candidate_email = "prior-candidate@example.com"
    recruiter_id = register(recruiter_email, is_recruiter=True)["id"]
    register(candidate_email)
    recruiter, candidate = login(recruiter_email), login(candidate_email)
    request(
        "/api/profiles/me",
        token=recruiter,
        method="PUT",
        payload={"first_name": "Mira", "last_name": "Example"},
    )
    job = request(
        "/api/jobs",
        token=recruiter,
        method="POST",
        payload={
            "title": "Prior beta posting",
            "company_name": "Northwind",
            "description": "Build accessible software",
            "location": "Montréal",
            "category": "Engineering",
        },
    )
    request(
        "/api/jobs",
        token=recruiter,
        method="POST",
        payload={
            "title": "Newer posting with no applicants",
            "company_name": "Northwind",
            "description": "Build products",
            "location": "Montréal",
            "category": "Engineering",
        },
    )
    resume = request("/api/profiles/me/resumes", token=candidate, method="POST", pdf=True)
    application = request(
        f"/api/jobs/{job['id']}/apply",
        token=candidate,
        method="POST",
        payload={
            "resume_id": resume["id"],
            "languages": [{"language": "French", "fluency_level": "Native"}],
        },
    )
    path = f"/api/applications/{application['id']}"
    request(f"{path}/status", token=recruiter, method="PATCH", payload={"status": "Under Review"})
    FIXTURE.write_text(
        json.dumps(
            {
                "recruiter_email": recruiter_email,
                "candidate_email": candidate_email,
                "recruiter_id": recruiter_id,
                "job_id": job["id"],
                "application_id": application["id"],
                "prior_application": request(path, token=candidate),
                "prior_notifications": request("/api/notifications", token=candidate)[
                    "notifications"
                ],
            }
        )
    )


def check_phase(phase):
    fixture = json.loads(FIXTURE.read_text())
    recruiter, candidate = login(fixture["recruiter_email"]), login(fixture["candidate_email"])
    job_id, application_id = fixture["job_id"], fixture["application_id"]
    path = f"/api/applications/{application_id}"
    initial = request(path, token=candidate)
    statuses = {
        "prior-online": "Under Review",
        "upgrade": "Under Review",
        "rollback": "Interview",
        "forward": "Offered",
    }
    assert initial["status"] == statuses[phase]
    keys = fixture["prior_application"].keys() - {"status", "updated_at"}
    assert {key: initial[key] for key in keys} == {
        key: fixture["prior_application"][key] for key in keys
    }
    assert (
        request(f"/api/jobs/{job_id}/applications/{application_id}/resume", token=recruiter) == PDF
    )
    assert request("/api/profiles/me", token=recruiter)["first_name"] == "Mira"
    notifications = request("/api/notifications", token=candidate)["notifications"]
    assert all(previous in notifications for previous in fixture["prior_notifications"])
    if phase == "prior-online":
        assert "updated_by_id" not in initial
        assert initial["updated_at"] == fixture["prior_application"]["updated_at"]
        assert request("/api/jobs/mine", token=recruiter)[1]["id"] == job_id
    elif phase == "upgrade":
        assert initial["updated_at"] == fixture["prior_application"]["updated_at"]
        assert initial["updated_by_id"] is None
        jobs = request("/api/jobs/mine", token=recruiter)
        assert jobs[0]["id"] == job_id and jobs[0]["application_count"] == 1
        applicants = f"/api/jobs/{job_id}/applications"
        assert (
            request(
                f"{applicants}?language=frEncH&status=Under%20Review&sort_by=status&sort_order=asc",
                token=recruiter,
            )[0]["id"]
            == application_id
        )
        assert request(f"{applicants}?language=German", token=recruiter) == []
        assert request("/api/jobs/mine?sort_by=posted_at", token=recruiter)[1]["id"] == job_id
        request(
            "/api/profiles/me",
            token=recruiter,
            method="PUT",
            payload={"bio": "Synthetic retained bio"},
        )
        updated = request(
            f"{path}/status", token=recruiter, method="PATCH", payload={"status": "Interview"}
        )
        assert updated["updated_by_name"] == "Mira Example"
        assert updated["updated_by_id"] == fixture["recruiter_id"]
    elif phase == "rollback":
        assert "updated_by_id" not in initial
        assert any(
            "Updated by Mira Example." in notification["message"] for notification in notifications
        )
        request(f"{path}/status", token=recruiter, method="PATCH", payload={"status": "Offered"})
    else:
        assert (
            request(f"/api/profiles/recruiters/{fixture['recruiter_id']}", token=candidate)["bio"]
            == "Synthetic retained bio"
        )
        applicants = f"/api/jobs/{job_id}/applications"
        for response in (
            initial,
            request("/api/applications/me", token=candidate)[0],
            request(applicants, token=recruiter)[0],
        ):
            assert response["updated_by_id"] is None
            assert response["updated_by_name"] is None
        no_op = request(
            f"{path}/status", token=recruiter, method="PATCH", payload={"status": "Offered"}
        )
        assert no_op["updated_by_id"] is None
        changed = request(
            f"{path}/status", token=recruiter, method="PATCH", payload={"status": "Rejected"}
        )
        assert changed["updated_by_id"] == fixture["recruiter_id"]
        assert changed["updated_by_name"] == "Mira Example"
        assert request(path, token=candidate)["updated_by_id"] == fixture["recruiter_id"]
    for route in ("/", f"/jobs/{job_id}"):
        expected = (
            "CareerConnect Beta" if phase in {"prior-online", "rollback"} else "Career Connect"
        )
        assert f"<title>{expected}</title>".encode() in request(route)


if __name__ == "__main__":
    phase = sys.argv[1]
    if phase == "seed":
        seed()
    else:
        check_phase(phase)
    print(f"Beta synthetic rehearsal phase passed: {phase}")
