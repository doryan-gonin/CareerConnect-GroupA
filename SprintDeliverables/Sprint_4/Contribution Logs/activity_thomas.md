# Sprint 4 Contribution & Activity Log

* **Team Member**: Thomas Martel
* **Role**: Full-Stack Developer / Frontend & Backend
* **Project**: CareerConnect (SOEN 341 - Fall 2026)
* **Sprint**: Sprint 4
* **Total Estimated Time Spent**: ~4.5 Hours

---

## Instructions for AI Assistants and Contributors

> **Note for AI assistants**: Whenever helping Thomas with tasks (features, bug fixes, refactoring, tests, or documentation) during Sprint 4:
> 1. Append a new numbered entry to the `Detailed Activity Breakdown` table (or update existing related entries if consolidating work).
> 2. Ensure each entry includes a clear activity description, realistic estimated time spent, and exact links to commits, PRs, issues, or documentation.
> 3. Update the `Total Estimated Time Spent` in the metadata header at the top of this document.
> 4. Keep the `Summary of Deliverables & Artifacts Contributed` section at the bottom up-to-date with any new PRs, issues, or documents.

### Row Template for Activity Table
```markdown
| **[#]** | **[Activity Title]**<br>[Detailed description of what was done, architecture decisions, or problem solved.] | [X] hrs / min | • Commit: [`[hash]`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/[full_hash])<br>• [PR #[num]: [PR Title]](https://github.com/doryan-gonin/CareerConnect-GroupA/pull/[num]) |
```

---

## Detailed Activity Breakdown

