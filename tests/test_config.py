import sys
from pathlib import Path

import pytest


def test_config_constants():
    from backend import config

    assert config.BASE_DIR.is_dir()
    assert config.SECRET_KEY is not None and len(config.SECRET_KEY) > 0
    assert config.ALGORITHM == "HS256"
    assert config.ACCESS_TOKEN_EXPIRE_MINUTES == 30
    assert config.MAX_FAILED_ATTEMPTS == 5
    assert config.LOCKOUT_DURATION_MINUTES == 15
    assert "sqlite:///" in config.DATABASE_URL
    assert isinstance(config.UPLOAD_DIR, Path)


def test_config_missing_jwt_secret_key_raises(monkeypatch):
    monkeypatch.delenv("JWT_SECRET_KEY", raising=False)

    # If backend.config is already imported, remove it from sys.modules
    # and mock dotenv loading so it doesn't read the existing .env file
    monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: None)
    if "backend.config" in sys.modules:
        monkeypatch.delitem(sys.modules, "backend.config")

    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY is not set"):
        import importlib

        import backend.config

        importlib.reload(backend.config)


def test_config_ai_base_url_unset(monkeypatch):
    monkeypatch.delenv("AI_API_BASE_URL", raising=False)
    monkeypatch.setattr("dotenv.load_dotenv", lambda *args, **kwargs: None)
    if "backend.config" in sys.modules:
        monkeypatch.delitem(sys.modules, "backend.config")
    import importlib

    import backend.config

    reloaded = importlib.reload(backend.config)
    assert reloaded.AI_API_BASE_URL is None


def test_config_ai_base_url_override(monkeypatch):
    monkeypatch.setenv("AI_API_BASE_URL", "http://localhost:11434/v1")
    if "backend.config" in sys.modules:
        monkeypatch.delitem(sys.modules, "backend.config")
    import importlib

    import backend.config

    reloaded = importlib.reload(backend.config)
    assert reloaded.AI_API_BASE_URL == "http://localhost:11434/v1"


def test_config_ai_mock_mode(monkeypatch):
    monkeypatch.setenv("AI_MOCK_MODE", "true")
    if "backend.config" in sys.modules:
        monkeypatch.delitem(sys.modules, "backend.config")
    import importlib

    import backend.config

    reloaded = importlib.reload(backend.config)
    assert reloaded.AI_MOCK_MODE is True


def test_init_db_with_target_engine():
    from sqlalchemy import inspect
    from sqlmodel import create_engine

    from backend.database import init_db

    memory_engine = create_engine("sqlite://")
    try:
        init_db(memory_engine)
        inspector = inspect(memory_engine)
        table_names = inspector.get_table_names()
        assert "user" in table_names
        assert "job" in table_names
    finally:
        # Explicitly close the standalone SQLite connection.  Without this,
        # SQLAlchemy reports an unclosed connection during a later test.
        memory_engine.dispose()


def test_init_db_upgrades_existing_applications_and_profiles_without_losing_rows(tmp_path):
    from sqlalchemy import inspect, text
    from sqlmodel import create_engine

    from backend.database import init_db

    legacy_engine = create_engine(f"sqlite:///{tmp_path / 'legacy.db'}")
    try:
        with legacy_engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE TABLE application (id INTEGER PRIMARY KEY, status VARCHAR)"
            )
            connection.exec_driver_sql(
                "INSERT INTO application (id, status) VALUES (1, 'Interview')"
            )
            connection.exec_driver_sql(
                "CREATE TABLE profile (id INTEGER PRIMARY KEY, first_name VARCHAR)"
            )
            connection.exec_driver_sql("INSERT INTO profile (id, first_name) VALUES (1, 'Mira')")
        init_db(legacy_engine)
        init_db(legacy_engine)

        inspector = inspect(legacy_engine)
        assert {
            "links",
            "languages",
            "education",
            "experience",
            "updated_by_id",
            "attributed_at",
        } <= {column["name"] for column in inspector.get_columns("application")}
        assert any(
            fk["constrained_columns"] == ["updated_by_id"]
            and fk["referred_table"] == "user"
            and fk["referred_columns"] == ["id"]
            for fk in inspector.get_foreign_keys("application")
        )
        assert any(
            index["column_names"] == ["updated_by_id"]
            for index in inspector.get_indexes("application")
        )
        with legacy_engine.connect() as connection:
            assert connection.execute(
                text("SELECT id, status, links, updated_by_id, attributed_at FROM application")
            ).one() == (1, "Interview", None, None, None)
            assert connection.execute(
                text("SELECT id, first_name, company_name, job_title, location, bio FROM profile")
            ).one() == (1, "Mira", None, None, None, None)
    finally:
        legacy_engine.dispose()


@pytest.mark.anyio
async def test_lifespan_respects_testing_env(monkeypatch):
    import backend.main as main_module
    from backend.main import app, lifespan

    calls = []
    monkeypatch.setattr(main_module, "init_db", lambda *args, **kwargs: calls.append("init"))

    # When TESTING=1, lifespan should skip init_db
    monkeypatch.setenv("TESTING", "1")
    async with lifespan(app):
        pass
    assert len(calls) == 0

    # When TESTING is empty, lifespan should call init_db
    monkeypatch.delenv("TESTING", raising=False)
    async with lifespan(app):
        pass
    assert calls == ["init"]
