import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  openMore,
  openPaneOf,
  openSettingRow,
  pressFooterSave,
} from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
const errors: string[] = [];

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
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

async function newestVersion(): Promise<string> {
  const r = await fetch(`${s!.base}/api/changelog`, {
    headers: denAuth(s!.stateDir),
  });
  const list = (await r.json()) as { version?: string }[];
  const v = list[0]?.version;
  if (!v) throw new Error("the changelog has no version");
  return v;
}

const recordDialogs = () => {
  const w = window as unknown as { __dialogs: string[] };
  w.__dialogs = [];
  for (const k of ["show", "showModal"] as const) {
    const was = HTMLDialogElement.prototype[k];
    HTMLDialogElement.prototype[k] = function (this: HTMLDialogElement) {
      w.__dialogs.push(this.id || this.className);
      was.call(this);
    };
  }
};

const opened = (p: Page) =>
  p.evaluate(() => (window as unknown as { __dialogs: string[] }).__dialogs);

function sent(p: Page, pathname: string): [string, unknown][] {
  const seen: [string, unknown][] = [];
  p.on("request", (r) => {
    if (new URL(r.url()).pathname === pathname && r.method() !== "GET")
      seen.push([r.method(), r.postDataJSON() as unknown]);
  });
  return seen;
}

const UNDO = '[data-toasts] [data-toast-btn="undo"]';

const others = async (p: Page) =>
  (await opened(p)).filter((id) => !["dn-skel", "dn-settings"].includes(id));

async function undo(p: Page, pathname: string): Promise<void> {
  const answered = p.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === pathname && r.request().method() !== "GET",
  );
  await p.locator(UNDO).click();
  await answered;
}

async function services(): Promise<Record<string, unknown>> {
  const r = await fetch(`${s!.base}/api/workspaces`, {
    headers: denAuth(s!.stateDir),
  });
  const body = (await r.json()) as {
    workspaces: Record<string, { services: Record<string, unknown> }>;
  };
  return body.workspaces.north!.services;
}

async function page(at: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(
    (v) => {
      try {
        for (const k of ["den-changelog-seen", "acme-changelog-seen"])
          localStorage.setItem(k, v);
      } catch {
        /* empty */
      }
    },
    await newestVersion(),
  );
  await ctx.addInitScript(recordDialogs);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, at);
  await p.waitForFunction(
    () =>
      !!(window as { denShell?: unknown }).denShell &&
      typeof (window as { deleteWorkspace?: unknown }).deleteWorkspace ===
        "function",
  );
  return p;
}

interface Held {
  id: Promise<string>;
  answer(): void;
}

async function settingsWith(
  p: Page,
  extra: () => Record<string, unknown>,
): Promise<void> {
  await p.route(
    (u) => u.pathname === "/api/settings",
    async (r: Route) => {
      if (r.request().method() !== "GET") return r.fallback();
      const res = await r.fetch().catch(() => null);
      const body = res
        ? await (res.json() as Promise<object>).catch(() => null)
        : null;
      if (!body) return r.fallback().catch(() => undefined);
      await r.fulfill({ json: { ...body, ...extra() } }).catch(() => undefined);
    },
  );
}

async function hold(p: Page, method: string, pathname: string): Promise<Held> {
  let release: () => void = () => {};
  const go = new Promise<void>((r) => (release = r));
  let seen: (id: string) => void = () => {};
  const id = new Promise<string>((r) => (seen = r));
  await p.route(
    (u) => u.pathname === pathname,
    async (r: Route) => {
      if (r.request().method() !== method) return r.fallback();
      seen(r.request().headers()["x-den-request-id"] ?? "");
      await go;
      await r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    },
  );
  return { id, answer: release };
}

