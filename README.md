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

## LinkedIn screenshot import API (Vercel)

The Vercel Node.js function is available at:

`POST /api/linkedin/import-screenshot`

It accepts JSON containing `imageBase64` (base64 without a data-URL prefix) and `mimeType` (`image/png`, `image/jpeg`, or `image/webp`). Images are limited to 4 MB. The endpoint requires `Authorization: Bearer <SCREENSHOT_IMPORT_TOKEN>`.

Configure these **server-side Vercel environment variables** before using the endpoint:

- `SCREENSHOT_IMPORT_TOKEN`: a long random secret used by the uploader.
- `OPENAI_API_KEY`: API key for screenshot vision extraction (API usage is billed separately from ChatGPT).
- `DATABASE_URL`: Neon connection string.
- `GITHUB_DISPATCH_TOKEN`: GitHub token with permission to dispatch repository events (Contents: write for this repository).
- `GITHUB_REPOSITORY`: optional; defaults to `shraddha27/job-search-assistant`.
- `OPENAI_VISION_MODEL`: optional; defaults to `gpt-4o-mini`.

The endpoint extracts only visible job-card fields, upserts records into the existing Neon tables, and records status as `clicked_apply` unless the screenshot explicitly shows application completion. It then sends a `linkedin_screenshot_import` repository-dispatch event to start the GitHub Actions workflow.

Do not expose the import token or API keys in browser code, screenshots, repository files, or client-side logs. Use a private uploader or trusted server-side caller. The endpoint does not log or retain the screenshot itself. Deploy the repository to Vercel with the repository root as the project root.
