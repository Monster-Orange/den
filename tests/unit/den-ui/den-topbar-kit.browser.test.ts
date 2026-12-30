import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "../server/helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "../server/helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const BROWSERS = ["chromium", "webkit"] as const;
type BrowserName = (typeof BROWSERS)[number];

let s: AgentsPageServer | null = null;
const browsers: Partial<Record<BrowserName, Browser>> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const b of BROWSERS) browsers[b] = await launchBrowser(pw[b]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: Object.values(browsers), servers: [s] });
}, 90_000);

const PIECES = [
  "scopeHtml",
  "scopeCrumbHtml",
  "searchHtml",
  "bellButtonHtml",
  "appearanceButtonHtml",
];

function spy(pieces: string[]): void {
  type Fn = (...a: unknown[]) => unknown;
  const w = window as unknown as {
    __kit: { fn: string; out: string }[];
    __shellModel: unknown;
  };
  w.__kit = [];
  let kit: Record<string, Fn> | undefined;
  Object.defineProperty(window, "DenUIShell", {
    configurable: true,
    get: () => kit,
    set(v: Record<string, Fn>) {
      const wrapped: Record<string, Fn> = { ...v };
      for (const name of pieces)
        if (typeof v[name] === "function")
          wrapped[name] = (...a: unknown[]) => {
            const out = v[name]!(...a) as string;
            w.__kit.push({ fn: name, out });
            return out;
          };
      wrapped.shellHtml = (...a: unknown[]) => {
        w.__shellModel = JSON.parse(JSON.stringify(a[0]));
        return v.shellHtml!(...a);
      };
      kit = wrapped;
    },
  });
}

async function open(b: Browser): Promise<Page> {
  const ctx = await b.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(spy, PIECES);
  await ctx.route("**/api/sessions/helpers*", async (route) => {
    try {
      const res = await route.fetch();
      const j = (await res.json()) as Record<string, unknown>;
      await route.fulfill({ response: res, json: { ...j, agents: 1 } });
    } catch {
      return;
    }
  });
  const p = await ctx.newPage();
  const pending = new Set<string>();
  p.on("request", (r) => pending.add(r.url()));
  p.on("requestfinished", (r) => pending.delete(r.url()));
  p.on("requestfailed", (r) => pending.delete(r.url()));
  await signInPage(p, s!.stateDir, s!.base, "/?settings=general");
  await p
    .waitForFunction(() => "denShell" in window, undefined, {
      timeout: 20_000,
      polling: 100,
    })
    .catch(async (err: Error) => {
      const at = await p
        .evaluate(() => ({
          url: location.pathname + location.search,
          readyState: document.readyState,
          host: !!document.getElementById("den-shell"),
          kit: "DenUIShell" in window,
          shell: "denShell" in window,
        }))
        .catch((e: Error) => ({ evaluate: e.message }));
      const open = [...pending].map((u) => new URL(u).pathname);
      throw new Error(`${err.message} ${JSON.stringify({ at, open })}`);
    });
  await p
    .waitForFunction(
      () =>
        !document.getElementById("org-crumb")?.hidden &&
        document.getElementById("den-bell")?.dataset.wired === "1",
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => {});
  return p;
}

const slotCheck = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as {
      __kit: { fn: string; out: string }[];
      __shellModel: { slots?: Record<string, string> };
    };
    const outs = (fn: string) =>
      w.__kit.filter((k) => k.fn === fn).map((k) => k.out);
    const slots = w.__shellModel?.slots ?? {};
    const problems: string[] = [];
    const starts = outs("scopeHtml").flatMap((sc) =>
      outs("searchHtml").map((se) => sc + se),
    );
    if (!starts.includes(slots.start ?? ""))
      problems.push(
        "start is not exactly the kit's scopeHtml + searchHtml output",
      );
    if (!outs("bellButtonHtml").includes(slots.bell ?? ""))
      problems.push("bell is not exactly the kit's bellButtonHtml output");
    const acct =
      /^<span class="den-user" id="den-user">([\s\S]*)<\/span>$/.exec(
        slots.account ?? "",
      );
    if (!acct || !outs("appearanceButtonHtml").includes(acct[1]!))
      problems.push(
        "account is not the kit's appearanceButtonHtml in its container",
      );
    return problems;
  });

