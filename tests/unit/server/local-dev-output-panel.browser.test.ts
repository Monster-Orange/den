import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import type { Browser } from "playwright";
import { startDenServer } from "../../child-servers.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";

const ENGINE = path.resolve(__dirname, "../../..");
const REPOS = ["shop", "billing"];
let tmp = "";
let port = 0;
let server: ChildProcess;
let browser: Browser | null = null;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
function getBody(p: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: "127.0.0.1", port, path: p, timeout: 5_000, agent: false },
      (res) => {
        let body = "";
        res.on("data", (c: Buffer) => (body += c.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("timeout")));
  });
}

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-outp-")));
  const root = path.join(tmp, "dist");
  const repos = path.join(tmp, "repos");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    "environments: [local]\ngithub_org: acme\n",
  );
  write(
    path.join(root, "config", "local", "user.yml"),
    "graph:\n  direction: right\n",
  );
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    REPOS.map((n) => `${n}:\n  gh: acme/${n}\n`).join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [main]",
      "focus: main",
      "workspaces:",
      "  main:",
      "    services:",
      ...REPOS.flatMap((n) => [
        `      ${n}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, n)}`,
      ]),
      "",
    ].join("\n"),
  );
  for (const n of REPOS)
    write(
      path.join(repos, n, ".den.yml"),
      `name: ${n}\nservices:\n` +
        ["api", "worker"]
          .map(
            (s) => `  ${s}:\n    commands:\n      local:\n        up: "true"\n`,
          )
          .join(""),
    );

  const started = await startDenServer(
    path.join(ENGINE, "node_modules", ".bin", "tsx"),
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: path.join(tmp, "home"),
        HOME: path.join(tmp, "home"),
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
  );
  server = started.server;
  port = started.port;
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS !== "1") throw err;
  }
}, 60_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [server],
    after: () => fs.rmSync(tmp, { recursive: true, force: true }),
  });
});

describe("the Graph page's output, in the runs dock (a consumer's dev.18 run)", () => {
  it("with a run's output open, the lowest card is still the card under the pointer, and clicks", async () => {
    if (!browser) return;
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await signIn(ctx, path.join(tmp, "home"), `http://127.0.0.1:${port}`);
    const latest = (
      JSON.parse((await getBody("/api/changelog")).body) as {
        version: string;
      }[]
    )[0]?.version;
    await ctx.addInitScript((v) => {
      try {
        localStorage.setItem("den-changelog-seen", v);
      } catch {
        /* empty */
      }
    }, latest ?? "");
    const p = await ctx.newPage();
    await p.goto(`http://127.0.0.1:${port}/graph?ws=main`);
    await p.evaluate(() =>
      (window as unknown as { closeChangelog?: () => void }).closeChangelog?.(),
    );
    await p.waitForSelector(".dg-card");
    await p.waitForTimeout(600);
    await p.evaluate(() => {
      const runs = (
        window as unknown as {
          denShell: {
            runs: {
              start: (id: string, l: string) => void;
              append: (id: string, t: string) => void;
              show: () => void;
            };
          };
        }
      ).denShell.runs;
      runs.start("main/shop/api", "up shop/api");
      runs.show();
      for (let i = 0; i < 40; i++)
        runs.append("main/shop/api", `› step ${i + 1}… ok`);
    });
    await p.waitForTimeout(600);
    const panelH = await p.$eval(
      "#den-dock",
      (el) => el.getBoundingClientRect().height,
    );
    expect(panelH).toBeGreaterThan(220);
    expect(panelH).toBeLessThan(250);
    const [vpBottom, panelTop] = await p.evaluate(() => [
      document.querySelector(".dg-vp")!.getBoundingClientRect().bottom,
      document.getElementById("den-dock")!.getBoundingClientRect().top,
    ]);
    expect(vpBottom).toBeLessThanOrEqual(panelTop + 0.5);

    const hits = await p.$$eval(".dg-card", (cards) =>
      cards.map((c) => {
        const r = c.getBoundingClientRect();
        const hit = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return {
          id: (c as HTMLElement).dataset.id ?? c.textContent?.slice(0, 20),
          bottom: Math.round(r.bottom),
          hit: hit?.closest("#den-dock")
            ? "runs dock"
            : hit?.closest(".dg-card") === c
              ? "card"
              : (hit?.id || hit?.className || "nothing").toString(),
        };
      }),
    );
    expect(hits.length).toBe(REPOS.length * 2);
    expect(hits.filter((h) => h.hit !== "card")).toEqual([]);

    const lowest = await p.$$eval(".dg-card", (cards) => {
      let best = -1;
      let at = 0;
      cards.forEach((c, i) => {
        const b = c.getBoundingClientRect().bottom;
        if (b > best) {
          best = b;
          at = i;
        }
      });
      return at;
    });
    await p.locator(".dg-card").nth(lowest).click({ timeout: 3_000 });
    await ctx.close();
  }, 45_000);
});
