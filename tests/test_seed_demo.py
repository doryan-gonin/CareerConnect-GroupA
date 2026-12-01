"""Exercise the operator CLI against an isolated SQLite database and uploads."""

import json
import os
import secrets
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture
def demo_target(tmp_path):
    database = tmp_path / "target.db"
    uploads = tmp_path / "uploads"
    env = {
        **os.environ,
        "DATABASE_URL": f"sqlite:///{database}",
        "UPLOAD_DIR": str(uploads),
        "JWT_SECRET_KEY": secrets.token_hex(32),
        "PYTHONPATH": str(ROOT / "src"),
    }
    credentials = {role + "Password": secrets.token_hex(24) for role in ("candidate", "recruiter")}

    def run(*args, data=None):
        return subprocess.run(
            [sys.executable, str(ROOT / "utility" / "seed_demo.py"), "beta", *args],
            input=json.dumps(credentials if data is None else data),
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def initialize():
        subprocess.run(
            [sys.executable, "-c", "from backend.database import init_db; init_db()"],
            env=env,
            check=True,
        )

    return database, uploads, credentials, run, initialize


def snapshot(database):
    with sqlite3.connect(database) as db:
        return list(db.iterdump())


def result(process):
    assert process.returncode == 0, process.stderr
    return json.loads(process.stdout)


def test_seed_preview_install_and_rerun_preserve_unrelated_data(demo_target):
    database, uploads, _, run, initialize = demo_target
    initialize()
    with sqlite3.connect(database) as db:
        db.execute(
            """INSERT INTO user (email_address, password_hash, is_recruiter, created_at, failed_attempts)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP, 0)""",
            ("other-recruiter@example.com", "not-a-demo-login", True),
        )
        db.execute(
            """INSERT INTO job (recruiter_id, title, company_name, description, location, category,
            job_type, job_schedule, is_active, posted_at)
            VALUES (1, '[DEMO] Frontend Developer', 'Unrelated employer', '', '', '',
            'PERMANENT', 'FULL_TIME', 1, CURRENT_TIMESTAMP)"""
        )
    before = snapshot(database)
    assert result(run("--dry-run")) == {
        "created": False, "dryRun": True, "wouldCreate": True, "jobs": 6
    }
    assert snapshot(database) == before
    assert not list(uploads.iterdir())

    assert result(run()) == {"created": True, "jobs": 6, "accounts": 2, "applications": 1}
    with sqlite3.connect(database) as db:
        assert db.execute(
            "SELECT email_address, password_hash, is_recruiter FROM user WHERE id = 1"
        ).fetchone() == ("other-recruiter@example.com", "not-a-demo-login", 1)
        assert db.execute("SELECT company_name FROM job WHERE id = 1").fetchone() == (
            "Unrelated employer",
        )
        assert db.execute("SELECT DISTINCT company_name FROM job WHERE id != 1").fetchall() == [
            ("CareerConnect Demo — fictional employer",)
        ]
        assert db.execute(
            """SELECT job.title, application.status FROM application
            JOIN job ON job.id = application.job_id
            JOIN user ON user.id = application.applicant_id
            WHERE user.email_address = 'cc-demo-beta-candidate@example.com'"""
        ).fetchone() == ("[DEMO] Frontend Developer", "INTERVIEW")
        assert db.execute(
            """SELECT job.title, job.is_active FROM savedjob JOIN job ON job.id = savedjob.job_id
            ORDER BY job.title"""
        ).fetchall() == [("[DEMO] Backend Developer", 1), ("[DEMO] QA Engineer", 0)]
        assert db.execute("SELECT file_name FROM resume").fetchone() == ("demo-resume.pdf",)
    pdf = uploads / "careerconnect-demo-beta.pdf"
    assert b"Synthetic resume - React" in pdf.read_bytes()
    before = snapshot(database)
    mtime = pdf.stat().st_mtime_ns
    assert result(run("--dry-run")) == {
        "created": False, "dryRun": True, "wouldCreate": False, "jobs": 6
    }
    assert result(run()) == {"created": False, "jobs": 6}
    assert snapshot(database) == before
    assert pdf.stat().st_mtime_ns == mtime


def test_seed_refuses_reserved_account_and_partial_catalog(demo_target):
    database, uploads, credentials, run, initialize = demo_target
    initialize()
    with sqlite3.connect(database) as db:
        db.execute(
            """INSERT INTO user (email_address, password_hash, is_recruiter, created_at, failed_attempts)
            VALUES ('cc-demo-beta-recruiter@example.com', 'unrelated-legacy-hash', 0, CURRENT_TIMESTAMP, 0)"""
        )
    before = snapshot(database)
    rejected = run()
    assert rejected.returncode != 0
    assert "does not match" in rejected.stderr
    assert snapshot(database) == before
    assert not list(uploads.iterdir())

    with sqlite3.connect(database) as db:
        db.execute("DELETE FROM user WHERE email_address = 'cc-demo-beta-recruiter@example.com'")
    result(run())
    wrong_credentials = {**credentials, "recruiterPassword": secrets.token_hex(24)}
    before = snapshot(database)
    rejected = run(data=wrong_credentials)
    assert rejected.returncode != 0
    assert "does not match" in rejected.stderr
    assert all(password not in rejected.stderr for password in wrong_credentials.values())
    assert snapshot(database) == before

    with sqlite3.connect(database) as db:
        db.execute("DELETE FROM job WHERE title = '[DEMO] Data Analyst'")
    before = snapshot(database)
    rejected = run("--dry-run")
    assert rejected.returncode != 0
    assert "missing or duplicate postings" in rejected.stderr
    assert snapshot(database) == before
    assert (uploads / "careerconnect-demo-beta.pdf").is_file()


def test_seed_refuses_missing_target_and_existing_file(demo_target):
    database, uploads, _, run, initialize = demo_target
    rejected = run("--dry-run")
    assert rejected.returncode != 0
    assert "existing upload directory" in rejected.stderr
    assert not uploads.exists()

    uploads.mkdir()
    rejected = run("--dry-run")
    assert rejected.returncode != 0
    assert "database file does not exist" in rejected.stderr
    assert not database.exists()

    initialize()
    (uploads / "careerconnect-demo-beta.pdf").write_bytes(b"unrelated file")
    before = snapshot(database)
    rejected = run()
    assert rejected.returncode != 0
    assert "path is already in use" in rejected.stderr
    assert snapshot(database) == before
    assert (uploads / "careerconnect-demo-beta.pdf").read_bytes() == b"unrelated file"
