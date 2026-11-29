import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { kitAsset, kitPseudo } from "./helpers/kit-shell.js";
import { NotificationStore } from "../../../src/shared/notifications.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

const PUBLIC = path.join(process.cwd(), "src", "ui", "server", "public");
let browser: Browser | null = null;
let s: AgentsPageServer | null = null;

function pseudo(): Record<string, string> {
  const window: Record<string, unknown> = {};
  const ctx = vm.createContext({
    window,
    document: { getElementById: () => null, documentElement: { lang: "en" } },
    Intl,
  });
  try {
    vm.runInContext(
      fs.readFileSync(path.join(PUBLIC, "shell.js"), "utf-8"),
      ctx,
    );
  } catch {
    /* empty */
  }
  const en = (window.denMessages as Record<string, Record<string, string>>).en;
  return Object.fromEntries(Object.entries(en).map(([k, v]) => [k, `⟦${v}⟧`]));
}

const NAMES = [
  "acme.localhost",
  "north",
  "south",
  "North Star",
  "notes",
  "blog",
  "acme",
  "alpha",
  "zeta",
  "local",
  "Den",
  "GitHub",
  "Hub",
  "VS Code",
  "Cursor",
  "WebStorm",
  "IntelliJ IDEA",
  "Zed",
  "vim",
  "Neovim",
  "Emacs",
  "Terminal",
  "iTerm2",
  "Ghostty",
  "Warp",
  "kitty",
  "Alacritty",
  "Hyper",
  "Go",
  "Python",
  "TypeScript",
  "JavaScript",
  "Java",
  "Kotlin",
  "Rust",
  "Ruby",
  "Swift",
  "English",
  "Español",
  "Chrome on macOS",
  "Chrome",
  "macOS",
  "Acme",
  "accent",
  "ok",
  "warn",
  "bad",
  "bg",
  "surface",
  "text",
  "__DEN_CLI__",
  "__DEN_TITLE__",
  "shell",
  "ms",
];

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
  s = await startAgentsPageServer({
    inactive: ["alpha", "zeta"],
    health: { notes: "http://127.0.0.1:9/health" },
  });
  const yml = path.join(s.tmp, "dist", "config", "local", "workspaces.yml");
  fs.writeFileSync(
    yml,
    fs
      .readFileSync(yml, "utf-8")
      .replace(
        "  north:\n",
        "  north:\n    hub_project: { id: proj_north1, slug: north-star, name: North Star }\n",
      ),
  );
  await s.settings({ language: "es" });
}, 60_000);
afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

async function open(next: string): Promise<Page> {
  const p = await browser!.newPage({ viewport: { width: 1440, height: 1000 } });
  const qps = JSON.stringify(pseudo());
  await p.route(`${s!.base}/i18n/es.js?v=*`, (r) =>
    r.fulfill({
      contentType: "text/javascript; charset=utf-8",
      body: `(window.denMessages = window.denMessages || {}).es = ${qps};`,
    }),
  );
  await p.route(`${s!.base}/den-ui-shell.js*`, async (r) => {
    const res = await r.fetch();
    r.fulfill({ response: res, body: (await res.text()) + kitPseudo("es") });
  });
  // The bell imports the kit's strings.js, the pop-ups its
  // dialog-nav.js, as modules: those copies get the pseudo-locale's words too.
  await p.route(`${s!.base}/kit/strings.js*`, (r) => {
    const a = kitAsset("/kit/strings.js", "es")!;
    r.fulfill({ contentType: a.contentType, body: a.body });
  });
  await p.route(`${s!.base}/kit/dialog-nav.js*`, (r) => {
    const a = kitAsset("/kit/dialog-nav.js")!;
    const wrap =
      "\nfor (const [k, v] of Object.entries(DIALOG_NAV_WORDS.en))" +
      ' DIALOG_NAV_WORDS.es[k] = "⟦" + v + "⟧";\n';
    r.fulfill({ contentType: a.contentType, body: a.body + wrap });
  });
  await p.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = "#cl-overlay{display:none!important}";
      document.head.appendChild(st);
    });
  });
  await signInPage(p, s!.stateDir, s!.base, next);
  return p;
}

