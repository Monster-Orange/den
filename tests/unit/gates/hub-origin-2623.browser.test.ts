import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as https from "https";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";
import type { Browser } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { boxGuardBlocks, launchBrowser } from "../helpers/browser.js";

const saved = { ...process.env };
const HUB = "hub.example.test";
const OTHER = "other.example.test";
let server: https.Server;
let port = 0;
let dir = "";
let browser: Browser | undefined;
const hosts: string[] = [];

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-hub2623-"));
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      path.join(dir, "k.pem"),
      "-out",
      path.join(dir, "c.pem"),
      "-days",
      "1",
      "-subj",
      `/CN=${HUB}`,
      "-addext",
      `subjectAltName=DNS:${HUB},DNS:${OTHER}`,
    ],
    { stdio: "pipe", timeout: 60_000, killSignal: "SIGKILL" },
  );
  server = https.createServer(
    {
      key: fs.readFileSync(path.join(dir, "k.pem")),
      cert: fs.readFileSync(path.join(dir, "c.pem")),
    },
    (req, res) => {
      hosts.push(String(req.headers.host));
      res.setHeader("content-type", "text/html");
      if (req.url === "/acme/a/mock-1/frame")
        res.end('<p id="mock">mock-frame-2623</p>');
      else
        res.end(
          '<h1>Hub page</h1><iframe src="/acme/a/mock-1/frame"></iframe>',
        );
    },
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  process.env = saved;
  fs.rmSync(dir, { recursive: true, force: true });
  await closeBrowserSuite({ browsers: [browser], servers: [server] });
});

describe("issue 2623: a box run's browser opens the linked Hub's page and reads its mock frame", () => {
  it("loads the Hub origin's page and its frame; another https host stays blocked", async () => {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    process.env = {
      ...saved,
      DEN_GATE_BOX: "b1",
      DEN_GATE_ALLOW: `127.0.0.1:*,https://${HUB}`,
    };
    delete process.env.DEN_PW_WS;
    browser = await launchBrowser("chromium", {
      args: [
        `--host-resolver-rules=MAP ${HUB} 127.0.0.1:${port}, MAP ${OTHER} 127.0.0.1:${port}`,
      ],
    });
    try {
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await ctx.newPage();
      const res = await page.goto(`https://${HUB}/acme/a/mock-1`);
      expect(res?.status()).toBe(200);
      const frame = page.frames().find((f) => f.url().endsWith("/frame"));
      await page.waitForSelector("iframe");
      await frame?.waitForSelector("#mock");
      expect(await frame?.textContent("#mock")).toBe("mock-frame-2623");
      const before = hosts.length;
      let failed = false;
      await page.goto(`https://${OTHER}/`).catch(() => (failed = true));
      expect(failed).toBe(true);
      expect(hosts.length).toBe(before);
      expect(boxGuardBlocks()).toEqual(
        expect.arrayContaining([`https://${OTHER}/`]),
      );
    } finally {
      await browser?.close();
      browser = undefined;
    }
  }, 60_000);

  it("without the Hub entry the same page is refused before it loads", async () => {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    process.env = {
      ...saved,
      DEN_GATE_BOX: "b1",
      DEN_GATE_ALLOW: "127.0.0.1:*",
    };
    delete process.env.DEN_PW_WS;
    browser = await launchBrowser("chromium", {
      args: [`--host-resolver-rules=MAP ${HUB} 127.0.0.1:${port}`],
    });
    try {
      const page = await (
        await browser.newContext({ ignoreHTTPSErrors: true })
      ).newPage();
      const before = hosts.length;
      let message = "";
      await page
        .goto(`https://${HUB}/acme/a/mock-1`)
        .catch((e: Error) => (message = e.message));
      expect(/net::(ERR_[A-Z_]+)/.exec(message)?.[1]).toBe(
        "ERR_BLOCKED_BY_CLIENT",
      );
      expect(hosts.length).toBe(before);
    } finally {
      await browser?.close();
      browser = undefined;
    }
  }, 60_000);
});
