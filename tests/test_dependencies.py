"""Required authentication rejects invalid credentials while public browsing stays available."""

from datetime import datetime, timedelta, timezone

import jwt
import pytest

from backend.config import ALGORITHM, SECRET_KEY


@pytest.mark.parametrize(
    ("claims", "reason"),
    [
        pytest.param(None, "Invalid or expired token.", id="malformed"),
        pytest.param({"sub": "1"}, "Invalid or expired token.", id="missing-token-id"),
        pytest.param({"jti": "test-token"}, "Invalid token subject.", id="missing-subject"),
        pytest.param(
            {"sub": "not-a-number", "jti": "test-token"},
            "Invalid token subject.",
            id="invalid-subject",
        ),
        pytest.param({"sub": "99999", "jti": "test-token"}, "User not found.", id="unknown-user"),
        pytest.param(
            {"sub": "1", "jti": "test-token", "exp": 0}, "Invalid or expired token.", id="expired"
        ),
    ],
)
def test_required_auth_rejects_invalid_tokens(client, claims, reason):
    token = "not-a-jwt"
    if claims is not None:
        expiry = datetime.now(timezone.utc) + timedelta(minutes=5)
        token = jwt.encode({"exp": expiry, **claims}, SECRET_KEY, algorithm=ALGORITHM)
    result = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert result.status_code == 401
    assert result.json()["detail"] == reason


def test_optional_auth_ignores_invalid_and_revoked_tokens(
    client, test_user, test_jobs, login_headers
):
    revoked_headers = login_headers(test_user)
    assert client.post("/api/auth/logout", headers=revoked_headers).status_code == 204
    path = f"/api/jobs/{test_jobs[0].id}"
    public = client.get(path)
    assert public.status_code == 200

    for headers in ({"Authorization": "Bearer not-a-jwt"}, revoked_headers):
        detail = client.get(path, headers=headers)
        assert detail.status_code == 200
        assert detail.json() == public.json()
        # An ignored token must not grant access to authenticated filters.
        assert (
            client.get("/api/jobs", params={"ai_suggested": True}, headers=headers).status_code
            == 401
        )
