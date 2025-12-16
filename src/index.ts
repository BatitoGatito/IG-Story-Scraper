import path from "node:path";
import { loginAndGetIgClient } from "./auth";
import { prompt2FACode } from "./utils/prompt2fa";
import { downloadStories } from "./stories";
import { runScraperAPI } from "./server";

type Account = { username: string; password: string };

function env(name: string, fallback?: string) {
  const v = process.env[name] ?? fallback;
  if (v === undefined) throw new Error(`Missing env var: ${name}`);
  return v;
}

function parseCsv(v: string) {
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function jitter(minMs: number, maxMs: number) {
  return Math.floor(minMs + Math.random() * (maxMs - minMs));
}

const ACCOUNTS = parseCsv(env("ACCOUNTS", "")).map((pair) => {
  const idx = pair.indexOf(":");
  if (idx === -1)
    throw new Error(`Bad ACCOUNTS entry "${pair}". Use username:password`);
  return {
    username: pair.slice(0, idx),
    password: pair.slice(idx + 1),
  } satisfies Account;
});

const TARGETS = parseCsv(env("TARGETS", ""));
const INTERVAL_MIN = Number(env("SCRAPE_INTERVAL_MINUTES", "60"));
const SESSION_DIR = env("SESSION_DIR", "./sessions");

let running = false;

async function runScraperOnce() {
  if (running) {
    console.log("[scraper] Skip run (previous run still running)");
    return;
  }

  running = true;
  const startedAt = Date.now();

  try {
    if (!ACCOUNTS.length || !TARGETS.length) {
      console.log("[scraper] Missing ACCOUNTS or TARGETS env vars.");
      return;
    }

    console.log(
      `[scraper] Run start • accounts=${ACCOUNTS.length} • targets=${TARGETS.length}`
    );

    for (const account of ACCOUNTS) {
      console.log(`[scraper] Login as ${account.username}...`);

      try {
        const sessionFile = path.join(SESSION_DIR, `${account.username}.json`);

        const ig = await loginAndGetIgClient(
          account.username,
          account.password,
          prompt2FACode,
          {
            sessionFile,
            onChallenge: (u) =>
              console.log(
                `[scraper] Challenge required for ${u} (verify in IG app)`
              ),
          }
        );

        await sleep(jitter(800, 1600));

        for (const target of TARGETS) {
          try {
            console.log(`[scraper] Fetch stories: ${target}`);
            await downloadStories(ig, target, {
              downloadsRoot: "downloads",
            });

            await sleep(jitter(900, 2200));
          } catch (err) {
            console.error(
              `[scraper] Error downloading stories for ${target}:`,
              err
            );
          }
        }
      } catch (err) {
        console.error(`[scraper] Failed for account ${account.username}:`, err);
      }
    }

    const took = Math.round((Date.now() - startedAt) / 1000);
    console.log(`[scraper] Run done in ${took}s`);
  } finally {
    running = false;
  }
}

function scheduleScraper(intervalMinutes = 60) {
  void runScraperOnce();

  const ms = intervalMinutes * 60 * 1000;
  console.log(`[scraper] Scheduled every ${intervalMinutes} minutes`);

  setInterval(() => {
    void runScraperOnce();
  }, ms);
}

runScraperAPI();
scheduleScraper(INTERVAL_MIN);

process.on("SIGINT", () => {
  console.log("[scraper] SIGINT received, exiting...");
  process.exit(0);
});
process.on("SIGTERM", () => {
  console.log("[scraper] SIGTERM received, exiting...");
  process.exit(0);
});
