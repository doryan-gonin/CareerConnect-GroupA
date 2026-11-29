import os
from datetime import datetime, timedelta, timezone
from tempfile import gettempdir

import bcrypt
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

# Ignore developer configuration, including live database and provider credentials.
os.environ.update(
    TESTING="1",
    PYTHON_DOTENV_DISABLED="1",
    DATABASE_URL="sqlite://",
    UPLOAD_DIR=gettempdir(),  # The client fixture replaces this with a per-test directory.
    AI_MOCK_MODE="false",
    AI_API_KEY="",
    AI_API_BASE_URL="",
    AI_MODEL="",
)
os.environ.setdefault("JWT_SECRET_KEY", "careerconnect-test-secret-key-32-bytes")

from backend.database import get_session
from backend.main import app
from backend.models import (
    Application,
    ApplicationStatus,
    Job,
    JobSchedule,
    JobType,
    JobViewLog,
    Resume,
    User,
)
from backend.routers import profiles

TEST_NOW = datetime(2026, 6, 15, 12, 0, tzinfo=timezone.utc)  # Fixed UTC time for tests

# Creates an in-memory DB with static pool to ensure the same connection
sqlite_url = "sqlite://"
engine = create_engine(
    sqlite_url,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool
)

@pytest.fixture(autouse=True)
def setup_and_teardown_db():
    # Creates all tables before each test
    SQLModel.metadata.create_all(engine)
    
    yield  # Tests run here

    # Drops all tables after each test
    SQLModel.metadata.drop_all(engine)

@pytest.fixture(autouse=True)
def prevent_live_ai_requests(monkeypatch):
    # Provider-path tests replace this guard with their own stub response.
    def unexpected_post(*args, **kwargs):
        pytest.fail("AI HTTP requests must be stubbed")

    monkeypatch.setattr(httpx, "post", unexpected_post)


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(profiles, "UPLOAD_DIR", tmp_path)
    # Provides a test client with overridden DB dependency
    def override_get_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_session] = override_get_db

    # Yield the client so tests can use it
    with TestClient(app) as test_client:
        yield test_client

    # Clears override after the test
    app.dependency_overrides.clear()

@pytest.fixture
def db_session():
    with Session(engine) as session:
        yield session

@pytest.fixture
def login_headers(client):
    def login(user):
        response = client.post(
            "/api/auth/login",
            json={"email_address": user["email_address"], "password": user["password"]},
        )
        assert response.status_code == 200, response.text
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    return login


# ---------------------------------- Users -------------------------------------
@pytest.fixture
def test_user():
    # Creates a test user in the database for testing
    plain_password = "Test@123"
    hashed_password = bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

    with Session(engine) as session:
        db_user = User(
            email_address="test@example.com",
            password_hash=hashed_password
        )
        session.add(db_user)

        session.commit()
        session.refresh(db_user)

        return {
            "id": db_user.id, 
            "email_address": db_user.email_address,
            "password": plain_password
        }

@pytest.fixture
def second_user():
    plain_password = "Test@123"
    hashed_password = bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

    with Session(engine) as session:
        db_user = User(
            email_address="second@example.com",
            password_hash=hashed_password,
            is_recruiter=False,
        )
        session.add(db_user)
        session.commit()
        session.refresh(db_user)

        return {
            "id": db_user.id,
            "email_address": db_user.email_address,
            "password": plain_password,
            "is_recruiter": False,
        }

@pytest.fixture
def recruiter_user():
    plain_password = "Test@123"
    hashed_password = bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

    with Session(engine) as session:
        db_user = User(
            email_address="recruiter@example.com",
            password_hash=hashed_password,
            is_recruiter=True,
        )
        session.add(db_user)
        session.commit()
        session.refresh(db_user)

        return {
            "id": db_user.id,
            "email_address": db_user.email_address,
            "password": plain_password,
            "is_recruiter": True,
        }

@pytest.fixture
def other_recruiter_headers(client, login_headers):
    user = {"email_address": "other-recruiter@example.com", "password": "Recruiter@123"}
    response = client.post("/api/auth/register", json={**user, "is_recruiter": True})
    assert response.status_code == 201
    return login_headers(user)


# ---------------------------------- Resumes -----------------------------------
@pytest.fixture
def add_resumes_for_user(test_user, tmp_path):
    resumes = []

    with Session(engine) as session:
        for i in range(3):
            file_path = tmp_path / f"resume_{i}.pdf"
            file_path.write_bytes(b"%PDF-1.4 test PDF")

            resume = Resume(
                user_id=test_user["id"],
                file_name=f"resume_{i}.pdf",
                file_path=str(file_path),
                is_default=(i == 0)  # Make the first one default
            )
            session.add(resume)
            resumes.append(resume)

        session.commit()

        for resume in resumes:
            session.refresh(resume)

    return resumes

