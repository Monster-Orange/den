import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { openSettingRow } from "./helpers/settings-popup.js";
import { signInPage } from "./helpers/signed-in.js";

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

async function codePage(
  answer: Record<string, unknown>,
  width = 1280,
): Promise<{ p: Page; posts: string[] }> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  const posts: string[] = [];
  await p.route(/\/auth(\?|$)/, async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      posts.push(req.postData() ?? "");
      return route.fulfill({ contentType: "application/json", json: answer });
    }
    const res = await route.fetch();
    const html = await res.text();
    const body = html.replace(
      /(<script type="application\/json" id="den-error">)([\s\S]*?)(<\/script>)/,
      (_m, a: string, json: string, b: string) => {
        const d = JSON.parse(json) as { signin?: Record<string, unknown> };
        d.signin = { ...(d.signin ?? {}), confirm: true };
        return a + JSON.stringify(d).replace(/</g, "\\u003c") + b;
      },
    );
    return route.fulfill({ response: res, body });
  });
  await p.goto(`${s!.base}/auth`);
  await p.getByLabel("Sign-in code").waitFor();
  return { p, posts };
}

const field = (p: Page) => p.getByLabel("Sign-in code");

describe("the sign-in code page types the code into boxes (DS component 15)", () => {
  it("one field with the code's autofill, drawn as 4 boxes, a dash, 4 boxes; the form lets autofill in", async () => {
    if (skip()) return;
    const { p } = await codePage({ ok: false, code: "wrong_code" });
    const f = field(p);
    expect(await f.getAttribute("autocomplete")).toBe("one-time-code");
    expect(await f.getAttribute("maxlength")).toBe("9");
    expect(await p.locator("#den-confirm input").count()).toBe(1);
    expect(await p.locator("#den-confirm").getAttribute("autocomplete")).toBe(
      null,
    );
    const kids = await p
      .locator("#den-confirm [data-boxes]")
      .evaluate((r) =>
        [...r.children].map((c) => (c.hasAttribute("data-box") ? "b" : "-")),
      );
    expect(kids.join("")).toBe("bbbb-bbbb");
    expect(await f.evaluate((el) => document.activeElement === el)).toBe(true);
    await p.context().close();
  });

  it("the 8th character sends the code once by itself; a wrong code clears the boxes and says so", async () => {
    if (skip()) return;
    const { p, posts } = await codePage({ ok: false, code: "wrong_code" });
    const sent = p.waitForResponse(
      (r) => r.request().method() === "POST" && /\/auth(\?|$)/.test(r.url()),
    );
    await field(p).focus();
    await p.keyboard.type("abcdefgh");
    await sent;
    await p.waitForFunction(
      () =>
        (document.querySelector("#den-confirm [data-msg]")?.textContent ?? "")
          .length > 0,
    );
    expect(posts.map((x) => JSON.parse(x) as unknown)).toEqual([
      { code: "ABCDEFGH" },
    ]);
    expect(await field(p).inputValue()).toBe("");
    expect(await field(p).getAttribute("aria-invalid")).toBe("true");
    expect(await field(p).evaluate((el) => document.activeElement === el)).toBe(
      true,
    );
    await p.context().close();
  });

  it("a pasted code with a dash fills all 8 and sends it", async () => {
    if (skip()) return;
    const { p, posts } = await codePage({ ok: false, code: "wrong_code" });
    const sent = p.waitForResponse(
      (r) => r.request().method() === "POST" && /\/auth(\?|$)/.test(r.url()),
    );
    await field(p).focus();
    await field(p).evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "k7q4-2mxy");
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: dt,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await sent;
    expect(posts.map((x) => JSON.parse(x) as unknown)).toEqual([
      { code: "K7Q42MXY" },
    ]);
    await p.unrouteAll({ behavior: "ignoreErrors" });
    await p.context().close();
  });

  it("at 320 wide the boxes fit without scrolling", async () => {
    if (skip()) return;
    const { p } = await codePage({ ok: false, code: "wrong_code" }, 320);
    const fit = await p.evaluate(() => ({
      right:
        document
          .querySelector("#den-confirm [data-boxes]")
          ?.getBoundingClientRect().right ?? 999,
      page: document.documentElement.scrollWidth,
    }));
    expect(fit.right).toBeLessThanOrEqual(320);
    expect(fit.page).toBeLessThanOrEqual(320);
    await p.context().close();
  });
});

