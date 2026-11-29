# CareerConnect - Group A (Fall 2027)
### SOEN341: Software Process | Concordia University

![Python](https://img.shields.io/badge/Python-yellow?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-%23009688?logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-%23003B57?logo=sqlite&logoColor=white)
![SQLModel](https://img.shields.io/badge/SQLModel-%239506F2?style=flat&logo=data:image/svg%2bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+CiAgPHBhdGggZmlsbD0iI0ZGRkZGRiIgZD0iTTI0IDRDMTMuMzkgNCA0IDcuMTQgNCAxMXY2YzAgMy44NiA5LjM5IDcgMjAgN3MyMC0zLjE0IDIwLTd2LTZjMC0zLjg2LTkuMzktNy0yMC03em0wIDZDMTguNSA2IDE0IDYuMzIgMTQgNy41czQuNSAxLjUgMTAgMS41IDEwLS4zMiAxMC0xLjUtNC41LTEuNS0xMC0xLjV6bTAgMTRjLTEwLjYxIDAtMjAtMy4xNC0yMC03djZjMCAzLjg2IDkuMzkgNyAyMCA3czIwLTMuMTQgMjAtN3YtNmMwIDMuODYtOS4zOSA3LTIwIDd6bTAgMTJjLTEwLjYxIDAtMjAtMy4xNC0yMC03djZjMCAzLjg2IDkuMzkgNyAyMCA3czIwLTMuMTQgMjAtN3YtNmMwIDMuODYtOS4zOSA3LTIwIDd6Ii8+Cjwvc3ZnPg==)
![React](https://img.shields.io/badge/React-blue?logo=react&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/TailwindCSS-%2338B2AC?logo=tailwindcss&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-%23646CFF?logo=vite&logoColor=white)

## What is CareerConnect ?
CareerConnect is a web-based platform designed to help job seekers manage their job search activities. <br>
The system allows users to create profiles, upload and manage resumes, search for job opportunities,
track submitted applications, and follow the progress of their application process. <br>
The platform aims to centralize job-search activities and help users stay organized throughout their career development
journey

## Who are we ?
- **Armin Mohebbipour** - Backend, Testing
- **Candys Eko** - Frontend
- **Ron Rozenberg** - Frontend
- **Vlad Shkuratov** - Frontend
- **Thomas Martel** - Backend, Database, Testing, Frontend
- **Doryan Gonin** - Scrum Master, Documentation, Backend, CI/CD, Testing

Our team's workflow is detailed in our [Wiki Page](../../../wiki)

## Technologies

| **Frontend** | **Backend** | **Database** | **Project Management** |
| ------------ | ----------- | ------------ | ---------------------- |
| React        | Python      | SQLite       | GitHub Projects
| TailwindCSS  | FastAPI     | SQLModel     | GitHub Issues
| Vite         | bcrypt/JWT  |

## Identified problem

Job seekers routinely apply to dozens of positions across multiple platforms and lose track of where each application stands. <br>
There is rarely a single place to store resumes, monitor application status (Applied, Interview, Offered, Rejected), or get reminded about upcoming deadlines. <br>
At the same time, recruiters lack a lightweight, user-friendly way to post openings and manage the flow of incoming candidates without enterprise-grade ATS software.

## Proposed Solution

CareerConnect is a web-based platform that centralizes the job search process for job seekers and provides a lightweight way for recruiters to manage their postings. <br>
Job seekers can build a profile, upload resumes, search and filter postings, apply, and track every application's status from one dashboard. <br>
Recruiters can post openings, review applicants, and update candidate status. The platform also integrates a Generative AI feature that gives job seekers automated resume feedback and job-matching suggestions.

## Setup instructions

Use Node.js 26.13.1 LTS and npm 12.2.3 for the frontend, and Python 3.15.2 with uv for the backend. The repository pins the runtime versions in `src/frontend/.node-version` and `.python-version`.

See the CareerConnect [Wiki Page](../../../wiki) (Work In Progress)

### Saved job deadline reminders

Recruiters can set an optional UTC application `deadline` when creating or
updating a job. Candidates can bookmark active postings with
`POST /api/jobs/{job_id}/save`, view bookmarks with `GET /api/jobs/saved`, and
remove them with `DELETE /api/jobs/{job_id}/save`. When an authenticated user
loads `GET /api/notifications`, CareerConnect checks their saved jobs and
creates one `deadline_reminder` notification for each deadline due within the
next three days (including a deadline at the current instant). Overdue and
far-future deadlines are skipped. The check is safe to repeat and can be
called by an external scheduler through the same authenticated endpoint; this
request-driven trigger keeps deployments without a task queue free of an
additional worker process.

Applicants can bookmark a posting from its search result or preview. The
dashboard’s **Saved Jobs** tab and the `/saved` page share the same list of
bookmarks, newest first. Closed postings stay in the list so applicants can
remove them. Recruiters cannot save jobs.

## Proposed features
- Chat feature (recruiters can chat with applicants directly from the website)
- Company Reviews (users can leave reviews on companies they worked for to help other job seekers)
- Ghost Posting Prevention (after a long period of inactivity, a posting gets demoted to avoid having people apply for no reason)
- AI interview Preparation (based on the posting you applied to, AI can help you get ready for your interview)
- AI suggested postings (Job Seekers can get advice on which postings suit their profiles)

### AI suggested postings

Applicants can enable **AI suggested** in the job search toolbar or choose **Best AI match** from the sort menu. Results include a short justification and are cached per user in `JobSuggestion`. The cache is populated when the applicant requests suggestions, expires after `AI_SUGGESTIONS_CACHE_TTL_MINUTES` (default 360), and can be refreshed with `POST /api/jobs/suggestions/refresh`.

The adapter uses the existing OpenAI-compatible settings: `AI_API_BASE_URL` (base URL, for example a Shipyard `.../v1` URL), `AI_API_KEY`, and `AI_MODEL`. It posts to `/chat/completions` with a JSON-only response format. Set `AI_MOCK_MODE=true` for deterministic local/test recommendations; provider failures automatically use the same deterministic fallback. Never commit the API key.
