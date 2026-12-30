# Job Search Assistant

A free-first job application tracker using Node.js, PostgreSQL (Neon), Playwright, and scheduled GitHub Actions.

## Current automation

- Runs Monday-Friday at 09:00 India Standard Time (03:30 UTC).
- Checks that the public LinkedIn Jobs, Naukri, and Indeed landing pages are reachable using Playwright.
- Tests the Neon connection using `DATABASE_URL`.
- Runs the existing CSV tracker and uploads generated reports as a GitHub Actions artifact.

## Playwright portal checks

Install dependencies and Chromium:

```bash
npm install
npx playwright install chromium
npm run browser:check
```

The browser check writes `output/portal-checks.json`. It only visits public landing pages and records basic availability metadata. It does not sign in, scrape private jobseeker pages, read application history, or submit applications.

## Application data ingestion

For application history, use user-provided CSV exports, supported portal export features, or manually reviewed records. Do not automate access to private account pages or bypass CAPTCHAs, access controls, anti-bot measures, or rate limits. LinkedIn's public developer APIs do not automatically grant access to a member's private applied-jobs or recruiter-view history.

Portal availability checks are not a guarantee that a portal is accepting applications or that account-specific data is accessible.

## GitHub Actions secrets

Configure the following repository secret:

- `DATABASE_URL`: Neon PostgreSQL connection string for the **development branch**, not production.

Never commit database credentials, cookies, browser profiles, access tokens, or personal exports. If a credential has been pasted into chat or committed, rotate it and update the secret.

## Database

The database schema is managed in Neon. The current scheduled workflow checks connectivity and runs the tracker; portal-specific private account imports are intentionally not implemented.