const treeCheck = (p: Page) =>
  p.evaluate(() => {
    const w = window as unknown as {
      __shellModel: Record<string, unknown>;
      DenUIShell: { topBarHtml: (m: unknown) => string };
    };
    const own = (el: Element) => el.id === "den-mark" || el.id === "stale-pill";
    const endIds = new Set(["den-status", "den-runs", "den-lock"]);
    const sig = (el: Element, path: string, out: string[]) => {
      if (el.id === "stale-pill") return;
      const cls =
        el.id === "den-mark" ? "" : [...el.classList].sort().join(".");
      const here = `${path}/${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${cls ? "." + cls : ""}`;
      out.push(here);
      if (own(el) || endIds.has(el.id)) return;
      for (const c of el.children) sig(c, here, out);
    };
    const live: string[] = [];
    sig(document.querySelector("header.den-top")!, "", live);
    const tpl = document.createElement("template");
    tpl.innerHTML = w.DenUIShell.topBarHtml(w.__shellModel);
    const kit: string[] = [];
    sig(tpl.content.querySelector("header.den-top")!, "", kit);
    return { live, kit };
  });

for (const name of BROWSERS)
  describe(`Den's top bar is the kit's (${name})`, () => {
    it("each slot holds the kit's own output; only the end slot holds Den's chips", async () => {
      const b = browsers[name];
      if (!b || !s) return;
      const p = await open(b);
      try {
        await expect(slotCheck(p)).resolves.toEqual([]);
      } finally {
        await p.context().close();
      }
    }, 60_000);

    it("the mark Den's theme draws is the kit's markHtml({ src, label }), attribute for attribute", async () => {
      const b = browsers[name];
      if (!b || !s) return;
      const p = await open(b);
      try {
        const r = await p.evaluate(() => {
          const w = window as unknown as {
            DenUIShell: {
              markHtml?: (m: { src: string; label: string }) => string;
            };
          };
          const live = document.getElementById("den-mark")!;
          const img = live.querySelector("img");
          const attrs = (el: Element | null) =>
            el
              ? Object.fromEntries(
                  [...el.attributes]
                    .filter((a) => a.name !== "data-mark")
                    .map((a) => [a.name, a.value]),
                )
              : null;
          const tpl = document.createElement("template");
          tpl.innerHTML =
            w.DenUIShell.markHtml?.({
              src: img?.getAttribute("src") ?? "",
              label: live.title,
            }) ?? "";
          const kit = tpl.content.firstElementChild;
          return {
            live: [attrs(live), attrs(img), live.children.length],
            kit: [
              attrs(kit),
              attrs(kit?.querySelector("img") ?? null),
              kit?.children.length,
            ],
          };
        });
        expect(r.live[0]).toMatchObject({ class: "den-mark den-mark-svg" });
        expect(r.kit).toEqual(r.live);
      } finally {
        await p.context().close();
      }
    }, 60_000);

    it("every element in the bar is the kit's, in the kit's order", async () => {
      const b = browsers[name];
      if (!b || !s) return;
      const p = await open(b);
      try {
        const { live, kit } = await treeCheck(p);
        expect(live).toEqual(kit);
        const tops = live.filter((x) => x.split("/").length === 3);
        expect(tops.map((x) => x.replace(/^\/header[^/]*\//, ""))).toEqual([
          "div.den-left",
          "button#den-search.den-search",
          "div.den-chips",
        ]);
        const left = live
          .filter((x) => /\/div\.den-left\/[^/]+$/.test(x))
          .map((x) => x.split("/").pop());
        expect(left).toEqual([
          "button#den-menu-btn.den-ib.den-menu-btn",
          "a.den-brand",
          "div.den-scope",
        ]);
        const chips = live
          .filter((x) => /\/div\.den-chips\/[^/]+$/.test(x))
          .map((x) => x.split("/").pop());
        expect(chips).toEqual([
          "div.den-end",
          "button.den-rb.den-rb-top",
          "button#den-bell.den-bell.den-ib",
          "button#version-pill.den-ib.v-pill",
          "span#den-user.den-user",
        ]);
        expect(
          live
            .filter((x) => /\/div\.den-end\/[^/]+$/.test(x))
            .map((x) => x.split("/").pop()),
        ).toEqual([
          "button#den-status.den-chip",
          "button#den-runs.den-chip",
          "button#den-lock.den-chip",
        ]);
      } finally {
        await p.context().close();
      }
    }, 60_000);
  });
