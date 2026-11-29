# Synthetic data for acceptance testing

A Shipyard operator can seed production or beta with a fictional catalog without resetting either volume. Every public listing starts with `[DEMO]` and is labeled as not a real vacancy. The profile, resume, application, saved jobs, notifications, analytics activity, and interview history contain only synthetic data.

Keep separate root-only JSON files at `/etc/careerconnect/demo/main.json` and `/etc/careerconnect/demo/beta.json`. Each file has `candidatePassword` and `recruiterPassword` fields with independent random passwords (24–72 bytes each). Never commit or print these files.

Back up the SQLite volume before seeding. From a reviewed checkout on Shipyard:

```bash
sudo -v
sudo -n docker exec -i careerconnect-main-app-1 \
  python -c "__file__ = '/app/utility/seed_demo.py'; $(< utility/seed_demo.py)" main \
  < <(sudo -n cat /etc/careerconnect/demo/main.json)
```

Use the `beta` container, argument, and credentials file for beta. This command inserts only fixture rows in one transaction and makes no provider calls. Rerunning verifies the same accounts and catalog without changing existing rows. It refuses to overwrite unmatched accounts or a partial catalog. Never run `seed-reset` against a live volume.

Use the separate beta live browser suite on `MesterM/beta` for seeded acceptance checks. Keep the normal test suite on its disposable local database.
