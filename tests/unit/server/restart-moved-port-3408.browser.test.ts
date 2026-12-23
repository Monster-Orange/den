import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as http from "http";
import * as net from "net";
import type { Browser } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { until } from "../helpers/find.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let next: http.Server | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);
afterAll(async () => {
  next?.close();
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const freePort = () =>
  new Promise<number>((done) => {
    const probe = net.createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as net.AddressInfo;
      probe.close(() => done(port));
    });
  });

describe("the page's restart Den when the port moves (#3408)", () => {
  it("waits for the new port and then opens the same page on it", async () => {
    if (!browser || !s) return;
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await signInPage(p, s.stateDir, s.base);
    const port = await freePort();
    let asked = 0;
    p.on("requestfailed", (r) => {
      if (new URL(r.url()).port === String(port)) asked++;
    });
    await p.route("**/api/web/restart", (r) => {
      return r.fulfill({ json: { restarting: true, pid: 1, port } });
    });
    await p.goto(`${s.base}/agents?project=north`);
    const moved = new URL(`${s.base}/agents?project=north`);
    moved.port = String(port);
    await p.waitForFunction(() => "denRestart" in window);
    await p.evaluate(
      `void window.denRestart({ from: "menu" }).catch(() => {})`,
    );
    await until("two tries on the new port", async () => asked >= 2);
    expect(new URL(p.url()).port).toBe(new URL(s.base).port);
    next = http.createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><title>moved</title>");
    });
    await new Promise<void>((done) => next!.listen(port, "127.0.0.1", done));
    await p.waitForURL(moved.href, { timeout: 20_000 });
    await ctx.close();
  }, 90_000);
});