async function deleteFromLastDialog(p: Page, held: Held): Promise<void> {
  const sent = held.id.then(() => true);
  const ask = p.locator('dialog[open][data-dk-kind="confirm"]');
  for (;;) {
    await ask.waitFor({ state: "visible", timeout: 30_000 });
    const id = await ask.getAttribute("id");
    const one = p.locator(`dialog[id="${id}"]`);
    const go = one.locator('[data-dk="ok"], [data-dk="go"]');
    await go.click();
    const gone = one
      .waitFor({ state: "detached", timeout: 30_000 })
      .then(() => false);
    gone.catch(() => {});
    if (!(await Promise.race([sent, gone]))) continue;
    try {
      await p.waitForFunction(
        (dlg) =>
          document
            .querySelector(`dialog[id="${dlg}"] [aria-busy="true"]`)
            ?.matches('[data-dk="ok"], [data-dk="go"]') ?? false,
        id,
        { timeout: 20_000 },
      );
      expect(await one.getAttribute("open")).not.toBeNull();
      expect(await p.locator("den-busy").count()).toBe(0);
    } finally {
      held.answer();
    }
    await one.waitFor({ state: "detached", timeout: 20_000 });
    return;
  }
}

async function expectHeldButton(p: Page, held: Held): Promise<void> {
  try {
    expect(await held.id).not.toBe("");
    await p.waitForFunction(
      () => {
        const b = document.getElementById("cb-btn") as HTMLButtonElement | null;
        return (
          b?.getAttribute("aria-busy") === "true" &&
          b.getAttribute("aria-disabled") === "true" &&
          !b.disabled
        );
      },
      undefined,
      { timeout: 20_000 },
    );
    expect(await p.locator("den-busy").count()).toBe(0);
  } finally {
    held.answer();
  }
  await p.waitForFunction(
    () => !document.getElementById("cb-btn")?.hasAttribute("aria-busy"),
    undefined,
    { timeout: 20_000 },
  );
}

async function addButton(p: Page): Promise<void> {
  await p.evaluate(() => {
    const b = document.createElement("button");
    b.id = "cb-btn";
    b.className = "den-btn";
    b.textContent = "Remove";
    document.body.append(b);
  });
}