@pytest.fixture
def recruiter_job(client, recruiter_user, login_headers):
    response = client.post(
        "/api/jobs",
        json={
            "title": "Backend developer",
            "company_name": "Acme",
            "description": "Build APIs",
            "location": "Montreal",
            "category": "Engineering",
            "job_type": "Permanent",
            "job_schedule": "Full-time",
        },
        headers=login_headers(recruiter_user),
    )
    assert response.status_code == 201
    return response.json()


# ----------------------------------- Jobs -------------------------------------
# It is important to note that test_user in this case is the recruiter
# Since we are testing in an isolated environment, we can use the same user for 
# both recruiter and applicant roles
# Further tests will make sure that this isn't possible in the real-world
@pytest.fixture
def test_jobs(test_user):
    jobs = []
    with Session(engine) as session:
        for i in range(5):
            job = Job(
                recruiter_id = test_user["id"],
                title = f"Job Title {i + 1}",
                company_name = f"Company {i + 1}",
                description = f"Description for job {i + 1}",
                location = f"Location {i + 1}",
                category = "Design" if i == 4 else "Engineering",
                job_type = JobType.PERMANENT,
                job_schedule = JobSchedule.FULL_TIME,
                min_hours_per_week = 40,
                max_hours_per_week = 40,
                salary_min = 50000 + i * 1000,
                salary_max = 70000 + i * 1000,
                posted_at = TEST_NOW
            )

            session.add(job)
            jobs.append(job)

        session.commit()
        for job in jobs:
            session.refresh(job)

    return jobs

@pytest.fixture
def inactive_job(test_user):
    with Session(engine) as session:
        job = Job(
            recruiter_id=test_user["id"],
            title="Inactive Job",
            company_name="Inactive Company",
            description="This job should not be visible in search results.",
            location="Inactive Location",
            category="Engineering",
            job_type=JobType.PERMANENT,
            job_schedule=JobSchedule.FULL_TIME,
            is_active=False,
        )
        session.add(job)
        session.commit()
        session.refresh(job)
        return job

# --------------------------------- Analytics ----------------------------------
@pytest.fixture
def test_applications(test_user, test_jobs):
    with Session(engine) as session:
        for i, job in enumerate(test_jobs):
            application = Application(
                applicant_id = test_user["id"],
                job_id = job.id,
                applied_at = TEST_NOW - timedelta(days=i),
            )
            session.add(application)
        session.commit()
    return len(test_jobs)  # Return the number of applications created

@pytest.fixture
def test_searches(client, test_user, test_jobs): # We have a field keeping tracks of searches returning results (for the AI features)
    # Since we don't have a dedicated endpoint for searches, we have to simulate it by calling GET jobs with search parameters
    login_response = client.post("/api/auth/login", json ={"email_address": test_user["email_address"],"password": test_user["password"]})
    assert login_response.status_code == 200

    token = login_response.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    searches = [
        {"keyword": "Title 1"},
        {"keyword": "Title 2"},
        {"location": "Toronto"},
        {"category": "Engineering"},
        {"job_type": "Permanent"},
    ]

    for search_params in searches:
        response = client.get("/api/jobs", params=search_params, headers=headers)
        assert response.status_code == 200

    return len(searches)  # Return the number of searches made

@pytest.fixture
def test_views(test_user, test_jobs):
    with Session(engine) as session:
        for job in test_jobs:
            job_view = JobViewLog(
                user_id = test_user["id"],
                job_id = job.id,
                viewed_at = TEST_NOW
            )
            session.add(job_view)
        session.commit()
    return len(test_jobs)  # Return the number of views logged

# ------------------------------- Applications ---------------------------------
@pytest.fixture
def candidate_application(recruiter_user, second_user, tmp_path):
    """
    Creates an application where recruiter_user is recruiter and second_user is applicant.
    Returns recruiter_user, applicant_user, and the created application object.
    """
    with Session(engine) as session:
        job = Job(
            recruiter_id=recruiter_user["id"],
            title="Job Title 1",
            company_name="Company 1",
            description="Description for job 1",
            location="Location 1",
            category="Engineering",
            job_type=JobType.PERMANENT,
            job_schedule=JobSchedule.FULL_TIME,
            posted_at=TEST_NOW,
        )
        session.add(job)
        session.commit()
        session.refresh(job)

        resume_file = tmp_path / "applicant_resume.pdf"
        resume_file.write_bytes(b"%PDF-1.4 test resume")
        resume = Resume(
            user_id=second_user["id"],
            file_name=resume_file.name,
            file_path=str(resume_file),
            is_default=True,
        )
        session.add(resume)
        session.commit()
        session.refresh(resume)

        application = Application(
            job_id=job.id,
            applicant_id=second_user["id"],
            resume_id=resume.id,
            status=ApplicationStatus.APPLIED,
        )
        session.add(application)
        session.commit()
        session.refresh(application)

        return {
            "recruiter": recruiter_user,
            "applicant": second_user,
            "job": job,
            "job_id": job.id,
            "application_id": application.id,
        }
