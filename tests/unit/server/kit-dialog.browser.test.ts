import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let s: AgentsPageServer | null = null;
let browser: Browser | null = null;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    const engine = (
      ["firefox", "webkit"].includes(process.env.DEN_HELPERS_BROWSER ?? "")
        ? process.env.DEN_HELPERS_BROWSER
        : "chromium"
    ) as "chromium" | "firefox" | "webkit";
    browser = await launchBrowser(pw[engine]);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 60_000);

afterAll(async () => {
  await s?.settings({ language: "en" });
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const WORDS = {
  es: {
    title: "¿Eliminar “north”?",
    message:
      "A continuación, elige qué pasa con su carpeta, repositorios y agentes.",
    ok: "Eliminar",
    cancel: "Cancelar",
  },
  ja: {
    title: "「north」を削除しますか?",
    message: "次に、フォルダー、リポジトリ、エージェントの扱いを選びます。",
    ok: "削除",
    cancel: "キャンセル",
  },
} as const;

async function open(
  lang: "es" | "ja",
  url: string,
  width = 1440,
): Promise<{ p: Page; natives: string[] }> {
  await s!.settings({ language: lang });
  const ctx = await browser!.newContext({
    viewport: { width, height: 800 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(() => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, "999.0.0");
    } catch {
      /* empty */
    }
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  const p = await ctx.newPage();
  const natives: string[] = [];
  p.on("dialog", (d) => {
    natives.push(`${d.type()}: ${d.message()}`);
    void d.dismiss();
  });
  await signInPage(p, s!.stateDir, s!.base, url);
  await p.waitForFunction(
    () =>
      Boolean((window as never as { denShell?: unknown }).denShell) &&
      typeof (window as never as { deleteWorkspace?: unknown })
        .deleteWorkspace === "function",
  );
  return { p, natives };
}

async function startDelete(p: Page, natives: string[], services = false) {
  await p.evaluate((svc) => {
    const b = document.createElement("button");
    b.id = "kd-opener";
    b.textContent = "x";
    document.body.append(b);
    b.focus();
    const w = window as never as {
      deleteWorkspace(e?: unknown, name?: string): Promise<void>;
    };
    void (svc
      ? w.deleteWorkspace()
      : w.deleteWorkspace({ stopPropagation() {} }, "north"));
  }, services);
  try {
    await p.waitForSelector("dialog.dk-dlg[open]", { timeout: 10_000 });
  } catch (err) {
    throw new Error(
      `no kit dialog; native dialogs: ${JSON.stringify(natives)} (${String(err)})`,
    );
  }
}

const dialogState = (p: Page) =>
  p.evaluate(() => {
    const d = document.querySelector("dialog.dk-dlg[open]")!;
    const byId = (id: string | null) =>
      id ? (document.getElementById(id)?.textContent ?? null) : null;
    const a = document.activeElement as HTMLElement | null;
    const rb = d.querySelector("[data-den-report]") as HTMLElement | null;
    return {
      role: d.getAttribute("role"),
      name: byId(d.getAttribute("aria-labelledby")),
      description: byId(d.getAttribute("aria-describedby")),
      ok: d.querySelector('[data-dk="ok"]')?.textContent,
      okDanger: d
        .querySelector('[data-dk="ok"]')!
        .classList.contains("dk-danger"),
      cancel: d.querySelector('[data-dk="cancel"]')?.textContent,
      focusIn: !!a && d.contains(a),
      focusOn: a?.dataset?.dk ?? a?.tagName ?? null,
      report: !!rb && rb.getBoundingClientRect().width > 0,
    };
  });

const projects = async (): Promise<string[]> => {
  const r = await fetch(`${s!.base}/api/workspaces`);
  const j = (await r.json()) as { workspaces: Record<string, unknown> };
  return Object.keys(j.workspaces);
};

describe("issue 133: Delete project asks with Den's dialog, never a native one", () => {
  it.each(["es", "ja"] as const)(
    "%s: translated, an alertdialog, Cancel focused, Report in it; Esc cancels and focus goes back",
    async (lang) => {
      if (!browser) return;
      const { p, natives } = await open(lang, "/local-dev?ws=north");
      await startDelete(p, natives);
      const st = await dialogState(p);
      expect(st).toEqual({
        role: "alertdialog",
        name: WORDS[lang].title,
        description: WORDS[lang].message,
        ok: WORDS[lang].ok,
        okDanger: true,
        cancel: WORDS[lang].cancel,
        focusIn: true,
        focusOn: "cancel",
        report: true,
      });
      await p.keyboard.press("Escape");
      await p.waitForSelector("dialog.dk-dlg", { state: "detached" });
      await p.waitForTimeout(300);
      expect(await p.locator("dialog.dk-dlg").count()).toBe(0);
      expect(await p.evaluate(() => document.activeElement?.id)).toBe(
        "kd-opener",
      );
      expect(natives).toEqual([]);
      expect(await projects()).toContain("north");
      await p.context().close();
    },
    60_000,
  );

  it("the Services page's Delete project too (es)", async () => {
    if (!browser) return;
    const { p, natives } = await open("es", "/services");
    await startDelete(p, natives, true);
    const st = await dialogState(p);
    expect(st.name).toBe(WORDS.es.title);
    expect(st.description).toBe(WORDS.es.message);
    expect(st.report).toBe(true);
    await p.keyboard.press("Escape");
    await p.waitForSelector("dialog.dk-dlg", { state: "detached" });
    expect(natives).toEqual([]);
    expect(await projects()).toContain("north");
    await p.context().close();
  }, 60_000);

  it("fits at 375 px (ja): inside the screen, every button inside it, no sideways scroll", async () => {
    if (!browser) return;
    const { p, natives } = await open("ja", "/local-dev?ws=north", 375);
    await startDelete(p, natives);
    const fit = await p.evaluate(() => {
      const d = document.querySelector("dialog.dk-dlg[open]")!;
      const r = d.getBoundingClientRect();
      const out = [...d.querySelectorAll("button")]
        .map((b) => b.getBoundingClientRect())
        .filter(
          (b) =>
            b.left < r.left - 0.5 ||
            b.right > r.right + 0.5 ||
            b.bottom > r.bottom + 0.5,
        ).length;
      return {
        left: r.left,
        right: r.right,
        vw: window.innerWidth,
        scroll: document.documentElement.scrollWidth,
        out,
      };
    });
    expect(fit.left).toBeGreaterThanOrEqual(0);
    expect(fit.right).toBeLessThanOrEqual(fit.vw);
    expect(fit.scroll).toBeLessThanOrEqual(fit.vw);
    expect(fit.out).toBe(0);
    await p.keyboard.press("Escape");
    expect(natives).toEqual([]);
    await p.context().close();
  }, 60_000);
});
