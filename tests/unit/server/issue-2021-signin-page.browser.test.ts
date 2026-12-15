import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

beforeAll(async () => {
  try {
    const { webkit } = await import("playwright");
    browser = await launchBrowser(webkit);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

const CMD = "den web login --origin https://den.acme.example";
const methods = (o: Record<string, unknown>) => ({
  github: "no_owner",
  setting: "web.github_client_id",
  file: "config/local/user.yml",
  restart: "den web restart",
  browser: false,
  terminal: CMD,
  remote: true,
  foreign: true,
  firstRun: true,
  stuck: false,
  ...o,
});
const AWAY = {
  scope: "den",
  name: "Den",
  cmd: CMD,
  machine: "studio",
  ssh: {
    target: "studio.local",
    user: "pat",
    name: true,
    login: `ssh pat@studio.local '${CMD}'`,
    connect: "ssh pat@studio.local",
  },
};

async function signedOut(signin: Record<string, unknown>): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(/\/auth(\?|$)/, async (route) => {
    const res = await route.fetch();
    const html = await res.text();
    const body = html.replace(
      /(<script type="application\/json" id="den-error">)([\s\S]*?)(<\/script>)/,
      (_m, a: string, json: string, b: string) => {
        const d = JSON.parse(json) as Record<string, unknown>;
        d.signin = signin;
        return a + JSON.stringify(d).replace(/</g, "\\u003c") + b;
      },
    );
    return route.fulfill({ response: res, body });
  });
  await p.goto(`${s!.base}/auth`);
  await p.locator("#den-signin").waitFor();
  return p;
}

const text = (p: Page) => p.locator("#den-signin").innerText();

describe("issue 2021: the signed-out page shows the way in that works from here", () => {
  it("from another computer: the command on the machine, then ssh to it, shown, not folded away", async () => {
    if (skip()) return;
    const p = await signedOut({ ...AWAY, methods: methods({}) });
    await expect(p.locator("#den-signin-cmd").isVisible()).resolves.toBe(true);
    expect(await p.locator("#den-signin-cmd").innerText()).toContain(CMD);
    expect(await p.locator("#den-signin-ssh").innerText()).toContain(
      "ssh pat@studio.local",
    );
    expect(await p.locator("details#den-signin-other").count()).toBe(0);
    await p.context().close();
  });

  it("from another computer: no way listed that doesn't work there", async () => {
    if (skip()) return;
    const p = await signedOut({ ...AWAY, methods: methods({}) });
    expect(await p.locator('[data-method][data-ready="0"]').count()).toBe(0);
    expect(await p.locator("#den-gh-start").count()).toBe(0);
    expect(await p.locator("#den-gh-steps").count()).toBe(0);
    expect(await p.locator("#den-pair").count()).toBe(0);
    await p.context().close();
  });

  it("from another computer, nobody owns it yet: only the named login's GitHub sign-in, nothing that needs the machine's browser", async () => {
    if (skip()) return;
    const p = await signedOut({
      ...AWAY,
      github: {
        state: "claim",
        owner: "den web owner link",
        learnMore: "https://example.com/docs",
        org: "acme-co",
        ownerGithub: "pat-gh",
        attest: "http://localhost:7780/attest",
      },
      methods: methods({ github: "ready" }),
    });
    await expect(
      p.getByRole("button", { name: "Sign in as @pat-gh" }).isVisible(),
    ).resolves.toBe(true);
    expect(await p.locator("#den-claim-here").count()).toBe(0);
    expect(await p.locator("#den-claim-org").count()).toBe(0);
    await p.context().close();
  });

  it("from another computer: no second Sign in bar over the sign-in page, and the why text stands apart", async () => {
    if (skip()) return;
    const p = await signedOut({ ...AWAY, methods: methods({ browser: true }) });
    const bar = p.locator('[data-banner="signin"]');
    await bar.waitFor({ state: "attached" });
    expect(await bar.isVisible()).toBe(false);
    await p.locator("#den-pair").getByRole("button").waitFor();
    const above = await p.locator("#den-pair").boundingBox();
    const why = await p.getByTestId("signin-why").boundingBox();
    expect(why!.y - (above!.y + above!.height)).toBeGreaterThanOrEqual(12);
    await p.context().close();
  });

  it("the signed-out page stands alone, with no app frame around it", async () => {
    if (skip()) return;
    const p = await signedOut({ ...AWAY, methods: methods({}) });
    const around = await p.evaluate(
      () =>
        [...document.body.children].filter(
          (el) =>
            el.id !== "den-content" && el.getBoundingClientRect().height > 0,
        ).length,
    );
    expect(around).toBe(0);
    await p.context().close();
  });

  it("a browser that only lacks the terminal or agents keeps the frame", async () => {
    if (skip()) return;
    for (const scope of ["terminal", "agents"]) {
      const p = await signedOut({ ...AWAY, scope, methods: methods({}) });
      expect(
        await p.evaluate(() => document.body.classList.contains("den-plain")),
      ).toBe(false);
      await p.context().close();
    }
  });

  it("a code the server won't give says why, in the page's language", async () => {
    if (skip()) return;
    const p = await signedOut({ ...AWAY, methods: methods({ browser: true }) });
    const why =
      "Too many sign-in requests from this address. Wait a minute, then try again.";
    await p.route(/\/api\/signin\/code$/, (r) =>
      r.fulfill({
        status: 429,
        contentType: "application/json",
        json: { ok: false, code: "too_many_requests", error: why },
      }),
    );
    await p.locator("#den-pair-start").click();
    await p.locator("#den-pair-failed").waitFor();
    const said = await p.evaluate(() =>
      (
        window as unknown as { denShell: { t: (k: string) => string } }
      ).denShell.t("err.signin.code.too_many_requests"),
    );
    expect(await p.locator("#den-pair-failed").innerText()).toBe(said);
    await p.context().close();
  });

  it("from another computer, no signed-in browser yet: no code to approve is offered", async () => {
    if (skip()) return;
    const p = await signedOut({
      ...AWAY,
      methods: methods({ browser: false }),
    });
    expect(await p.locator("#den-pair").count()).toBe(0);
    expect(await p.locator("#den-pair-title").count()).toBe(0);
    await p.context().close();
  });

  it("on this computer with no signed-in browser to approve it: only the step that works here", async () => {
    if (skip()) return;
    const p = await signedOut({
      ...AWAY,
      cmd: "den web login",
      local: true,
      up: "den web up",
      methods: methods({ remote: false, foreign: false, browser: false }),
    });
    const UP = "den web up";
    expect(await p.locator("#den-signin-cmd").innerText()).toContain(UP);
    for (const id of [
      "#den-pair",
      "#den-gh",
      "#den-signin-methods",
      "#den-signin-ssh",
    ])
      expect(await p.locator(id).count()).toBe(0);
    const LOGIN = "den web login";
    expect(await text(p)).not.toContain(LOGIN);
    await p.context().close();
  });
});