| # | Activity / Description | Time Spent | References & Links |
| :--- | :--- | :---: | :--- |
| **1** | **Job Deadlines Architecture & Phased Implementation Planning**<br>Audited existing `Job`, `SavedJob`, `Notification`, `seed_demo.py`, and `deploy/postgres_schema.py` code to design a 6-step implementation plan for job posting deadlines, approaching-deadline notifications for saved jobs (skipping users who already applied), and automatic deadline-based job archiving. Created feature branch `feat/job-deadlines`. | 25 min | • Branch: `feat/job-deadlines`<br>• Inspected: `src/backend/models.py`, `deploy/postgres_schema.py`, `utility/seed_demo.py` |
| **2** | **Database Models, Schemas & SQLite/PostgreSQL Migration Support**<br>Added indexed `deadline: datetime \| None` to `Job`, `deadline_notified_for: datetime \| None` to `SavedJob`, `deadline` fields to `JobCreate`/`JobUpdate`/`JobResponse`, `JobSortBy.DEADLINE`, and `NotificationType.DEADLINE_APPROACHING` in `models.py`. Extended `init_db()` in `database.py` with idempotent SQLite migrations for `job.deadline`, `ix_job_deadline`, and `savedjob.deadline_notified_for`, and verified PostgreSQL DDL via `deploy.postgres_schema emit`. | 30 min | • Commit: [`8f7a358`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/8f7a3584a7f90b0446ef410d928158b8bc4fcfe2)<br>• Files: `src/backend/models.py`, `src/backend/database.py` |
| **3** | **Job Deadline CRUD, Validation & Expiry Guards**<br>Created `deadline_service.py` with shared UTC normalization and expiry helpers (`utc_now`, `as_utc`, `normalize_deadline`, `is_job_expired`, `active_deadline_filter`). Updated `routers/jobs.py` to persist/normalize deadlines, reject past deadlines (HTTP 422), block reactivating expired postings without extending/clearing the deadline, support `sort_by=deadline`, and return 404 for expired postings on detail/view/apply routes. Updated `routers/saved_jobs.py` to block saving expired jobs and `suggestion_service.py` to exclude expired jobs from recommendations. | 45 min | • Commit: [`01b20fc`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/01b20fcb5534652f5225e6299bac24e35ac3a1e9)<br>• Files: `src/backend/services/deadline_service.py`, `src/backend/routers/jobs.py`, `src/backend/routers/saved_jobs.py`, `src/backend/services/suggestion_service.py` |
| **4** | **Approaching-Deadline Notifications & Background Auto-Archiving Service**<br>Added configurable `JOB_DEADLINE_REMINDER_HOURS` (`48`) and `JOB_DEADLINE_SWEEP_INTERVAL_SECONDS` (`300`) in `config.py`. Implemented `notify_job_deadline_approaching` in `notification_service.py` (emitting `deadline_approaching` notifications linked to `job.id` and fixing a missing `User` model import). Built `process_job_deadlines`, `run_deadline_sweep_once`, and `deadline_sweep_loop` in `deadline_service.py` to auto-archive expired jobs (`is_active = False`) and notify saved-job users within the approaching window while skipping users who already applied and preventing duplicate reminders. Wired lifecycle startup/shutdown in `main.py` (disabled when `TESTING=1`). | 50 min | • Commit: [`224ac41`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/224ac41c98415d4cadaa88f21221c4e6acd9103d)<br>• Files: `src/backend/config.py`, `src/backend/main.py`, `src/backend/services/deadline_service.py`, `src/backend/services/notification_service.py` |
| **5** | **Seeding Updates & Comprehensive Backend Deadline Test Suite**<br>Updated `utility/seedjobs.py` to assign sample approaching and future deadlines to seeded jobs. Authored `tests/test_job_deadlines.py` covering CRUD, UTC normalization, sorting, past-deadline/reopen validation, expiry guards, approaching-deadline notifications, deduplication, deadline extension re-notification, skipping already-applied users, auto-archiving visibility in saved jobs and recruiter dashboards, and legacy SQLite migration via `init_db()` (166/166 backend tests passing). | 45 min | • Commit: [`5eefb06`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/5eefb068809f05aef06d6d717a87bb490f593885)<br>• Files: `tests/test_job_deadlines.py`, `utility/seedjobs.py` |
| **6** | **Frontend Deadline UI Integration & Playwright E2E Coverage**<br>Created `src/frontend/src/utils/deadline.js` for UTC-safe parsing, `datetime-local` conversion, future validation, formatting, and 48-hour warning detection. Added optional `Application Deadline` inputs (and `Clear deadline` action) in `CreateJobForm.jsx` and `EditJobForm.jsx`. Added `Soonest Deadline` sorting in `JobSearchPageNavbar.jsx` and displayed deadlines + `Closing soon` badges across `JobSearchPage.jsx`, `JobDetailPage.jsx`, `SavedJobsSection.jsx`, and `RecruiterDashboard.jsx`. Added E2E tests in `recruiter-postings.spec.js` and `saved-jobs.spec.js`. | 55 min | • Commit: [`efa5110`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/efa51108c65acd2bfb9ca7ca45bdd37cc7562e21)<br>• Files: `src/frontend/src/utils/deadline.js`, `CreateJobForm.jsx`, `EditJobForm.jsx`, `JobDetailPage.jsx`, `JobSearchPage.jsx`, `JobSearchPageNavbar.jsx`, `RecruiterDashboard.jsx`, `SavedJobsSection.jsx`, `recruiter-postings.spec.js`, `saved-jobs.spec.js` |
| **7** | **Python 3.15.2 / SQLModel `UTCDateTime` Compatibility Fix**<br>Diagnosed runtime `ValueError` during `make backend` startup caused by `sqlmodel>=0.0.50` enforcing timezone-aware datetimes on `UTCDateTime` columns. Refactored `deadline_service.py`, `notification_service.py`, `utility/seedjobs.py`, and `tests/test_job_deadlines.py` to keep all `datetime` values timezone-aware UTC and verified `TestClient(app)` lifespan startup plus 166/166 `uv run pytest` passes under Python 3.15.2. | 25 min | • Commit: [`40ae42e`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/40ae42e9be7ae96d3ae03a602903b4066798369c)<br>• Files: `src/backend/services/deadline_service.py`, `src/backend/services/notification_service.py`, `utility/seedjobs.py`, `tests/test_job_deadlines.py` |
| **8** | **UI Polish & Manual Testing Verification (`Closed` Badge & Navbar Rename)**<br>Updated `Closed` job status badges in `SavedJobsSection.jsx` and `RecruiterDashboard.jsx` to red (`bg-red-50 text-red-700 ring-1 ring-red-600/20`) for clear visual contrast on closed and auto-archived postings. Renamed `"Interview Prep"` to `"AI Interview Prep"` in `Navbar.jsx` and updated matching Playwright E2E selectors in `auth-navigation.spec.js` and `candidate-activity.spec.js`. Verified clean `oxlint` and `vite build` runs and executed manual end-to-end testing. | 25 min | • Commits: [`0a76010`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/0a760100b0070866a67007a701f5c48b2dff21a5), [`8ad638e`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/8ad638ec1cf97060f4c7852eae9665a22384a7ab)<br>• Files: `SavedJobsSection.jsx`, `RecruiterDashboard.jsx`, `Navbar.jsx`, `auth-navigation.spec.js`, `candidate-activity.spec.js` |

---

