import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import { signInPage } from "./helpers/signed-in.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { catalogOf } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const TOKEN = "hubi_TESTONLY_702";
const hub = {
  url: "",
  server: null as http.Server | null,
  streams: [] as http.ServerResponse[],
  acks: [] as { id: string; state: string }[],
  refusing: true,
};

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let tokenDir = "";
const errors: string[] = [];

function startHub(): Promise<void> {
  hub.server = http.createServer((req, res) => {
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (hub.refusing || req.headers.authorization !== `Bearer ${TOKEN}`) {
      req.resume();
      return json(401, { error: "unauthorized" });
    }
    if (p === "/connect/whoami")
      return json(200, {
        install: "den on test-box",
        role: "member",
        login: "pat",
        person: { id: "u_me" },
        company: { slug: "acme-co", name: "Acme" },
      });
    if (p === "/api/installs/self/deliveries/stream") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": hello\n\n");
      hub.streams.push(res);
      req.on("close", () => {
        hub.streams = hub.streams.filter((x) => x !== res);
      });
      return;
    }
    const ack = /^\/api\/installs\/self\/deliveries\/([^/]+)\/ack$/.exec(p);
    if (ack && req.method === "POST") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const b = JSON.parse(raw) as { state: string };
        hub.acks.push({ id: decodeURIComponent(ack[1]!), state: b.state });
        json(200, { ok: true });
      });
      return;
    }
    req.resume();
    return json(404, { error: "not_found" });
  });
  return new Promise((done) =>
    hub.server!.listen(0, "localhost", () => {
      hub.url = `http://localhost:${(hub.server!.address() as AddressInfo).port}`;
      done();
    }),
  );
}

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  await startHub();
  tokenDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-702-"));
  const tokenFile = path.join(tokenDir, "hub-token");
  fs.writeFileSync(tokenFile, TOKEN, { mode: 0o600 });
  s = await startAgentsPageServer({
    userYml:
      `hub:\n  url: ${hub.url}\n  token: "file:${tokenFile}"\n` +
      "  delivery_heartbeat_seconds: 5\n  delivery_poll_seconds: 5\n" +
      "  delivery_alert_minutes: 0.05\n",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
  for (const r of hub.streams) r.end();
  hub.server?.closeAllConnections();
  hub.server?.close();
  if (tokenDir) fs.rmSync(tokenDir, { recursive: true, force: true });
});

const skip = () => !browser;

async function until(f: () => boolean, ms = 90_000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function said(): Promise<void> {
  const end = Date.now() + 90_000;
  for (;;) {
    const r = await asPerson(s!.stateDir, () =>
      fetch(`${s!.base}/api/notifications`, { headers: denAuth(s!.stateDir) }),
    );
    if ((await r.text()).includes("bell.m.hubCommentsRejected")) return;
    if (Date.now() > end) throw new Error("the bell was never told");
    await new Promise((done) => setTimeout(done, 500));
  }
}

async function page(): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, "/");
  return p;
}

const line = (p: Page, lang: string) =>
  p.locator("#den-bell-pop .den-bell-row", {
    hasText: catalogOf(lang)
      ["bell.m.hubCommentsRejected"]!.replace("__DEN_TITLE__", "")
      .split("(")[0]!
      .trim(),
  });

async function openBell(p: Page): Promise<void> {
  await p.click("#den-bell");
  await p.locator("#den-bell-pop .den-bell-hd").waitFor();
  await p.locator('#den-bell-pop [data-bell="updates"]').click();
}

describe("issue 702: a Hub comment on an install that only this machine reaches", () => {
  it("Hub doesn't take the install's token: the bell says so, in en, es and ja", async () => {
    if (skip()) return;
    await said();
    for (const lang of ["en", "es", "ja"]) {
      expect(await s!.settings({ language: lang })).toBe(200);
      const p = await page();
      try {
        await p.waitForSelector("#den-bell");
        await openBell(p);
        await line(p, lang).waitFor({ timeout: 90_000 });
      } finally {
        await p.context().close();
      }
    }
    await s!.settings({ language: null });
  }, 180_000);

  it("once Hub takes it, the comment reaches the agent and the line goes", async () => {
    if (skip()) return;
    await said();
    const p = await page();
    await openBell(p);
    await line(p, "en").waitFor({ timeout: 90_000 });
    hub.refusing = false;
    await until(() => hub.streams.length > 0);
    const started = await asPerson(s!.stateDir, () =>
      fetch(`${s!.base}/api/workspaces/north/agents`, {
        method: "POST",
        headers: {
          ...denAuth(s!.stateDir),
          "content-type": "application/json",
        },
        body: JSON.stringify({ persona: "planner" }),
      }),
    );
    expect(started.status).toBe(200);
    const pty = s!.made.at(-1)!;
    pty.emit("> ");
    const d = {
      id: "d-702",
      agent: "planner",
      project: "north",
      thread: {
        kind: "comment",
        id: "th_702",
        url: `${hub.url}/c/acme-co/a/doc#th_702`,
        artifact: "Pricing page",
      },
      author: {
        id: "u_me",
        login: "pat",
        name: "Pat Example",
        kind: "person",
        verified: "hub_session",
      },
      body: "Make the heading shorter.",
      created_at: "2026-11-13T09:00:00Z",
    };
    for (const r of hub.streams)
      r.write(`id: ${d.id}\nevent: delivery\ndata: ${JSON.stringify(d)}\n\n`);
    await until(() =>
      Buffer.concat(pty.writes).toString().includes("Make the heading"),
    );
    await line(p, "en").waitFor({ state: "detached", timeout: 90_000 });
    await p.context().close();
    expect(errors).toEqual([]);
  }, 240_000);
});
