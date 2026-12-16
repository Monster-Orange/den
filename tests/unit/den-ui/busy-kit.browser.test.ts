import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import type { Browser, Page, Route } from "playwright";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const STEP_WORDS = "Ask the person who set up this project.";
const WAIT_BODY = "Waiting for it to come back…";
const SAID = "it broke";
const SRC = path.join(__dirname, "../../../packages/den-ui/src");
const ORIGIN = "http://kit.test";
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
  });
});

const skip = () => !browser;

const PAGE = (lang: string) => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/tokens.css">
<!-- The page links button.css beside busy.css (den-ui README). -->
<link rel="stylesheet" href="/button.css"></head>
<body><button id="go">Go</button>
<script type="module">
import * as kit from "/busy.js";
window.seen = { toasts: [], opened: [], reports: [], reloads: 0 };
kit.configureBusy({
  // Issue 699: a held button's pop-up waits dotsMs (3 s by default); these
  // tests are about the pop-up, so it waits 300 ms here (the default is
  // busy-dots.test.ts's).
  dotsMs: 300,
  idHeader: "X-Probe-Id",
  statusUrl: (id) => "/status/" + id,
  toast: (t) => seen.toasts.push(t),
  open: (u) => seen.opened.push(u),
  report: (i) => seen.reports.push(i),
  logUrl: "/the-log",
  reconnect: {
    url: "/info",
    back: (now, before) => !!before && now.pid !== before.pid,
    version: (now) => now.version,
    waitMs: () => window.waitMs,
    done: (now) => { seen.reloads++; seen.back = now; },
  },
});
const words = (w) => ({ en: w, es: w, ja: w });
kit.registerActions({
  save: { who: "Probe", autoClose: true,
    words: { en: { working: "Saving", success: "Saved", failure: "Could not save" },
             es: { working: "Guardando", success: "Guardado", failure: "No se pudo guardar" },
             ja: { working: "保存中", success: "保存しました", failure: "保存できませんでした" } } },
  send: { who: "Probe", words: words({ working: "Sending", success: "Sent", failure: "Could not send" }) },
  quick: { who: "Probe", inline: true, autoClose: true, words: words({ working: "Checking", success: "Fine", failure: "Not fine" }) },
  restart: { who: "Probe", mode: "reconnect",
    words: words({ working: "Restarting", working_body: "Waiting for it to come back…",
      success: "Back", success_body: "Running {v}.", failure: "Not back yet", failure_body: "It has not come back." }) },
});
window.kit = kit;
window.go = (name, opts = {}) => {
  const b = document.getElementById("go");
  window.out = undefined;
  kit.busyAction(name, async (headers, progress) => {
    for (const line of window.steps || []) progress(line);
    const r = await fetch("/probe", { method: "POST", headers }).catch(() => {
      throw { network: true };
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw { status: r.status, body: j };
    return j;
  }, { button: b, ...opts }).then(
    (d) => { window.out = { ok: d }; },
    (e) => { window.out = { err: e }; });
};
window.ready = true;
</script></body></html>`;

interface Probe {
  ids: string[];
  status: string[];
  infoPid: number;
  infoHang: number;
}

async function open(
  plan: [number, number | "drop", unknown?][],
  o: {
    width?: number;
    lang?: string;
    clock?: boolean;
    statusAnswer?: unknown;
  } = {},
): Promise<{ p: Page; probe: Probe }> {
  const ctx = await browser!.newContext({
    viewport: { width: o.width ?? 1280, height: 800 },
    reducedMotion: "reduce",
  });
  const p = await ctx.newPage();
  if (o.clock) await p.clock.install();
  const probe: Probe = { ids: [], status: [], infoPid: 100, infoHang: 0 };
  await p.route(`${ORIGIN}/**`, async (r: Route) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/")
      return r.fulfill({
        contentType: "text/html",
        body: PAGE(o.lang ?? "en"),
      });
    if (u.pathname === "/busy.css")
      return r.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(SRC, "busy.css"), "utf-8"),
      });
    if (
      u.pathname === "/busy.js" ||
      u.pathname === "/busy-words.js" ||
      u.pathname === "/toast.js" ||
      u.pathname === "/dialog.js"
    )
      return r.fulfill({
        contentType: "text/javascript",
        body: fs.readFileSync(path.join(SRC, u.pathname.slice(1)), "utf-8"),
      });
    if (u.pathname === "/toast.css")
      return r.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(SRC, "toast.css"), "utf-8"),
      });
    if (u.pathname === "/button.css")
      return r.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(SRC, "button.css"), "utf-8"),
      });
    if (u.pathname === "/dialog.css")
      return r.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(SRC, "dialog.css"), "utf-8"),
      });
    if (u.pathname === "/tokens.css")
      return r.fulfill({
        contentType: "text/css",
        body: fs.readFileSync(path.join(SRC, "tokens.css"), "utf-8"),
      });
    if (u.pathname === "/info") {
      if (probe.infoHang > 0) {
        probe.infoHang -= 1;
        return;
      }
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ pid: probe.infoPid, version: "9.9.9" }),
      });
    }
    if (u.pathname.startsWith("/status/")) {
      probe.status.push(u.pathname.slice("/status/".length));
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(o.statusAnswer ?? { state: "unknown" }),
      });
    }
    if (u.pathname === "/probe") {
      probe.ids.push(r.request().headers()["x-probe-id"] ?? "");
      const [ms, status, body] =
        plan[Math.min(probe.ids.length - 1, plan.length - 1)]!;
      if (ms >= 60_000) return;
      if (ms) await new Promise((res) => setTimeout(res, ms));
      if (status === "drop") return r.abort("connectionreset");
      return r.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(
          body ??
            (status < 400 ? { ok: true } : { error: { message: "it broke" } }),
        ),
      });
    }
    return r.fulfill({ status: 404, body: "" });
  });
  await p.goto(`${ORIGIN}/`);
  await p.waitForFunction(() => (window as { ready?: boolean }).ready === true);
  return { p, probe };
}

const dlg = (p: Page) => p.locator("den-busy > [data-bz-card]");
const failed = (p: Page) =>
  p.locator('den-busy > [data-bz-card][data-state="failure"]').waitFor();
const details = (p: Page) => dlg(p).locator('[data-bz="details"]').click();
const word = (p: Page, key: string, lang = "en") =>
  p.evaluate(
    `import("/busy-words.js").then((m) => m.BUSY_WORDS[${JSON.stringify(lang)}][${JSON.stringify(key)}].replace("{who}", "Probe"))`,
  ) as Promise<string>;
const out = (p: Page) =>
  p
    .waitForFunction(() => (window as { out?: unknown }).out !== undefined)
    .then(() => p.evaluate(() => (window as { out?: unknown }).out));
const seen = (p: Page) =>
  p.evaluate(
    () =>
      (window as unknown as { seen: Record<string, unknown> }).seen as {
        toasts: string[];
        opened: string[];
        reports: { details: string; requestId: string }[];
        reloads: number;
      },
  );
const go = (p: Page, name: string, opts = "{}") =>
  p.evaluate(`window.go(${JSON.stringify(name)}, ${opts})`);

describe("issue 699: the held button in a browser", () => {
  it("dots at once at the same size, still under reduced motion, the label back on the answer", async () => {
    if (skip()) return;
    const { p } = await open([[1500, 200]]);
    await p.evaluate(() => {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = "/busy.css";
      document.head.append(l);
    });
    await p.waitForFunction(() =>
      [...document.styleSheets].some((s) => /busy\.css/.test(s.href ?? "")),
    );
    const before = await p
      .locator("#go")
      .evaluate((b) => [b.offsetWidth, b.offsetHeight]);
    await go(p, "save");
    const b = p.locator("#go");
    expect(await b.isDisabled()).toBe(true);
    expect(await b.getAttribute("aria-busy")).toBe("true");
    expect(await b.locator("[data-bz-dots] > i").count()).toBe(3);
    expect(
      await b.evaluate((el) => [
        (el as HTMLElement).offsetWidth,
        (el as HTMLElement).offsetHeight,
      ]),
    ).toEqual(before);
    expect(
      await b
        .locator(".bz-lbl")
        .evaluate((l) => getComputedStyle(l).visibility),
    ).toBe("hidden");
    expect(await b.getAttribute("aria-label")).toBe("Go");
    expect(await b.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    expect(
      await b
        .locator("[data-bz-dots] > i")
        .evaluateAll((is) => is.map((i) => getComputedStyle(i).animationName)),
    ).toEqual(["none", "none", "none"]);
    expect(await out(p)).toEqual({ ok: { ok: true } });
    expect(await b.locator("[data-bz-dots]").count()).toBe(0);
    expect(await b.textContent()).toBe("Go");
    expect(await b.isDisabled()).toBe(false);
    await p.context().close();
  });

  it("inside the kit's dialog frame: the dots hold with no card, a failure shows inside the frame, Try again holds again, and the frame's Report still opens", async () => {
    if (skip()) return;
    const { p, probe } = await open([
      [1000, 500],
      [1000, 200],
    ]);
    await p.evaluate(`(async () => {
      const dk = await import("/dialog.js");
      window.reports = 0;
      dk.configureDialog({
        css: "/dialog.css",
        report: () =>
          '<button type="button" class="dk-btn" data-probe-report>Report</button>',
      });
      document.addEventListener("click", (e) => {
        if (e.target.closest && e.target.closest("[data-probe-report]"))
          window.reports++;
      });
      dk.mountDialog(
        '<dialog class="dk-dlg" id="frame"><div class="dk-b"><h2>Frame</h2>' +
          '<div class="dk-ft"><button type="button" id="inner">Send it</button></div></div></dialog>',
      );
      const b = document.getElementById("inner");
      window.inner = window.kit.busyAction(
        "save",
        (headers) =>
          fetch("/probe", { method: "POST", headers }).then(async (r) => {
            if (!r.ok) throw { status: r.status };
            return r.json();
          }),
        { button: b },
      );
      return true;
    })()`);
    const inner = p.locator("#inner");
    expect(await inner.getAttribute("aria-busy")).toBe("true");
    expect(await inner.locator("[data-bz-dots] > i").count()).toBe(3);
    expect(await dlg(p).count()).toBe(0);
    await dlg(p).locator('[data-bz="retry"]').waitFor({ timeout: 5000 });
    expect(await p.locator("#frame den-busy > [data-bz-card]").count()).toBe(1);
    expect(await dlg(p).getAttribute("role")).toBe("alert");
    expect(
      await p.locator("#frame").evaluate((d) => (d as HTMLDialogElement).open),
    ).toBe(true);
    expect(await inner.getAttribute("aria-busy")).toBeNull();
    await dlg(p).locator('[data-bz="retry"]').click();
    expect(await inner.getAttribute("aria-busy")).toBe("true");
    expect(await inner.locator("[data-bz-dots]").count()).toBe(1);
    await p.waitForFunction(
      () => !document.querySelector("#inner")?.hasAttribute("aria-busy"),
      undefined,
      { timeout: 5000 },
    );
    expect(probe.ids).toHaveLength(2);
    expect(await inner.textContent()).toBe("Send it");
    expect(await dlg(p).count()).toBe(0);
    expect(
      await p.locator("#frame").evaluate((d) => (d as HTMLDialogElement).open),
    ).toBe(true);
    await p.locator("#frame [data-probe-report]").click();
    expect(
      await p.evaluate(
        () => (window as unknown as { reports: number }).reports,
      ),
    ).toBe(1);
    await p.context().close();
  });
});

describe("UK-2 kit: the working card", () => {
  it("a fast success opens nothing; an auto-close action says so in a toast", async () => {
    if (skip()) return;
    const { p } = await open([[0, 200]]);
    await go(p, "save");
    expect(await out(p)).toEqual({ ok: { ok: true } });
    expect(await dlg(p).count()).toBe(0);
    expect((await seen(p)).toasts).toEqual(["Saved"]);
    expect(await p.locator("#go").isDisabled()).toBe(false);
    await p.context().close();
  });

  it("a slow action holds the button with no card, then says Saved in a toast", async () => {
    if (skip()) return;
    const { p } = await open([[1500, 200]]);
    await go(p, "save");
    expect(await p.locator("#go").isDisabled()).toBe(true);
    await p.waitForTimeout(800);
    expect(await dlg(p).count()).toBe(0);
    expect(await p.locator("#go").getAttribute("aria-busy")).toBe("true");
    expect(await out(p)).toEqual({ ok: { ok: true } });
    expect(await dlg(p).count()).toBe(0);
    expect((await seen(p)).toasts).toEqual(["Saved"]);
    await p.context().close();
  });

  it("an error answer: Failure, Details without method or URL; Try again sends a new id", async () => {
    if (skip()) return;
    const { p, probe } = await open([
      [400, 500],
      [0, 200],
    ]);
    await go(p, "send");
    await failed(p);
    expect(await dlg(p).getAttribute("role")).toBe("alert");
    expect(await p.locator("#go").getAttribute("aria-busy")).toBeNull();
    expect(await dlg(p).locator("[data-bz-b]").isHidden()).toBe(true);
    await details(p);
    expect(await dlg(p).locator("[data-bz-why]").textContent()).toBe(
      (await word(p, "err_code")).replace("{code}", "500"),
    );
    expect(await dlg(p).locator("[data-bz-said]").textContent()).toBe(SAID);
    const pre = (await dlg(p).locator("pre").textContent()) ?? "";
    expect(pre).toContain(`request ${probe.ids[0]}`);
    expect(pre).not.toMatch(/POST|\/probe|kit\.test/);
    await dlg(p).locator('[data-bz="report"]').click();
    expect((await seen(p)).reports[0]!.requestId).toBe(probe.ids[0]);
    await dlg(p).locator('[data-bz="retry"]').click();
    expect(await out(p)).toEqual({ ok: { ok: true } });
    expect(await dlg(p).count()).toBe(0);
    expect((await seen(p)).toasts).toEqual(["Sent"]);
    expect(probe.ids).toHaveLength(2);
    expect(probe.ids[1]).not.toBe(probe.ids[0]);
    await p.context().close();
  });

  for (const width of [1280, 390])
    it(`at ${width}, the failure card has a header with its title and ✕, a body behind Details, and a footer below it with Details first and Try again last`, async () => {
      if (skip()) return;
      const { p } = await open([[400, 500]], { width });
      await go(p, "send");
      await failed(p);
      expect(await dlg(p).locator("[data-bz-b]").isHidden()).toBe(true);
      await details(p);
      const got = await dlg(p).evaluate((d) => {
        const h = d.querySelector("h2")!;
        const x = d.querySelector('[data-bz-hd] [data-bz="close"]');
        const r = (e: Element) => e.getBoundingClientRect();
        const body = d.querySelector("[data-bz-b]")!;
        const foot = d.querySelector("[data-bz-ft]")!;
        const btns = [...foot.querySelectorAll("[data-bz]")];
        const box = r(d);
        return {
          xOnTitleRow:
            !!x &&
            Math.abs(
              r(x).top + r(x).height / 2 - (r(h).top + r(h).height / 2),
            ) < 6,
          footBelowBody:
            foot.parentElement === d &&
            btns.every((b) => r(b).top >= r(body).bottom),
          order: btns.map((b) => (b as HTMLElement).dataset.bz),
          more: [...body.querySelectorAll("[data-bz-more] [data-bz]")].map(
            (b) => (b as HTMLElement).dataset.bz,
          ),
          onScreen:
            box.top >= 0 &&
            box.left >= 0 &&
            box.right <= innerWidth &&
            box.bottom <= innerHeight &&
            btns.every((b) => r(b).bottom <= box.bottom),
        };
      });
      expect(got).toEqual({
        xOnTitleRow: true,
        footBelowBody: true,
        order: ["details", "retry"],
        more: ["report"],
        onScreen: true,
      });
      await dlg(p).locator('[data-bz="close"]').click();
      expect(await out(p)).toEqual({ ok: null });
      await p.context().close();
    });

  it("no answer (the connection dropped): Try again sends the same id", async () => {
    if (skip()) return;
    const { p, probe } = await open([
      [400, "drop"],
      [0, 200],
    ]);
    await go(p, "send");
    await failed(p);
    expect(await dlg(p).locator("[data-bz-why]").textContent()).toBe(
      await word(p, "network"),
    );
    await dlg(p).locator('[data-bz="retry"]').click();
    await out(p);
    expect(await dlg(p).count()).toBe(0);
    expect(probe.ids).toHaveLength(2);
    expect(probe.ids[1]).toBe(probe.ids[0]);
    await p.context().close();
  });

  for (const [st, says] of [
    [{ state: "running" }, "still_running"],
    [{ state: "unknown" }, "noans_unknown"],
  ] as const) {
    it(`60 s with no answer, then Check again: ${st.state} (never resends)`, async () => {
      if (skip()) return;
      const { p, probe } = await open([[120_000, 200]], {
        clock: true,
        statusAnswer: st,
      });
      await go(p, "send");
      await p.clock.runFor(61_000);
      await p
        .locator('den-busy > [data-bz-card][data-state="noanswer"]')
        .waitFor();
      expect(await dlg(p).getAttribute("role")).toBe("alert");
      await dlg(p).locator('[data-bz="check"]').click();
      await dlg(p).locator("[data-bz-note]").waitFor({ state: "attached" });
      expect(await dlg(p).locator("[data-bz-note]").textContent()).toBe(
        await word(p, says),
      );
      expect(probe.status).toEqual([probe.ids[0]]);
      expect(probe.ids).toHaveLength(1);
      await p.context().close();
    });
  }

  it("Check again: done closes and says Success in the toast, from the record", async () => {
    if (skip()) return;
    const { p, probe } = await open([[120_000, 200]], {
      clock: true,
      statusAnswer: { state: "done", result: { ok: "late" } },
    });
    await go(p, "send");
    await p.clock.runFor(61_000);
    await dlg(p).locator('[data-bz="check"]').click();
    expect(await out(p)).toEqual({ ok: { ok: "late" } });
    expect(await dlg(p).count()).toBe(0);
    expect((await seen(p)).toasts).toEqual(["Sent"]);
    expect(probe.ids).toHaveLength(1);
    await p.context().close();
  });

  it("a held answer closes with no success line and opens the held page", async () => {
    if (skip()) return;
    const { p } = await open([
      [400, 200, { held: { id: "h1", url: "/held/h1" } }],
    ]);
    await go(p, "send");
    const o = (await out(p)) as { ok: { held: { url: string } } };
    expect(o.ok.held.url).toBe("/held/h1");
    expect(await dlg(p).count()).toBe(0);
    const s = await seen(p);
    expect(s.opened).toEqual(["/held/h1"]);
    expect(s.toasts).toEqual([]);
    await p.context().close();
  });

  it("quietFail: a fast refusal goes back to the caller, with no card", async () => {
    if (skip()) return;
    const { p } = await open([[0, 409]]);
    await go(p, "send", "{ quietFail: true }");
    const o = (await out(p)) as { err: { status: number } };
    expect(o.err.status).toBe(409);
    expect(await dlg(p).count()).toBe(0);
    expect(await p.locator("#go").isDisabled()).toBe(false);
    await p.context().close();
  });

  it("inlineError: a fast network error goes back to the caller; a refusal still shows Failure", async () => {
    if (skip()) return;
    const a = await open([[0, "drop"]]);
    await go(a.p, "send", "{ inlineError: true }");
    expect(
      ((await out(a.p)) as { err: { network: boolean } }).err.network,
    ).toBe(true);
    expect(await dlg(a.p).count()).toBe(0);
    await a.p.context().close();
    const b = await open([[0, 500]]);
    await go(b.p, "send", "{ inlineError: true }");
    await failed(b.p);
    await b.p.context().close();
  });

  it("an inline action gives back both kinds of fast failure", async () => {
    if (skip()) return;
    const { p } = await open([[0, 422]]);
    await go(p, "quick");
    expect(((await out(p)) as { err: { status: number } }).err.status).toBe(
      422,
    );
    expect(await dlg(p).count()).toBe(0);
    await p.context().close();
  });

  it("skipDone closes quietly; extra puts a node under the success line and waits for Close (never Done)", async () => {
    if (skip()) return;
    const a = await open([[400, 200]]);
    await go(a.p, "send", "{ skipDone: () => true }");
    await out(a.p);
    expect(await dlg(a.p).count()).toBe(0);
    await a.p.context().close();
    const b = await open([[0, 200]]);
    await go(
      b.p,
      "save",
      `{ extra: () => { const s = document.createElement("span"); s.id = "x"; s.textContent = "more"; return s; } }`,
    );
    await dlg(b.p).locator("#x").waitFor();
    await b.p.waitForTimeout(1500);
    expect(await dlg(b.p).isVisible()).toBe(true);
    expect(await dlg(b.p).getAttribute("data-state")).toBe("success");
    expect(
      await dlg(b.p).locator('[data-bz="done"], [data-bz-ft]').count(),
    ).toBe(0);
    await dlg(b.p).locator('[data-bz="close"]').click();
    await out(b.p);
    await b.p.context().close();
  });

  it("reconnect: waits for a new pid, says the version, then reloads", async () => {
    if (skip()) return;
    const { p, probe } = await open([[0, 202]]);
    await go(p, "restart");
    await dlg(p).locator("h2", { hasText: "Restarting" }).waitFor();
    expect(await dlg(p).locator("[data-bz-live]").textContent()).toBe(
      WAIT_BODY,
    );
    await p.waitForTimeout(1500);
    expect(await dlg(p).locator("h2").textContent()).toContain("Restarting");
    probe.infoPid = 200;
    await dlg(p).locator("h2", { hasText: "Back" }).waitFor({ timeout: 5000 });
    expect(await dlg(p).textContent()).toContain("Running 9.9.9.");
    await p.waitForFunction(
      () =>
        (window as unknown as { seen: { reloads: number } }).seen.reloads === 1,
    );
    expect(await out(p)).toEqual({ ok: { pid: 200, version: "9.9.9" } });
    await p.context().close();
  });

  it("reconnect: no answer to the request is the product going down; it waits, from the given before", async () => {
    if (skip()) return;
    const { p, probe } = await open([[0, "drop"]]);
    probe.infoPid = 300;
    await go(p, "restart", "{ before: { pid: 300 } }");
    await dlg(p).locator("h2", { hasText: "Restarting" }).waitFor();
    await p.waitForTimeout(1500);
    expect(await dlg(p).locator("h2").textContent()).toContain("Restarting");
    probe.infoPid = 301;
    await dlg(p).locator("h2", { hasText: "Back" }).waitFor({ timeout: 5000 });
    expect(await out(p)).toEqual({ ok: { pid: 301, version: "9.9.9" } });
    await p.context().close();
  });

  it("reconnect: an ask that is never answered gives way to the next one", async () => {
    if (skip()) return;
    const { p, probe } = await open([[0, 202]]);
    probe.infoPid = 400;
    probe.infoHang = 1;
    await go(p, "restart", "{ before: { pid: 399 } }");
    await dlg(p)
      .locator("h2", { hasText: "Back" })
      .waitFor({ timeout: 10_000 });
    expect(await out(p)).toEqual({ ok: { pid: 400, version: "9.9.9" } });
    await p.context().close();
  });

  it("reconnect: an unanswered ask for before still sends the request", async () => {
    if (skip()) return;
    const { p, probe } = await open([[0, 202]]);
    probe.infoHang = 1;
    const sent = p
      .waitForResponse((r) => new URL(r.url()).pathname === "/probe", {
        timeout: 10_000,
      })
      .catch(() => undefined);
    await go(p, "restart");
    await sent;
    expect(probe.ids.length).toBe(1);
    await p.context().close();
  });

  it("reconnect: waitMs sets how long before Not back yet", async () => {
    if (skip()) return;
    const { p } = await open([[0, 202]], { clock: true });
    await p.evaluate(() => ((window as { waitMs?: number }).waitMs = 90_000));
    await go(p, "restart");
    await dlg(p).locator("h2", { hasText: "Restarting" }).waitFor();
    await p.clock.runFor(70_000);
    expect(await dlg(p).locator("h2").textContent()).toContain("Restarting");
    await p.clock.runFor(25_000);
    await dlg(p).locator("h2", { hasText: "Not back yet" }).waitFor();
    await p.context().close();
  });

  it("reconnect: not back after 60 s offers ✕ and Check again, with Report and Open the log behind Details", async () => {
    if (skip()) return;
    const { p } = await open([[0, 202]], { clock: true });
    await go(p, "restart");
    await dlg(p).locator("h2", { hasText: "Restarting" }).waitFor();
    await p.clock.runFor(70_000);
    await dlg(p).locator("h2", { hasText: "Not back yet" }).waitFor();
    const keys = (sel: string) =>
      dlg(p)
        .locator(`${sel} button`)
        .evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.bz));
    expect(await keys("[data-bz-hd]")).toEqual(["close"]);
    expect(await keys("[data-bz-ft]")).toEqual(["details", "check"]);
    expect(await keys("[data-bz-more]")).toEqual(["report", "log"]);
    expect(await dlg(p).locator('[data-bz="log"]').isHidden()).toBe(true);
    await details(p);
    await dlg(p).locator('[data-bz="log"]').click();
    expect((await seen(p)).opened).toEqual(["/the-log"]);
    await p.context().close();
  });

  it("its look is busy.css, linked once: no <style> of its own (a strict CSP holds)", async () => {
    if (skip()) return;
    const { p } = await open([[400, 500]]);
    await go(p, "send");
    await dlg(p).locator('[data-bz="retry"]').waitFor();
    const css = await p.evaluate(() => ({
      styles: document.querySelectorAll("style").length,
      links: [...document.querySelectorAll('link[rel="stylesheet"]')]
        .map((l) => new URL((l as HTMLLinkElement).href).pathname)
        .filter((h) => /(busy|toast)\.css$/.test(h))
        .sort(),
      radius: getComputedStyle(document.querySelector(".bz-btn")!)
        .borderTopLeftRadius,
    }));
    expect(css.styles).toBe(0);
    expect(css.links).toEqual(["/busy.css", "/toast.css"]);
    expect(css.radius).not.toBe("0px");
    await go(p, "send");
    expect(
      await p.evaluate(
        () =>
          [...document.querySelectorAll('link[rel="stylesheet"]')].filter((l) =>
            (l as HTMLLinkElement).href.endsWith("busy.css"),
          ).length,
      ),
    ).toBe(1);
    await p.context().close();
  });

  it("next: a failure with a next step offers its link in place of Try again", async () => {
    if (skip()) return;
    const { p } = await open([[400, 500]]);
    await go(
      p,
      "send",
      '{ next: { label: "Open Settings", href: "/settings" } }',
    );
    await failed(p);
    expect(await dlg(p).locator('[data-bz="retry"]').count()).toBe(0);
    const link = dlg(p).locator("a.bz-btn.bz-primary");
    expect(await link.textContent()).toBe("Open Settings");
    expect(await link.getAttribute("href")).toBe("/settings");
    expect(await dlg(p).locator("[data-bz-next]").textContent()).toBe(
      await word(p, "next"),
    );
    const order = await dlg(p)
      .locator("[data-bz-ft] > *")
      .evaluateAll((els) =>
        els.map((e) => (e as HTMLElement).dataset.bz ?? e.tagName),
      );
    expect(order).toEqual(["details", "A"]);
    await p.context().close();
  });

  it("next: from the failure itself; none means Try again as before", async () => {
    if (skip()) return;
    const { p } = await open([
      [400, 403],
      [400, 500],
    ]);
    const opts =
      '{ next: (e) => e.status === 403 ? { label: "Sign in", href: "/sign-in" } : null }';
    await go(p, "send", opts);
    await dlg(p).locator('a[href="/sign-in"]').waitFor();
    expect(await dlg(p).locator('[data-bz="retry"]').count()).toBe(0);
    await dlg(p).locator('[data-bz="close"]').click();
    await go(p, "send", opts);
    await dlg(p).locator('[data-bz="retry"]').waitFor();
    expect(await dlg(p).locator("[data-bz-next]").count()).toBe(0);
    await p.context().close();
  });

  it("next with no href: its words in place of Try again, and ✕ closes it", async () => {
    if (skip()) return;
    const { p } = await open([[400, 500]]);
    await go(
      p,
      "send",
      '{ next: { label: "Ask the person who set up this project." } }',
    );
    await failed(p);
    expect(await dlg(p).locator('[data-bz="retry"]').count()).toBe(0);
    expect(await dlg(p).locator("a").count()).toBe(0);
    expect(await dlg(p).locator("[data-bz-step]").textContent()).toBe(
      STEP_WORDS,
    );
    expect(await dlg(p).locator("[data-bz-next]").textContent()).toBe(
      await word(p, "next"),
    );
    await dlg(p).locator('[data-bz="close"]').click();
    expect(await out(p)).toEqual({ ok: null });
    await p.context().close();
  });

  it("progress: run's progress(text) lines show in order while working, then success closes with the toast", async () => {
    if (skip()) return;
    const { p } = await open([[1500, 200]]);
    await p.evaluate(() => {
      (window as unknown as { steps: string[] }).steps = [
        "Copying files",
        "Starting the service",
      ];
    });
    await go(p, "save");
    await dlg(p).waitFor({ state: "visible", timeout: 1000 });
    const list = dlg(p).locator("ol[data-bz-prog]");
    expect(await dlg(p).getAttribute("data-state")).toBe("working");
    expect(await list.getAttribute("aria-label")).toBe(
      await word(p, "progress"),
    );
    expect(await list.locator("li").allTextContents()).toEqual([
      "Copying files",
      "Starting the service",
    ]);
    expect(await out(p)).toEqual({ ok: { ok: true } });
    expect(await dlg(p).count()).toBe(0);
    expect((await seen(p)).toasts).toEqual(["Saved"]);
    await p.context().close();
  });

  it("progress and next speak the page's language (es, ja)", async () => {
    if (skip()) return;
    for (const lang of ["es", "ja"]) {
      const { p } = await open([[1200, 500]], { lang });
      await p.evaluate(() => {
        (window as unknown as { steps: string[] }).steps = ["…"];
      });
      await go(p, "send", '{ next: { label: "X", href: "/x" } }');
      await dlg(p).locator("ol[data-bz-prog]").waitFor();
      expect(
        await dlg(p).locator("ol[data-bz-prog]").getAttribute("aria-label"),
      ).toBe(await word(p, "progress", lang));
      await failed(p);
      await details(p);
      await dlg(p).locator("[data-bz-next]").waitFor();
      expect(await dlg(p).locator("[data-bz-next]").textContent()).toBe(
        await word(p, "next", lang),
      );
      await p.context().close();
    }
  });

  it("speaks the page's language (ja)", async () => {
    if (skip()) return;
    const { p } = await open([[400, 500]], { lang: "ja" });
    await go(p, "save");
    await dlg(p).locator("h2", { hasText: "保存できませんでした" }).waitFor();
    for (const key of ["retry", "details"])
      expect(await dlg(p).locator(`[data-bz="${key}"]`).textContent()).toBe(
        await word(p, key, "ja"),
      );
    await p.context().close();
  });

  const HELP = (kind: string, extra: Record<string, unknown> = {}) => ({
    kind,
    title: "15 agents are running, the most allowed",
    line: "Prototyping didn't start. Stop an agent, or raise the limit.",
    actions: [
      { label: "See running agents", href: "/agents?state=running" },
      {
        label: "Change the agent limit",
        href: "/settings?q=agents.max_concurrent",
        primary: true,
      },
    ],
    ...extra,
  });
  const refusal = (help: unknown) =>
    [
      [
        200,
        429,
        { ok: false, code: "cap", error: "15 agents are running", help },
      ],
    ] as [number, number, unknown][];
  const known = (p: Page) =>
    p.locator('den-busy > [data-bz-card][data-state="known"]');

  it("known: a refusal with a valid help shows the alert, with no status, no request id and no Report", async () => {
    if (skip()) return;
    const { p } = await open(refusal(HELP("limit")));
    await go(p, "send");
    await known(p).waitFor();
    const c = known(p);
    expect(await c.getAttribute("role")).toBe("alert");
    expect(await c.getAttribute("data-kind")).toBe("limit");
    expect(await c.locator("h2").textContent()).toBe(
      "15 agents are running, the most allowed",
    );
    expect(await c.locator("[data-bz-line]").textContent()).toBe(
      "Prototyping didn't start. Stop an agent, or raise the limit.",
    );
    expect(await c.locator("[data-bz-said], [data-bz-why], pre").count()).toBe(
      0,
    );
    expect(
      await c.locator('[data-bz="report"], [data-bz="details"]').count(),
    ).toBe(0);
    expect(await c.locator('[data-bz="retry"]').count()).toBe(0);
    const links = await c.locator("[data-bz-ft] a.bz-btn").evaluateAll((as) =>
      as.map((a) => ({
        href: a.getAttribute("href"),
        primary: a.classList.contains("primary"),
      })),
    );
    expect(links).toEqual([
      { href: "/agents?state=running", primary: false },
      { href: "/settings?q=agents.max_concurrent", primary: true },
    ]);
    expect(
      await p.evaluate(
        () => document.activeElement?.getAttribute("href") ?? "",
      ),
    ).toBe("/settings?q=agents.max_concurrent");
    await p.keyboard.press("Escape");
    await c.waitFor({ state: "detached" });
    await p.context().close();
  });

  it("known: each of the five kinds has its own mark", async () => {
    if (skip()) return;
    const marks: string[] = [];
    for (const kind of [
      "limit",
      "wait",
      "setup",
      "permission",
      "known_issue",
    ]) {
      const { p } = await open(
        refusal(
          HELP(
            kind,
            kind === "known_issue" ? { issue: "Monster-Orange/den#1" } : {},
          ),
        ),
      );
      await go(p, "send");
      await known(p).waitFor();
      expect(await known(p).getAttribute("data-kind")).toBe(kind);
      marks.push(
        (await known(p).locator("h2 svg").getAttribute("class")) ?? "",
      );
      await p.context().close();
    }
    expect(new Set(marks).size).toBe(5);
  });

  it("known: a help missing a part, or of an unknown kind, shows today's failure box with Report", async () => {
    if (skip()) return;
    const bad = [
      { ...HELP("limit"), title: "" },
      { ...HELP("limit"), line: "" },
      { ...HELP("limit"), actions: [] },
      { ...HELP("limit"), actions: [{ label: "x", href: "/a" }] },
      { ...HELP("nope") },
      {
        ...HELP("limit"),
        actions: [{ label: "x", href: "javascript:alert(1)", primary: true }],
      },
      "text",
    ];
    for (const help of bad) {
      const { p } = await open(refusal(help));
      await go(p, "send");
      await failed(p);
      expect(await known(p).count()).toBe(0);
      await details(p);
      expect(await dlg(p).locator('[data-bz="report"]').count()).toBe(1);
      await p.context().close();
    }
  });

  it("known: the server's help wins over the action's own next", async () => {
    if (skip()) return;
    const { p } = await open(refusal(HELP("limit")));
    await go(
      p,
      "send",
      '{ next: { label: "Open Settings", href: "/settings" } }',
    );
    await known(p).waitFor();
    expect(await known(p).locator("a.bz-primary").textContent()).toBe(
      "Change the agent limit",
    );
    await p.context().close();
  });

  it("at 390 px the primary is alone on its row and every button is at least --tap tall", async () => {
    if (skip()) return;
    const { p } = await open([[400, 500]], { width: 390 });
    await go(p, "send");
    await failed(p);
    await details(p);
    const boxes = await dlg(p)
      .locator("button")
      .evaluateAll((bs) =>
        bs.map((b) => {
          const r = b.getBoundingClientRect();
          return { k: (b as HTMLElement).dataset.bz, y: r.top, h: r.height };
        }),
      );
    const tap = await p.evaluate(() =>
      parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue("--tap"),
      ),
    );
    expect(tap).toBeGreaterThanOrEqual(36);
    expect(boxes.map((b) => b.k)).toEqual([
      "close",
      "report",
      "details",
      "retry",
    ]);
    for (const b of boxes) expect(b.h).toBeGreaterThanOrEqual(tap - 0.5);
    const primary = boxes.find((b) => b.k === "retry")!;
    for (const b of boxes.filter((x) => x.k !== "retry"))
      expect(b.y).not.toBe(primary.y);
    await p.context().close();
  });
});
