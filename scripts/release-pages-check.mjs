// Issue 3318: the packed package is installed in an empty folder and its Coach page and Settings are opened in a
// browser before it publishes. The four checks are the test bed's. Prints codes; exit 1 when one fails.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const arg = process.argv[2];
if (!arg) {
  console.error("usage_tarball");
  process.exit(2);
}
const tarball = resolve(arg);
const { chromium } = await import("playwright");

const work = mkdtempSync(join(tmpdir(), "den-pages-"));
const app = join(work, "app");
const home = join(work, "home");
mkdirSync(home);
const port = await new Promise((done) => {
  const s = createServer().listen(0, "localhost", () => {
    const { port: p } = s.address();
    s.close(() => done(p));
  });
});
const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !/^(DEN_|ACME_|GH_|GITHUB_|ACTIONS_)/.test(k),
    ),
  ),
  HOME: home,
  ACME_HOME: join(work, "den-home"),
  DEN_INSTALLS_DIR: join(work, "installs"),
  DEN_GATE_DIR: join(work, "gate"),
  DEN_CLI_LINK: "off",
  DEN_WEB_PORT_START: String(port),
  npm_config_cache: process.env.npm_config_cache ?? join(work, "npm-cache"),
};
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 600000,
  });
const den = (...args) => run("./bin/acme", args, app);

// `web login` prints its one-time link only to a terminal
function loginLink(origin) {
  const cmd = [
    "./bin/acme",
    "web",
    "login",
    "--no-wait",
    "--port",
    String(port),
    "--origin",
    origin,
  ];
  const args =
    process.platform === "darwin"
      ? ["-q", "/dev/null", ...cmd]
      : ["-qec", cmd.map((a) => `'${a}'`).join(" "), "/dev/null"];
  const out = spawnSync("script", args, {
    cwd: app,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 60000,
  });
  return /https?:\/\/\S+/.exec(out.stdout ?? "")?.[0];
}

const DRAWN = "#sa-coach .co-body > *";
const BADGE = 'a[href*="tab=coach"] .den-bdg';
const MOUNTED = "dialog[open] [data-react-pane]";

async function open(origin, link) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    const missing = new Set();
    page.on("response", (r) => {
      if (
        r.status() === 404 &&
        ["script", "stylesheet"].includes(r.request().resourceType())
      )
        missing.add(new URL(r.url()).pathname);
    });
    // A new install has no findings to count: the browser is told of two. Nothing is written.
    await page.route("**/api/coach/worth*", (route) =>
      route.fulfill({
        json: { on: true, ranAt: new Date(0).toISOString(), unseen: [{}, {}] },
      }),
    );
    const signedIn = await page.goto(link);
    if (!signedIn?.ok())
      throw new Error(`sign_in_status ${signedIn?.status()}`);
    const seen = async (selector) => {
      const loc = page.locator(selector);
      await loc
        .first()
        .waitFor({ state: "attached", timeout: 20000 })
        .catch(() => {});
      return loc.count();
    };
    await page.goto(`${origin}/server-agent?tab=coach`);
    const coach = await seen(DRAWN);
    await page.goto(`${origin}/`);
    const badge = (await seen(BADGE))
      ? (await page.locator(BADGE).first().textContent())?.trim()
      : "none";
    await page.goto(`${origin}/?settings=agents.skill_packs.pstack`);
    const settings = await seen(MOUNTED);
    return [
      ["coach_body", coach > 0, coach],
      ["coach_count", badge === "2", badge],
      ["settings_pane", settings > 0, settings],
      [
        "no_missing_assets",
        missing.size === 0,
        [...missing].join(" ") || "none",
      ],
    ];
  } finally {
    await browser.close();
  }
}

let failed = 1;
try {
  run(
    "npm",
    [
      "exec",
      "--yes",
      `--package=${tarball}`,
      "--",
      "den",
      "create",
      "acme",
      app,
    ],
    work,
  );
  run("npm", ["install", "--no-audit", "--no-fund", tarball], app);
  den("web", "url", "https://acme.local.example.com", "--no-check");
  den("web", "up", "--no-open", "--port", String(port));
  const origin = `http://localhost:${port}`;
  const link = loginLink(origin);
  if (!link) throw new Error("no_sign_in_link");
  const checks = await open(origin, link);
  for (const [code, ok, detail] of checks)
    console.log(`${ok ? "ok" : "fail"} ${code} ${detail}`);
  failed = checks.filter(([, ok]) => !ok).length;
} catch (e) {
  console.error(`pages_check_error ${e.message}`);
  if (e.stderr) console.error(String(e.stderr).slice(-4000));
  const log = join(env.ACME_HOME, "logs", "acme", "web.log");
  if (existsSync(log)) console.error(readFileSync(log, "utf8").slice(-4000));
} finally {
  for (const args of [
    ["web", "down", "--port", String(port)],
    ["sessions", "host", "--stop"],
  ])
    try {
      den(...args);
    } catch {
      console.error(`cleanup_failed ${args.join("_")}`);
    }
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(failed ? 1 : 0);