describe("Settings, a waiting computer's code is typed into cells", () => {
  it("3 cells, a dash, 3 cells; Approve posts the joined code", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    const p = await ctx.newPage();
    await signInPage(p, s!.stateDir, s!.base, "/");
    const posts: unknown[] = [];
    await p.route(/\/api\/web\/waiting$/, (r) =>
      r.fulfill({
        contentType: "application/json",
        json: {
          waiting: [
            {
              ref: "r1",
              device: "Chrome on macOS",
              client: "203.0.113.7",
              createdAt: new Date().toISOString(),
            },
          ],
        },
      }),
    );
    await p.route(/\/api\/web\/approve$/, (r) => {
      posts.push(r.request().postDataJSON());
      return r.fulfill({ contentType: "application/json", json: { ok: true } });
    });
    const row = await openSettingRow(p, s!.base, "access.waiting");
    const form = p.locator('form[data-den-act="access.waiting"]');
    await form.waitFor();
    const boxes = form.locator("[data-boxes]");
    await boxes.waitFor();
    const kids = await boxes.evaluate((r) =>
      [...r.children].map((c) => (c.hasAttribute("data-box") ? "b" : "-")),
    );
    expect(kids.join("")).toBe("bbb-bbb");
    await expect(row.isVisible()).resolves.toBe(true);
    const field = form.locator('input[name="code"]');
    await p.locator("#den-pair-dlg[open] #den-pair-later").click();
    await field.focus();
    await expect(
      form.locator("[data-den-code]").getAttribute("data-dn-hydrated"),
    ).resolves.toBe("1");
    const approve = form.locator('button[type="submit"]');
    const deny = form.locator('[data-dn-action="access.waiting|deny|r1"]');
    expect(await p.locator('#dn-settings [data-ref="r1"]').count()).toBe(1);
    expect(await deny.count()).toBe(1);
    await field.click();
    await field.pressSequentially("k7");
    expect(await approve.isDisabled()).toBe(true);
    await field.pressSequentially("q42m");
    expect(await approve.isDisabled()).toBe(false);
    const sideA = await approve.boundingBox();
    const sideD = await deny.boundingBox();
    expect(Math.abs(sideA!.y - sideD!.y)).toBeLessThanOrEqual(4);
    await expect(field.inputValue()).resolves.toBe("K7Q42M");
    expect(await form.locator("[data-box][data-filled]").count()).toBe(6);
    await p.setViewportSize({ width: 390, height: 780 });
    await p.waitForFunction(() => {
      const f = document.querySelector('form[data-den-act="access.waiting"]');
      const cells = f?.querySelector("[data-boxes]")?.getBoundingClientRect();
      const go = f
        ?.querySelector('button[type="submit"]')
        ?.getBoundingClientRect();
      return !!cells && !!go && cells.height > 0 && go.top >= cells.bottom + 8;
    });
    const sent = p.waitForResponse(/\/api\/web\/approve$/);
    await form.locator('button[type="submit"]').click();
    await sent;
    expect(posts).toEqual([{ ref: "r1", code: "K7Q42M" }]);
    await ctx.close();
  });
});

describe("the approve pop-up when its helpers fail to load (issue 2805)", () => {
  for (const file of ["page-frame/ui/pair-parts.js", "kit/code-input.js"]) {
    it(`without ${file} the pop-up still opens, with a plain field that approves`, async () => {
      if (skip()) return;
      const ctx = await browser!.newContext({ reducedMotion: "reduce" });
      const p = await ctx.newPage();
      await signInPage(p, s!.stateDir, s!.base, "/");
      const posts: unknown[] = [];
      await p.route(
        (u) => u.pathname.endsWith(`/${file}`),
        (r) => r.abort(),
      );
      await p.route(/\/api\/web\/waiting$/, (r) =>
        r.fulfill({
          contentType: "application/json",
          json: {
            waiting: [
              {
                ref: "r2",
                device: "Chrome on macOS",
                client: "203.0.113.7",
                createdAt: new Date().toISOString(),
              },
            ],
          },
        }),
      );
      await p.route(/\/api\/web\/approve$/, (r) => {
        posts.push(r.request().postDataJSON());
        return r.fulfill({
          contentType: "application/json",
          json: { ok: true },
        });
      });
      await p.goto(`${s!.base}/`);
      const dlg = p.locator("#den-pair-dlg[open]");
      await dlg.waitFor({ timeout: 15_000 });
      const field = dlg.locator("#den-pair-code-in");
      const allow = dlg.locator("#den-pair-allow");
      await field.pressSequentially("k7q");
      expect(await allow.isDisabled()).toBe(true);
      await field.pressSequentially("-42m");
      expect(await allow.isDisabled()).toBe(false);
      expect(await dlg.locator("#den-pair-deny").isVisible()).toBe(true);
      const sent = p.waitForResponse(/\/api\/web\/approve$/);
      await allow.click();
      await sent;
      expect(posts).toEqual([{ ref: "r2", code: "K7Q42M" }]);
      await ctx.close();
    }, 60_000);
  }
});
