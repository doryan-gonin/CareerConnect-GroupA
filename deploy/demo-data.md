# Synthetic data for live acceptance tests

The production and beta volumes are independent. A Shipyard operator can add a small, fictional catalog and dedicated accounts to either volume without resetting it. Every public listing starts with `[DEMO]` and says it is not a vacancy. The resume, profile, applications, analytics activity, notifications, and interview history contain no real personal data.

## Seed or verify a fixture catalog

On Shipyard, store one root-only JSON file per environment in `/etc/careerconnect/demo/`, with `candidatePassword` and `recruiterPassword` set to **different** random passwords (24–72 bytes each). Use independent credentials in main and beta. Do not commit these files, send them to a browser artifact, or expose them in shell arguments.

From a reviewed checkout on Shipyard, use the appropriate `environment` (`main` or `beta`):

```bash
sudo -v
sudo -n docker exec -i careerconnect-beta-app-1 \
  python -c "__file__ = '/app/utility/seed_demo.py'; $(< utility/seed_demo.py)" beta \
  < <(sudo -n cat /etc/careerconnect/demo/beta.json)
```

Use the equivalent `main` container, argument, and credentials for production. Back up the SQLite volume before the first insert. The script creates both accounts, six postings (five active, one closed), a sample PDF and profile, an application, saved jobs, analytics events, notifications and a practice interview in a single transaction. It makes no provider calls. A second run verifies the existing account credentials and catalog and makes no changes. It refuses to overwrite a partial catalog or existing account that does not match. Do not use `seed-reset` for either live environment.

## Beta live browser run

From `src/frontend/` after `npm ci` and Chromium installation:

```bash
set -o pipefail
ssh -o BatchMode=yes shipyard 'sudo -n cat /etc/careerconnect/demo/beta.json' |
  node e2e-live/run.mjs
```

This separate Playwright suite is locked to `https://careerconnect-beta.joojoo-lab.xyz`, starts no local server, disables retry and browser artifacts, and reads the passwords from stdin. It logs in as the seeded accounts and checks existing rows. AI suggested search may refresh recommendations, and viewing jobs or notifications can record analytics or trigger reminders. Never run the regular fixture-creating suite against a live database. The standard `npm run e2e` suite rejects non-loopback API URLs and uses the disposable backend and mock AI by default.

## Beta journey coverage

| Shipped journey | Isolated browser coverage | Live seeded checks |
| --- | --- | --- |
| Sign-up, login/logout, role restrictions and navigation | Registration, invalid credentials, candidate/recruiter restrictions | HTTPS, sign-in for both roles, protected dashboard |
| Profile and resumes | Edit name, add/remove profile details, upload/download, change default and delete a PDF | View the seeded profile and PDF; recruiter downloads the synthetic resume |
| Browse, suggested postings and saved jobs | Search, category filter, reset, suggestions, bookmarks, closed postings and privacy | Browse seeded jobs, AI suggested results, saved and closed postings |
| Apply and manage applications | Submit, duplicate protection, profile snapshot, filter/withdraw and recruiter status updates | View a seeded application and review it as its recruiter |
| Recruiter job lifecycle | Post, edit, close/reopen, view applicants and preview PDF | Review the seeded applicant |
| Notifications and deadlines | Read, dismiss, deep links, status triggers and an upcoming saved-job reminder | View seeded notifications |
| Interview practice and analytics | Start, answer and revisit an interview; read and filter activity | Reopen seeded interview and view analytics |

These cover the shipped feature journeys, not every edge case in each feature. Features not shipped on beta, such as recruiter chat and company reviews, are out of scope.
