import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.schema import CreateSchema, DropSchema
from sqlmodel import Session, SQLModel, create_engine

from backend.database import get_session
from backend.main import app
from backend.routers import profiles

# Optionally run the same contract against PostgreSQL in a fresh, isolated schema.
postgres_url = os.getenv("TEST_RESUME_POSTGRES_URL")


@pytest.fixture(params=["sqlite", *(["postgresql"] if postgres_url else [])])
def resume_engine(request, tmp_path):
    if request.param == "sqlite":
        engine = create_engine(f"sqlite:///{tmp_path / 'resumes.db'}")

        @event.listens_for(engine, "connect")
        def enable_foreign_keys(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")

        try:
            SQLModel.metadata.create_all(engine)
            yield engine
        finally:
            engine.dispose()
    else:
        engine = create_engine(postgres_url)
        schema = f"test_resume_{uuid4().hex}"
        try:
            with engine.begin() as connection:
                connection.execute(CreateSchema(schema))
            try:
                isolated_engine = engine.execution_options(schema_translate_map={None: schema})
                SQLModel.metadata.create_all(isolated_engine)
                yield isolated_engine
            finally:
                with engine.begin() as connection:
                    connection.execute(DropSchema(schema, cascade=True))
        finally:
            engine.dispose()


@pytest.fixture
def resume_client(resume_engine, monkeypatch, tmp_path):
    monkeypatch.setattr(profiles, "UPLOAD_DIR", tmp_path)

    def resume_session():
        with Session(resume_engine) as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_session, resume_session)
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


def register(client, email, *, is_recruiter=False):
    credentials = {"email_address": email, "password": "Test@123"}
    response = client.post("/api/auth/register", json={**credentials, "is_recruiter": is_recruiter})
    assert response.status_code == 201, response.text
    response = client.post("/api/auth/login", json=credentials)
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


RESUMES_URL = "/api/profiles/me/resumes"
PDF = b"%PDF-1.4\n%Submitted resume"


def upload_resume(client, applicant, filename):
    response = client.post(
        RESUMES_URL,
        headers=applicant,
        files={"file": (filename, PDF, "application/pdf")},
    )
    assert response.status_code == 201, response.text
    return response.json()


@pytest.fixture
def job_application_setup(resume_client):
    client = resume_client
    applicant = register(client, "applicant@example.com")
    recruiter = register(client, "recruiter@example.com", is_recruiter=True)
    job = client.post(
        "/api/jobs",
        headers=recruiter,
        json={
            "title": "Developer",
            "company_name": "Acme",
            "description": "Build APIs.",
            "location": "Montreal",
            "category": "Engineering",
        },
    )
    assert job.status_code == 201, job.text
    return applicant, recruiter, f"/api/jobs/{job.json()['id']}"


def submit_application(client, applicant, job_url, resume_id):
    response = client.post(f"{job_url}/apply", headers=applicant, json={"resume_id": resume_id})
    assert response.status_code == 201, response.text
    return f"{job_url}/applications/{response.json()['id']}/resume"


def test_cannot_delete_submitted_resume(resume_client, job_application_setup):
    client = resume_client
    applicant, recruiter, job_url = job_application_setup
    resume = upload_resume(client, applicant, "submitted.pdf")
    download_url = submit_application(client, applicant, job_url, resume["id"])
    before = client.get(download_url, headers=recruiter)
    assert (before.status_code, before.content) == (200, PDF)

    deletion = client.delete(f"{RESUMES_URL}/{resume['id']}", headers=applicant)
    after = client.get(download_url, headers=recruiter)
    assert (deletion.status_code, after.status_code, after.content) == (409, 200, PDF)
    assert client.get(RESUMES_URL, headers=applicant).json() == [resume]


def test_cannot_delete_resume_submitted_while_deletion_is_pending(
    resume_client, resume_engine, job_application_setup
):
    client = resume_client
    applicant, recruiter, job_url = job_application_setup
    resume = upload_resume(client, applicant, "submitted.pdf")
    fallback = upload_resume(client, applicant, "fallback.pdf")
    download_url = None

    # Let a second request commit an application just before deletion's first write.
    def submit_before_resume_write(_conn, _cursor, _sql, _params, context, _executemany):
        nonlocal download_url
        if (
            download_url is None
            and (context.isupdate or context.isdelete)
            and context.compiled.statement.table.name == "resume"
        ):
            download_url = submit_application(client, applicant, job_url, resume["id"])

    event.listen(resume_engine, "before_cursor_execute", submit_before_resume_write)
    try:
        deletion = client.delete(f"{RESUMES_URL}/{resume['id']}", headers=applicant)
    finally:
        event.remove(resume_engine, "before_cursor_execute", submit_before_resume_write)

    assert download_url is not None
    download = client.get(download_url, headers=recruiter)
    assert (deletion.status_code, download.status_code, download.content) == (409, 200, PDF)
    assert client.get(RESUMES_URL, headers=applicant).json() == [resume, fallback]


def test_delete_unused_default_resume_removes_pdf_and_promotes_latest(resume_client, tmp_path):
    client = resume_client
    applicant = register(client, "applicant@example.com")
    default = upload_resume(client, applicant, "default.pdf")
    older = upload_resume(client, applicant, "older.pdf")
    latest = upload_resume(client, applicant, "latest.pdf")
    assert default["is_default"] is True

    response = client.delete(f"{RESUMES_URL}/{default['id']}", headers=applicant)

    assert response.status_code == 204, response.text
    assert client.get(RESUMES_URL, headers=applicant).json() == [
        {**latest, "is_default": True},
        older,
    ]
    assert client.get(f"{RESUMES_URL}/{default['id']}", headers=applicant).status_code == 404
    assert not list(tmp_path.glob("*default.pdf"))
    assert len(list(tmp_path.glob("*.pdf"))) == 2
