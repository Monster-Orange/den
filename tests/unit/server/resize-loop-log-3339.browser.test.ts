import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import type { Browser } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { nameResizeLoops } from "./helpers/resize-loop.js";

const PLANTED = `<!doctype html><div id="quiet-3339">a</div><div id="planted-3339" style="width:100px">b</div>
<script>
  new ResizeObserver(() => {}).observe(document.getElementById("quiet-3339"));
  let turns = 0;
  new ResizeObserver(([e]) => {
    if (turns++ < 3) e.target.style.width = e.target.offsetWidth + 10 + "px";
  }).observe(document.getElementById("planted-3339"));
</script>`;

describe.each(["chromium", "webkit"] as const)("issue 3339 in %s", (name) => {
  let browser: Browser | null = null;
  let server: http.Server;

  beforeAll(async () => {
    try {
      const pw = await import("playwright");
      browser = await launchBrowser(pw[name]);
    } catch (err) {
      if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
      throw err;
    }
    server = http.createServer((_q, r) =>
      r.writeHead(200, { "Content-Type": "text/html" }).end(PLANTED),
    );
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  }, 90_000);

  afterAll(async () => {
    await closeBrowserSuite({ browsers: [browser] });
    server?.close();
  });

  it("the report names the page and the observer that resized what it watches", async () => {
    if (!browser) return;
    const ctx = await browser.newContext();
    const reports: string[] = [];
    await nameResizeLoops(ctx, (line) => reports.push(line));
    const p = await ctx.newPage();
    const { port } = server.address() as AddressInfo;
    await p.goto(`http://127.0.0.1:${port}/planted-page?x=1`);
    await p.waitForTimeout(500);
    expect(reports.length).toBeGreaterThan(0);
    const [first] = reports;
    expect(first).toContain("/planted-page?x=1");
    expect(first).toMatch(/changed .*#planted-3339/);
    expect(first).not.toMatch(/changed .*#quiet-3339/);
  }, 60_000);
});
