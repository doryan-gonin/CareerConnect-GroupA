# Synthetic data for acceptance testing

The project has three separate data workflows:

| Workflow | Use it for | Where it runs |
| --- | --- | --- |
| `utility/seedjobs.py` then `utility/seedapplicants.py` | Local job search and recruiter filtering demos. The first creates a sample catalog; the second adds applicants across statuses and languages. | Disposable local databases only. They use fixed test logins, the catalog uses real company names for fictional jobs, and `make seed-reset` can delete unrelated jobs and bookmarks. |
| `utility/seed_demo.py` | Opt-in acceptance fixtures with independent credentials, clearly fictional `[DEMO]` vacancies, and a synthetic résumé. | An initialized local, beta, or main database. This script does not call the local seeders or import data. |
| Legacy database restore ([#276](https://github.com/doryan-gonin/CareerConnect-GroupA/issues/276)) | Restore the original dataset to each site's own PostgreSQL database. | Follow the separate migration and cutover plan. Synthetic seeding neither requires nor performs this restore. |

Do not include synthetic seeding in the restore or cutover steps. Do not run any seeder against either site until the operator approves synthetic data for that environment.

## Preview and seed

In `/etc/careerconnect/demo/`, keep `main.json` and `beta.json` owned by root and readable only by root (`0600`). Each file has `candidatePassword` and `recruiterPassword` fields. Generate different random passwords for each account and each environment (24–72 bytes per password). Do not commit them, print them, or pass them as command-line arguments.

From a reviewed checkout on Shipyard, confirm that the running container points to the intended database and has initialized its schema. Take a backup of the target database and uploads before applying the seed. For main, start with the read-only check:

```bash
sudo -v
sudo -n docker exec -i careerconnect-main-app-1 \
  python -c "__file__ = '/app/utility/seed_demo.py'; $(< utility/seed_demo.py)" main --dry-run \
  < <(sudo -n cat /etc/careerconnect/demo/main.json)
```

For beta, change the container, `main` argument, and JSON file to their `beta` equivalents. The environment argument namespaces fixture accounts and the résumé filename; it does **not** select the database. The script uses the container's database and upload settings, whether the database is SQLite or PostgreSQL. For local runs, set `DATABASE_URL` explicitly and set `UPLOAD_DIR` to the app's existing upload directory. `wouldCreate: true` means no reserved account or résumé path collision was found. The preview inserts no rows and writes no PDF; it does not test write permissions.

To apply after approval, rerun the same command without `--dry-run`. Run only one seeder per target at a time. The script inserts fixtures in one database transaction and makes no provider calls. It will not overwrite existing accounts, listings, or files. A rerun checks the two reserved account credentials and roles, catalog titles, and résumé presence without refreshing or repairing fixture data. Stop and investigate if it reports a collision or partial catalog; do not reset the database. If the process was interrupted while applying, check both the database and upload file before retrying: the PDF is outside the database transaction.

## Beta browser contract

The separate live suite on `MesterM/beta` expects the `cc-demo-beta-{candidate,recruiter}@example.com` logins, the application for `[DEMO] Frontend Developer`, bookmarks for `[DEMO] Backend Developer` and closed `[DEMO] QA Engineer`, and the `demo-resume.pdf` profile fixture. Keep the standard fixture-creating test suite on its disposable local database.
