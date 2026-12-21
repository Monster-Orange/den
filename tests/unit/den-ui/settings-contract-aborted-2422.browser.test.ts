import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { EventEmitter } from "events";
import * as http from "http";
import type { AddressInfo } from "net";
import type { Browser, Page } from "playwright-core";
import { watchPageErrors } from "../../../packages/den-ui/src/settings-contract.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let base = "";
let other = "";
const servers: http.Server[] = [];

async function serve(on: http.RequestListener): Promise<string> {
  const s = http.createServer(on);
  servers.push(s);
  await new Promise<void>((done) => s.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

beforeAll(async () => {
  try {
    const { webkit } = await import("playwright");
    browser = await launchBrowser(webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  other = await serve((_, res) => void res.end("x"));
  base = await serve((req, res) => {
    if (req.url === "/away") {
      res.writeHead(302, { location: `${other}/refused` }).end();
      return;
    }
    res.setHeader("content-type", "text/html");
    res.end("<p>page</p>");
  });
}, 90_000);

afterAll(async () => {
  await browser?.close();
  for (const s of servers) s.close();
});

async function errorsFrom(act: (p: Page) => Promise<void>): Promise<string[]> {
  const page = await browser!.newPage();
  try {
    await page.goto(base);
    const done = watchPageErrors(page as never);
    await act(page);
    await page.waitForTimeout(500);
    return done();
  } finally {
    await page.close();
  }
}

const whileLeaving = async (p: Page, url: string) => {
  await Promise.all([
    p.waitForEvent("load"),
    p.evaluate((u) => {
      addEventListener("pagehide", () => void fetch(u).catch(() => {}));
      location.reload();
    }, url),
  ]);
};

const fetched = async (p: Page, url: string) => {
  await p.evaluate(async (u) => {
    await fetch(u).catch(() => {});
  }, url);
};

const refusals = (lines: string[]) =>
  lines.filter((l) => l.endsWith("due to access control checks.")).length;

describe("2422: the settings contract and WebKit's cut-off fetch", () => {
  it("ignores a same-origin fetch a navigation aborted", async () => {
    if (!browser) return;
    expect(await errorsFrom((p) => whileLeaving(p, "/late"))).toEqual([]);
  });

  it("counts a refused fetch", async () => {
    if (!browser) return;
    expect(
      refusals(await errorsFrom((p) => fetched(p, `${other}/refused`))),
    ).toBe(1);
  });

  it("counts a fetch redirected to a refusing origin", async () => {
    if (!browser) return;
    expect(
      refusals(await errorsFrom((p) => fetched(p, "/away"))),
    ).toBeGreaterThan(0);
  });

  it("counts another origin's fetch refused during a navigation", async () => {
    if (!browser) return;
    expect(
      refusals(await errorsFrom((p) => whileLeaving(p, `${other}/leaving`))),
    ).toBe(1);
  });
});

const OWN = "http://127.0.0.1:1";
const CUT = "/127.0.0.1:1/late due to access control checks.";

function replay(steps: [string, unknown][]): string[] {
  const events = new EventEmitter();
  const done = watchPageErrors(
    Object.assign(events, {
      url: () => `${OWN}/`,
      mainFrame: () => "main",
    }) as never,
  );
  for (const [name, arg] of steps) events.emit(name, arg);
  return done();
}

const request = (url: string, errorText?: string, navigation = false) => ({
  url: () => url,
  isNavigationRequest: () => navigation,
  frame: () => "main",
  failure: () => (errorText ? { errorText } : null),
});

const leave: [string, unknown] = [
  "request",
  request(`${OWN}/`, undefined, true),
];
const error: [string, unknown] = ["pageerror", new Error(CUT)];
const failed = (errorText: string): [string, unknown] => [
  "requestfailed",
  request(`${OWN}/late`, errorText),
];

describe("2422: which of its own origin's messages are ignored", () => {
  it.each([
    ["during a navigation", [leave, error]],
    [
      "for a request the navigation cancelled, told late",
      [leave, failed("cancelled"), ["framenavigated", "main"], error],
    ],
  ] as [string, [string, unknown][]][])("ignored %s", (_, steps) => {
    expect(replay(steps)).toEqual([]);
  });

  it.each([
    ["with no navigation", [error]],
    ["after the navigation ended", [leave, ["framenavigated", "main"], error]],
    ["when the request was refused", [leave, error, failed("Refused")]],
  ] as [string, [string, unknown][]][])("counted %s", (_, steps) => {
    expect(replay(steps)).toEqual([CUT]);
  });
});
