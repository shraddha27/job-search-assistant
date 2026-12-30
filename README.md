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

## Browserless Agent Run: LinkedIn Applied Jobs

The Browserless Agent Run integration starts a cloud browser task that reads the signed-in LinkedIn Applied Jobs tracker and returns structured application data. It does not submit applications, send messages, change account settings, or attempt to bypass login/verification controls.

Configure these GitHub Actions repository secrets before running it:

- `BROWSERLESS_TOKEN`: Browserless API token.
- `BROWSERLESS_PROFILE_LINKEDIN` (optional): name of a saved Browserless Authenticated Profile containing your LinkedIn session.

Run locally (Node.js 20+):

```bash
BROWSERLESS_TOKEN=your-token BROWSERLESS_PROFILE_LINKEDIN=your-profile npm run browserless:linkedin-applied
```

The command calls `POST /agent/run`, polls the returned run ID, pauses for human sign-in/verification when Browserless returns `needs_human`, and saves the final response and action log to `output/browserless-linkedin-applied.json`. If the run is still active after the configured wait window, it reports the run ID rather than silently discarding it.

Optional environment variables:

- `BROWSERLESS_QUERY`: override the plain-English task (minimum 10 characters).
- `BROWSERLESS_POLL_INTERVAL_MS`: polling interval; default 3000.
- `BROWSERLESS_MAX_WAIT_MS`: wait window and requested run timeout; default 600000.

**Plan requirement:** Browserless currently documents Agent Run as available only on Cloud plans. Confirm Agent Run entitlement in your Browserless account before running; a free API token alone may not have access. See the [Agent Run API documentation](https://docs.browserless.io/rest-apis/agent-run).

Never put the Browserless token in source files, commits, logs, or chat. If a token has been exposed, revoke it and store its replacement only as the `BROWSERLESS_TOKEN` secret.
