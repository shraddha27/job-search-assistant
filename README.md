# Job Search Assistant

A free-first job application tracker using Node.js, PostgreSQL (Neon), Playwright, and scheduled GitHub Actions.

## Current automation

- Runs Monday-Friday at 09:00 India Standard Time (03:30 UTC).
- Checks that the public LinkedIn Jobs, Naukri, and Indeed landing pages are reachable using Playwright.
- Tests the Neon connection using `DATABASE_URL`.
- Imports rows from `data/applications.csv` into Neon, upserting existing applications and recording status changes.
- Uploads generated reports as a GitHub Actions artifact.

## Playwright portal checks

Install dependencies and Chromium:

```bash
npm install
npx playwright install chromium
npm run browser:check
```

The browser check writes `output/portal-checks.json`. It only visits public landing pages and records basic availability metadata. It does not sign in, scrape private jobseeker pages, read application history, or submit applications.

## Application CSV

The file `data/applications.csv` is the import source. Required columns:

- `platform`: linkedin, naukri, indeed, or manual
- `company`
- `role`
- `status`

Optional columns include `external_application_id`, `applied_date` (or `applied_at`), `job_url`, `location`, `employment_type`, `salary_text`, and `notes`. Existing tracker columns such as `careers_email`, `contact_source`, and `followup_status` are retained in `source_data` and the follow-up review CSV.

Imports deduplicate by portal + external application ID when available. Otherwise they match portal, company, role, and job URL. New applications and status changes are recorded in `applications` and `job_status_history`; each import is logged in `automation_runs`.

The workflow uploads `output/report.json` and `output/followup-review.csv` as an artifact. Add or update CSV rows through a reviewed commit to the repository; do not commit private exports containing unnecessary personal information.

## Safe data ingestion

For application history, use user-provided CSV exports, supported portal export features, or manually reviewed records. Do not automate access to private account pages or bypass CAPTCHAs, access controls, anti-bot measures, or rate limits. LinkedIn's public developer APIs do not automatically grant access to a member's private applied-jobs or recruiter-view history.

Portal availability checks are not a guarantee that a portal is accepting applications or that account-specific data is accessible.

## GitHub Actions secrets

Configure the following repository secret:

- `DATABASE_URL`: Neon PostgreSQL connection string for the **development branch**, not production.

Never commit database credentials, cookies, browser profiles, access tokens, or personal exports. If a credential has been pasted into chat or committed, rotate it and update the secret.

## Database

The Neon schema is managed separately. The import script requires the existing `companies`, `applications`, `job_status_history`, and `automation_runs` tables.


## Import LinkedIn application history

LinkedIn provides an official **Job Applications** data category in its personal data archive. On desktop, open **Settings & Privacy → Data Privacy → Download your data**, select **Job Applications**, and request the archive. LinkedIn says this category contains the application date, company, job title, and job-posting URL. See [LinkedIn's official instructions](https://www.linkedin.com/help/linkedin/answer/a1339364).

After downloading and extracting the archive, run:

```bash
npm run import:linkedin -- "path/to/Job Applications.csv"
```

The importer maps the export into the existing application format and uses the normal Neon importer, including deduplication and status history. Set `DATABASE_URL` in your local environment before running if you want it written to Neon. The normalized file is written under `data/private/`, which is git-ignored. Do not upload or commit the original archive; it may contain personal information.

The LinkedIn export is a point-in-time snapshot, not a live feed. Repeat the export when you want to refresh the tracker. Playwright remains responsible for public portal checks; this project does not automate authenticated LinkedIn scraping or store LinkedIn session cookies.
