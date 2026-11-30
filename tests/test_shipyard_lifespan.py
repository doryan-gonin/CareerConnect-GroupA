import asyncio
import importlib.util
from functools import partial
from pathlib import Path
from threading import Event
from unittest.mock import Mock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from starlette import staticfiles

from backend import config, database, main
from backend.services import deadline_service


@pytest.fixture
def shipyard_app(monkeypatch):
    root = Path(__file__).resolve().parents[1]
    monkeypatch.syspath_prepend(str(root))
    monkeypatch.setenv("CAREERCONNECT_REQUIRE_POSTGRES", "1")
    monkeypatch.setattr(config, "AI_MOCK_MODE", True)
    monkeypatch.delenv("TESTING")
    monkeypatch.delenv("JOB_DEADLINE_SWEEP_ENABLED", raising=False)
    # Construct a valid Shipyard URL with dummy credentials. Validation is
    # stubbed below, so this engine never connects.
    engine = create_engine(
        "postgresql+psycopg://careerconnect:unused@db:5432/careerconnect?sslmode=disable"
    )
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(main, "init_db", Mock(side_effect=AssertionError("runtime DDL")))
    monkeypatch.setattr(
        staticfiles, "StaticFiles", partial(staticfiles.StaticFiles, check_dir=False)
    )
    spec = importlib.util.spec_from_file_location("shipyard_app_under_test", root / "deploy/app.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    yield module
    engine.dispose()


def test_shipyard_validates_before_sweep_and_drains_it_on_shutdown(shipyard_app, monkeypatch):
    monkeypatch.setenv("JOB_DEADLINE_SWEEP_ENABLED", "true")
    validated, sweeping, finish_sweep, drained = Event(), Event(), Event(), Event()
    monkeypatch.setattr(shipyard_app, "validate_postgres_schema", validated.set)

    def sweep():
        assert validated.is_set()
        sweeping.set()
        assert finish_sweep.wait(5)
        drained.set()

    monkeypatch.setattr(deadline_service, "run_deadline_sweep_once", sweep)

    async def exercise_lifespan():
        incoming, outgoing = asyncio.Queue(), asyncio.Queue()
        shutdown_received = asyncio.Event()

        async def receive():
            message = await incoming.get()
            if message["type"] == "lifespan.shutdown":
                shutdown_received.set()
            return message

        app = asyncio.create_task(shipyard_app.app({"type": "lifespan"}, receive, outgoing.put))
        try:
            await incoming.put({"type": "lifespan.startup"})
            assert (await asyncio.wait_for(outgoing.get(), 3))["type"] == "lifespan.startup.complete"
            assert await asyncio.to_thread(sweeping.wait, 2), "Shipyard never started its sweep"
            await incoming.put({"type": "lifespan.shutdown"})
            await asyncio.wait_for(shutdown_received.wait(), 3)
            done, _ = await asyncio.wait({app}, timeout=0.05)
            assert not done, "Shutdown returned while the sweep was still writing"
            finish_sweep.set()
            assert (await asyncio.wait_for(outgoing.get(), 3))["type"] == "lifespan.shutdown.complete"
            assert drained.is_set()
        finally:
            finish_sweep.set()
            if not app.done():
                await incoming.put({"type": "lifespan.shutdown"})
                await asyncio.wait_for(app, 3)

    asyncio.run(exercise_lifespan())


@pytest.mark.parametrize("schema_ready", [True, False])
def test_shipyard_requires_explicit_opt_in_and_valid_schema(shipyard_app, monkeypatch, schema_ready):
    failure = RuntimeError("detail must not leak") if not schema_ready else None
    validate = Mock(side_effect=failure)
    sweep = Mock()
    monkeypatch.setattr(shipyard_app, "validate_postgres_schema", validate)
    monkeypatch.setattr(deadline_service, "run_deadline_sweep_once", sweep)
    if not schema_ready:
        monkeypatch.setenv("JOB_DEADLINE_SWEEP_ENABLED", "true")

    async def exercise_lifespan():
        messages = iter([{"type": "lifespan.startup"}, {"type": "lifespan.shutdown"}])
        sent = []

        async def receive():
            return next(messages)

        async def send(message):
            sent.append(message)
            await asyncio.sleep(0)  # Give any mistakenly scheduled task a turn.

        await asyncio.wait_for(shipyard_app.app({"type": "lifespan"}, receive, send), 3)
        return sent

    if schema_ready:
        assert asyncio.run(exercise_lifespan()) == [
            {"type": "lifespan.startup.complete"}, {"type": "lifespan.shutdown.complete"}
        ]
    else:
        assert asyncio.run(exercise_lifespan()) == [{
            "type": "lifespan.startup.failed", "message": "PostgreSQL schema validation failed"
        }]
    validate.assert_called_once()
    sweep.assert_not_called()
    main.init_db.assert_not_called()


def test_spa_html_responses_are_not_cached(shipyard_app, tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<html><div id=\"root\"></div></html>")
    monkeypatch.setattr(
        shipyard_app, "_web", staticfiles.StaticFiles(directory=tmp_path, html=True)
    )

    client = TestClient(shipyard_app.app)
    for path in ("/", "/jobs"):
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-cache, no-store, must-revalidate"


def test_scheduler_retries_after_a_failed_sweep(monkeypatch, caplog):
    monkeypatch.setattr(deadline_service, "JOB_DEADLINE_SWEEP_INTERVAL_SECONDS", 1)

    async def exercise_retry():
        loop = asyncio.get_running_loop()
        retried = asyncio.Event()
        sweep = Mock(side_effect=[RuntimeError("transient failure"), None])

        def run():
            sweep()
            loop.call_soon_threadsafe(retried.set)

        monkeypatch.setattr(deadline_service, "run_deadline_sweep_once", run)
        async with deadline_service.deadline_scheduler(enabled=True):
            await asyncio.wait_for(retried.wait(), 4)
        assert sweep.call_count == 2

    asyncio.run(exercise_retry())
    assert "Error while processing job deadlines; will retry." in caplog.text
