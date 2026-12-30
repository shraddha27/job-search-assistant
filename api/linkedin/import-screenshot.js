import crypto from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

let pool;
function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL.includes("sslmode=require")
        ? { rejectUnauthorized: false }
        : undefined,
      max: 2,
      connectionTimeoutMillis: 10000
    });
  }
  return pool;
}

function authorized(req) {
  const expected = process.env.SCREENSHOT_IMPORT_TOKEN || "";
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function extractJobs(imageBase64, mimeType) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENAI_VISION_MODEL || "gpt-4o-mini",
      temperature: 0,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "linkedin_clicked_apply_jobs",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              jobs: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  properties: {
                    company: { type: "string" },
                    job_title: { type: "string" },
                    location: { type: "string" },
                    job_url: { type: ["string", "null"] },
                    application_completed: { type: ["boolean", "null"] }
                  },
                  required: ["company", "job_title", "location", "job_url", "application_completed"]
                }
              }
            },
            required: ["jobs"]
          }
        }
      },
      messages: [{
        role: "system",
        content: "Extract only job cards visibly present in this LinkedIn Clicked Apply screenshot. Do not guess missing details. Set job_url null if not visible. application_completed must be true or false only when the screenshot explicitly shows a completed/not-completed answer; otherwise null. Ignore navigation and unrelated content."
      }, {
        role: "user",
        content: [
          { type: "text", text: "Read the visible LinkedIn Clicked Apply job cards." },
          { type: "image_url", image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: "high" } }
        ]
      }]
    })
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error?.message || `Vision extraction failed (HTTP ${response.status}).`);
  }
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error("Vision model returned no structured result.");
  return JSON.parse(content).jobs;
}

async function dispatchWorkflow() {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY || "shraddha27/job-search-assistant";
  if (!token) return { triggered: false, reason: "GITHUB_DISPATCH_TOKEN is not configured." };

  const response = await fetch(`https://api.github.com/repos/${repo}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ event_type: "linkedin_screenshot_import", client_payload: { source: "vercel_api" } })
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub workflow dispatch failed (HTTP ${response.status}): ${body.slice(0, 300)}`);
  }
  return { triggered: true };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  if (!authorized(req)) return res.status(401).json({ error: "Unauthorized." });
  if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "OPENAI_API_KEY is not configured." });

  try {
    const { imageBase64, mimeType } = req.body || {};
    if (typeof imageBase64 !== "string" || !ALLOWED_TYPES.has(mimeType)) {
      return res.status(400).json({ error: "Send JSON with imageBase64 and mimeType (image/png, image/jpeg, or image/webp)." });
    }
    const image = Buffer.from(imageBase64, "base64");
    if (!image.length || image.length > MAX_IMAGE_BYTES) {
      return res.status(413).json({ error: "Image must be non-empty and no larger than 4 MB." });
    }
    if (image.toString("base64").replace(/=+$/, "") !== imageBase64.replace(/=+$/, "")) {
      return res.status(400).json({ error: "Invalid base64 image." });
    }

    const jobs = await extractJobs(imageBase64, mimeType);
    const db = getPool();
    const imported = [];
    for (const job of jobs) {
      const company = job.company.trim();
      const role = job.job_title.trim();
      if (!company || !role) continue;

      const status = job.application_completed === true ? "applied" : "clicked_apply";
      const companyResult = await db.query(
        "INSERT INTO companies (name) VALUES ($1) ON CONFLICT (lower(name)) DO UPDATE SET updated_at = now() RETURNING id",
        [company]
      );
      const companyId = companyResult.rows[0].id;
      const existing = await db.query(
        `SELECT id, status FROM applications
         WHERE portal = 'linkedin' AND lower(company_name) = lower($1)
           AND lower(job_title) = lower($2) AND job_url IS NOT DISTINCT FROM $3
         ORDER BY created_at LIMIT 1`,
        [company, role, job.job_url]
      );

      let applicationId;
      let previousStatus = null;
      if (existing.rowCount) {
        applicationId = existing.rows[0].id;
        previousStatus = existing.rows[0].status;
        await db.query(
          `UPDATE applications SET company_id=$1, company_name=$2, job_title=$3, job_url=$4,
             location=$5, status=$6, source_data=source_data || $7::jsonb,
             last_status_at=CASE WHEN status IS DISTINCT FROM $6 THEN now() ELSE last_status_at END,
             updated_at=now() WHERE id=$8`,
          [companyId, company, role, job.job_url, job.location || null, status,
           JSON.stringify({ source: "linkedin_screenshot", application_completed: job.application_completed }), applicationId]
        );
      } else {
        const inserted = await db.query(
          `INSERT INTO applications
           (company_id, portal, job_title, job_url, company_name, location, status, last_status_at, source_data)
           VALUES ($1, 'linkedin', $2, $3, $4, $5, $6, now(), $7::jsonb) RETURNING id`,
          [companyId, role, job.job_url, company, job.location || null, status,
           JSON.stringify({ source: "linkedin_screenshot", application_completed: job.application_completed })]
        );
        applicationId = inserted.rows[0].id;
      }

      if (previousStatus !== status) {
        await db.query(
          `INSERT INTO job_status_history (application_id, previous_status, new_status, change_source, details)
           VALUES ($1, $2, $3, 'screenshot_import', $4::jsonb)`,
          [applicationId, previousStatus, status, JSON.stringify({ source: "linkedin_screenshot" })]
        );
      }
      imported.push({ company, job_title: role, status, application_id: applicationId });
    }

    const dispatch = await dispatchWorkflow();
    return res.status(200).json({
      ok: true,
      extracted: jobs.length,
      saved: imported.length,
      jobs: imported,
      workflow: dispatch
    });
  } catch (error) {
    console.error("LinkedIn screenshot import failed:", error.message);
    return res.status(500).json({ error: "Import failed. Check Vercel function logs for the request error." });
  }
}

export const config = {
  api: { bodyParser: { sizeLimit: "6mb" } }
};
