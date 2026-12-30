import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import pg from "pg";

const { Pool } = pg;
const inputPath = resolve(process.env.APPLICATIONS_CSV || "data/applications.csv");
const outputDir = resolve("output");

function parseCsvLine(line) {
  const cells = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && quoted && line[i + 1] === '"') {
      value += '"';
      i++;
    } else if (ch === '"') {
      quoted = !quoted;
    } else if (ch === "," && !quoted) {
      cells.push(value);
      value = "";
    } else {
      value += ch;
    }
  }
  cells.push(value);
  return cells;
}

function parseCsv(csv) {
  const lines = csv.split(/\r?\n/).filter(line => line.trim());
  if (!lines.length) throw new Error("CSV is empty.");
  const headers = parseCsvLine(lines[0]).map(x => x.trim());
  const rows = lines.slice(1).map((line, index) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(headers.map((h, i) => [h, (values[i] ?? "").trim()]));
  }).filter(row => Object.values(row).some(Boolean));
  return { headers, rows };
}

const csv = await readFile(inputPath, "utf8");
const { headers, rows: records } = parseCsv(csv);
const required = ["platform", "company", "role", "status"];
const missing = required.filter(h => !headers.includes(h));
if (missing.length) throw new Error(`Missing CSV columns: ${missing.join(", ")}`);

const allowed = new Set(["linkedin", "naukri", "indeed", "manual"]);
const problems = [];
for (const [index, row] of records.entries()) {
  row.platform = (row.platform || "").toLowerCase();
  if (!allowed.has(row.platform)) problems.push(`Row ${index + 2}: unsupported platform '${row.platform}'.`);
  if (!row.company || !row.role) problems.push(`Row ${index + 2}: company and role are required.`);
  if (row.careers_email && !row.contact_source) {
    problems.push(`Row ${index + 2}: careers_email has no contact_source URL.`);
  }
}
if (problems.length) throw new Error(problems.join("\n"));

const followupCandidates = records.filter(row =>
  row.careers_email && row.contact_source && (row.followup_status || "").toLowerCase() !== "sent"
);

const report = {
  generatedAt: new Date().toISOString(),
  totalApplications: records.length,
  byPlatform: Object.fromEntries(
    ["linkedin", "naukri", "indeed", "manual"].map(p => [p, records.filter(r => r.platform === p).length])
  ),
  followupReviewCandidates: followupCandidates.length,
  database: { enabled: Boolean(process.env.DATABASE_URL), inserted: 0, updated: 0, errors: [] },
  note: "CSV import only. No portal login, private-page scraping, contact verification, or emails are performed."
};

if (process.env.DATABASE_URL && records.length) {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined,
    max: 2,
    connectionTimeoutMillis: 10000
  });
  let runId;
  try {
    const runResult = await pool.query(
      "INSERT INTO automation_runs (portal, status, applications_seen, metadata) VALUES ($1, 'running', $2, $3::jsonb) RETURNING id",
      ["manual", records.length, JSON.stringify({ source: "data/applications.csv" })]
    );
    runId = runResult.rows[0].id;

    for (const [index, row] of records.entries()) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const companyResult = await client.query(
          "INSERT INTO companies (name) VALUES ($1) ON CONFLICT (lower(name)) DO UPDATE SET updated_at = now() RETURNING id",
          [row.company]
        );
        const companyId = companyResult.rows[0].id;
        const externalId = row.external_application_id || null;
        const jobUrl = row.job_url || null;
        const appliedAt = row.applied_date || row.applied_at || null;
        const status = row.status || "applied";

        let existing;
        if (externalId) {
          existing = await client.query(
            "SELECT id, status FROM applications WHERE portal = $1 AND external_application_id = $2 LIMIT 1",
            [row.platform, externalId]
          );
        } else {
          existing = await client.query(
            `SELECT id, status FROM applications
             WHERE portal = $1 AND lower(company_name) = lower($2) AND lower(job_title) = lower($3)
               AND job_url IS NOT DISTINCT FROM $4
             ORDER BY created_at LIMIT 1`,
            [row.platform, row.company, row.role, jobUrl]
          );
        }

        let applicationId;
        let previousStatus = null;
        if (existing.rowCount) {
          applicationId = existing.rows[0].id;
          previousStatus = existing.rows[0].status;
          await client.query(
            `UPDATE applications SET company_id=$1, external_application_id=COALESCE($2, external_application_id),
              job_title=$3, job_url=$4, company_name=$5, location=$6, employment_type=$7, salary_text=$8,
              applied_at=COALESCE($9::timestamptz, applied_at), status=$10, notes=$11,
              source_data=source_data || $12::jsonb, last_status_at=CASE WHEN status IS DISTINCT FROM $10 THEN now() ELSE last_status_at END,
              updated_at=now() WHERE id=$13`,
            [companyId, externalId, row.role, jobUrl, row.company, row.location || null,
             row.employment_type || null, row.salary_text || null, appliedAt, status, row.notes || null,
             JSON.stringify(row), applicationId]
          );
          report.database.updated++;
        } else {
          const inserted = await client.query(
            `INSERT INTO applications
              (company_id, portal, external_application_id, job_title, job_url, company_name, location,
               employment_type, salary_text, applied_at, status, last_status_at, notes, source_data)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::timestamptz,$11,now(),$12,$13::jsonb)
             RETURNING id`,
            [companyId, row.platform, externalId, row.role, jobUrl, row.company, row.location || null,
             row.employment_type || null, row.salary_text || null, appliedAt, status, row.notes || null,
             JSON.stringify(row)]
          );
          applicationId = inserted.rows[0].id;
          report.database.inserted++;
        }

        if (previousStatus !== status) {
          await client.query(
            `INSERT INTO job_status_history (application_id, previous_status, new_status, change_source, details)
             VALUES ($1,$2,$3,'csv_import',$4::jsonb)`,
            [applicationId, previousStatus, status, JSON.stringify({ source: "data/applications.csv", row: index + 2 })]
          );
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        report.database.errors.push({ row: index + 2, message: error.message });
      } finally {
        client.release();
      }
    }

    await pool.query(
      "UPDATE automation_runs SET finished_at=now(), status=$1, applications_inserted=$2, applications_updated=$3, errors=$4::jsonb WHERE id=$5",
      [report.database.errors.length ? "completed_with_errors" : "completed",
       report.database.inserted, report.database.updated, JSON.stringify(report.database.errors), runId]
    );
  } finally {
    await pool.end();
  }
}

await mkdir(outputDir, { recursive: true });
await writeFile(resolve(outputDir, "report.json"), JSON.stringify(report, null, 2));
const reviewHeaders = headers;
const escapeCsv = value => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
await writeFile(
  resolve(outputDir, "followup-review.csv"),
  [reviewHeaders.join(","), ...followupCandidates.map(row => reviewHeaders.map(h => escapeCsv(row[h])).join(","))].join("\n")
);
console.log(JSON.stringify(report, null, 2));
if (report.database.errors.length) process.exitCode = 1;
