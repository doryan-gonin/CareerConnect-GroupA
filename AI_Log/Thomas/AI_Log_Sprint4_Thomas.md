> **IMPORTANT SUBMISSION NOTE:**
> According to the SOEN 341 project guidelines, each team member must upload a **PDF report** of their AI log to their personal subdirectory (`AI_Log/<Name>/`). 
> Please export or convert this Markdown document into `AI_Log_Sprint4_Thomas.pdf` (e.g., using VS Code Markdown PDF export, pandoc, or browser print-to-PDF) before the final sprint evaluation.

---

# AI Usage & Validation Log — Sprint 4

* **Student Name**: Thomas Martel
* **Course**: SOEN 341 — Software Process (Fall 2026)
* **Project**: CareerConnect — Job Search and Application Tracking Platform
* **Sprint**: Sprint 4
* **Directory**: `AI_Log/Thomas/`

---

## Instructions for AI Assistants and Contributors

> **Note for AI assistants**: Whenever assisting Thomas with tasks (requirements, planning, code generation, debugging, testing, or documentation), append a new entry to the [Logged AI Interactions](#logged-ai-interactions) section below using the standard 8-field format.

### Standard Entry Template
```markdown
### Entry [X]: [Task ID / Title]
* **Task ID / Title**: [Short description]
* **Purpose of AI Use**: [Brainstorming / Requirements Analysis / Coding / Debugging / Testing / Documentation / Review]
* **Chat Link or Prompt/Response**: [Link to conversation or reference to Appendix item]
* **AI-Suggested Content**: [Concise summary of what the AI proposed, suggested, or generated]
* **Validation**: [How the output was verified, e.g., manual review, running pytest suite, git diff check, comparison against sprint guidelines]
* **Decision**: [Accepted | Modified before use | Rejected]
* **Reflection**: [Brief reflection on what was learned and whether the AI assistance was useful]
* **Responsible Person**: Thomas Martel
```

---

## Logged AI Interactions

### Entry 1: Job Posting Deadlines Architecture & Multi-Step Implementation Plan
* **Task ID / Title**: Job Posting Deadlines Architecture & Multi-Step Implementation Plan
* **Purpose of AI Use**: Requirements analysis, architecture design, branching setup, and phased planning.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 1.
* **AI-Suggested Content**: 
  - Inspected existing backend models, routers, saved-job flows, notification service, PostgreSQL schema emitter (`deploy/postgres_schema.py`), and `utility/seed_demo.py` (noting `seed_demo.py` already anticipated a `Job.deadline` field).
  - Formulated a 6-step implementation plan (`implementation_plan.md`) covering branch creation, DB models/migrations, deadline CRUD and expiry guards, approaching-deadline notifications and background auto-archiving, backend tests/seeding, and frontend UI integration.
  - Created and switched to feature branch `feat/job-deadlines` from `main`.
* **Validation**: 
  - Reviewed the 6-step plan, confirmed reuse of `Job.is_active = False` for auto-archiving, specified that saved-job approaching-deadline notifications should skip users who already applied to the job, and approved incremental step-by-step execution with manual review between steps.
* **Decision**: Accepted and modified before use (clarified skipping notifications when a user has already applied to the saved job).
* **Reflection**: Auditing `deploy/postgres_schema.py` and `seed_demo.py` before writing code ensured schema naming alignment and avoided downstream deployment mismatches.
* **Responsible Person**: Thomas Martel

### Entry 2: Database Models, Schemas, and Migration Logic for Job Deadlines
* **Task ID / Title**: Database Models, Schemas, and Migration Logic for Job Deadlines
* **Purpose of AI Use**: Data modeling, Pydantic/SQLModel schema design, and SQLite/PostgreSQL migration alignment.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 2.
* **AI-Suggested Content**: 
  - Updated `src/backend/models.py`: added indexed `Job.deadline: datetime | None`, `SavedJob.deadline_notified_for: datetime | None` for per-deadline reminder deduplication, `deadline` fields on `JobCreate`/`JobUpdate`/`JobResponse`, `JobSortBy.DEADLINE`, and `NotificationType.DEADLINE_APPROACHING`.
  - Updated `init_db()` in `src/backend/database.py` to execute safe `ALTER TABLE` / `CREATE INDEX IF NOT EXISTS` SQLite migrations for `job.deadline`, `ix_job_deadline`, and `savedjob.deadline_notified_for`.
* **Validation**: 
  - Verified PostgreSQL DDL generation via `PYTHONPATH=src .venv/bin/python -m deploy.postgres_schema emit` to confirm the new columns, index, and enum label.
  - Executed `pytest tests/ -v` confirming all 160 existing tests pass with zero regressions.
  - Reviewed and committed as `8f7a358`.
* **Decision**: Accepted.
* **Reflection**: Tracking `deadline_notified_for` directly on `SavedJob` prevents duplicate reminders while automatically supporting a fresh reminder if a recruiter extends a job's deadline.
* **Responsible Person**: Thomas Martel

### Entry 3: Deadline CRUD, Validation, and Expiry Guards Across Routers and Suggestions
* **Task ID / Title**: Deadline CRUD, Validation, and Expiry Guards Across Routers and Suggestions
* **Purpose of AI Use**: Backend API development, input validation, and query filtering.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 3.
* **AI-Suggested Content**: 
  - Created `src/backend/services/deadline_service.py` with shared UTC normalization and expiry helpers (`utc_now`, `as_utc`, `normalize_deadline`, `is_job_expired`, `active_deadline_filter`).
  - Updated `src/backend/routers/jobs.py` to persist and normalize `deadline` on `create_job` and `update_job`, reject past deadlines (HTTP 422), block reactivating expired postings unless the deadline is extended or cleared, support `sort_by=deadline` (`nullslast()`), and return 404 on expired postings in `get_job_by_id`, `record_job_view`, and `apply_to_job`.
  - Updated `src/backend/routers/saved_jobs.py` to reject saving expired jobs (`404`) while preserving visibility of previously saved postings in `list_saved_jobs`.
  - Updated `src/backend/services/suggestion_service.py` to exclude expired jobs from `refresh_suggestions`.
* **Validation**: 
  - Ran `pytest tests/ -v` (160/160 passing) and reviewed diffs prior to committing as `01b20fc`.
* **Decision**: Accepted.
* **Reflection**: Enforcing expiry checks at both query/endpoint boundaries and in background sweeps prevents candidates from saving or applying to expired postings between sweeps.
* **Responsible Person**: Thomas Martel

### Entry 4: Approaching-Deadline Notifications and Background Auto-Archiving Service
* **Task ID / Title**: Approaching-Deadline Notifications and Background Auto-Archiving Service
* **Purpose of AI Use**: Backend service architecture, notification generation, and async background scheduling.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 4.
* **AI-Suggested Content**: 
  - Added `JOB_DEADLINE_REMINDER_HOURS` (default `48`) and `JOB_DEADLINE_SWEEP_INTERVAL_SECONDS` (default `300`) to `src/backend/config.py`.
  - Added `notify_job_deadline_approaching` in `src/backend/services/notification_service.py` creating `NotificationType.DEADLINE_APPROACHING` notifications (`reference_type="job"`, `reference_id=job.id`) and updating `saved_job.deadline_notified_for`.
  - Added `process_job_deadlines`, `run_deadline_sweep_once`, and `deadline_sweep_loop` in `src/backend/services/deadline_service.py` to auto-archive active jobs past their deadline (`is_active = False`) and notify saved-job users within the reminder window while skipping users who already applied and avoiding duplicate reminders.
  - Updated `lifespan` in `src/backend/main.py` to start `deadline_sweep_loop` on startup (skipped when `TESTING=1`) and cancel it cleanly on shutdown.
  - Added missing `User` import in `src/backend/services/notification_service.py` identified during review.
* **Validation**: 
  - Ran `pytest tests/test_config.py tests/test_notifications.py -v` (16/16 passing) and full suite `pytest tests/ -v` (160/160 passing).
  - Reviewed `notification_service.py` imports during code review, caught the missing `User` import, verified fix with `pytest tests/test_notifications.py -v` (9/9 passing), and committed as `224ac41`.
* **Decision**: Accepted and modified before commit (added missing `User` model import in `notification_service.py`).
* **Reflection**: Keeping `process_job_deadlines(session, now=...)` deterministic and separate from the `asyncio` loop made testing expiry and notification windows straightforward without relying on wall-clock sleeps.
* **Responsible Person**: Thomas Martel

### Entry 5: Seeding Updates and Comprehensive Backend Deadline Test Suite
* **Task ID / Title**: Seeding Updates and Comprehensive Backend Deadline Test Suite
* **Purpose of AI Use**: Automated testing, fixture design, and development seeding.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 5.
* **AI-Suggested Content**: 
  - Updated `utility/seedjobs.py` to assign sample approaching and future deadlines to selected seeded postings while leaving others open-ended.
  - Authored `tests/test_job_deadlines.py` covering deadline CRUD, UTC normalization, sorting, past-deadline and reopen validation, expired job guards across search/view/save/apply, approaching-deadline notifications, deduplication, deadline extensions, skipping users who already applied, auto-archiving visibility in saved jobs and recruiter dashboards, and legacy SQLite schema migration via `init_db()`.
* **Validation**: 
  - Diagnosed two initial test fixture timestamp issues (an earlier hardcoded reference date and a 96-hour distant job colliding with a 4-day sweep) and corrected them.
  - Ran `pytest tests/test_job_deadlines.py -v` (6/6 passing) and full `pytest tests/ -v` (166/166 passing).
  - Committed as `5eefb06`.
* **Decision**: Accepted.
* **Reflection**: Testing both positive reminder paths and exclusion rules (already-applied users, inactive jobs, duplicate sweeps, and extended deadlines) verified all edge cases reliably.
* **Responsible Person**: Thomas Martel

### Entry 6: Frontend Job Deadline UI Integration and Playwright E2E Coverage
* **Task ID / Title**: Frontend Job Deadline UI Integration and Playwright E2E Coverage
* **Purpose of AI Use**: Frontend React UI development, timezone-safe date formatting, and E2E test authoring.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 6.
* **AI-Suggested Content**: 
  - Created `src/frontend/src/utils/deadline.js` with UTC-safe date parsing (`parseBackendUtcDate`), `datetime-local` input conversion (`toDateTimeLocalInput`, `fromDateTimeLocalInput`), future validation, formatting (`formatDeadline`), and 48-hour warning detection (`isDeadlineApproaching`).
  - Added optional `Application Deadline` inputs to `CreateJobForm.jsx` and `EditJobForm.jsx` (with `Clear deadline` action).
  - Added `Soonest Deadline` sorting to `JobSearchPageNavbar.jsx` and displayed formatted deadlines and `Closing soon` badges in `JobSearchPage.jsx`, `JobDetailPage.jsx`, `SavedJobsSection.jsx`, and `RecruiterDashboard.jsx`.
  - Added Playwright E2E specs in `src/frontend/e2e/recruiter-postings.spec.js` and `src/frontend/e2e/saved-jobs.spec.js`.
* **Validation**: 
  - Verified frontend lint (`npm --prefix src/frontend run lint`: 0 errors) and production build (`npm --prefix src/frontend run build`: succeeded).
  - Re-ran backend test suite (`pytest tests/ -v`: 166/166 passing).
  - Committed as `efa5110`.
* **Decision**: Accepted.
* **Reflection**: Centralizing backend UTC date parsing in `utils/deadline.js` avoided browser local-timezone misinterpretation of ISO strings lacking a trailing `Z`.
* **Responsible Person**: Thomas Martel

### Entry 7: Debugging & Fixing Python 3.15.2 / SQLModel `UTCDateTime` Startup Errors
* **Task ID / Title**: Debugging & Fixing Python 3.15.2 / SQLModel `UTCDateTime` Startup Errors
* **Purpose of AI Use**: Runtime debugging, dependency compatibility troubleshooting, and refactoring.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 7.
* **AI-Suggested Content**: 
  - Diagnosed `make backend` / `uv run` runtime errors after `.venv` synced to Python 3.15.2 and `sqlmodel>=0.0.50`: SQLModel's `UTCDateTime` column processor now enforces timezone-aware `datetime` values on bind parameters and raises `ValueError: Datetime values must have timezone information` when given naive datetimes.
  - Refactored `deadline_service.py` (removed `utc_now_naive` and `.replace(tzinfo=None)` stripping), `notification_service.py`, `utility/seedjobs.py`, and `tests/test_job_deadlines.py` to keep all `datetime` objects timezone-aware UTC (`as_utc` / `utc_now`).
* **Validation**: 
  - Verified `TestClient(app)` startup (`init_db` + `deadline_sweep_loop`) and `GET /api/jobs` returned HTTP 200 with zero exceptions.
  - Executed `uv run pytest tests/ -v` under Python 3.15.2 confirming all 166/166 tests pass.
  - Committed as `40ae42e`.
* **Decision**: Accepted.
* **Reflection**: Running `uv run` against the locked Python 3.15.2 environment exposed a breaking `sqlmodel` `UTCDateTime` contract change that older Python 3.14 site-packages did not enforce.
* **Responsible Person**: Thomas Martel

### Entry 8: UI Polish — Red Closed Job Badges & Navbar "AI Interview Prep" Label Update
* **Task ID / Title**: UI Polish — Red Closed Job Badges & Navbar "AI Interview Prep" Label Update
* **Purpose of AI Use**: UI styling refinement, navigation label update, and E2E selector maintenance.
* **Chat Link or Prompt/Response**: Local AI Assistant session (Conversation ID: `c0bdac9e-f1e8-4190-83ca-e7e0f7a07316`). Reference: Appendix 8.
* **AI-Suggested Content**: 
  - Updated `Closed` job status badges in `SavedJobsSection.jsx` and `RecruiterDashboard.jsx` from gray (`bg-gray-100 text-gray-600`) to red (`bg-red-50 text-red-700 ring-1 ring-red-600/20`) for clearer visual distinction on auto-archived and closed jobs.
  - Renamed the candidate navigation link in `Navbar.jsx` from `"Interview Prep"` to `"AI Interview Prep"`, and updated the corresponding Playwright link selectors in `src/frontend/e2e/auth-navigation.spec.js` and `src/frontend/e2e/candidate-activity.spec.js`.
* **Validation**: 
  - Ran `npm --prefix src/frontend run lint` (0 errors) and `npm --prefix src/frontend run build` (`vite build` succeeded) after each change.
  - Committed as `0a76010` and `8ad638e`.
* **Decision**: Accepted.
* **Reflection**: Searching across `e2e/` specs whenever UI labels change prevents silent Playwright selector regressions in CI.
* **Responsible Person**: Thomas Martel

---

## Appendix: Extended Prompts & Responses (Optional)

### Appendix 1: Context for Entry 1
* **Context**: Planning the job deadlines, saved-job reminders, and auto-archiving feature on a new feature branch.
* **Key Queries**:
  1. Auditing existing `Job`, `SavedJob`, `Notification`, and deployment schema structures (`deploy/postgres_schema.py`, `utility/seed_demo.py`).
  2. Producing a 6-step incremental implementation plan (`implementation_plan.md`) and creating branch `feat/job-deadlines`.
  3. Refining notification eligibility to skip users who already applied to a saved job.

### Appendix 2: Context for Entry 2
* **Context**: Step 2 database and schema additions for deadlines and reminder tracking.
* **Key Queries**:
  1. Adding `Job.deadline`, `SavedJob.deadline_notified_for`, `JobSortBy.DEADLINE`, and `NotificationType.DEADLINE_APPROACHING`.
  2. Extending `init_db()` in `src/backend/database.py` for existing SQLite databases and checking `deploy/postgres_schema.py emit`.

### Appendix 3: Context for Entry 3
* **Context**: Step 3 CRUD, validation, sorting, and expiry enforcement.
* **Key Queries**:
  1. Rejecting past deadlines and disallowing reactivation of expired postings without extending/clearing the deadline.
  2. Filtering expired jobs out of search, detail, view logging, applying, saving, and AI suggestions.

### Appendix 4: Context for Entry 4
* **Context**: Step 4 background deadline sweep and saved-job notification service.
* **Key Queries**:
  1. Configurable `JOB_DEADLINE_REMINDER_HOURS` and `JOB_DEADLINE_SWEEP_INTERVAL_SECONDS`.
  2. Deduplicated `DEADLINE_APPROACHING` notifications skipping already-applied users, plus `lifespan` async loop management and fixing the missing `User` import in `notification_service.py`.

### Appendix 5: Context for Entry 5
* **Context**: Step 5 seeding and comprehensive pytest coverage.
* **Key Queries**:
  1. Adding realistic sample deadlines in `utility/seedjobs.py`.
  2. Writing `tests/test_job_deadlines.py` and verifying 166/166 backend tests pass.

### Appendix 6: Context for Entry 6
* **Context**: Step 6 frontend deadline inputs, badges, sorting, and Playwright specs.
* **Key Queries**:
  1. Handling UTC-naive/aware strings safely in browser local time via `src/frontend/src/utils/deadline.js`.
  2. Updating recruiter forms, job search/detail views, saved jobs list, and E2E tests.

### Appendix 7: Context for Entry 7
* **Context**: Resolving Python 3.15.2 + `sqlmodel>=0.0.50` `UTCDateTime` bind errors when running `make backend`.
* **Key Queries**:
  1. Identifying `ValueError: Datetime values must have timezone information` inside `deadline_sweep_loop` and `/api/jobs`.
  2. Removing `.replace(tzinfo=None)` across backend services, seed scripts, and tests and verifying 166/166 `uv run pytest` passes.

### Appendix 8: Context for Entry 8
* **Context**: Manual testing follow-up UI refinements.
* **Key Queries**:
  1. Updating `Closed` badges to red in `SavedJobsSection.jsx` and `RecruiterDashboard.jsx`.
  2. Renaming `"Interview Prep"` to `"AI Interview Prep"` in `Navbar.jsx` and updating E2E selectors.