/** Unwrapped text in <main>: each visible text node (with the rest of its message, when one spans nodes) and title/label/placeholder. */
async function leaks(p: Page, root = "#den-content"): Promise<string[]> {
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.waitForTimeout(300);
  return p.evaluate(
    ([names, root]) => {
      const out = new Set<string>();
      const check = (str: string | null, where: string) => {
        if (!str) return;
        let rest = str;
        for (let prev = ""; prev !== rest; ) {
          prev = rest;
          rest = rest.replace(/⟦[^⟦⟧]*⟧/g, " ");
        }
        for (const n of names)
          rest = rest.replace(
            new RegExp(`(^|[^\\w-])${n}(?![\\w-])`, "g"),
            "$1",
          );
        rest = rest.replace(/(\/[\w.@~-]+)+\/?|https?:\S+|`[^`]*`/g, " ");
        rest = rest.replace(
          /--[\w-]+|#[0-9a-fA-F]{3,8}\b|\b\d{1,3}(\.\d{1,3}){3}\b/g,
          " ",
        );
        if (/[A-Za-z]{2,}/.test(rest))
          out.add(`${where}: ${str.trim().slice(0, 90)}`);
      };
      const main = document.querySelector(root as string);
      if (!main) return ["no #den-content"];
      const visible = (e: Element) => !!(e as HTMLElement).offsetParent;
      const skip = (e: Element) =>
        !!e.closest(
          "script, style, code, pre, kbd, [hidden], [aria-hidden=true], input, textarea, [translate=no]",
        );
      const depth = (t: string) =>
        (t.match(/⟦/g) ?? []).length - (t.match(/⟧/g) ?? []).length;
      const textOf = (a: Element, upTo?: Node) => {
        const parts: string[] = [];
        const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t && t !== upTo; t = w.nextNode()) {
          const str = t.textContent ?? "";
          const off = !t.parentElement || skip(t.parentElement);
          parts.push(off ? str.replace(/[^⟦⟧]/g, "") : str);
        }
        return parts.join(" ");
      };
      const inside = (n: Node) => {
        for (
          let a = n.parentElement;
          a && main.contains(a);
          a = a.parentElement
        ) {
          const all = textOf(a);
          if (all.includes("⟦") && !depth(all))
            return depth(textOf(a, n)) > 0 ? a : null;
        }
        return null;
      };
      const judged = new Set<Element>();
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || skip(el) || !visible(el)) continue;
        let at: Element = el;
        let text = n.textContent ?? "";
        const wrapper = depth(text) ? null : inside(n);
        if (wrapper) {
          if (judged.has(wrapper)) continue;
          judged.add(wrapper);
          [at, text] = [wrapper, textOf(wrapper)];
        } else if (depth(text)) {
          text = textOf(at);
          while (depth(text) && at !== main && at.parentElement)
            text = textOf((at = at.parentElement));
          if (depth(text)) [at, text] = [el, n.textContent ?? ""];
          else if (judged.has(at)) continue;
          else judged.add(at);
        }
        check(text, `<${at.tagName.toLowerCase()}${at.id ? "#" + at.id : ""}>`);
      }
      for (const el of Array.from(
        main.querySelectorAll("[title], [aria-label], [placeholder]"),
      )) {
        if (el.closest("script, style, [hidden]") || !visible(el)) continue;
        for (const a of ["title", "aria-label", "placeholder"])
          check(el.getAttribute(a), `${el.tagName.toLowerCase()}[${a}]`);
      }
      return [...out];
    },
    [NAMES, root] as const,
  );
}

describe("pages in a pseudo-locale: no literal inside <main>", () => {
  it("Settings › Project setup and Navigation", async () => {
    if (!browser) return;
    const pop = 'dialog[data-dn-param="settings"][open]';
    const found = new Set<string>();
    const p = await open("/?ws=north&settings=workspace");
    await p.waitForSelector('[data-setting="workspace.name"] [data-pname]');
    await p.waitForSelector('[data-setting="workspace.hub"] [data-hubp]');
    for (const l of await leaks(p, pop)) found.add(l);
    await p.close();
    const q = await open("/?ws=north&settings=navigation");
    await q.waitForSelector(
      '[data-setting="shell.projectOrder"] [data-porder]',
    );
    for (const l of await leaks(q, pop)) found.add(l);
    await q.close();
    expect([...found]).toEqual([]);
  }, 60_000);

  it("Manage projects", async () => {
    if (!browser) return;
    const p = await open("/local-dev?ws=north");
    await p.waitForSelector("#ws-list .ws-item");
    await p.waitForSelector("#content h2");
    const found = await leaks(p);
    await p.close();
    expect(found).toEqual([]);
  }, 60_000);

  it("Graph, with a card's details open", async () => {
    if (!browser) return;
    const p = await open("/graph?ws=north");
    await p.waitForSelector(".dg-card");
    const found = new Set(await leaks(p));
    await p.click(".dg-card");
    await p.waitForSelector(".dg-panel:not([hidden])");
    for (const l of await leaks(p)) found.add(l);
    await p.close();
    expect([...found]).toEqual([]);
  }, 60_000);

  it("Agents, the terminal and the server agent's page", async () => {
    if (!browser) return;
    const found = new Set<string>();
    for (const [url, ready] of [
      ["/agents", "#den-content"],
      ["/agents?terminal=1", ".xterm, #den-content"],
      ["/server-agent", "#den-content"],
    ]) {
      const p = await open(url);
      await p.waitForSelector(ready);
      await p.waitForLoadState("networkidle").catch(() => {});
      await p.waitForTimeout(1500);
      for (const l of await leaks(p))
        if (!l.startsWith("<span#ag-url>")) found.add(`${url} ${l}`);
      await p.close();
    }
    expect([...found]).toEqual([]);
  }, 90_000);

  it("the bell, open", async () => {
    if (!browser) return;
    new NotificationStore(
      s!.stateDir,
      () => new Date(Date.now() - 10 * 86_400_000),
    ).add({
      kind: "service",
      subject: "agent:shipper",
      scope: "workspace/north",
      text: "Release shipped",
    });
    const p = await open("/agents");
    await p.click("#den-bell");
    await p.waitForSelector(".den-bell-pop");
    await p.waitForSelector("#den-bell-earlier");
    const found = await leaks(p, ".den-bell-pop");
    await p.close();
    expect(found).toEqual([]);
  }, 60_000);
});

describe("den#171: Edge, Tests, Release, Logs, Environments and Services in es and ja", () => {
  const PAGES = [
    "/edge",
    "/verify",
    "/test-runs",
    "/release",
    "/logs",
    "/environments",
    "/services",
  ];
  const ENGLISH = [
    "Reading the edge",
    "Routes",
    "Domains",
    "Not configured",
    "All modules",
    "Rendered Report",
    "Raw Output",
    "Controls on top",
    "deploy to:",
    "Loading deployed state",
    "Waves…",
    "Side by side",
    "Search across all logs",
    "No active log streams",
    "Re-check",
    "health checks, run against every environment",
    "nothing failing",
    "as the top bar's View",
    "Loading services",
    "Single-repo applications",
    "Not in an application",
  ];

  it.each(["es", "ja"])(
    "%s: none of the moved words is left in English",
    async (lang) => {
      if (!browser) return;
      await s!.settings({ language: lang });
      const found: string[] = [];
      try {
        for (const url of PAGES) {
          const p = await browser.newPage({
            viewport: { width: 1440, height: 1000 },
          });
          await signInPage(p, s!.stateDir, s!.base, url);
          await p.waitForLoadState("networkidle").catch(() => {});
          await p.waitForTimeout(300);
          const shown = await p.evaluate(() => {
            const main = document.querySelector("#den-content");
            if (!main) return "";
            const attrs = Array.from(
              main.querySelectorAll("[title], [aria-label], [placeholder]"),
            ).flatMap((el) =>
              ["title", "aria-label", "placeholder"].map(
                (a) => el.getAttribute(a) ?? "",
              ),
            );
            return [(main as HTMLElement).innerText, ...attrs].join("\n");
          });
          for (const w of ENGLISH)
            if (shown.includes(w)) found.push(`${url}: ${w}`);
          await p.close();
        }
      } finally {
        await s!.settings({ language: "es" });
      }
      expect(found).toEqual([]);
    },
    120_000,
  );
});

describe("issue 171: values the server sends, in es and ja", () => {
  const EDGE = {
    configured: true,
    org: "acme",
    container: "acme-edge",
    state: "running",
    up: true,
    ports: { http: 80 },
    network: "acme-edge",
    domains: ["acme.localhost"],
    routes: [],
    certNames: [],
    certIssued: false,
    caTrusted: null,
    tls: { strategy: "none", from: "set" },
    included: [],
    stacks: [],
  };
  const ENGLISH = [
    "running",
    "none",
    "fetch failed",
    "ECONNREFUSED",
    "connect",
    "unreachable",
  ];

  it.each(["es", "ja"])(
    "%s: Edge and Environments show no English value",
    async (lang) => {
      if (!browser) return;
      await s!.settings({ language: lang });
      const found: string[] = [];
      try {
        for (const url of ["/edge", "/environments"]) {
          const p = await browser.newPage({
            viewport: { width: 1440, height: 1000 },
          });
          await p.route(`${s!.base}/api/edge*`, (r) =>
            r.fulfill({
              contentType: "application/json",
              body: JSON.stringify(EDGE),
            }),
          );
          await signInPage(p, s!.stateDir, s!.base, url);
          if (url === "/edge")
            await p.waitForSelector("#edge-body:not([aria-busy])");
          else {
            await p.waitForSelector('tr[data-svc="notes/notes"] .dot.err', {
              timeout: 30_000,
            });
          }
          const shown = await p.evaluate(() => {
            const main = document.querySelector("#den-content");
            if (!main) return "";
            const titles = Array.from(main.querySelectorAll("[title]")).map(
              (el) => el.getAttribute("title") ?? "",
            );
            const sub = document.querySelector("#edge-sub")?.textContent ?? "";
            return [(main as HTMLElement).innerText, sub, ...titles].join("\n");
          });
          for (const w of ENGLISH)
            if (new RegExp(`(^|[^\\w-])${w}(?![\\w-])`).test(shown))
              found.push(`${url}: ${w}`);
          await p.close();
        }
      } finally {
        await s!.settings({ language: "es" });
      }
      expect(found).toEqual([]);
    },
    120_000,
  );
});
