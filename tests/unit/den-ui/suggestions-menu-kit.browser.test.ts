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

const PAGE = (mode: string) => `<!doctype html>
<html lang="en"${mode ? ` data-mode="${mode}"` : ""}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Suggestions menu</title>
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/base.css">
<link rel="stylesheet" href="/dialog.css"><link rel="stylesheet" href="/suggestions-menu.css">
<style>body { margin: 0; min-height: 1200px; } textarea { position: absolute; left: 8px; width: min(600px, calc(100vw - 16px)); box-sizing: border-box; font: 16px/1.4 sans-serif; }
#ta { top: 520px; } #top { top: 16px; } dialog textarea { position: static; width: 100%; }</style></head>
<body>
<main>
<textarea id="top" aria-label="Top message" rows="3"></textarea>
<textarea id="ta" aria-label="Message" rows="3"></textarea>
<dialog id="dlg" aria-label="New message"><textarea id="dta" aria-label="Dialog message" rows="3"></textarea><button type="button" id="dclose">Close</button></dialog>
</main>
<script type="module">
import { wireSuggestions } from "/suggestions-menu.js";
const S = [["acme:refund-policy", "Answers a refund question", "Company"], ["acme:release-notes", "Writes release notes", "Builder"],
  ["keylark:check-call-quality", "Finds bad calls", "You added"], ["pstack:tdd", "Writes the failing test first", "This Den"],
  ["pstack:how", "Explains how code works", "This Den"]].map(([label, sub, end]) => ({ id: "i:" + label, label, sub, end }));
const L = Array.from({ length: 60 }, (_, n) => ({ id: "l" + n, label: "acme:skill-" + String(n).padStart(2, "0"), sub: "Helps " + n, end: "Company" }));
const H = [{ id: "h1", label: "<img src=x onerror=\\"window.pwned=1\\">", sub: "<b>bold</b>", end: "<i>x</i>" }];
window.state = { mode: "ok", delay: 0 };
window.picked = []; window.inputs = 0; window.sent = 0; window.loads = 0; window.ctl = {};
const W = { loading: "w:loading", none: "w:none", empty: "w:empty", error: "w:error", more: "w:more",
  count: (n) => "count:" + n, added: (n) => "added:" + n };
const load = async () => {
  window.loads++;
  const mode = state.mode;
  if (state.delay) await new Promise((r) => setTimeout(r, state.delay));
  if (state.hold) await new Promise((r) => (window.held = window.held || []).push(r));
  window.done = (window.done || 0) + 1;
  if (mode === "fail") throw new Error("x");
  return mode === "empty" ? [] : mode === "long" ? L : mode === "html" ? H : S;
};
for (const id of ["top", "ta", "dta"]) {
  const t = document.getElementById(id);
  t.addEventListener("input", () => window.inputs++);
  t.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { window.sent++; e.preventDefault(); } });
  window.ctl[id] = wireSuggestions(t, { label: "Skills", load, insert: (i) => "/" + i.label + (state.noSpace ? "" : " "), words: W, onPick: (i) => window.picked.push(i.id) });
}
window.ready = true;
</script></body></html>`;

