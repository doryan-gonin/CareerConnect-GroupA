"""Start the real API with disposable storage and offline AI for Playwright."""
import os
from pathlib import Path
import signal
import sys
from tempfile import TemporaryDirectory

import uvicorn


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    # Uvicorn re-raises SIGTERM after shutdown; exit through Python to clean up.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    with TemporaryDirectory(prefix="careerconnect-e2e-") as directory:
        os.environ.update({
            "DATABASE_URL": f"sqlite:///{directory}/e2e.db",
            "UPLOAD_DIR": f"{directory}/uploads",
            "JWT_SECRET_KEY": "e2e-only-secret-key-not-for-production",
            "AI_MOCK_MODE": "true",
            "AI_API_KEY": "",
            "AI_API_BASE_URL": "",
            "TESTING": "false",
        })
        uvicorn.run("backend.main:app", host="127.0.0.1", port=int(sys.argv[1]))
