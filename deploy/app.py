"""Serve the built SPA and the unchanged backend on one origin."""

from os import getenv
from pathlib import Path

from sqlalchemy import inspect
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException
from starlette.responses import JSONResponse, Response
from starlette.staticfiles import StaticFiles
from starlette.types import Receive, Scope, Send

# Do this before importing backend.database: an empty URL otherwise triggers
# URL parsing, and an absent URL would select the local-development default.
if not getenv("DATABASE_URL"):
    raise RuntimeError("The release image requires an explicit DATABASE_URL")

from backend.config import AI_API_BASE_URL, AI_API_KEY, AI_MOCK_MODE, AI_MODEL
from backend.database import engine
from backend.main import app as backend
from backend.services.deadline_service import deadline_scheduler
from deploy.postgres_schema import validate as validate_postgres_schema

shipyard = getenv("CAREERCONNECT_REQUIRE_POSTGRES") == "1"
if shipyard and (
    engine.url.drivername != "postgresql+psycopg"
    or engine.url.username != "careerconnect"
    or engine.url.host != "db"
    or engine.url.port != 5432
    or engine.url.database != "careerconnect"
    or not engine.url.password
    or engine.url.query != {"sslmode": "disable"}
):
    raise RuntimeError("Shipyard requires its private PostgreSQL DATABASE_URL")

if not AI_MOCK_MODE:
    provider_settings = {
        "AI_API_BASE_URL": AI_API_BASE_URL,
        "AI_API_KEY": AI_API_KEY,
        "AI_MODEL": AI_MODEL,
    }
    missing = [name for name, value in provider_settings.items() if not value or not value.strip()]
    if missing:
        raise RuntimeError(f"Live AI requires: {', '.join(missing)}")

_web_root = Path(__file__).resolve().parents[1] / "web"
_web = StaticFiles(directory=_web_root, html=True)
_backend_paths = {
    backend.openapi_url,
    backend.docs_url,
    backend.swagger_ui_oauth2_redirect_url,
    backend.redoc_url,
}


def _database_ready() -> bool:
    try:
        return inspect(engine).has_table("user")
    except SQLAlchemyError:
        return False


async def app(scope: Scope, receive: Receive, send: Send) -> None:
    if scope["type"] == "lifespan" and shipyard:
        # Shipyard runtime performs no DDL. Only the operator initializes or
        # migrates its schema; a missing or broken schema fails closed.
        await receive()
        try:
            await run_in_threadpool(validate_postgres_schema)
        except Exception:
            await send(
                {"type": "lifespan.startup.failed", "message": "PostgreSQL schema validation failed"}
            )
            return
        # Shipyard opts in only after rehearsing rollback to the old enum reader.
        enabled = getenv("JOB_DEADLINE_SWEEP_ENABLED", "").lower() in ("true", "1")
        async with deadline_scheduler(enabled=enabled):
            await send({"type": "lifespan.startup.complete"})
            await receive()
        await send({"type": "lifespan.shutdown.complete"})
        return
    if scope["type"] != "http":
        await backend(scope, receive, send)
        return

    path = scope["path"]
    if path == "/healthz" and scope["method"] in {"GET", "HEAD"}:
        # Exercise both the SPA build and a real read against the app's database.
        ready = (_web_root / "index.html").is_file() and await run_in_threadpool(_database_ready)
        response = JSONResponse(
            {"status": "ok" if ready else "unavailable"}, status_code=200 if ready else 503
        )
    elif path == "/api" or path.startswith("/api/") or path in _backend_paths:
        await backend(scope, receive, send)
        return
    else:
        try:
            response = await _web.get_response(path.lstrip("/"), scope)
        except HTTPException as exc:
            # SPA routes fall back to index.html; missing built assets stay 404.
            asset = path.startswith("/assets/") or Path(path).suffix
            if exc.status_code == 404 and not asset:
                response = await _web.get_response("index.html", scope)
            else:
                response = Response(status_code=exc.status_code, headers=exc.headers)

    if response.media_type == "text/html":
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"

    await response(scope, receive, send)
