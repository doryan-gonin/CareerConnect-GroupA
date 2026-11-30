"""Exercise deadline behavior against the disposable Shipyard smoke stack only."""

import json
import time
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen

from sqlalchemy import inspect, text

from backend.database import engine


def api(path, *, method="GET", payload=None, token=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode() if payload is not None else None
    request = Request(f"http://127.0.0.1:8080/api{path}", headers=headers, data=data, method=method)
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def new_user(name, *, recruiter=False):
    credentials = {"email_address": f"{name}@example.com", "password": "Synthetic-Only1!"}
    api("/auth/register", method="POST", payload={**credentials, "is_recruiter": recruiter})
    return api("/auth/login", method="POST", payload=credentials)["access_token"]


def wait_for(check, description):
    give_up = time.monotonic() + 12
    while time.monotonic() < give_up:
        if check():
            return
        time.sleep(0.2)
    raise AssertionError(description)


with engine.connect() as conn:
    assert conn.execute(text("SHOW server_version_num")).scalar_one() == "180007"
    inspector = inspect(conn)
    deadline_spec = next(
        column for column in inspector.get_columns("job") if column["name"] == "deadline"
    )
    assert deadline_spec["nullable"] and deadline_spec["type"].timezone
    assert any(index["column_names"] == ["deadline"] for index in inspector.get_indexes("job"))
    assert any(
        index["unique"] and index["column_names"] == ["dedupe_key"]
        for index in inspector.get_indexes("notification")
    )

candidate = new_user("deadline-candidate")
recruiter = new_user("deadline-recruiter", recruiter=True)
deadline = (datetime.now(timezone.utc) + timedelta(days=1)).replace(microsecond=0)
job = api(
    "/jobs",
    method="POST",
    token=recruiter,
    payload={
        "title": "Shipyard deadline posting",
        "company_name": "CareerConnect Labs",
        "description": "Exercise the deadline scheduler in the release image.",
        "location": "Montreal",
        "category": "Engineering",
        "deadline": deadline.astimezone(timezone(timedelta(hours=5, minutes=45))).isoformat(),
    },
)
assert datetime.fromisoformat(job["deadline"]) == deadline
job_id = job["id"]
api(f"/jobs/{job_id}/save", method="POST", token=candidate)


def reminder_count():
    with engine.connect() as conn:
        return conn.execute(
            text(
                "SELECT count(*) FROM notification WHERE notification_type = 'DEADLINE_REMINDER'"
                " AND reference_type = 'job_deadline' AND reference_id = :job"
            ),
            {"job": job_id},
        ).scalar_one()


# No notification GET has run: this row can only come from the ASGI sweep.
wait_for(lambda: reminder_count() == 1, "The Shipyard sweep did not create a reminder")
for _ in range(2):
    reminders = api("/notifications", token=candidate)["notifications"]
    assert [(item["notification_type"], item["reference_id"]) for item in reminders] == [
        ("deadline_reminder", job_id)
    ]
assert reminder_count() == 1

# Set the timestamp in the disposable fixture instead of tying correctness to
# how much of a real-time deadline remains after network or test setup delays.
with engine.begin() as conn:
    conn.execute(
        text("UPDATE job SET deadline = now() - interval '1 minute' WHERE id = :job"),
        {"job": job_id},
    )
wait_for(
    lambda: api("/jobs/mine", token=recruiter)[0]["is_active"] is False,
    "The Shipyard sweep did not persist the archive",
)
bookmarks = api("/saved-jobs", token=candidate)["saved_jobs"]
assert [(item["job_id"], item["job"]["is_active"]) for item in bookmarks] == [(job_id, False)]
assert reminder_count() == 1
print(
    "Shipyard PostgreSQL 18.7 deadline sweep passed (UTC round trip, proactive reminder, dedupe, archive)."
)
