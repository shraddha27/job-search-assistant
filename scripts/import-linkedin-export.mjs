import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { spawn } from "node:child_process";

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') { field += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { row.push(field); field = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some(value => value.trim())) rows.push(row);
  if (!rows.length) throw new Error("LinkedIn export CSV is empty.");
  const headers = rows.shift().map(value => value.replace(/^\uFEFF/, "").trim());
  return rows.map(values => Object.fromEntries(headers.map((header, i) => [header, (values[i] ?? "").trim()])));
}

const input = process.argv[2];
if (!input) {
  console.error("Usage: npm run import:linkedin -- <path-to-Job Applications.csv>");
  process.exit(1);
}
const sourcePath = resolve(input);
const raw = await readFile(sourcePath, "utf8");
const rows = parseCsv(raw);
const normalize = value => value.toLowerCase().replace(/[^a-z0-9]/g, "");
const pick = (row, aliases) => {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const match = entries.find(([key, value]) => normalize(key) === normalize(alias) && value);
    if (match) return match[1];
  }
  return "";
};

const normalized = rows.map((row, index) => {
  const company = pick(row, ["Company Name", "Company", "Organization"]);
  const role = pick(row, ["Job Title", "Title", "Position"]);
  const appliedDate = pick(row, ["Application Date", "Applied Date", "Date Applied", "Applied At"]);
  const jobUrl = pick(row, ["Job Posting URL", "Job URL", "Posting URL", "URL"]);
  if (!company || !role) {
    throw new Error(`Row ${index + 2}: could not find company/job title columns. Available columns: ${Object.keys(row).join(", ")}`);
  }
  return { platform: "linkedin", company, role, status: "applied", applied_date: appliedDate, job_url: jobUrl };
});

const quote = value => {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
};
const columns = ["platform", "company", "role", "status", "applied_date", "job_url"];
const output = resolve("data/private/linkedin-applications.import.csv");
await mkdir(dirname(output), { recursive: true });
await writeFile(output, [
  columns.join(","),
  ...normalized.map(record => columns.map(column => quote(record[column])).join(","))
].join("\n"), "utf8");

console.log(`Normalized ${normalized.length} LinkedIn applications to ${output}`);
console.log("Importing into Neon using the existing deduplication and status-history logic...");

const child = spawn(process.execPath, ["scripts/run.mjs"], {
  stdio: "inherit",
  env: { ...process.env, APPLICATIONS_CSV: output }
});
child.on("exit", code => process.exit(code ?? 1));