describe("issue 1054: confirm actions show their wait on the button pressed", () => {
  it("Projects page: Delete project holds its last dialog's button, no pop-up", async () => {
    if (skip()) return;
    const p = await page("/local-dev?ws=south");
    const held = await hold(p, "DELETE", "/api/workspaces");
    const run = p
      .evaluate(() =>
        (
          window as unknown as {
            deleteWorkspace(e: Event, n: string): Promise<void>;
          }
        ).deleteWorkspace(new Event("click"), "south"),
      )
      .then(
        () => null,
        (e: unknown) => String(e),
      );
    await deleteFromLastDialog(p, held);
    expect(await run).toBeNull();
    await p.context().close();
  }, 90_000);

  it("Projects page: Remove service holds its button, no pop-up", async () => {
    if (skip()) return;
    const p = await page("/local-dev?ws=north");
    await addButton(p);
    const held = await hold(p, "DELETE", "/api/workspaces/services");
    const run = p
      .evaluate(() =>
        (
          window as unknown as {
            removeService(w: string, a: string, b: Element): Promise<void>;
          }
        ).removeService("north", "notes", document.getElementById("cb-btn")!),
      )
      .then(
        () => null,
        (e: unknown) => String(e),
      );
    await expectHeldButton(p, held);
    expect(await run).toBeNull();
    expect(await opened(p)).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("Services page: Delete project holds its last dialog's button, no pop-up", async () => {
    if (skip()) return;
    const p = await page("/services");
    const held = await hold(p, "DELETE", "/api/workspaces");
    const run = p
      .evaluate(() =>
        (
          window as unknown as { deleteWorkspace(): Promise<void> }
        ).deleteWorkspace(),
      )
      .then(
        () => null,
        (e: unknown) => String(e),
      );
    await deleteFromLastDialog(p, held);
    expect(await run).toBeNull();
    await p.context().close();
  }, 90_000);

  it("Services page: Remove service holds its button, no pop-up", async () => {
    if (skip()) return;
    const p = await page("/services");
    await addButton(p);
    const held = await hold(p, "DELETE", "/api/workspaces/services");
    const run = p
      .evaluate(() =>
        (
          window as unknown as {
            removeService(a: string, b: Element): Promise<void>;
          }
        ).removeService("notes", document.getElementById("cb-btn")!),
      )
      .then(
        () => null,
        (e: unknown) => String(e),
      );
    await expectHeldButton(p, held);
    expect(await run).toBeNull();
    await p.context().close();
  }, 90_000);

  it("Projects page: Remove service sends at once; Undo puts the entry back as it was", async () => {
    if (skip()) return;
    const p = await page("/local-dev?ws=north");
    await p.evaluate(() =>
      (
        window as unknown as {
          denShell: {
            api(m: string, u: string, b: unknown): Promise<unknown>;
          };
        }
      ).denShell.api("POST", "/api/workspaces/services/autostart", {
        workspace: "north",
        repo: "notes",
        autostart: false,
      }),
    );
    const was = await services();
    expect(was.notes).toMatchObject({ autostart: false });
    const seen = sent(p, "/api/workspaces/services");
    const back = sent(p, "/api/workspaces/services/restore");
    await p.evaluate(() => {
      void (
        window as unknown as {
          removeService(w: string, a: string): Promise<void>;
        }
      ).removeService("north", "notes");
    });
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    expect(await services()).toEqual({});
    await undo(p, "/api/workspaces/services/restore");
    expect(seen).toEqual([
      ["DELETE", { workspace: "north", address: "notes" }],
    ]);
    expect(back).toEqual([
      ["POST", { workspace: "north", restore: expect.any(String) }],
    ]);
    expect(await services()).toEqual(was);
    expect(await opened(p)).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("Projects page: turning auto-start off sends at once, names what depends on it, and Undo turns it on", async () => {
    if (skip()) return;
    const p = await page("/local-dev?ws=north");
    await p.route("**/api/graph?*", async (r) => {
      const res = await r.fetch().catch(() => null);
      if (!res) return r.fallback().catch(() => undefined);
      const g = await (res.json() as Promise<{ edges?: unknown[] }>).catch(
        () => null,
      );
      if (!g) return r.fallback().catch(() => undefined);
      await r
        .fulfill({
          json: {
            ...g,
            edges: [
              ...(g.edges ?? []),
              { from: "web", to: "notes", blocking: "hard" },
            ],
          },
        })
        .catch(() => undefined);
    });
    await p.reload();
    await p
      .locator(`button[onclick^="toggleAutostart('notes'"]`)
      .waitFor({ state: "attached" });
    const url = "/api/workspaces/services/autostart";
    const seen = sent(p, url);
    await p.evaluate(() => {
      void (
        window as unknown as {
          toggleAutostart(r: string, on: boolean): Promise<void>;
        }
      ).toggleAutostart("notes", false);
    });
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    expect(
      await p
        .locator("[data-toasts] [data-dependents]")
        .getAttribute("data-dependents"),
    ).toBe("web");
    await undo(p, url);
    expect(seen).toEqual([
      ["POST", { workspace: "north", repo: "notes", autostart: false }],
      ["POST", { workspace: "north", repo: "notes", autostart: true }],
    ]);
    expect(await opened(p)).toEqual([]);
    await p.unrouteAll({ behavior: "wait" });
    await p.context().close();
  }, 90_000);

  it.each([
    ["editor", "data-open-path", "/api/editor/open"],
    ["terminal", "data-open-term", "/api/terminal/open"],
  ])(
    "Projects page: an %s that won't open is a toast with Copy, not a pop-up",
    async (_name, attr, url) => {
      if (skip()) return;
      const p = await page("/local-dev?ws=north");
      await p.route(
        (u) => u.pathname === url,
        (r) =>
          r.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({
              ok: false,
              error: "E_PROBE_2384",
              runCmd: "cd '/tmp/probe'",
            }),
          }),
      );
      await p.waitForFunction(
        () => !!document.getElementById("content")?.dataset.ws,
      );
      await p.evaluate((a) => {
        const w = window as unknown as { __copied: string[] };
        w.__copied = [];
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { writeText: async (t: string) => w.__copied.push(t) },
        });
        const b = document.createElement("button");
        b.id = "cb-btn";
        b.setAttribute(a, "/tmp/probe");
        b.textContent = "open";
        document.getElementById("content")!.prepend(b);
        b.click();
      }, attr);
      const toast = p.locator('[data-toasts] [data-toast="error"]');
      await toast.waitFor({ timeout: 20_000 });
      expect(await toast.textContent()).toContain("cd '/tmp/probe'");
      await toast.locator('[data-toast-btn="copy"]').click();
      expect(
        await p.evaluate(
          () => (window as unknown as { __copied: string[] }).__copied,
        ),
      ).toEqual(["cd '/tmp/probe'"]);
      expect(await toast.count()).toBe(1);
      expect(await opened(p)).toEqual([]);
      await p.context().close();
    },
    90_000,
  );

  async function settingsPage(key: string, project?: string): Promise<Page> {
    const p = await page("/local-dev?ws=north");
    await openSettingRow(p, s!.base, key, project ? { project } : {});
    return p;
  }

  const marked = (p: Page, sel: string) =>
    p.waitForFunction(
      (q) => document.querySelector(q)?.getAttribute("aria-busy") === "true",
      sel,
      { timeout: 20_000 },
    );

  const clickUnfocused = (p: Page, sel: string) =>
    p.locator(sel).evaluate((el) => {
      (document.activeElement as HTMLElement | null)?.blur();
      (el as HTMLElement).click();
    });

  it("Settings: release priority 0 saves at once, and Undo puts the number back", async () => {
    if (skip()) return;
    const p = await settingsPage("server.gate_priority_max");
    const seen = sent(p, "/api/settings");
    const field = openPaneOf(p).locator(
      '[data-entry="server.gate_priority_max"] input',
    );
    await field.fill("0");
    await field.press("Enter");
    expect(seen).toEqual([]);
    await pressFooterSave(p);
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    await undo(p, "/api/settings");
    expect(seen).toEqual([
      ["POST", { gate_slots: { priority_max: 0 } }],
      ["POST", { gate_slots: { priority_max: 1 } }],
    ]);
    await p.waitForFunction(
      () =>
        (
          document.querySelector(
            '[data-entry="server.gate_priority_max"] input',
          ) as HTMLInputElement | null
        )?.value === "1",
      null,
      { timeout: 20_000 },
    );
    expect(await others(p)).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("Settings: a save from a control without focus marks that control, with no working card", async () => {
    if (skip()) return;
    const p = await settingsPage("server.gate_priority_agents");
    const held = await hold(p, "POST", "/api/settings");
    const sel = '#dn-settings [data-entry="server.gate_priority_agents"] input';
    await clickUnfocused(p, sel);
    await pressFooterSave(p);
    try {
      await held.id;
      await marked(
        p,
        '#dn-settings [data-entry="server.gate_priority_agents"]',
      );
      await marked(p, '#dn-settings [data-dn-foot="save"]');
      expect(await p.locator("den-busy").count()).toBe(0);
    } finally {
      held.answer();
    }
    expect(await others(p)).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("Settings: a project's mode changes on its control, and Undo puts the mode back", async () => {
    if (skip()) return;
    const p = await settingsPage("workspace.agents_mode", "north");
    const url = "/api/workspaces/north/agent-modes";
    const seen = sent(p, url);
    const held = await hold(p, "POST", url);
    const sel =
      '#dn-settings [data-entry="workspace.agents_mode|mode"] input[value="auto"]';
    await clickUnfocused(p, sel);
    await pressFooterSave(p);
    try {
      await held.id;
      await marked(p, sel);
      expect(await p.locator("den-busy").count()).toBe(0);
    } finally {
      held.answer();
    }
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    await undo(p, url);
    expect(seen).toEqual([
      ["POST", { mode: "auto" }],
      ["POST", { mode: null }],
    ]);
    expect(await others(p)).toEqual([]);
    await p.context().close();
  }, 90_000);

  const FAILED = 'den-busy [data-bz-card][data-state="failure"]';

  async function failFirst(
    p: Page,
    pathname: string,
    answer: object,
  ): Promise<void> {
    let n = 0;
    await p.route(
      (u) => u.pathname === pathname,
      (r) => {
        if (r.request().method() === "GET") return r.fallback();
        return n++ === 0
          ? r.fulfill({ status: 500, json: { ok: false, error: "E_PROBE" } })
          : r.fulfill({ json: answer });
      },
    );
  }

  it("Settings: a later project mode closes the older failed choice, so it can't be sent again", async () => {
    if (skip()) return;
    const p = await settingsPage("workspace.agents_mode", "north");
    const url = "/api/workspaces/north/agent-modes";
    await failFirst(p, url, { ok: true });
    const seen = sent(p, url);
    const mode = (v: string) =>
      `#dn-settings [data-entry="workspace.agents_mode|mode"] input[value="${v}"]`;
    await clickUnfocused(p, mode("auto"));
    await pressFooterSave(p);
    await p.locator(FAILED).waitFor({ timeout: 20_000 });
    await p.locator(`${FAILED} [data-bz="close"]`).click();
    await p.locator(FAILED).waitFor({ state: "detached", timeout: 20_000 });
    await clickUnfocused(p, mode("edits"));
    await pressFooterSave(p);
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    expect(await p.locator(FAILED).count()).toBe(0);
    expect(seen).toEqual([
      ["POST", { mode: "auto" }],
      ["POST", { mode: "edits" }],
    ]);
    await p.context().close();
  }, 90_000);

  it("Settings: a mode picked while the pane redraws after a refused Save is kept, and Save stays on (issue 3084)", async () => {
    if (skip()) return;
    const p = await settingsPage("workspace.agents_mode", "north");
    const url = "/api/workspaces/north/agent-modes";
    let release = () => {};
    const hold = new Promise<void>((r) => (release = r));
    let arrive = () => {};
    const arrived = new Promise<void>((r) => (arrive = r));
    let refused = false;
    await p.route(
      (u) => u.pathname === url,
      async (r) => {
        if (r.request().method() === "POST") {
          refused = true;
          return r.fulfill({
            status: 500,
            json: { ok: false, error: "E_PROBE" },
          });
        }
        if (!refused) return r.fallback();
        arrive();
        await hold;
        return r.fallback();
      },
    );
    const mode = (v: string) =>
      `#dn-settings [data-entry="workspace.agents_mode|mode"] input[value="${v}"]`;
    await clickUnfocused(p, mode("auto"));
    await pressFooterSave(p);
    await p.locator(FAILED).waitFor({ timeout: 20_000 });
    const done = p.evaluate(
      () =>
        new Promise<void>((res) =>
          window.addEventListener("den:setting-saved", () => res(), {
            once: true,
          }),
        ),
    );
    await p.locator(`${FAILED} [data-bz="close"]`).click();
    await arrived;
    await clickUnfocused(p, mode("edits"));
    release();
    await done;
    expect(await p.locator(mode("edits")).isChecked()).toBe(true);
    expect(
      await p
        .locator('#dn-settings [data-entry="workspace.agents_mode|mode"]')
        .getAttribute("data-dn-changed"),
    ).toBe("");
    expect(
      await p.locator('dialog[open] [data-dn-foot="save"]').isDisabled(),
    ).toBe(false);
    await p.unrouteAll({ behavior: "wait" });
    await p.context().close();
  }, 90_000);

  it("Settings: a mode picked during a refused Save and picked again during the redraw keeps the later pick (issue 3084)", async () => {
    if (skip()) return;
    const p = await settingsPage("workspace.agents_mode", "north");
    const url = "/api/workspaces/north/agent-modes";
    const gate = () => {
      let open = () => {};
      let seen = () => {};
      return {
        open: () => open(),
        seen: new Promise<void>((r) => (seen = r)),
        wait: new Promise<void>((r) => (open = r)),
        mark: () => seen(),
      };
    };
    const save = gate();
    const redraw = gate();
    let refused = false;
    await p.route(
      (u) => u.pathname === url,
      async (r) => {
        if (r.request().method() === "POST") {
          save.mark();
          await save.wait;
          refused = true;
          return r.fulfill({
            status: 500,
            json: { ok: false, error: "E_PROBE" },
          });
        }
        if (!refused) return r.fallback();
        redraw.mark();
        await redraw.wait;
        return r.fallback();
      },
    );
    const mode = (v: string) =>
      `#dn-settings [data-entry="workspace.agents_mode|mode"] input[value="${v}"]`;
    await clickUnfocused(p, mode("auto"));
    await pressFooterSave(p);
    await save.seen;
    await clickUnfocused(p, mode("all"));
    const done = p.evaluate(
      () =>
        new Promise<void>((res) =>
          window.addEventListener("den:setting-saved", () => res(), {
            once: true,
          }),
        ),
    );
    save.open();
    await p.locator(FAILED).waitFor({ timeout: 20_000 });
    await p.locator(`${FAILED} [data-bz="close"]`).click();
    await redraw.seen;
    await clickUnfocused(p, mode("edits"));
    redraw.open();
    await done;
    expect(await p.locator(mode("edits")).isChecked()).toBe(true);
    expect(
      await p.locator('dialog[open] [data-dn-foot="save"]').isDisabled(),
    ).toBe(false);
    await p.unrouteAll({ behavior: "wait" });
    await p.context().close();
  }, 90_000);

  it("Settings: a later account move closes the older failed one", async () => {
    if (skip()) return;
    const accounts = [
      {
        runtime: "den-codex",
        name: "Codex",
        accounts: ["a", "b"].map((id) => ({ id, name: id, configured: true })),
      },
    ];
    const p = await page("/local-dev?ws=north");
    await settingsWith(p, () => ({
      keep_running_after_logout: true,
      agent_accounts: accounts,
    }));
    await failFirst(p, "/api/agents/accounts/order", { ok: true, accounts });
    await openSettingRow(p, s!.base, "agents.keep_running");
    await openMore(p);
    const move = (v: string) =>
      p.locator(`#dn-settings [data-dn-action="agents.keep_running|${v}"]`);
    await move("up|den-codex|b").click();
    await p.locator(FAILED).waitFor({ timeout: 20_000 });
    await move("down|den-codex|a").click();
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    expect(await p.locator(FAILED).count()).toBe(0);
    await p.unrouteAll({ behavior: "wait" });
    await p.context().close();
  }, 90_000);

  it("Settings: Restart Den sends at once from its button", async () => {
    if (skip()) return;
    const p = await settingsPage("server.restart");
    const held = await hold(p, "POST", "/api/web/restart");
    const sel = '#dn-settings [data-dn-action="server.restart|restart"]';
    await p.locator(sel).click();
    try {
      await held.id;
      await marked(p, sel);
      expect(await others(p)).toEqual([]);
    } finally {
      await p.context().close();
      held.answer();
    }
  }, 90_000);

  it("Settings: adding and reordering accounts work on the pressed button; Undo restores the order", async () => {
    if (skip()) return;
    const list = (ids: string[]) => [
      {
        runtime: "den-codex",
        name: "Codex",
        accounts: ids.map((id) => ({ id, name: id, configured: true })),
      },
    ];
    const p = await page("/local-dev?ws=north");
    let order = ["a", "b"];
    await settingsWith(p, () => ({
      keep_running_after_logout: true,
      agent_accounts: list(order),
    }));
    let go: () => void = () => {};
    let wait = new Promise<void>((r) => (go = r));
    const seen: [string, unknown][] = [];
    await p.route("**/api/agents/accounts**", async (r) => {
      const body = r.request().postDataJSON() as { order?: string[] };
      seen.push([new URL(r.request().url()).pathname, body]);
      await wait;
      if (body.order) order = body.order;
      await r.fulfill({ json: { ok: true, accounts: list(order) } });
    });
    await openSettingRow(p, s!.base, "agents.keep_running");
    await openMore(p);
    for (const verb of ["add|den-codex", "up|den-codex|b"]) {
      const sel = `#dn-settings [data-dn-action="agents.keep_running|${verb}"]`;
      wait = new Promise<void>((r) => (go = r));
      const asked = p.waitForRequest("**/api/agents/accounts**");
      await p.locator(sel).click();
      try {
        await asked;
        await marked(p, sel);
        expect(await p.locator("den-busy").count()).toBe(0);
      } finally {
        go();
      }
    }
    await p.locator(UNDO).waitFor({ timeout: 20_000 });
    await undo(p, "/api/agents/accounts/order");
    expect(seen).toEqual([
      ["/api/agents/accounts", { runtime: "den-codex" }],
      [
        "/api/agents/accounts/order",
        { runtime: "den-codex", order: ["b", "a"] },
      ],
      [
        "/api/agents/accounts/order",
        { runtime: "den-codex", order: ["a", "b"] },
      ],
    ]);
    expect(await others(p)).toEqual([]);
    await p.unrouteAll({ behavior: "wait" });
    await p.context().close();
  }, 90_000);

  it("no page errors", () => {
    expect(errors).toEqual([]);
  });
});
