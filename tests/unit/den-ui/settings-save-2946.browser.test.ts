import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { kitT } from "../../../packages/den-ui/src/strings.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
}, 90_000);

const ROW = '[data-entry="agents.max_concurrent"]';

async function open(p: Page): Promise<void> {
  await signInPage(p, s!.stateDir, s!.base, "/?settings=agents");
  await p.locator(`dialog[open] ${ROW} input`).waitFor({ timeout: 30_000 });
}

const PROMPT = 'dialog[data-dk-kind="confirm"][open]';
const PANE = "dialog[open][data-dn-footer]";
const asked = (p: Page) =>
  p.locator(PROMPT).waitFor({ state: "visible", timeout: 15_000 });
const unasked = (p: Page) =>
  p.locator(PROMPT).waitFor({ state: "detached", timeout: 15_000 });
const paneGone = (p: Page) =>
  p.locator(PANE).waitFor({ state: "detached", timeout: 15_000 });
const savedEvent = (p: Page) =>
  p.evaluate(
    () =>
      new Promise<void>((res) =>
        window.addEventListener("den:setting-saved", () => res(), {
          once: true,
        }),
      ),
  );

describe("issue 2946: one Save for the pane (mock v3)", () => {
  const withPage = async (run: (p: Page) => Promise<void>) => {
    if (!browser || !s) return;
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
    });
    try {
      const p = await ctx.newPage();
      await open(p);
      await run(p);
    } finally {
      await ctx.close();
    }
  };
  const input = (p: Page) => p.locator(`dialog[open] ${ROW} input`);
  const saveBtn = (p: Page) => p.locator('dialog[open] [data-dn-foot="save"]');
  const status = (p: Page) => p.locator("dialog[open] [data-dn-savestatus]");
  const change = async (p: Page, by: number) => {
    const next = String(Number(await input(p).inputValue()) + by);
    await input(p).fill(next);
    await input(p).blur();
    return next;
  };
  const close = async (p: Page) => {
    await p.locator('dialog[open] [data-dk="close"]').click();
  };
  const settled = (p: Page, next: string) =>
    p.waitForFunction(
      ([sel, want]) =>
        (document.querySelector(sel) as HTMLInputElement | null)
          ?.defaultValue === want,
      [`dialog[open] ${ROW} input`, next],
      { timeout: 15_000 },
    );
  const keys = async (p: Page) =>
    (
      await p
        .locator(`${PROMPT} [data-dk]`)
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-dk")))
    ).filter((k) => k !== "report");

  it("nothing changed: Save is off, no count, no tag; Cancel closes", async () => {
    await withPage(async (p) => {
      expect(await saveBtn(p).count()).toBe(1);
      expect(await saveBtn(p).isDisabled()).toBe(true);
      expect(await status(p).textContent()).toBe("");
      expect(await p.locator("dialog[open] [data-dn-changed]").count()).toBe(0);
      await p.locator('dialog[open] [data-dn-foot="cancel"]').click();
      await paneGone(p);
      expect(await p.locator(PROMPT).count()).toBe(0);
    });
  });

  it("one change: the row has the changed mark and a Not saved tag, the footer says 1 change, Save is on", async () => {
    await withPage(async (p) => {
      await change(p, 1);
      const row = p.locator(`dialog[open] ${ROW}`);
      expect(await row.getAttribute("data-dn-changed")).toBe("");
      expect(await row.locator("[data-dn-tag]").count()).toBe(1);
      const at = await row.evaluate((r) => {
        const t = r.querySelector("[data-dn-tag]")!.getBoundingClientRect();
        const l = r
          .querySelector("[data-dn-tag]")!
          .parentElement!.getBoundingClientRect();
        return {
          tagTop: t.top,
          labelTop: l.top,
          labelBottom: l.bottom,
          tagW: t.width,
          rowW: r.getBoundingClientRect().width,
        };
      });
      expect(at.tagTop).toBeLessThan(at.labelBottom);
      expect(at.tagW).toBeLessThan(at.rowW / 2);
      expect(await status(p).textContent()).toBe("1 change");
      expect(await saveBtn(p).isDisabled()).toBe(false);
    });
  });

  it("change, Save: saved once, the footer says Saved., the mark is gone; closing does not ask; a reload shows the value", async () => {
    await withPage(async (p) => {
      const next = await change(p, 1);
      await saveBtn(p).click();
      await settled(p, next);
      await p.waitForFunction(
        () =>
          document.querySelector("dialog[open] [data-dn-savestatus]")
            ?.textContent === "Saved.",
        undefined,
        { timeout: 15_000 },
      );
      expect(await status(p).textContent()).toBe("Saved.");
      expect(await saveBtn(p).isDisabled()).toBe(true);
      expect(await p.locator("dialog[open] [data-dn-changed]").count()).toBe(0);
      await close(p);
      await paneGone(p);
      expect(await p.locator(PROMPT).count()).toBe(0);
      await p.reload();
      await input(p).waitFor({ timeout: 30_000 });
      expect(await input(p).inputValue()).toBe(next);
    });
  });

  it("closing with a change asks Save changes? naming the change, with Discard, Keep editing, Save, and no Report", async () => {
    await withPage(async (p) => {
      const was = await input(p).inputValue();
      const next = await change(p, 5);
      await close(p);
      await asked(p);
      expect(await p.locator(PROMPT).count()).toBe(1);
      expect(await keys(p)).toEqual(["discard", "cancel", "ok"]);
      await p.evaluate(
        () =>
          new Promise<void>((r) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => r())),
            ),
          ),
      );
      expect(
        await p
          .locator(
            `${PROMPT} [data-dk-report-open], ${PROMPT} [data-den-report]`,
          )
          .count(),
      ).toBe(0);
      expect(await p.locator(`${PROMPT} p`).textContent()).toBe(
        `You changed 1 setting: Agents at once, from ${was} to ${next}.`,
      );
    });
  });

  it("Discard closes and keeps the old value", async () => {
    await withPage(async (p) => {
      const was = await input(p).inputValue();
      await change(p, 5);
      await close(p);
      await p.locator(`${PROMPT} [data-dk="discard"]`).click();
      await paneGone(p);
      await p.reload();
      await input(p).waitFor({ timeout: 30_000 });
      expect(await input(p).inputValue()).toBe(was);
    });
  });

  it("Keep editing and Escape leave the pane open with the change still there", async () => {
    await withPage(async (p) => {
      const next = await change(p, 7);
      await close(p);
      await p.locator(`${PROMPT} [data-dk="cancel"]`).click();
      await unasked(p);
      expect(await input(p).inputValue()).toBe(next);
      expect(await saveBtn(p).isDisabled()).toBe(false);
      await close(p);
      await asked(p);
      await p.keyboard.press("Escape");
      await unasked(p);
      expect(await p.locator(PROMPT).count()).toBe(0);
      expect(await input(p).inputValue()).toBe(next);
    });
  });

  it("Save in the question saves and closes", async () => {
    await withPage(async (p) => {
      const next = await change(p, 9);
      await close(p);
      const saved = savedEvent(p);
      await p.locator(`${PROMPT} [data-dk="ok"]`).click();
      await saved;
      await paneGone(p);
      await p.reload();
      await input(p).waitFor({ timeout: 30_000 });
      expect(await input(p).inputValue()).toBe(next);
    });
  });

  it("Cancel and another Settings page ask the same question", async () => {
    await withPage(async (p) => {
      await change(p, 3);
      await p.locator('dialog[open] [data-dn-foot="cancel"]').click();
      await asked(p);
      await p.locator(`${PROMPT} [data-dk="cancel"]`).click();
      await unasked(p);
      await p.locator('dialog[open] a[data-pane="server"]').click();
      await asked(p);
      expect(await p.locator(PROMPT).count()).toBe(1);
    });
  });

  it("a refused value: nothing is saved, the reason is under the field, the footer says so, Save stays on", async () => {
    await withPage(async (p) => {
      const was = await input(p).inputValue();
      await input(p).fill("0");
      await input(p).blur();
      await saveBtn(p).click();
      const row = p.locator(`dialog[open] ${ROW}`);
      await row.and(p.locator('[data-dn-changed="error"]')).waitFor();
      expect(await row.getAttribute("data-dn-changed")).toBe("error");
      expect(await row.locator("[data-dn-refused]").textContent()).toBe(
        kitT("en", "kit.dn.numberRange", { min: "1", max: "1000" }),
      );
      expect(await status(p).textContent()).toBe(
        kitT("en", "kit.dn.refusedOne"),
      );
      expect(await saveBtn(p).isDisabled()).toBe(false);
      await p.reload();
      await input(p).waitFor({ timeout: 30_000 });
      expect(await input(p).inputValue()).toBe(was);
    });
  });

  it("fixing a refused value clears the refusal: no reason under the field, no error bar, the footer counts the change", async () => {
    await withPage(async (p) => {
      await input(p).fill("0");
      await input(p).blur();
      await saveBtn(p).click();
      const row = p.locator(`dialog[open] ${ROW}`);
      await row.and(p.locator('[data-dn-changed="error"]')).waitFor();
      await input(p).fill("7");
      await input(p).blur();
      await row.and(p.locator('[data-dn-changed=""]')).waitFor();
      expect(await row.locator("[data-dn-refused]").count()).toBe(0);
      expect(await input(p).getAttribute("aria-invalid")).toBeNull();
      expect(await status(p).textContent()).toBe(
        kitT("en", "kit.dn.changeOne"),
      );
    });
  });

  it("a refused field keeps the error colour on its border and focus ring, focused or not", async () => {
    await withPage(async (p) => {
      await input(p).fill("0");
      await input(p).blur();
      await saveBtn(p).click();
      const row = p.locator(`dialog[open] ${ROW}`);
      await row.and(p.locator('[data-dn-changed="error"]')).waitFor();
      await input(p).focus();
      const colours = () =>
        p.evaluate(
          `(() => { const el = document.querySelector('dialog[open] ${ROW} input'); const c = getComputedStyle(el); const probe = document.createElement('i'); probe.style.color = 'var(--bad)'; document.body.append(probe); const bad = getComputedStyle(probe).color; probe.remove(); return { bad, border: c.borderTopColor, outline: c.outlineColor }; })()`,
        ) as Promise<{ bad: string; border: string; outline: string }>;
      const focused = await colours();
      expect(focused.border).toBe(focused.bad);
      expect(focused.outline).toBe(focused.bad);
      await p.locator("dialog[open] h2, dialog[open] .dk-hd").first().focus();
      await input(p).blur();
      await p.waitForFunction(
        `(() => { const el = document.querySelector('dialog[open] ${ROW} input'); const probe = document.createElement('i'); probe.style.color = 'var(--bad)'; document.body.append(probe); const bad = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(el).borderTopColor === bad; })()`,
      );
    });
  });

  it("the Save changes? prompt dims the page behind it, more than a plain dialog does, at both widths", async () => {
    for (const width of [1280, 390]) {
      if (!browser || !s) return;
      const ctx = await browser.newContext({
        viewport: { width, height: 900 },
        reducedMotion: "reduce",
      });
      try {
        const p = await ctx.newPage();
        await open(p);
        await change(p, 5);
        await close(p);
        await asked(p);
        const alpha = (sel: string) =>
          p.evaluate(
            `(() => { const m = getComputedStyle(document.querySelector('${sel}'), '::backdrop').backgroundColor.match(/[\\d.]+/g); return Number(m[3] ?? 1); })()`,
          ) as Promise<number>;
        const over = await alpha(PROMPT);
        const plain = await alpha("dialog[open][data-dn-footer]");
        expect(over).toBeGreaterThan(plain);
        expect(over).toBeGreaterThanOrEqual(0.5);
      } finally {
        await ctx.close();
      }
    }
  });

  it("a Save the server refuses: the footer does not say Saved, the row stays changed, nothing settles, closing still asks", async () => {
    await withPage(async (p) => {
      const was = await input(p).inputValue();
      const next = await change(p, 4);
      await p.route("**/api/**", (r) =>
        r.request().method() === "GET"
          ? r.continue()
          : r.fulfill({
              status: 422,
              contentType: "application/json",
              body: '{"error":"refused"}',
            }),
      );
      await saveBtn(p).click();
      const card = p.locator('[data-bz-card][data-state="failure"]');
      await card.waitFor({ timeout: 15_000 });
      expect(await status(p).textContent()).not.toBe(
        kitT("en", "kit.dn.savedNow"),
      );
      await card.locator('[data-bz="close"]').click();
      await p
        .locator(`dialog[open] ${ROW}[data-dn-changed="error"]`)
        .waitFor({ timeout: 15_000 });
      expect(await status(p).textContent()).not.toBe(
        kitT("en", "kit.dn.savedNow"),
      );
      expect(await status(p).textContent()).toBe(
        kitT("en", "kit.dn.refusedOne"),
      );
      expect(await saveBtn(p).isDisabled()).toBe(false);
      expect(await input(p).inputValue()).toBe(next);
      expect(
        await input(p).evaluate((e: HTMLInputElement) => e.defaultValue),
      ).toBe(was);
      await close(p);
      await asked(p);
      await p.unroute("**/api/**");
    });
  });

  it("after a Save the row's own state line stays empty; only the footer speaks", async () => {
    await withPage(async (p) => {
      const next = await change(p, 2);
      const saved = savedEvent(p);
      await saveBtn(p).click();
      await saved;
      await settled(p, next);
      const row = await p.locator(`dialog[open] ${ROW}`).textContent();
      expect(row).not.toContain(kitT("en", "kit.savestate.saved"));
      expect(row).not.toContain(kitT("en", "kit.savestate.saving"));
    });
  });

  it("Discard puts the old value back in the field at once, before any reload", async () => {
    await withPage(async (p) => {
      const was = await input(p).inputValue();
      const field = await input(p).elementHandle();
      await change(p, 6);
      await p.locator('dialog[open] [data-dn-foot="cancel"]').click();
      await asked(p);
      await p.locator(`${PROMPT} [data-dk="discard"]`).click();
      await paneGone(p);
      expect(await field!.evaluate((e: HTMLInputElement) => e.value)).toBe(was);
    });
  });

  it("a field edited while a Save is out keeps its new value and stays marked changed after the Save lands", async () => {
    await withPage(async (p) => {
      let release = () => {};
      const hold = new Promise<void>((r) => (release = r));
      let posts = 0;
      await p.route("**/api/settings", async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        posts++;
        await hold;
        await route.continue();
      });
      const other = p.locator(
        'dialog[open] [data-entry="agents.max_subagents"] input',
      );
      const otherWas = await other.inputValue();
      const next = await change(p, 3);
      await saveBtn(p).click();
      const typed = String(Number(otherWas) + 7);
      await other.fill(typed);
      await other.blur();
      const saved = savedEvent(p);
      release();
      await saved;
      expect(posts).toBe(1);
      expect(await other.inputValue()).toBe(typed);
      expect(
        await p
          .locator('dialog[open] [data-entry="agents.max_subagents"]')
          .getAttribute("data-dn-changed"),
      ).toBe("");
      expect(await saveBtn(p).isDisabled()).toBe(false);
      expect(
        await input(p).evaluate((e: HTMLInputElement) => e.defaultValue),
      ).toBe(next);
      await p.unroute("**/api/settings");
    });
  });

  it("after Save the pane keeps its scroll position", async () => {
    await withPage(async (p) => {
      await p.setViewportSize({ width: 1280, height: 700 });
      await change(p, 3);
      await close(p);
      await asked(p);
      await p.locator(`${PROMPT} [data-dk="cancel"]`).click();
      await unasked(p);
      await input(p).fill("0");
      await input(p).blur();
      await saveBtn(p).click();
      await p.locator(`dialog[open] ${ROW}[data-dn-changed="error"]`).waitFor();
      const next = String(
        Number(
          await input(p).evaluate((e: HTMLInputElement) => e.defaultValue),
        ) + 2,
      );
      await input(p).fill(next);
      await input(p).blur();
      const top = () =>
        input(p).evaluate((e: HTMLInputElement) => {
          let n: HTMLElement | null = e.parentElement;
          while (
            n &&
            !(
              n.scrollHeight > n.clientHeight &&
              /auto|scroll/.test(getComputedStyle(n).overflowY)
            )
          )
            n = n.parentElement;
          return n ? n.scrollTop : -1;
        });
      await input(p).evaluate((e: HTMLInputElement) => {
        let n: HTMLElement | null = e.parentElement;
        while (
          n &&
          !(
            n.scrollHeight > n.clientHeight &&
            /auto|scroll/.test(getComputedStyle(n).overflowY)
          )
        )
          n = n.parentElement;
        if (n) n.scrollTop = 400;
      });
      const before = await top();
      expect(before).toBe(400);
      const saved = savedEvent(p);
      await saveBtn(p).click();
      await saved;
      await settled(p, next);
      await p.evaluate(
        () =>
          new Promise<void>((r) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => r())),
            ),
          ),
      );
      expect(Math.abs((await top()) - before)).toBeLessThan(3);
    });
  });

  it("the footer's Cancel and Save are the same size as Report an issue", async () => {
    for (const width of [1280, 390]) {
      await withPage(async (p) => {
        await p.setViewportSize({ width, height: 820 });
        const size = (sel: string) =>
          p.locator(sel).evaluate((e) => {
            const cs = getComputedStyle(e);
            return [
              cs.fontSize,
              cs.fontWeight,
              Math.round(e.getBoundingClientRect().height),
            ];
          });
        const report = await size("dialog[open] .dk-ft .dk-rep");
        expect(await size('dialog[open] [data-dn-foot="cancel"]')).toEqual(
          report,
        );
        expect(await size('dialog[open] [data-dn-foot="save"]')).toEqual(
          report,
        );
      });
    }
  });

  it("a changed row's bar and Not saved tag use the warning colour, the error colour when refused", async () => {
    await withPage(async (p) => {
      await change(p, 2);
      const paint = () =>
        p.locator(`dialog[open] ${ROW}[data-dn-changed]`).evaluate((r) => {
          const tag = r.querySelector("[data-dn-tag]");
          const bar = getComputedStyle(r, "::before").backgroundColor;
          const probe = (v: string) => {
            const e = document.createElement("i");
            e.style.color = `var(${v})`;
            document.body.append(e);
            const c = getComputedStyle(e).color;
            e.remove();
            return c;
          };
          return {
            bar,
            tag: tag ? getComputedStyle(tag).color : "",
            warn: probe("--warn"),
            bad: probe("--bad"),
          };
        });
      const edited = await paint();
      expect(edited.bar).toBe(edited.warn);
      expect(edited.tag).toBe(edited.warn);
      await input(p).fill("0");
      await input(p).blur();
      await saveBtn(p).click();
      await p.locator(`dialog[open] ${ROW}[data-dn-changed="error"]`).waitFor();
      const refused = await paint();
      expect(refused.bar).toBe(refused.bad);
      expect(refused.tag).toBe(refused.bad);
    });
  });

  it("a toast on the page never covers the footer's Save or Cancel", async () => {
    for (const width of [1280, 390]) {
      await withPage(async (p) => {
        await p.setViewportSize({ width, height: 820 });
        await change(p, 2);
        await p.evaluate(
          `import("/kit/toast.js").then((m) => m.showToast({ kind: "error", text: "x", ms: 0 }))`,
        );
        await p.locator("[data-toast]").waitFor();
        const inView = await p.locator("[data-toast]").evaluate((e) => {
          const r = e.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
        });
        expect(inView).toBe(true);
        for (const k of ["save", "cancel"]) {
          const onTop = await p
            .locator(`dialog[open] [data-dn-foot="${k}"]`)
            .evaluate((e) => {
              const r = e.getBoundingClientRect();
              const at = document.elementFromPoint(
                r.left + r.width / 2,
                r.top + r.height / 2,
              );
              return at === e || e.contains(at);
            });
          expect(onTop).toBe(true);
        }
      });
    }
  });
});
