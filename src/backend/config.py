import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR: Path = Path(__file__).resolve().parent.parent.parent

# Load environment variables from .env file at the project root
load_dotenv(BASE_DIR / ".env")

SECRET_KEY: str | None = os.getenv("JWT_SECRET_KEY")
if not SECRET_KEY:
    raise RuntimeError("JWT_SECRET_KEY is not set. Create a .env file (see .env.example)")

ALGORITHM: str = os.getenv("JWT_ALGORITHM", "HS256")
ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30"))
MAX_FAILED_ATTEMPTS: int = int(os.getenv("MAX_FAILED_ATTEMPTS", "5"))
LOCKOUT_DURATION_MINUTES: int = int(os.getenv("LOCKOUT_DURATION_MINUTES", "15"))

DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'careerconnect_test.db'}")

UPLOAD_DIR: Path = Path(os.getenv("UPLOAD_DIR", BASE_DIR / "uploads" / "resumes"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

# OpenAI-compatible AI API Configuration
AI_API_KEY: str | None = os.getenv("AI_API_KEY")
AI_API_BASE_URL: str | None = os.getenv("AI_API_BASE_URL")
AI_MODEL: str | None = os.getenv("AI_MODEL")
AI_MOCK_MODE: bool = os.getenv("AI_MOCK_MODE", "false").lower() in ("true", "1")
AI_SUGGESTIONS_CACHE_TTL_MINUTES: int = int(os.getenv("AI_SUGGESTIONS_CACHE_TTL_MINUTES", "360"))

# Preserve beta's three-day reminder window for both reads and the sweep.
JOB_DEADLINE_REMINDER_HOURS = int(os.getenv("JOB_DEADLINE_REMINDER_HOURS", "72"))
JOB_DEADLINE_SWEEP_INTERVAL_SECONDS = int(os.getenv("JOB_DEADLINE_SWEEP_INTERVAL_SECONDS", "300"))
