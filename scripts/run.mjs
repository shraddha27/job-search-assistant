import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const inputPath = resolve("data/applications.csv");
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

const csv = await readFile(inputPath, "utf8");
const lines = csv.split(/\r?\n/).filter(line => line.trim());
if (lines.length < 1) throw new Error("CSV is empty.");

const headers = parseCsvLine(lines[0]).map(x => x.trim());
const required = ["platform", "company", "role", "status", "careers_email", "contact_source", "followup_status"];
const missing = required.filter(h => !headers.includes(h));
if (missing.length) throw new Error(`Missing CSV columns: ${missing.join(", ")}`);

const records = lines.slice(1).map((line, index) => {
  const values = parseCsvLine(line);
  return Object.fromEntries(headers.map((h, i) => [h, (values[i] ?? "").trim()]));
}).filter(row => Object.values(row).some(Boolean));

const allowed = new Set(["linkedin", "naukri", "indeed"]);
const problems = [];

for (const [index, row] of records.entries()) {
  if (!allowed.has((row.platform || "").toLowerCase())) {
    problems.push(`Row ${index + 2}: platform must be linkedin, naukri, or indeed.`);
  }
  if (!row.company || !row.role) {
    problems.push(`Row ${index + 2}: company and role are required.`);
  }
  if (row.careers_email && !row.contact_source) {
    problems.push(`Row ${index + 2}: email has no source URL; verify it on the official company site.`);
  }
}

const followupCandidates = records.filter(row =>
  row.careers_email &&
  row.contact_source &&
  row.followup_status.toLowerCase() !== "sent"
);

await mkdir(outputDir, { recursive: true });
const report = {
  generatedAt: new Date().toISOString(),
  totalApplications: records.length,
  byPlatform: Object.fromEntries(
    ["linkedin", "naukri", "indeed"].map(p => [
      p, records.filter(r => r.platform.toLowerCase() === p).length
    ])
  ),
  verifiedContactCandidates: followupCandidates.length,
  validationProblems: problems,
  note: "No portal login, web scraping, contact verification, or emails are performed by this starter."
};

await writeFile(resolve(outputDir, "report.json"), JSON.stringify(report, null, 2));
await writeFile(
  resolve(outputDir, "followup-review.csv"),
  [
    headers.join(","),
    ...followupCandidates.map(row => headers.map(h => {
      const value = String(row[h] ?? "");
      return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
    }).join(","))
  ].join("\n")
);

console.log(JSON.stringify(report, null, 2));
if (problems.length) process.exitCode = 1;