## Summary of Deliverables & Artifacts Contributed
* **Git Branch**:
  * `feat/job-deadlines` (Job posting deadlines, saved-job reminders, auto-archiving, frontend UI, and Sprint 4 UI polish)
* **Commits Authored in Sprint 4**:
  * [`8f7a358`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/8f7a3584a7f90b0446ef410d928158b8bc4fcfe2): `feat: add job deadline support and migration logic`
  * [`01b20fc`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/01b20fcb5534652f5225e6299bac24e35ac3a1e9): `feat: add deadline service and enforce job expiration validation in routers`
  * [`224ac41`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/224ac41c98415d4cadaa88f21221c4e6acd9103d): `feat: add background service for automated job deadline reminders and archiving`
  * [`5eefb06`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/5eefb068809f05aef06d6d717a87bb490f593885): `test: add comprehensive test suite for job deadlines and notifications`
  * [`efa5110`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/efa51108c65acd2bfb9ca7ca45bdd37cc7562e21): `feat: add job application deadline feature with UI and E2E tests`
  * [`40ae42e`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/40ae42e9be7ae96d3ae03a602903b4066798369c): `refactor: use timezone-aware datetimes for job deadlines across services and tests`
  * [`0a76010`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/0a760100b0070866a67007a701f5c48b2dff21a5): `ui: update closed job status styling to red badge`
  * [`8ad638e`](https://github.com/doryan-gonin/CareerConnect-GroupA/commit/8ad638ec1cf97060f4c7852eae9665a22384a7ab): `refactor: rename Interview Prep link to AI Interview Prep in navbar and tests`
* **Source Code & Components**:
  * `src/backend/models.py`: Added `Job.deadline`, `SavedJob.deadline_notified_for`, `JobSortBy.DEADLINE`, `NotificationType.DEADLINE_APPROACHING`, and schema updates.
  * `src/backend/database.py`: Added SQLite migrations for `job.deadline`, `ix_job_deadline`, and `savedjob.deadline_notified_for`.
  * `src/backend/config.py`: Added `JOB_DEADLINE_REMINDER_HOURS` and `JOB_DEADLINE_SWEEP_INTERVAL_SECONDS`.
  * `src/backend/services/deadline_service.py`: Timezone-aware UTC helpers, expiry filtering, `process_job_deadlines`, `run_deadline_sweep_once`, and `deadline_sweep_loop`.
  * `src/backend/services/notification_service.py`: `notify_job_deadline_approaching` and `User` model import fix.
  * `src/backend/services/suggestion_service.py`: Excluded expired jobs from `refresh_suggestions`.
  * `src/backend/routers/jobs.py` & `src/backend/routers/saved_jobs.py`: Deadline CRUD, past-deadline/reactivation validation, `deadline` sorting, and expiry guards.
  * `src/backend/main.py`: FastAPI `lifespan` background deadline sweep lifecycle management.
  * `utility/seedjobs.py`: Sample approaching and future deadlines for local development seeding.
  * `src/frontend/src/utils/deadline.js`: Shared UTC-safe deadline parsing, input conversion, validation, and formatting utilities.
  * `src/frontend/src/components/CreateJobForm.jsx` & `EditJobForm.jsx`: Optional `Application Deadline` inputs, validation, and `Clear deadline` action.
  * `src/frontend/src/components/JobSearchPageNavbar.jsx`, `JobSearchPage.jsx`, `JobDetailPage.jsx`, `SavedJobsSection.jsx`, `RecruiterDashboard.jsx`, `Navbar.jsx`: Deadline display, `Soonest Deadline` sorting, `Closing soon` badges, red `Closed` badges, and `"AI Interview Prep"` navbar label.
* **Testing & Quality Verification**:
  * `tests/test_job_deadlines.py`: Dedicated test suite for deadline CRUD, validation, expiry guards, saved-job reminders, auto-archiving, and legacy SQLite migration (`uv run pytest tests/ -v`: 166/166 passing under Python 3.15.2).
  * `src/frontend/e2e/recruiter-postings.spec.js`, `saved-jobs.spec.js`, `auth-navigation.spec.js`, `candidate-activity.spec.js`: Added deadline E2E coverage and updated navbar link selectors.
  * `oxlint` (`0` errors) and `vite build` (clean production bundle).
* **Documentation**:
  * `AI_Log/Thomas/AI_Log_Sprint4_Thomas.md`: Complete 8-field AI usage and validation log for Sprint 4 (Entries 1–8).
  * `SprintDeliverables/Sprint_4/Contribution Logs/activity_thomas.md`: Official Sprint 4 contribution and activity log.
