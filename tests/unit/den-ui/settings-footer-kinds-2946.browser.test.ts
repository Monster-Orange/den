import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { kitT } from "../../../packages/den-ui/src/strings.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser] });
}, 60_000);

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${["tokens", "base", "dialog", "button", "dialog-nav", "settings-shell", "switch", "setting-row"].map((c) => `<link rel="stylesheet" href="/${c}.css">`).join("")}
</head><body>
<script type="module">
import { mountSettingsShell } from "/settings-shell.js";
window.saved = [];
window.submitted = [];
const spec = {
  kind: "settings", title: "Settings", base: "/", closeHref: "/", current: "p",
  panes: [{ id: "p", title: "Pane", rows: [
    { kind: "text", id: "k.plain", label: "Plain", value: "a" },
    { kind: "text", id: "k.num", label: "Number", type: "number", value: 4 },
    { kind: "toggle", id: "k.tog", label: "Toggle", instant: true, checked: false },
    { kind: "picker", id: "k.pick", label: "Picker", value: "a", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] },
    { kind: "text", id: "k.area", label: "Area", multiline: true, value: "a" },
    { kind: "toggles", id: "k.tgs", label: "Toggles", value: [], groups: [{ items: [{ value: "x", label: "X" }, { value: "y", label: "Y" }] }] },
    { kind: "swatch", id: "k.sw", label: "Colour", value: "rose", auto: { label: "Automatic (Teal)", value: "teal" } },
    { kind: "text", id: "k.form", label: "Form text", value: "x", form: { action: "/f" } },
    { kind: "text", id: "k.form2", label: "Other form", value: "x", form: { action: "/g" } },
  ] }],
};
window.shell = mountSettingsShell({
  kind: "settings",
  src: async () => window.dropPlain ? { ...spec, panes: [{ ...spec.panes[0], rows: spec.panes[0].rows.filter((r) => r.id !== "k.plain") }] } : spec,
  onChange: async (id, value) => { if (window.failOn === id) throw new Error("refused"); window.saved.push([id, value]); return {}; },
  onSubmit: async (id, form) => { if (window.refuse || (window.failOn && form.closest("[data-entry]").dataset.entry === window.failOn)) throw new Error("refused"); window.submitted.push([id, new FormData(form).get(Object.keys(Object.fromEntries(new FormData(form)))[0])]); return {}; },
});
window.shell.open("p");
window.ready = true;
</script></body></html>`;

async function openPage(b: Browser): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const f = new URL(r.request().url()).pathname.slice(1);
    if (/^[a-z-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(SRC, f)))
      return r.fulfill({
        contentType: f.endsWith(".css") ? "text/css" : "text/javascript",
        body: fs.readFileSync(path.join(SRC, f), "utf-8"),
      });
    return r.fulfill({ contentType: "text/html", body: PAGE });
  });
  await p.goto(`${ORIGIN}/home`);
  await p.locator('[data-entry="k.plain"] input').waitFor({ timeout: 10_000 });
  return p;
}

type Win = { saved: unknown[][]; submitted: unknown[][]; dropPlain?: boolean };
const log = (p: Page, k: "saved" | "submitted") =>
  p.evaluate((key) => (window as unknown as Win)[key as "saved"], k);

const KINDS: {
  name: string;
  change: (p: Page) => Promise<void>;
  entry: string;
  via: "saved" | "submitted";
}[] = [
  {
    name: "a plain text field",
    entry: "k.plain",
    via: "saved",
    change: async (p) => {
      await p.locator('[data-entry="k.plain"] input').fill("b");
    },
  },
  {
    name: "a number field",
    entry: "k.num",
    via: "saved",
    change: async (p) => {
      await p.locator('[data-entry="k.num"] input').fill("5");
      await p.locator('[data-entry="k.num"] input').blur();
    },
  },
  {
    name: "an instant toggle",
    entry: "k.tog",
    via: "saved",
    change: async (p) => {
      await p
        .locator('[data-entry="k.tog"] input[type=checkbox]')
        .evaluate((e: HTMLInputElement) => e.click());
    },
  },
  {
    name: "a picker (radios)",
    entry: "k.pick",
    via: "saved",
    change: async (p) => {
      await p.locator('[data-entry="k.pick"] input[value="b"]').check();
    },
  },
  {
    name: "a text area",
    entry: "k.area",
    via: "saved",
    change: async (p) => {
      await p.locator('[data-entry="k.area"] textarea').fill("b");
    },
  },
  {
    name: "a group of switches",
    entry: "k.tgs",
    via: "saved",
    change: async (p) => {
      await p
        .locator('[data-entry="k.tgs"] input[value="x"]')
        .evaluate((e: HTMLInputElement) => e.click());
    },
  },
  {
    name: "a colour swatch",
    entry: "k.sw",
    via: "saved",
    change: async (p) => {
      await p
        .locator('[data-entry="k.sw"] input[type=radio]:not(:checked)')
        .evaluateAll((els) =>
          els.slice(0, 1).forEach((e) => (e as HTMLInputElement).click()),
        );
    },
  },
  {
    name: "a text field in a form",
    entry: "k.form",
    via: "submitted",
    change: async (p) => {
      await p.locator('[data-entry="k.form"] input').fill("y");
    },
  },
];

const PROMPT = 'dialog[data-dk-kind="confirm"][open]';

async function cancelAndDiscard(p: Page): Promise<void> {
  await p.locator('[data-dn-foot="cancel"]').click();
  await p.locator(PROMPT).getByRole("button", { name: "Discard" }).click();
  await p
    .locator("dialog[open][data-dn-footer]")
    .waitFor({ state: "detached" });
}

describe("issue 2946: one Save for every kind of field", () => {
  for (const k of KINDS) {
    it(`${k.name}: nothing is saved until Save; after Save the pane is clean and closing does not ask`, async () => {
      if (!browser) return;
      const p = await openPage(browser);
      const save = p.locator('[data-dn-foot="save"]');
      expect(await save.isDisabled()).toBe(true);
      await k.change(p);
      await p.locator('[data-dn-foot="save"]:not([disabled])').waitFor();
      expect(await log(p, "saved")).toEqual([]);
      expect(await log(p, "submitted")).toEqual([]);
      expect(await save.isDisabled()).toBe(false);
      await p.evaluate(() => {
        const w = window as unknown as { rowSaid: string[] };
        w.rowSaid = [];
        new MutationObserver(() => {
          for (const e of document.querySelectorAll(
            '[data-dn-row] [role="status"]',
          ))
            if (e.textContent) w.rowSaid.push(e.textContent);
        }).observe(document.body, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      });
      await save.click();
      await p.waitForFunction(
        ([key]) => (window as unknown as Win)[key as "saved"].length > 0,
        [k.via],
        { timeout: 5_000 },
      );
      await p.waitForFunction(
        () =>
          (
            document.querySelector(
              '[data-dn-foot="save"]',
            ) as HTMLButtonElement | null
          )?.disabled === true,
        undefined,
        { timeout: 5_000 },
      );
      expect((await log(p, k.via)).length).toBe(1);
      expect(
        await p.evaluate(
          () => (window as unknown as { rowSaid: string[] }).rowSaid,
        ),
      ).toEqual([]);
      await p.locator('dialog[open] [data-dk="close"]').click();
      await p
        .locator("dialog[open][data-dn-footer]")
        .waitFor({ state: "detached" });
      expect(await p.locator(PROMPT).count()).toBe(0);
      await p.context().close();
    });

    it(`${k.name}: change then close asks Save changes?; Discard saves nothing`, async () => {
      if (!browser) return;
      const p = await openPage(browser);
      await k.change(p);
      await p.locator('[data-dn-foot="save"]:not([disabled])').waitFor();
      const row = await p.locator(`[data-entry="${k.entry}"]`).elementHandle();
      await p.locator('dialog[open] [data-dk="close"]').click();
      const q = p.locator(PROMPT);
      await q.waitFor({ state: "visible" });
      expect(await q.count()).toBe(1);
      await q.getByRole("button", { name: "Discard" }).click();
      await p
        .locator("dialog[open][data-dn-footer]")
        .waitFor({ state: "detached" });
      expect(await log(p, "saved")).toEqual([]);
      expect(await log(p, "submitted")).toEqual([]);
      expect(
        await row!.evaluate(
          (r) =>
            [...r.querySelectorAll("input, select, textarea")].filter((c) =>
              c instanceof HTMLSelectElement
                ? [...c.options].some((o) => o.selected !== o.defaultSelected)
                : c instanceof HTMLInputElement &&
                    (c.type === "checkbox" || c.type === "radio")
                  ? c.checked !== c.defaultChecked
                  : (c as HTMLInputElement).value !==
                    (c as HTMLInputElement).defaultValue,
            ).length,
        ),
      ).toBe(0);
      await p.context().close();
    });
  }
});
describe("issue 2946: a form-sent field the server refuses", () => {
  it("the row is marked error, the footer shows the refusal, nothing is submitted, Save stays on", async () => {
    if (!browser) return;
    const p = await openPage(browser);
    await p.evaluate(
      () => ((window as unknown as { refuse: boolean }).refuse = true),
    );
    await p.locator('[data-entry="k.form"] input').fill("y");
    const save = p.locator('[data-dn-foot="save"]');
    await save.and(p.locator(":not([disabled])")).waitFor();
    await save.click();
    await p
      .locator('[data-entry="k.form"][data-dn-changed="error"]')
      .waitFor({ timeout: 10_000 });
    expect(await p.locator("[data-dn-savestatus]").textContent()).toBe(
      kitT("en", "kit.dn.refusedOne"),
    );
    expect(await log(p, "submitted")).toEqual([]);
    expect(await save.isDisabled()).toBe(false);
    await p.context().close();
  });

  describe("where focus goes after a good Save", () => {
    const focus = (p: Page) =>
      p.evaluate(() => {
        const a = document.activeElement;
        return a
          ? `${a.closest("[data-entry]")?.getAttribute("data-entry") ?? ""}|${a.getAttribute("data-dn-foot") ?? ""}`
          : "";
      });
    const saveAndSettle = async (p: Page) => {
      const done = p.evaluate(
        () =>
          new Promise<void>((r) =>
            addEventListener("den:setting-saved", () => r(), { once: true }),
          ),
      );
      await p.locator('[data-dn-foot="save"]').click();
      await done;
      await p.evaluate(
        () =>
          new Promise<void>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          ),
      );
    };

    it("back on the last control the person changed", async () => {
      if (!browser) return;
      const p = await openPage(browser);
      await p.locator('[data-entry="k.plain"] input').fill("b");
      await p.locator('[data-entry="k.num"] input').fill("5");
      await p.locator('[data-entry="k.num"] input').blur();
      await saveAndSettle(p);
      expect(await focus(p)).toBe("k.num|");
      await p.context().close();
    });

    it("on the footer Cancel when that control is gone", async () => {
      if (!browser) return;
      const p = await openPage(browser);
      await p.evaluate(() => {
        (window as unknown as { dropPlain: boolean }).dropPlain = true;
      });
      await p.locator('[data-entry="k.plain"] input').fill("b");
      await saveAndSettle(p);
      expect(await p.locator('[data-entry="k.plain"]').count()).toBe(0);
      expect(await focus(p)).toBe("|cancel");
      await p.context().close();
    });
  });
});

describe("issue 3242: one Save over two rows, the second refused", () => {
  it("keeps the saved row saved: not marked, and Cancel leaves its new value", async () => {
    if (!browser) return;
    const p = await openPage(browser);
    await p.evaluate(() => {
      (window as unknown as { failOn: string }).failOn = "k.area";
    });
    const plain = p.locator('[data-entry="k.plain"] input');
    const area = p.locator('[data-entry="k.area"] textarea');
    await plain.fill("b");
    await area.fill("b");
    await p.locator('[data-dn-foot="save"]:not([disabled])').click();
    await p.locator('[data-entry="k.area"] [data-dn-save]').waitFor();
    expect(await log(p, "saved")).toEqual([["k.plain", "b"]]);
    const marked = () =>
      p
        .locator("[data-dn-changed]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-entry")));
    expect(await marked()).toEqual(["k.area"]);
    const kept = await plain.elementHandle();
    const undone = await area.elementHandle();
    await cancelAndDiscard(p);
    expect(await kept!.inputValue()).toBe("b");
    expect(await undone!.inputValue()).toBe("a");
  }, 30_000);
});

describe("issue 3242: one Save over two forms, the second refused", () => {
  it("keeps the saved form saved", async () => {
    if (!browser) return;
    const p = await openPage(browser);
    await p.evaluate(() => {
      (window as unknown as { failOn: string }).failOn = "k.form2";
    });
    const first = p.locator('[data-entry="k.form"] input');
    const second = p.locator('[data-entry="k.form2"] input');
    await first.fill("y");
    await second.fill("y");
    await p.locator('[data-dn-foot="save"]:not([disabled])').click();
    await p.locator('[data-entry="k.form2"] [data-dn-save]').waitFor();
    expect((await log(p, "submitted")).length).toBe(1);
    const kept = await first.elementHandle();
    const undone = await second.elementHandle();
    await cancelAndDiscard(p);
    expect(await kept!.inputValue()).toBe("y");
    expect(await undone!.inputValue()).toBe("x");
  }, 30_000);
});
