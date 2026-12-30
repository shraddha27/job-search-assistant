import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import { portals } from "../src/portals/config.mjs";

const timeoutMs = Number(process.env.PORTAL_CHECK_TIMEOUT_MS || 25000);
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (compatible; JobSearchAssistant/0.2; +https://github.com/shraddha27/job-search-assistant)",
    viewport: { width: 1365, height: 900 },
  });

  for (const portal of portals) {
    const page = await context.newPage();
    const startedAt = Date.now();

    try {
      const response = await page.goto(portal.url, {
        waitUntil: "domcontentloaded",
        timeout: timeoutMs,
      });

      results.push({
        portal: portal.id,
        label: portal.label,
        url: portal.url,
        status: response?.status() ?? null,
        title: await page.title().catch(() => ""),
        elapsedMs: Date.now() - startedAt,
        reachable: Boolean(response && response.status() < 500),
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      results.push({
        portal: portal.id,
        label: portal.label,
        url: portal.url,
        status: null,
        elapsedMs: Date.now() - startedAt,
        reachable: false,
        error: error instanceof Error ? error.message : String(error),
        checkedAt: new Date().toISOString(),
      });
    } finally {
      await page.close();
    }
  }

  await context.close();
} finally {
  await browser.close();
}

await mkdir("output", { recursive: true });
await writeFile(
  "output/portal-checks.json",
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      note: "Public landing-page availability only; no account login or private data collection.",
      results,
    },
    null,
    2,
  ),
);

for (const result of results) {
  const state = result.reachable ? "OK" : "FAILED";
  console.log(`[${state}] ${result.label}: HTTP ${result.status ?? "n/a"} (${result.elapsedMs}ms)`);
}
