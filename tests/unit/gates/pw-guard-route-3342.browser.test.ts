import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import type { Browser } from "playwright";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let server: http.Server | null = null;
let base = "";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === "/") {
      res.setHeader("content-type", "text/html");
      res.end("<!doctype html><title>x</title>");
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end("{}");
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const pw = await import("playwright");
  browser = await launchBrowser(pw.chromium);
}, 120_000);

afterAll(async () => {
  await browser?.close().catch(() => {});
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
}, 60_000);

const HANDLED = "Route is already handled";

describe("issue 3342: a request is answered by one route", () => {
  it("a page route added and removed while requests are in flight never hits an already handled route", async () => {
    if (!browser) return;
    const seen: string[] = [];
    const take = (e: unknown) => seen.push(String((e as Error)?.message ?? e));
    process.on("unhandledRejection", take);
    process.on("uncaughtException", take);
    try {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto(`${base}/`);
      const fire = p.evaluate(async () => {
        for (let round = 0; round < 40; round++)
          await Promise.all(
            Array.from({ length: 25 }, (_v, i) =>
              fetch(`/api/x?r=${round}&i=${i}`).then((r) => r.text()),
            ),
          );
      });
      for (let i = 0; i < 40; i++) {
        await p.route("**/api/**", (r) => r.continue());
        await p.unroute("**/api/**");
      }
      await fire;
      await p.unrouteAll({ behavior: "wait" });
      await p.evaluate(() => fetch("/api/last").then((r) => r.text()));
      await ctx.close();
    } finally {
      process.off("unhandledRejection", take);
      process.off("uncaughtException", take);
    }
    expect(seen.filter((m) => m.includes(HANDLED))).toEqual([]);
  }, 120_000);
});
