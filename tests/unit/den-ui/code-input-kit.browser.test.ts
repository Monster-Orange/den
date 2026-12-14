import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
const browsers: Record<string, Browser> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const [name, kind] of [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ] as const)
      browsers[name] = await launchBrowser(kind);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers) });
}, 60_000);

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit/tokens.css">
<link rel="stylesheet" href="/kit/base.css">
</head><body style="margin:0;padding:16px">
<form id="f" action="/sent" method="post"><div id="slot"></div><button type="submit" id="go">Go</button></form>
<script type="module" src="/app.js"></script>
</body></html>`;

const APP = (length: number) => `
import { codeInputHtml, wireCodeInput } from "/kit/code-input.js";
const len = ${length};
document.getElementById("slot").innerHTML = codeInputHtml({
  id: "code",
  name: "code",
  label: "Sign-in code",
  help: "Type the characters, or paste them.",
  length: len,
  groups: len === 6 ? [3, 3] : [4, 4],
  alphabet: "0123456789ABCDEFGHJKMNPQRSTVWXYZ",
});
window.done = [];
window.words = { wrong: "That code didn't work." };
window.ci = wireCodeInput(document.querySelector("[data-den-code]"), {
  onComplete: (code) => window.done.push(code),
  words: { progress: "{n} of {total} typed", checking: "Checking…" },
});
window.ready = true;
`;

async function open(
  b: Browser,
  width = 1280,
  length = 8,
): Promise<{ p: Page; posted: string[] }> {
  const ctx = await b.newContext({
    viewport: { width, height: 700 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  const posted: string[] = [];
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE });
    if (u.pathname === "/app.js")
      return r.fulfill({ contentType: "text/javascript", body: APP(length) });
    if (u.pathname === "/sent") {
      posted.push(r.request().postData() ?? "");
      return r.fulfill({ contentType: "text/html", body: "<p>sent</p>" });
    }
    const f = u.pathname.replace(/^\/kit\//, "");
    const file = path.join(SRC, f);
    if (u.pathname.startsWith("/kit/") && fs.existsSync(file))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(file),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return { p, posted };
}

const field = (p: Page) => p.getByLabel("Sign-in code");
const value = (p: Page) => field(p).inputValue();
const shown = (p: Page) =>
  p
    .locator("[data-den-code] [data-box]")
    .evaluateAll((bs) => bs.map((b) => b.textContent ?? ""));
const current = (p: Page) =>
  p
    .locator("[data-den-code] [data-box]")
    .evaluateAll((bs) => bs.findIndex((b) => b.hasAttribute("data-current")));
const done = (p: Page) =>
  p.evaluate(() => (window as unknown as { done: string[] }).done);

async function paste(p: Page, text: string) {
  await field(p).focus();
  await field(p).evaluate((el, t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
}

for (const engine of ["chromium", "webkit"]) {
  describe(`code input (${engine})`, () => {
    const b = () => browsers[engine];

    it("is one real field with the code's autofill hints, drawn as 4 boxes, a dash, 4 boxes", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      const f = field(p);
      expect(await f.getAttribute("autocomplete")).toBe("one-time-code");
      expect(await f.getAttribute("maxlength")).toBe("9");
      expect(await f.getAttribute("inputmode")).toBe("text");
      expect(await f.getAttribute("autocapitalize")).toBe("characters");
      expect(await f.getAttribute("spellcheck")).toBe("false");
      expect(await f.getAttribute("name")).toBe("code");
      expect(await p.locator("[data-den-code] input").count()).toBe(1);
      const row = await p
        .locator("[data-den-code] [data-boxes]")
        .evaluate((r) => ({
          hidden: r.getAttribute("aria-hidden"),
          dir: r.closest("[dir]")?.getAttribute("dir"),
          kids: [...r.children].map((c) =>
            c.hasAttribute("data-box") ? "box" : "dash",
          ),
        }));
      expect(row.hidden).toBe("true");
      expect(row.dir).toBe("ltr");
      expect(row.kids).toEqual([
        "box",
        "box",
        "box",
        "box",
        "dash",
        "box",
        "box",
        "box",
        "box",
      ]);
      await p.context().close();
    });

    it("a 6-character code reads as 3, a dash, 3", async () => {
      if (!b()) return;
      const { p } = await open(b()!, 1280, 6);
      expect(await field(p).getAttribute("maxlength")).toBe("7");
      const kids = await p
        .locator("[data-den-code] [data-boxes]")
        .evaluate((r) =>
          [...r.children].map((c) => (c.hasAttribute("data-box") ? "b" : "-")),
        );
      expect(kids.join("")).toBe("bbb-bbb");
      await p.context().close();
    });

    it("typing fills a box each and moves on; letters show upper case, O as 0, and a character outside the alphabet is dropped", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("ab1ou");
      expect(await value(p)).toBe("AB10");
      expect(await shown(p)).toEqual(["A", "B", "1", "0", "", "", "", ""]);
      expect(await current(p)).toBe(4);
      await p.context().close();
    });

    it("backspace clears the current box, and in an empty box clears the one before and moves back", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("ABC");
      await p.keyboard.press("Backspace");
      expect(await value(p)).toBe("AB");
      expect(await current(p)).toBe(2);
      await p.keyboard.press("ArrowLeft");
      expect(await current(p)).toBe(1);
      await p.keyboard.press("Backspace");
      expect(await shown(p)).toEqual(["A", "", "", "", "", "", "", ""]);
      expect(await current(p)).toBe(1);
      await p.context().close();
    });

    it("select all, then Backspace, empties every box; a fill replaces the whole code", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("ABCDEF");
      await field(p).selectText();
      await p.keyboard.press("Backspace");
      expect(await value(p)).toBe("");
      await field(p).fill("k7q4-2mxy");
      await field(p).fill("");
      expect(await value(p)).toBe("");
      await field(p).fill("hp31-x2ab");
      expect(await value(p)).toBe("HP31X2AB");
      await p.context().close();
    });

    it("arrows, Home and End move between boxes, and a typed character replaces the box it is on", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("ABCD");
      await p.keyboard.press("Home");
      expect(await current(p)).toBe(0);
      await p.keyboard.press("ArrowRight");
      expect(await current(p)).toBe(1);
      await p.keyboard.type("Z");
      expect(await value(p)).toBe("AZCD");
      expect(await current(p)).toBe(2);
      await p.keyboard.press("End");
      expect(await current(p)).toBe(4);
      await p.context().close();
    });

    for (const text of ["abcd-efgh", "ABCD EFGH", "abcdefgh"])
      it(`a paste of "${text}" fills all 8 and submits once`, async () => {
        if (!b()) return;
        const { p } = await open(b()!);
        await paste(p, text);
        expect(await value(p)).toBe("ABCDEFGH");
        expect(await shown(p)).toEqual([
          "A",
          "B",
          "C",
          "D",
          "E",
          "F",
          "G",
          "H",
        ]);
        expect(await done(p)).toEqual(["ABCDEFGH"]);
        await p.context().close();
      });

    it("the 8th typed character submits once, and a 9th is dropped", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("K7Q42MXY");
      expect(await done(p)).toEqual(["K7Q42MXY"]);
      await p.keyboard.type("Z");
      expect(await value(p)).toBe("K7Q42MXY");
      expect(await done(p)).toEqual(["K7Q42MXY"]);
      await p.context().close();
    });

    it("a click on an empty box puts the keyboard on the first empty box", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("AB");
      await field(p).evaluate((el) => (el as HTMLInputElement).blur());
      const last = await p
        .locator("[data-den-code] [data-box]")
        .evaluateAll((bs) => {
          const r = bs[bs.length - 1]!.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
      await p.mouse.click(last.x, last.y);
      expect(await current(p)).toBe(2);
      await p.keyboard.type("C");
      expect(await value(p)).toBe("ABC");
      await p.context().close();
    });

    it("a wrong code clears the boxes, puts the keyboard back on the first, and keeps its message until typing", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await paste(p, "ABCDEFGH");
      await p.evaluate(() =>
        (
          window as unknown as { ci: { setError(m: string): void } }
        ).ci.setError(
          (window as unknown as { words: { wrong: string } }).words.wrong,
        ),
      );
      expect(await value(p)).toBe("");
      expect(await current(p)).toBe(0);
      expect(
        await field(p).evaluate((el) => document.activeElement === el),
      ).toBe(true);
      expect(await field(p).getAttribute("aria-invalid")).toBe("true");
      const alert = p.getByRole("alert");
      expect(await alert.textContent()).toBe(
        await p.evaluate(
          () => (window as unknown as { words: { wrong: string } }).words.wrong,
        ),
      );
      await p.keyboard.type("A");
      expect(await p.locator("[data-den-code] [data-msg]").textContent()).toBe(
        "",
      );
      expect(await field(p).getAttribute("aria-invalid")).toBeNull();
      await p.context().close();
    });

    it("busy makes it read-only with the checking line; disabled stops typing", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await paste(p, "ABCDEFGH");
      await p.evaluate(() =>
        (
          window as unknown as { ci: { setBusy(on: boolean): void } }
        ).ci.setBusy(true),
      );
      expect(await field(p).getAttribute("readonly")).not.toBeNull();
      expect(
        await p.locator("[data-den-code] [data-msg]").textContent(),
      ).toContain("Checking…");
      await p.evaluate(() => {
        const ci = (
          window as unknown as {
            ci: { setBusy(on: boolean): void; disable(on: boolean): void };
          }
        ).ci;
        ci.setBusy(false);
        ci.disable(true);
      });
      expect(await field(p).isDisabled()).toBe(true);
      await p.context().close();
    });

    it.each(["light", "dark"] as const)(
      "%s: a disabled box is visibly filled, unlike an empty one",
      async (scheme) => {
        if (!b()) return;
        const { p } = await open(b()!);
        await p.emulateMedia({ colorScheme: scheme });
        const box = p.locator("[data-den-code] [data-box]").nth(1);
        const luminance = () =>
          box.evaluate((el) => {
            const [r, g, b2] = (
              getComputedStyle(el).backgroundColor.match(/\d+/g) ?? []
            ).map((v) => {
              const c = Number(v) / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b2!;
          });
        const empty = await luminance();
        await p.evaluate(() =>
          (
            window as unknown as { ci: { disable(on: boolean): void } }
          ).ci.disable(true),
        );
        const off = await luminance();
        const [hi, lo] = [Math.max(empty, off), Math.min(empty, off)];
        expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThanOrEqual(1.25);
        await p.context().close();
      },
    );

    it("each change, typed, pasted or cleared, reaches the host's own input listener", async () => {
      if (!b()) return;
      const { p } = await open(b()!);
      await field(p).evaluate((el) => {
        const w = window as unknown as { heard: string[] };
        w.heard = [];
        el.addEventListener("input", () =>
          w.heard.push((el as HTMLInputElement).value),
        );
      });
      await field(p).focus();
      await p.keyboard.type("ab");
      await p.keyboard.press("Backspace");
      await paste(p, "k7q-42m-xy");
      expect(
        await p.evaluate(
          () => (window as unknown as { heard: string[] }).heard,
        ),
      ).toEqual(["A", "AB", "A", "K7Q42MXY"]);
      await p.context().close();
    });

    it("the form posts the joined code through the field's own name", async () => {
      if (!b()) return;
      const { p, posted } = await open(b()!);
      await field(p).focus();
      await p.keyboard.type("abcd");
      await paste(p, "abcd-efgh");
      const sent = p.waitForRequest(`${ORIGIN}/sent`);
      await p.getByRole("button", { name: "Go" }).click();
      await sent;
      expect(posted).toEqual(["code=ABCDEFGH"]);
      await p.context().close();
    });

    it("under 360 wide a box is 32 px when there is room for it", async () => {
      if (!b()) return;
      const { p } = await open(b()!, 359);
      expect(
        await p
          .locator("[data-den-code] [data-boxes]")
          .evaluate(
            (r) => r.querySelector("[data-box]")!.getBoundingClientRect().width,
          ),
      ).toBe(32);
      await p.context().close();
    });

    it("at 320 wide the row fits without scrolling", async () => {
      if (!b()) return;
      const { p } = await open(b()!, 320);
      const fit = await p
        .locator("[data-den-code] [data-boxes]")
        .evaluate((r) => ({
          right: r.getBoundingClientRect().right,
          page: document.documentElement.scrollWidth,
          box: r.querySelector("[data-box]")!.getBoundingClientRect().width,
        }));
      expect(fit.right).toBeLessThanOrEqual(320);
      expect(fit.page).toBeLessThanOrEqual(320);
      expect(fit.box).toBeGreaterThanOrEqual(24);
      await p.context().close();
    });
  });
}
