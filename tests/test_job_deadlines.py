from datetime import datetime, timedelta, timezone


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