async function openPage(
  browser: Browser,
  o: { mode?: string; width?: number; height?: number; touch?: boolean } = {},
): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: { width: o.width ?? 1280, height: o.height ?? 800 },
    reducedMotion: "reduce",
    colorScheme: o.mode === "dark" ? "dark" : "light",
    hasTouch: o.touch ?? false,
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({ contentType: "text/html", body: PAGE(o.mode ?? "") });
    const f = u.pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ status: 404, body: "" });
  });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${ORIGIN}/`);
  await p
    .waitForFunction(
      () => (window as { ready?: boolean }).ready === true,
      null,
      { timeout: 10_000 },
    )
    .catch(() => {
      throw new Error(
        `the page never got ready: ${errors.join("; ") || "no error"}`,
      );
    });
  return p;
}

const OPEN = "[data-state]:popover-open";
const isOpen = (p: Page) =>
  p
    .locator(OPEN)
    .count()
    .then((n) => n === 1);
const waitOpen = (p: Page) =>
  p.waitForSelector(OPEN, { timeout: 3_000 }).then(
    () => true,
    () => false,
  );
const stillShut = async (p: Page) => {
  await p.evaluate(
    () =>
      new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      ),
  );
  return !(await isOpen(p));
};
const active = (p: Page) => p.evaluate(() => document.activeElement?.id ?? "");
const value = (p: Page, id = "ta") =>
  p.evaluate(
    (i) => (document.getElementById(i) as HTMLTextAreaElement).value,
    id,
  );
const rows = (p: Page) =>
  p
    .locator(`${OPEN} [role=option]`)
    .evaluateAll((os) => os.map((o) => o.getAttribute("data-id")));
const on = (p: Page) =>
  p
    .locator(`${OPEN} [role=option][aria-selected=true]`)
    .evaluateAll((os) => os.map((o) => o.getAttribute("data-id")));
const state = (p: Page) => p.locator(OPEN).getAttribute("data-state");
const setup = (p: Page, o: { mode?: string; delay?: number; hold?: boolean }) =>
  p.evaluate((x) => {
    const s = (window as unknown as { state: Record<string, unknown> }).state;
    if (x.mode) s.mode = x.mode;
    if (x.delay !== undefined) s.delay = x.delay;
    if (x.hold !== undefined) s.hold = x.hold;
  }, o);
const picked = (p: Page) =>
  p.evaluate(() => (window as unknown as { picked: string[] }).picked);
const clear = (p: Page, id = "ta") =>
  p.evaluate((i) => {
    (document.getElementById(i) as HTMLTextAreaElement).value = "";
  }, id);

for (const engine of ["chromium", "webkit"])
  describe(`den-ui suggestions menu (${engine})`, () => {
    const skip = () => !browsers[engine];
    const open = (o: Parameters<typeof openPage>[1] = {}) =>
      openPage(browsers[engine]!, o);

    it('1. a first "/" opens it and the box keeps the focus; a later "/" or "／" mid-composition does not', async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("hi /");
      await expect(stillShut(p)).resolves.toBe(true);
      await clear(p);
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(active(p)).resolves.toBe("ta");
      expect(await rows(p)).toHaveLength(5);
      await expect(
        p.locator("#ta").getAttribute("aria-controls"),
      ).resolves.not.toBeNull();
      await expect(
        p.locator("#ta").getAttribute("aria-haspopup"),
      ).resolves.toBe("listbox");
      await expect(
        p.locator("#ta").getAttribute("aria-autocomplete"),
      ).resolves.toBe("list");
      await p.keyboard.press("Escape");
      await clear(p);
      await p.evaluate(() => {
        const t = document.getElementById("ta") as HTMLTextAreaElement;
        t.dispatchEvent(
          new CompositionEvent("compositionstart", { bubbles: true }),
        );
        t.dispatchEvent(
          new InputEvent("beforeinput", {
            bubbles: true,
            isComposing: true,
            inputType: "insertCompositionText",
          }),
        );
        t.value = "／";
        t.setSelectionRange(1, 1);
        t.dispatchEvent(
          new InputEvent("input", { bubbles: true, isComposing: true }),
        );
      });
      await expect(stillShut(p)).resolves.toBe(true);
      await p.evaluate(() =>
        document
          .getElementById("ta")!
          .dispatchEvent(
            new CompositionEvent("compositionend", { bubbles: true }),
          ),
      );
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.context().close();
    });

    it('2. "rel" highlights acme:release-notes; Enter puts in the host\'s text, keeps what follows the caret, and Undo takes it out', async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.type("rel");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      await expect(on(p)).resolves.toEqual(["i:acme:release-notes"]);
      await p.keyboard.press("Escape");
      await p.evaluate(() => {
        const t = document.getElementById("ta") as HTMLTextAreaElement;
        t.value = "/ for the week";
        t.setSelectionRange(1, 1);
      });
      await p.keyboard.press("Alt+ArrowDown");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.type("rel");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      const before = await p.evaluate(
        () => (window as unknown as { inputs: number }).inputs,
      );
      await p.keyboard.press("Enter");
      await expect(value(p)).resolves.toBe("/acme:release-notes  for the week");
      await expect(
        p.evaluate(
          () =>
            (document.getElementById("ta") as HTMLTextAreaElement)
              .selectionStart,
        ),
      ).resolves.toBe(20);
      await expect(picked(p)).resolves.toEqual(["i:acme:release-notes"]);
      await expect(isOpen(p)).resolves.toBe(false);
      expect(
        await p.evaluate(
          () => (window as unknown as { inputs: number }).inputs,
        ),
      ).toBeGreaterThan(before);
      await p.evaluate(() => document.execCommand("undo"));
      await expect(value(p)).resolves.toBe("/rel for the week");
      await p.context().close();
    });

    it("3. Esc closes only the menu and it stays closed; Alt+ArrowDown opens it; a second Esc closes the pop-up; a script-cleared box opens again", async () => {
      if (skip()) return;
      const p = await open();
      await p.evaluate(() =>
        (document.getElementById("dlg") as HTMLDialogElement).showModal(),
      );
      await p.focus("#dta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.press("Escape");
      await expect(isOpen(p)).resolves.toBe(false);
      await expect(
        p.evaluate(
          () => (document.getElementById("dlg") as HTMLDialogElement).open,
        ),
      ).resolves.toBe(true);
      await p.keyboard.type("r");
      await expect(stillShut(p)).resolves.toBe(true);
      await p.keyboard.press("Alt+ArrowDown");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.press("Escape");
      await p.waitForFunction(
        (open) => !document.querySelector(open),
        OPEN,
        { timeout: 3_000 },
      );
      await p.keyboard.press("Escape");
      await p.waitForFunction(
        () => !(document.getElementById("dlg") as HTMLDialogElement).open,
        null,
        { timeout: 3_000 },
      );
      await p.evaluate(() => {
        (document.getElementById("dlg") as HTMLDialogElement).showModal();
        (document.getElementById("dta") as HTMLTextAreaElement).value = "";
      });
      await p.focus("#dta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.press("Enter");
      await expect(picked(p)).resolves.toHaveLength(1);
      await p.evaluate(() => {
        (document.getElementById("dta") as HTMLTextAreaElement).value = "";
      });
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.context().close();
    });

    it("4. with no match, while loading, and after an error, Enter is the box's own", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/zzz");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(state(p)).resolves.toBe("none");
      await expect(on(p)).resolves.toEqual([]);
      await p.keyboard.press("Enter");
      await expect(value(p)).resolves.toBe("/zzz\n");
      await clear(p);
      await setup(p, { delay: 1500 });
      await p.keyboard.type("/");
      await p.waitForFunction(
        () =>
          document
            .querySelector("[data-state]:popover-open")
            ?.getAttribute("data-state") === "loading",
      );
      await p.keyboard.press("Enter");
      await expect(value(p)).resolves.toBe("/\n");
      expect(await picked(p)).toEqual([]);
      await p.context().close();
      const q = await open();
      await setup(q, { mode: "fail" });
      await q.focus("#ta");
      await q.keyboard.type("/");
      await expect(waitOpen(q)).resolves.toBe(true);
      await expect(state(q)).resolves.toBe("error");
      await q.keyboard.press("Enter");
      await expect(value(q)).resolves.toBe("/\n");
      expect(await picked(q)).toEqual([]);
      await q.context().close();
    });

    it("5. Ctrl or Cmd + Enter closes the menu and the host sends, choosing nothing; Tab chooses nothing", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/re");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.press("ControlOrMeta+Enter");
      await expect(isOpen(p)).resolves.toBe(false);
      await expect(
        p.evaluate(() => (window as unknown as { sent: number }).sent),
      ).resolves.toBe(1);
      await expect(value(p)).resolves.toBe("/re");
      await clear(p);
      await p.keyboard.type("/re");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.press("Tab");
      await expect(isOpen(p)).resolves.toBe(false);
      await expect(value(p)).resolves.toBe("/re");
      expect(await picked(p)).toEqual([]);
      await p.context().close();
    });

    it('6. a space and a second "/" close it', async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/Users");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.type("/");
      await expect(isOpen(p)).resolves.toBe(false);
      await clear(p);
      await p.keyboard.type("/re");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.type(" ");
      await expect(isOpen(p)).resolves.toBe(false);
      await p.context().close();
    });

    it("7. a quick answer shows no loading line; a failed load never says nothing matches", async () => {
      if (skip()) return;
      const p = await open();
      await setup(p, { delay: 100 });
      await p.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { seen: string[] }).seen = seen;
        new MutationObserver((ms) =>
          ms.forEach((m) =>
            seen.push((m.target as Element).getAttribute("data-state") ?? ""),
          ),
        ).observe(document.body, {
          subtree: true,
          attributes: true,
          attributeFilter: ["data-state"],
        });
      });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(state(p)).resolves.toBe("ok");
      await expect(
        p.evaluate(() => (window as unknown as { seen: string[] }).seen),
      ).resolves.not.toContain("loading");
      await clear(p);
      await p.keyboard.press("Escape");
      await clear(p);
      await setup(p, { mode: "fail", delay: 0 });
      await p.keyboard.type("/");
      await p.waitForFunction(
        () =>
          document
            .querySelector("[data-state]:popover-open")
            ?.getAttribute("data-state") === "error",
      );
      await p.keyboard.type("z");
      await p.waitForFunction(
        () =>
          document
            .querySelector("[data-state]:popover-open")
            ?.getAttribute("data-state") === "error",
      );
      expect(await state(p)).not.toBe("none");
      await p.context().close();
    });

    it('8. 60 rows draw 50 and the "more" line, and the status line says the count then the line', async () => {
      if (skip()) return;
      const p = await open();
      await setup(p, { mode: "long" });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(rows(p).then((r) => r.length)).resolves.toBe(50);
      await expect(state(p)).resolves.toBe("more");
      await p.waitForFunction(
        () =>
          /count:60 w:more/.test(
            document.querySelector("#ta + [role=status]")?.textContent ?? "",
          ),
        null,
        { timeout: 3_000 },
      );
      await p.context().close();
    });

    it("9. near the top it opens below and keeps its side while the list gets shorter; low on the page it opens above", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#top");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(p.locator(OPEN).getAttribute("data-side")).resolves.toBe(
        "below",
      );
      const ta = await p.locator("#top").boundingBox();
      await p.keyboard.type("rel");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      const m = await p.locator(OPEN).boundingBox();
      expect(m!.y).toBeGreaterThanOrEqual(ta!.y + ta!.height);
      await expect(p.locator(OPEN).getAttribute("data-side")).resolves.toBe(
        "below",
      );
      await p.keyboard.press("Escape");
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(p.locator(OPEN).getAttribute("data-side")).resolves.toBe(
        "above",
      );
      await p.context().close();
    });

    it("10. keys pressed while composing choose nothing", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      const prevented = await p.evaluate(() =>
        ["Enter", "ArrowDown", "Tab", "Escape"].map((key) => {
          const e = new KeyboardEvent("keydown", {
            key,
            keyCode: 229,
            isComposing: true,
            bubbles: true,
            cancelable: true,
          });
          document.getElementById("ta")!.dispatchEvent(e);
          return e.defaultPrevented;
        }),
      );
      expect(prevented).toEqual([false, false, false, false]);
      expect(await picked(p)).toEqual([]);
      await expect(value(p)).resolves.toBe("/");
      await expect(isOpen(p)).resolves.toBe(true);
      await p.context().close();
    });

    it("11. at 390 px rows are 44 px or more and nothing runs past the edge", async () => {
      if (skip()) return;
      const p = await open({ width: 390, height: 800 });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      const got = await p.evaluate(() => {
        const m = document
          .querySelector("[data-state]:popover-open")!
          .getBoundingClientRect();
        const hs = [
          ...document.querySelectorAll(
            "[data-state]:popover-open [role=option]",
          ),
        ].map((o) => o.getBoundingClientRect().height);
        return {
          left: m.left,
          right: m.right,
          min: Math.min(...hs),
          n: hs.length,
        };
      });
      expect(got.n).toBeGreaterThan(0);
      expect(got.min).toBeGreaterThanOrEqual(44);
      expect(got.left).toBeGreaterThanOrEqual(0);
      expect(got.right).toBeLessThanOrEqual(390);
      await p.context().close();
    });

    it("12. a name with HTML in it shows as plain text", async () => {
      if (skip()) return;
      const p = await open();
      await setup(p, { mode: "html" });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      const got = await p.evaluate(() => ({
        pwned: (window as unknown as { pwned?: number }).pwned ?? null,
        inner: document.querySelectorAll(
          "[data-state]:popover-open [role=option] *:not(span)",
        ).length,
        name: document.querySelector(
          "[data-state]:popover-open [role=option] span",
        )?.textContent,
      }));
      expect(got.pwned).toBeNull();
      expect(got.inner).toBe(0);
      expect(got.name).toBe('<img src=x onerror="window.pwned=1">');
      await p.context().close();
    });

    it("tells a screen reader which row is highlighted, and the arrows go the right way", async () => {
      if (skip()) return;
      const p = await open();
      const hi = () =>
        p.evaluate(() => {
          const t = document.getElementById("ta")!;
          const o = document.querySelector(
            "[data-state]:popover-open [role=option][aria-selected=true]",
          );
          return {
            id: t.getAttribute("aria-activedescendant"),
            row: o?.getAttribute("data-id") ?? null,
            same: !!o && o.id === t.getAttribute("aria-activedescendant"),
          };
        });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      expect((await hi()).same).toBe(true);
      expect((await hi()).row).toBe("i:acme:refund-policy");
      await p.keyboard.press("ArrowDown");
      expect(await hi()).toMatchObject({
        same: true,
        row: "i:acme:release-notes",
      });
      await p.keyboard.press("ArrowUp");
      expect((await hi()).row).toBe("i:acme:refund-policy");
      await p.keyboard.press("ArrowUp");
      expect(await hi()).toMatchObject({ same: true, row: "i:pstack:how" });
      await p.keyboard.press("ArrowDown");
      expect((await hi()).row).toBe("i:acme:refund-policy");
      await p.keyboard.press("Escape");
      await expect(
        p.locator("#ta").getAttribute("aria-activedescendant"),
      ).resolves.toBeNull();
      await expect(
        p.locator("#ta + [role=status]").textContent(),
      ).resolves.toBe("");
      await p.context().close();
    });

    it("a click on a row chooses it and the box keeps the focus", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p
        .locator("[data-state]:popover-open [data-id='i:acme:release-notes']")
        .click();
      await expect(picked(p)).resolves.toEqual(["i:acme:release-notes"]);
      await expect(active(p)).resolves.toBe("ta");
      await expect(value(p)).resolves.toBe("/acme:release-notes ");
      await p.context().close();
    });

    it("never opens in a read-only or a disabled box", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.evaluate(() => {
        const t = document.getElementById("ta") as HTMLTextAreaElement;
        t.readOnly = true;
        t.value = "/";
        t.setSelectionRange(1, 1);
        t.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
      await p.keyboard.press("Alt+ArrowDown");
      await expect(stillShut(p)).resolves.toBe(true);
      await p.evaluate(() => {
        const t = document.getElementById("ta") as HTMLTextAreaElement;
        t.readOnly = false;
        t.disabled = true;
        t.dispatchEvent(new InputEvent("input", { bubbles: true }));
      });
      await expect(stillShut(p)).resolves.toBe(true);
      expect(
        await p.evaluate(() => (window as unknown as { loads: number }).loads),
      ).toBe(0);
      await p.context().close();
    });

    it("a late answer to an earlier load is ignored, and refresh() during the first load asks again", async () => {
      if (skip()) return;
      const p = await open();
      await setup(p, { delay: 1200 });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await p.waitForSelector("[data-state=loading]:popover-open");
      await setup(p, { mode: "empty", delay: 0 });
      await p.evaluate(() =>
        (
          window as unknown as { ctl: { ta: { refresh(): void } } }
        ).ctl.ta.refresh(),
      );
      await p.waitForSelector("[data-state=empty]:popover-open");
      await p.waitForFunction(
        () => (window as unknown as { done: number }).done === 2,
      );
      expect(
        await p.evaluate(() => (window as unknown as { loads: number }).loads),
      ).toBe(2);
      await expect(state(p)).resolves.toBe("empty");
      await p.context().close();
    });

    it("Enter still chooses a row when the list gets shorter under the highlight", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/rel");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowLeft");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 5,
      );
      for (let i = 0; i < 4; i++) await p.keyboard.press("ArrowDown");
      for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowRight");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      await expect(on(p)).resolves.toEqual(["i:acme:release-notes"]);
      await expect(
        p.locator("#ta").getAttribute("aria-activedescendant"),
      ).resolves.not.toBeNull();
      await p.keyboard.press("Enter");
      await expect(picked(p)).resolves.toEqual(["i:acme:release-notes"]);
      await p.context().close();
    });

    it("Enter still chooses a row when refresh() brings fewer rows", async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      for (let i = 0; i < 4; i++) await p.keyboard.press("ArrowDown");
      await setup(p, { mode: "html" });
      await p.evaluate(() =>
        (
          window as unknown as { ctl: { ta: { refresh(): void } } }
        ).ctl.ta.refresh(),
      );
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      await expect(on(p)).resolves.toEqual(["h1"]);
      await p.keyboard.press("Enter");
      await expect(picked(p)).resolves.toEqual(["h1"]);
      await p.context().close();
    });

    it('a new "/" typed over the whole box opens the menu again after a choice', async () => {
      if (skip()) return;
      const p = await open();
      await p.focus("#ta");
      await p.keyboard.type("/rel");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      await p.keyboard.press("Enter");
      await expect(isOpen(p)).resolves.toBe(false);
      await p.evaluate(() =>
        (document.getElementById("ta") as HTMLTextAreaElement).select(),
      );
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await expect(value(p)).resolves.toBe("/");
      await p.context().close();
    });

    it("refresh() in the first 300 ms of a load still opens the menu, with a second load", async () => {
      if (skip()) return;
      const p = await open();
      await setup(p, { hold: true });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await p.evaluate(() =>
        (
          window as unknown as { ctl: { ta: { refresh(): void } } }
        ).ctl.ta.refresh(),
      );
      await p.waitForFunction(
        () => document.querySelector("[data-state]:popover-open") !== null,
      );
      await expect(state(p)).resolves.toBe("loading");
      await p.evaluate(() =>
        (window as unknown as { held: (() => void)[] }).held
          .splice(0)
          .forEach((release) => release()),
      );
      await p.waitForFunction(
        () =>
          document
            .querySelector("[data-state]:popover-open")
            ?.getAttribute("data-state") === "ok",
      );
      expect(
        await p.evaluate(() => (window as unknown as { loads: number }).loads),
      ).toBe(2);
      await p.context().close();
    });

    it("Escape closes the menu without reaching a listener on the page", async () => {
      if (skip()) return;
      const p = await open();
      await p.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { escapes: string[] }).escapes = seen;
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape") seen.push((e.target as Element).id);
        });
      });
      await p.focus("#ta");
      await p.keyboard.type("/");
      await expect(waitOpen(p)).resolves.toBe(true);
      await p.keyboard.press("Escape");
      await expect(isOpen(p)).resolves.toBe(false);
      await expect(
        p.evaluate(() => (window as unknown as { escapes: string[] }).escapes),
      ).resolves.toEqual([]);
      await p.keyboard.press("Escape");
      await expect(
        p.evaluate(() => (window as unknown as { escapes: string[] }).escapes),
      ).resolves.toEqual(["ta"]);
      await p.context().close();
    });

    it("a choice whose text has no space after it leaves the menu shut", async () => {
      if (skip()) return;
      const p = await open();
      await p.evaluate(() => {
        (window as unknown as { state: { noSpace: boolean } }).state.noSpace =
          true;
      });
      await p.focus("#ta");
      await p.keyboard.type("/rel");
      await p.waitForFunction(
        () =>
          document.querySelectorAll("[data-state]:popover-open [role=option]")
            .length === 1,
      );
      await p.keyboard.press("Enter");
      await expect(value(p)).resolves.toBe("/acme:release-notes");
      await expect(stillShut(p)).resolves.toBe(true);
      await p.context().close();
    });

    it("every line the menu shows is one of the words the host gave", async () => {
      if (skip()) return;
      const p = await open();
      const line = () =>
        p.locator("[data-state]:popover-open p:not([hidden])").textContent();
      const seen: string[] = [];
      const show = async (
        want: string,
        o: { mode?: string; delay?: number },
      ) => {
        await clear(p);
        await p.keyboard.press("Escape");
        await clear(p);
        await setup(p, { mode: "ok", delay: 0, ...o });
        await p.keyboard.type(want === "none" ? "/xyz" : "/");
        await p.waitForSelector(`[data-state=${want}]:popover-open`);
        seen.push((await line()) ?? "");
      };
      await p.focus("#ta");
      await show("none", {});
      await show("empty", { mode: "empty" });
      await show("more", { mode: "long" });
      await show("error", { mode: "fail" });
      await show("loading", { delay: 20_000 });
      expect(seen).toHaveLength(5);
      for (const t of seen) expect(t).toMatch(/^w:[a-z]+$/);
      await p.context().close();
    });

    for (const mode of ["light", "dark"])
      for (const width of [1280, 390])
        it(`13. no accessibility failures, ${mode}, ${width} px`, async () => {
          if (skip()) return;
          const p = await open({ mode, width });
          await p.addScriptTag({
            path: require.resolve("axe-core/axe.min.js"),
          });
          await p.focus("#ta");
          await p.keyboard.type("/");
          await expect(waitOpen(p)).resolves.toBe(true);
          const ids = await p.evaluate(async () => {
            const axe = (
              window as unknown as {
                axe: {
                  run: (
                    el: Element,
                    o: unknown,
                  ) => Promise<{ violations: { id: string }[] }>;
                };
              }
            ).axe;
            const r = await axe.run(document.documentElement, {
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "best-practice"],
              },
              rules: {
                region: { enabled: false },
                "page-has-heading-one": { enabled: false },
              },
            });
            return r.violations.map((v) => v.id);
          });
          expect(ids).toEqual([]);
          await expect(
            p
              .getByRole("listbox", { name: "Skills" })
              .getAttribute("aria-label"),
          ).resolves.not.toBeNull();
          await p.context().close();
        });
  });
