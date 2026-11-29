import traceback

import pytest

from backend.database import _database_url


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_database_url_uses_psycopg_and_requires_tls_by_default(scheme):
    # A password containing the substring sslmode should not disable the default.
    parsed = _database_url(
        f"{scheme}://user:fake-sslmode-password@example.invalid/db?connect_timeout=3"
    )
    assert parsed.drivername == "postgresql+psycopg"
    assert parsed.query == {"sslmode": "require", "connect_timeout": "3"}
    assert "fake-sslmode-password" not in str(parsed)


@pytest.mark.parametrize("sslmode", ["disable", "verify-full"])
def test_database_url_keeps_explicit_tls_mode(sslmode):
    parsed = _database_url(f"postgresql+psycopg://user@db/example?sslmode={sslmode}")
    assert parsed.query["sslmode"] == sslmode


def test_invalid_database_url_is_not_printed_in_traceback():
    marker = "fake-unredacted-url-secret"
    with pytest.raises(RuntimeError, match="Invalid DATABASE_URL") as caught:
        _database_url(f"postgresql+psycopg://user:{marker}@db:invalid-port/example")
    assert marker not in "".join(traceback.format_exception(caught.value))
