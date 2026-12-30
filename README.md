# Job Search Assistant (starter)

A GitHub Actions starter for tracking applications from LinkedIn, Naukri and Indeed,
discovering official careers contacts, and preparing follow-ups.

## Important current scope

This starter runs on a weekday schedule and validates/organises application records
provided in `data/applications.csv`. It does **not** sign in to job portals from a
cloud runner or scrape private account pages. LinkedIn, Naukri and Indeed may require
manual login/CAPTCHA and may restrict automated access. Add records through your own
exports or a locally-run, manually authenticated workflow where permitted.

Official careers-contact discovery and Gmail sending are deliberately not enabled in
this starter. They need a verified source for each company and a separately configured
Gmail OAuth integration. Never put passwords, cookies, resume files, personal records,
or tokens in this public repository.

## Setup

1. Create a **public** repository named `job-search-assistant` under `shraddha27`.
2. Upload these files to the repository's `main` branch.
3. In GitHub, open **Actions** and enable workflows.
4. Add applications to `data/applications.csv` using the header shown in that file.
5. Run **Job Search Assistant** manually once from Actions to test it.

The workflow runs Monday-Friday at 03:30 UTC (09:00 India Standard Time).
GitHub scheduled workflows can be delayed during high load.

## CSV columns

`platform,company,role,applied_date,status,job_url,careers_url,careers_email,contact_source,followup_status,last_contacted,notes`

Use `linkedin`, `naukri`, or `indeed` as platform values. Keep `careers_email` blank
until it has been verified on the company's official website. Do not add duplicate
follow-ups: use `followup_status=sent` and `last_contacted`.

## Next integrations

- **Portal imports:** use each portal's available export or manually reviewed application
  data. Do not bypass CAPTCHA, access controls, or rate limits.
- **Careers contact discovery:** add a search provider/API or a manually reviewed
  company-site research step. Save the official page URL in `contact_source`.
- **Gmail:** configure OAuth securely and implement sending only to verified contacts.
  Start with dry-run mode and inspect the proposed messages before enabling sending.

## Public repository safety

This repository is intended to contain code and a blank CSV template only.
Use GitHub Actions Secrets for any future credentials. Do not commit `.env`, browser
profiles, cookies, OAuth token files, personal application exports, or your resume.
