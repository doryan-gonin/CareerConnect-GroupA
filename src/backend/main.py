# ENTRYPOINT
from contextlib import asynccontextmanager
from os import getenv

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.database import init_db
from backend.routers import (
    analytics,
    applications,
    auth,
    interview,
    jobs,
    notifications,
    profiles,
    saved_jobs,
)
from backend.services.deadline_service import deadline_scheduler


@asynccontextmanager
async def lifespan(app: FastAPI):
    if getenv("TESTING", "").lower() not in ("true", "1"):
        init_db()

    async with deadline_scheduler():
        yield


app = FastAPI(title="CareerConnect", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Good for testing
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api/auth")
app.include_router(profiles.router, prefix="/api/profiles")
app.include_router(jobs.router, prefix="/api/jobs")
app.include_router(applications.router, prefix="/api/applications")
app.include_router(analytics.router, prefix="/api/analytics")
app.include_router(notifications.router, prefix="/api/notifications")
app.include_router(interview.router, prefix="/api/interview")
app.include_router(saved_jobs.router, prefix="/api/saved-jobs")


@app.get("/")
def read_root():
    return {"message": "Hello World", "status": "running"}


if __name__ == "__main__":
    import uvicorn

    # HF routes internal container traffic through port 7860
    port = int(getenv("PORT", 7860))
    uvicorn.run("backend.main:app", host="0.0.0.0", port=port, reload=True)
