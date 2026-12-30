import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const API_BASE = "https://production-sfo.browserless.io";
const token = process.env.BROWSERLESS_TOKEN;
const profile = process.env.BROWSERLESS_PROFILE_LINKEDIN;
const pollIntervalMs = Number(process.env.BROWSERLESS_POLL_INTERVAL_MS || 3000);
const maxWaitMs = Number(process.env.BROWSERLESS_MAX_WAIT_MS || 10 * 60 * 1000);

if (!token) {
  throw new Error("Missing BROWSERLESS_TOKEN environment variable.");
}
if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 1000) {
  throw new Error("BROWSERLESS_POLL_INTERVAL_MS must be at least 1000.");
}

const task = process.env.BROWSERLESS_QUERY ||
  "Open my LinkedIn Applied Jobs tracker and extract the applications currently visible. Do not apply to jobs, send messages, change account settings, or bypass login, verification, CAPTCHA, or access controls. If sign-in or verification is required, pause for me to complete it. Return the visible company, job title, location, applied date, displayed status, and job URL for each application. Clearly mark fields that are not visible; do not guess.";

const responseSchema = {
  type: "object",
  properties: {
    applications: {
      type: "array",
      items: {
        type: "object",
        properties: {
          company: { type: ["string", "null"] },
          role: { type: ["string", "null"] },
          location: { type: ["string", "null"] },
          appliedDate: { type: ["string", "null"] },
          status: { type: ["string", "null"] },
          jobUrl: { type: ["string", "null"] },
          notes: { type: ["string", "null"] }
        },
        required: ["company", "role", "location", "appliedDate", "status", "jobUrl", "notes"],
        additionalProperties: false
      }
    },
    summary: { type: ["string", "null"] }
  },
  required: ["applications", "summary"],
  additionalProperties: false
};

async function browserlessRequest(path, options = {}) {
  const url = new URL(path, API_BASE);
  url.searchParams.set("token", token);
  const response = await fetch(url, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...options.headers
    }
  });

  const raw = await response.text();
  let body;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    body = { raw };
  }

  if (!response.ok) {
    const message = body.error || body.message || `HTTP ${response.status}`;
    throw new Error(`Browserless API request failed: ${message}`);
  }
  return body;
}

const payload = {
  query: task,
  startUrl: "https://www.linkedin.com/jobs/tracker/?stage=applied",
  allowedDomains: ["linkedin.com", "www.linkedin.com"],
  responseSchema,
  maxSteps: 30,
  timeout: maxWaitMs,
  onHumanNeeded: "pause"
};

if (profile) payload.profile = profile;

console.log("Starting Browserless Agent Run for LinkedIn Applied Jobs...");
const started = await browserlessRequest("/agent/run", {
  method: "POST",
  body: JSON.stringify(payload)
});

if (!started.id) {
  throw new Error("Browserless did not return a run ID.");
}

console.log(JSON.stringify({ id: started.id, status: started.status }, null, 2));
const deadline = Date.now() + maxWaitMs;
let result;

while (Date.now() < deadline) {
  await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
  result = await browserlessRequest(`/agent/run/${encodeURIComponent(started.id)}`);

  const progress = {
    id: result.id,
    status: result.status,
    latestStep: result.steps?.at(-1) || null
  };
  console.log(JSON.stringify(progress));

  if (result.status === "needs_human") {
    const humanRequest = result.humanRequest || {};
    console.log("Human action required. Open this URL to sign in/verify, then choose Done:");
    if (humanRequest.liveURL) console.log(humanRequest.liveURL);
    if (humanRequest.instructions) console.log(humanRequest.instructions);
    continue;
  }

  if (["succeeded", "failed", "timed_out", "stopped"].includes(result.status)) {
    break;
  }
}

if (!result || !["succeeded", "failed", "timed_out", "stopped"].includes(result.status)) {
  throw new Error(`Run ${started.id} is still active. Poll it later using its run ID.`);
}

await mkdir(resolve("output"), { recursive: true });
await writeFile(
  resolve("output/browserless-linkedin-applied.json"),
  JSON.stringify(result, null, 2)
);

console.log(JSON.stringify({
  id: result.id,
  status: result.status,
  data: result.data ?? null,
  error: result.error ?? null,
  actions: result.actions ?? [],
  output: "output/browserless-linkedin-applied.json"
}, null, 2));

if (result.status !== "succeeded") process.exitCode = 1;
