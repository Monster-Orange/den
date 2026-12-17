import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { signInPage } from "./helpers/signed-in.js";
import { shortDots } from "./helpers/short-dots.js";
import {
  openPaneOf,
  openSettingRow,
  pressFooterSave,
} from "./helpers/settings-popup.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { enText } from "./helpers/en-catalog.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let latest = "";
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
  latest =
    (
      (await (await fetch(`${s.base}/api/changelog`)).json()) as {
        version: string;
      }[]
    )[0]?.version ?? "";
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: [browser],
    servers: [s],
  });
});

const skip = () => !browser;

const BACK = { id: "proj_back1", slug: "back-office", name: "Back office" };
const BLOG = { id: "proj_blog2", slug: "blog", name: "Blog" };

async function page(
  answer?: (method: string, body: unknown) => unknown,
  language?: string,
  width = 375,
): Promise<{ p: Page; puts: unknown[] }> {
  const ctx = await browser!.newContext({
    viewport: { width, height: 900 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript((v) => {
    try {
      for (const k of ["den-changelog-seen", "acme-changelog-seen"])
        localStorage.setItem(k, v);
    } catch {
      /* empty */
    }
  }, latest);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  const puts: unknown[] = [];
  if (answer)
    await p.route("**/api/workspaces/*/hub-create", async (r) => {
      const body = r.request().postDataJSON() as unknown;
      puts.push({ create: body });
      await new Promise((ok) => setTimeout(ok, 1500));
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(answer("CREATE", body)),
      });
    });
  if (answer)
    await p.route("**/api/workspaces/*/hub-project", (r) => {
      const body = r.request().postDataJSON() as unknown;
      if (r.request().method() === "PUT") puts.push(body);
      return r.fulfill({
        contentType: "application/json",
        body: JSON.stringify(answer(r.request().method(), body)),
      });
    });
  await signInPage(p, s!.stateDir, s!.base, "/");
  if (language) await setLanguage(p, language);
  await openSettingRow(p, s!.base, "workspace.hub", { project: "north" });
  await shortDots(p);
  return { p, puts };
}

const setLanguage = (p: Page, language: string | null) =>
  p.evaluate(
    (l) =>
      (
        window as unknown as {
          denShell: {
            api: (m: string, u: string, b: unknown) => Promise<unknown>;
          };
        }
      ).denShell.api("POST", "/api/settings", { language: l }),
    language,
  );

const HUB_ROW =
  '[data-entry="workspace.hub"], [data-entry^="workspace.hub|"], [data-entry^="workspace.hub."]';
const PICK = '[data-entry="workspace.hub|pick"]';
const CREATE = '[data-entry="workspace.hub.create"]';
const UNLINK = '[data-dn-action="workspace.hub|unlink"]';
const CONFIRM = 'dialog[data-dk-kind="confirm"][open]';
const UNDO = '[data-toasts] [data-toast-btn="undo"]';
const undone = async (p: Page) => {
  const answered = p.waitForResponse(
    (r) => r.url().endsWith("/hub-project") && r.request().method() === "PUT",
  );
  await p.locator(UNDO).click();
  await answered;
};
function linking() {
  let linked: typeof BACK | null = BACK;
  return (method: string, body: unknown) => {
    if (method === "PUT") {
      linked = (body as { hub: string | null }).hub ? BACK : null;
      return { ok: true, project: "north", hub: linked };
    }
    return {
      ok: true,
      project: "north",
      hub: linked,
      connected: true,
      suggestions: [{ ...BACK, why: "repo" }],
      projects: [BLOG, BACK],
    };
  };
}
const hubRow = (p: Page) => openPaneOf(p).locator(HUB_ROW);
const rowText = async (p: Page) =>
  (await hubRow(p).allTextContents()).join(" ");
const STATE = ([sel, want]: readonly [string, string]) => {
  const pane = document.querySelector(
    "dialog[open] section[data-pane]:not([hidden])",
  );
  const rows = [...(pane?.querySelectorAll(sel) ?? [])];
  const has = (q: string) =>
    rows.some((r) => r.querySelector(q) || r.matches(q));
  const create = has('[data-entry="workspace.hub.create"]');
  const unlink = has('[data-dn-action="workspace.hub|unlink"]');
  const now = has('a[href="/settings#agents.hub"]')
    ? "offline"
    : has('a[href="/settings#agents.hub_link_all"]')
      ? "pick"
      : has("[data-dn-every]")
        ? "creating"
        : create && unlink
          ? "elsewhere"
          : unlink
            ? "linked"
            : create
              ? "unlinked"
              : "";
  return want === "?" ? now : now === want;
};
const hubState = (p: Page) =>
  p.evaluate(STATE, [HUB_ROW, "?"] as const) as Promise<string>;
const waitState = async (p: Page, want: string, timeout = 20_000) => {
  await p.waitForFunction(STATE, [HUB_ROW, want] as const, { timeout });
};
const pickNow = (p: Page) =>
  openPaneOf(p)
    .locator(`${PICK} button[data-v][aria-current="true"]`)
    .getAttribute("data-label");
const offered = (p: Page) =>
  openPaneOf(p)
    .locator(`${PICK} button[data-v]`)
    .evaluateAll((os) =>
      os.map((o) => {
        const b = o as HTMLElement;
        const label = b.dataset.label ?? "";
        return {
          v: b.dataset.v,
          now: b.getAttribute("aria-current") === "true",
          label,
          hint: (b.textContent ?? "").slice(label.length),
        };
      }),
    );
const options = async (p: Page) => [
  ...(await openPaneOf(p)
    .locator(`${CREATE} > p:not([role])`)
    .allTextContents()),
  ...(await offered(p)).map((o) => o.label),
];
const tr = (p: Page, key: string, vars: Record<string, string> = {}) =>
  p.evaluate(
    ([k, v]) =>
      Object.entries(v).reduce(
        (a, [n, x]) => a.split(`{${n}}`).join(x),
        String(
          (
            window as unknown as { denShell: { t: (k: string) => string } }
          ).denShell.t(k),
        ),
      ),
    [key, vars] as const,
  );
const createLabel = (p: Page) =>
  openPaneOf(p)
    .locator(`${CREATE} > p:not([role])`)
    .evaluate((el) => {
      const c = el.cloneNode(true) as HTMLElement;
      c.querySelector("[data-dn-tag]")?.remove();
      return c.textContent;
    });
const submitBtn = (p: Page) =>
  openPaneOf(p).locator(`${CREATE} button[type="submit"]`);
const nameField = (p: Page) => openPaneOf(p).locator(`${CREATE} [name="name"]`);
async function pickHub(p: Page, id: string) {
  await openPaneOf(p).locator(`${PICK} button[aria-controls]`).click();
  await openPaneOf(p).locator(`${PICK} button[data-v="${id}"]`).click();
}
const fits = (p: Page) =>
  p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const LINKED = () => ({
  ok: true,
  project: "north",
  hub: BACK,
  connected: true,
  suggestions: [{ ...BACK, why: "repo" }],
  projects: [BLOG, BACK],
});

const serifIn = (p: Page, sel: string) =>
  p.$eval(sel, (d) =>
    [d, ...Array.from(d.querySelectorAll("*"))]
      .map((el) => ({
        el:
          el.tagName.toLowerCase() +
          (typeof el.className === "string" && el.className.trim()
            ? "." + el.className.trim().split(/\s+/).join(".")
            : ""),
        ff: getComputedStyle(el).fontFamily,
      }))
      .filter((x) => !/sans-serif|monospace|system-ui/i.test(x.ff))
      .map((x) => `${x.el}: ${x.ff}`),
  );

describe("issue 651: pop-ups use Den's font; Switch and Unlink in one row", () => {
  it("the Unlink toast: nothing in it is serif", async () => {
    if (skip()) return;
    const { p } = await page(linking(), undefined, 1280);
    await openPaneOf(p).locator(UNLINK).click();
    await p.locator(UNDO).waitFor();
    expect(await serifIn(p, "[data-toasts]")).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("Report from the top bar: nothing in it is serif", async () => {
    if (skip()) return;
    const { p } = await page(LINKED, undefined, 1280);
    await p.keyboard.press("Escape");
    await openPaneOf(p).waitFor({ state: "detached" });
    await p.click(".den-rb-top");
    await p.waitForSelector("dialog.fb-dlg[open]");
    expect(await serifIn(p, "dialog.fb-dlg[open]")).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("a pop-up that sets no font of its own still gets Den's (the kit's base)", async () => {
    if (skip()) return;
    const { p } = await page(LINKED, undefined, 1280);
    await p.evaluate(() => {
      const d = document.createElement("dialog");
      d.id = "bare-dlg";
      d.innerHTML =
        "<h2>Title</h2><p>Text</p><input value='a'><select><option>b</option></select>" +
        "<textarea>c</textarea><button type='button'>OK</button>";
      document.body.append(d);
      d.showModal();
    });
    expect(await serifIn(p, "#bare-dlg")).toEqual([]);
    await p.context().close();
  }, 60_000);

  it("at 1280 px, Switch and Unlink share one row beside the list", async () => {
    if (skip()) return;
    const { p } = await page(LINKED, undefined, 1280);
    const box = async (sel: string) =>
      (await openPaneOf(p).locator(sel).boundingBox())!;
    const list = await box(`${PICK} [data-empty] > span`);
    const sw = await box(`${PICK} [data-empty] > button[aria-controls]`);
    const un = await box(`${PICK} [data-empty] > button:not([aria-controls])`);
    const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
    expect(Math.abs(mid(sw) - mid(un))).toBeLessThanOrEqual(4);
    expect(un.x).toBeGreaterThan(sw.x + sw.width);
    expect(Math.abs(mid(sw) - mid(list))).toBeLessThanOrEqual(4);
    expect(sw.x).toBeGreaterThan(list.x + list.width);
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);
});

describe("Settings › Project setup › Hub project (H5)", () => {
  it("not connected (the real server): says so and where to connect", async () => {
    if (skip()) return;
    const { p } = await page();
    expect(await hubState(p)).toBe("offline");
    expect(await rowText(p)).toContain(
      "isn't connected to Hub, so there is nothing to link yet",
    );
    expect(
      await hubRow(p).locator('a[href="/settings#agents.hub"]').textContent(),
    ).toBe(enText("hubp.connectBtn"));
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("not linked: Unfiled, Hub's suggestion first and picked; Link sends its id", async () => {
    if (skip()) return;
    let linked: typeof BACK | null = null;
    const { p, puts } = await page((method, body) => {
      if (method === "PUT") {
        linked = (body as { hub: string }).hub === BACK.id ? BACK : null;
        return { ok: true, project: "north", hub: linked };
      }
      return {
        ok: true,
        project: "north",
        hub: linked,
        connected: true,
        suggestions: [{ ...BACK, why: "repo" }],
        projects: [BLOG, BACK],
      };
    });
    expect(await hubState(p)).toBe("unlinked");
    const text = await rowText(p);
    expect(text).toContain("Not linked.");
    expect(text).toContain("Unfiled");
    expect(text).toContain("Linking affects only the project north.");
    const [first] = await offered(p);
    expect(first).toEqual({
      v: BACK.id,
      now: false,
      label: BACK.name,
      hint: "has these repos",
    });
    expect(puts).toEqual([]);
    expect(await createLabel(p)).toBe("Create a Hub project named north");
    expect((await offered(p)).map((o) => [o.label, o.hint])).toEqual([
      [BACK.name, "has these repos"],
      [BLOG.name, BLOG.slug],
    ]);
    expect(await fits(p)).toBeLessThanOrEqual(0);

    await pickHub(p, BACK.id);
    expect(puts).toEqual([]);
    await pressFooterSave(p);
    await waitState(p, "linked");
    expect(puts).toEqual([{ hub: BACK.id }]);
    expect(await pickNow(p)).toBe(BACK.name);
    await p.context().close();
  }, 60_000);

  it("linked: the pair; Unlink sends null without asking, and Undo links it again", async () => {
    if (skip()) return;
    const { p, puts } = await page(linking());
    const text = await rowText(p);
    expect(text).toContain("north");
    expect(text).toContain(enText("hubp.linkedWhen"));
    expect(text).toContain(
      "Docs, mocks and comments that north's agents make go to Back office in Hub.",
    );
    expect(await openPaneOf(p).locator(UNLINK).isVisible()).toBe(true);
    expect(await openPaneOf(p).locator(PICK).textContent()).toContain(
      await tr(p, "hubp.switchL"),
    );
    expect((await offered(p)).filter((o) => !o.now).map((o) => o.v)).toEqual([
      BLOG.id,
    ]);
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await openPaneOf(p).locator(UNLINK).click();
    await waitState(p, "unlinked");
    expect(await p.locator(CONFIRM).count()).toBe(0);
    expect(puts).toEqual([{ hub: null }]);
    await undone(p);
    await waitState(p, "linked");
    expect(puts).toEqual([{ hub: null }, { hub: BACK.id }]);
    await p.context().close();
  }, 60_000);

  it("linked: picking the empty choice unlinks without asking, and Undo links it again", async () => {
    if (skip()) return;
    const { p, puts } = await page(linking(), undefined, 1280);
    await openPaneOf(p)
      .locator(`${PICK} [data-empty] > button:not([aria-controls])`)
      .click();
    expect(puts).toEqual([]);
    await pressFooterSave(p);
    await waitState(p, "unlinked");
    expect(await p.locator(CONFIRM).count()).toBe(0);
    expect(puts).toEqual([{ hub: null }]);
    await undone(p);
    await waitState(p, "linked");
    expect(puts).toEqual([{ hub: null }, { hub: BACK.id }]);
    await p.context().close();
  }, 60_000);

  it("a failed Unlink's notice closes when a Hub project is picked after it", async () => {
    if (skip()) return;
    const { p, puts } = await page(linking(), undefined, 1280);
    let failed = false;
    await p.route("**/api/workspaces/*/hub-project", (r) => {
      if (r.request().method() !== "PUT" || failed) return r.fallback();
      failed = true;
      return r.fulfill({ status: 500, json: { ok: false, error: "E_PROBE" } });
    });
    const notice = p.locator('den-busy [data-bz-card][data-state="failure"]');
    await openPaneOf(p).locator(UNLINK).click();
    await notice.waitFor();
    await pickHub(p, BLOG.id);
    const save = p.locator('dialog[open] [data-dn-foot="save"]');
    await save.and(p.locator(":not([disabled])")).waitFor();
    await save.click();
    await notice.waitFor({ state: "detached" });
    expect(puts).toEqual([{ hub: BLOG.id }]);
    await p.context().close();
  }, 60_000);

  it("the project pane's Unlink sends without asking, and Undo links it again", async () => {
    if (skip()) return;
    const { p, puts } = await page(linking(), undefined, 1280);
    await p.keyboard.press("Escape");
    await openPaneOf(p).waitFor({ state: "detached" });
    await p.evaluate(`(async () => {
      const host = document.createElement("div");
      host.id = "pane-probe";
      document.body.prepend(host);
      const m = await import("/settings/ui/settings-ui-projects.js");
      await m.renderHubProject(host, { shell: window.denShell, workspace: "north" });
    })()`);
    await p.locator("#pane-probe [data-hubp-more] summary").click();
    await p.locator('#pane-probe [data-hubp-action="unlink"]').click();
    await p.locator('#pane-probe [data-hubp-state="unlinked"]').waitFor();
    expect(await p.locator("dialog[open]").count()).toBe(0);
    expect(puts).toEqual([{ hub: null }]);
    await undone(p);
    await p.locator('#pane-probe [data-hubp-state="linked"]').waitFor();
    expect(puts).toEqual([{ hub: null }, { hub: BACK.id }]);
    await p.context().close();
  }, 60_000);

  it("linked, the only project: no 'no Hub projects yet' (the 0.4.39 gate)", async () => {
    if (skip()) return;
    const { p } = await page(() => ({
      ok: true,
      project: "north",
      hub: BACK,
      connected: true,
      suggestions: [],
      projects: [BACK],
    }));
    const text = await rowText(p);
    expect(text).toContain(enText("hubp.linkedWhen"));
    expect(text).not.toContain("no Hub projects yet");
    expect(text).toContain("no other Hub projects to switch to");
    await p.context().close();
  }, 60_000);

  it("in Spanish, the row is Spanish", async () => {
    if (skip()) return;
    const { p } = await page(
      () => ({
        ok: true,
        project: "north",
        hub: null,
        connected: true,
        suggestions: [],
        projects: [BLOG],
        name: "North",
      }),
      "es",
    );
    try {
      const text = await rowText(p);
      expect(text).toContain("Sin vincular.");
      expect(await openPaneOf(p).locator(CREATE).count()).toBe(1);
      expect(await createLabel(p)).toBe(
        "Crear un proyecto de Hub llamado North",
      );
      expect(await submitBtn(p).textContent()).toBe("Crear");
      expect(await openPaneOf(p).locator(PICK).textContent()).toContain(
        await tr(p, "hubp.linkProject", { project: "north" }),
      );
      expect((await offered(p)).map((o) => o.v)).toEqual([BLOG.id]);
    } finally {
      await setLanguage(p, null);
      await p.context().close();
    }
  }, 60_000);

  const HELD = "http://127.0.0.1:9/acme/held/held_1";
  const ASK = {
    held: "held_1",
    name: "North Star",
    slug: "north-star",
    url: HELD,
    askedAt: "2026-11-17T17:00:00.000Z",
    by: "person",
  };
  const NORTH = { id: "proj_north1", slug: "north-star", name: "North Star" };

  const creating = (owner: boolean, after: () => Record<string, unknown>) => {
    let asked = false;
    return (method: string, body: unknown) => {
      if (method === "CREATE") {
        asked = true;
        return {
          ok: true,
          project: "north",
          ask: { ...ASK, name: (body as { name: string }).name },
        };
      }
      return {
        ok: true,
        project: "north",
        hub: null,
        connected: true,
        suggestions: [],
        projects: [],
        name: "North",
        owner,
        company: "Acme Co",
        create: null,
        ...(asked ? after() : {}),
      };
    };
  };

  it("issue 271: Create, named as typed; an owner gets Hub's Allow in the row; linked once allowed", async () => {
    if (skip()) return;
    let allowed = false;
    const { p, puts } = await page(
      creating(true, () =>
        allowed ? { hub: NORTH, create: null } : { create: ASK },
      ),
    );
    expect(await rowText(p)).not.toContain("no Hub projects yet");
    expect(await options(p)).toEqual(["Create a Hub project named North"]);
    expect(await nameField(p).inputValue()).toBe("North");
    expect(await submitBtn(p).textContent()).toBe("Create");
    await nameField(p).fill("North Star");
    expect(await createLabel(p)).toBe("Create a Hub project named North Star");
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await nameField(p).fill("  ");
    await submitBtn(p).click();
    await openPaneOf(p)
      .locator(
        `${CREATE} [role="status"]:not(:empty), ${CREATE} [role="alert"]:not(:empty)`,
      )
      .waitFor({ timeout: 5000 });
    expect(
      await openPaneOf(p)
        .locator(
          `${CREATE} [role="status"]:not(:empty), ${CREATE} [role="alert"]:not(:empty)`,
        )
        .textContent(),
    ).toContain(await tr(p, "hubp.nameEmpty"));
    await nameField(p).fill("North Star");
    await submitBtn(p).click();
    await openPaneOf(p)
      .locator(`${CREATE} button[type="submit"][aria-busy="true"]`)
      .waitFor({ timeout: 5000 });
    expect(await p.locator("dialog[open]").count()).toBe(1);
    await waitState(p, "creating", 15_000);
    expect(puts).toEqual([{ create: { name: "North Star" } }]);
    const text = await rowText(p);
    expect(text).toContain(
      "Den asked Hub to create the Hub project North Star for north.",
    );
    expect(text).toContain("You're an owner in Hub.");
    const allow = hubRow(p).locator(`a[href="${HELD}"]`);
    expect(await allow.getAttribute("href")).toBe(HELD);
    expect(await allow.getAttribute("target")).toBe("_blank");
    expect(await allow.textContent()).toBe(enText("hubp.allowBtn"));
    expect(await fits(p)).toBeLessThanOrEqual(0);
    allowed = true;
    await waitState(p, "linked", 20_000);
    expect(await pickNow(p)).toBe(NORTH.name);
    await p.context().close();
  }, 90_000);

  it("issue 271: not an owner: says who must allow it, no Allow button", async () => {
    if (skip()) return;
    const { p } = await page(creating(false, () => ({ create: ASK })));
    await submitBtn(p).click();
    await waitState(p, "creating", 15_000);
    expect(await rowText(p)).toContain(
      "An owner of Acme Co in Hub must allow it. Den links north on its own when they do.",
    );
    expect(await hubRow(p).locator(`a[href="${HELD}"]`).count()).toBe(0);
    await p.context().close();
  }, 60_000);

  it("issue 271: declined in Hub: says so, and Create is offered again", async () => {
    if (skip()) return;
    const { p } = await page(() => ({
      ok: true,
      project: "north",
      hub: null,
      connected: true,
      suggestions: [],
      projects: [BLOG],
      name: "North",
      owner: false,
      company: "Acme Co",
      create: { ...ASK, outcome: "declined" },
    }));
    expect(await hubState(p)).toBe("unlinked");
    expect(await rowText(p)).toContain(
      "An owner in Hub declined the Hub project North Star.",
    );
    expect(await openPaneOf(p).locator(CREATE).count()).toBe(1);
    expect(await submitBtn(p).textContent()).toBe("Create");
    await p.context().close();
  }, 60_000);

  it("issue 271: in Japanese, Create and the wait are Japanese", async () => {
    if (skip()) return;
    const { p } = await page(
      creating(false, () => ({ create: ASK })),
      "ja",
    );
    try {
      expect(await createLabel(p)).toBe("Hub プロジェクト「North」を作成");
      await submitBtn(p).click();
      await waitState(p, "creating", 15_000);
      expect(await rowText(p)).toContain("Acme Co");
      expect(await rowText(p)).not.toContain("must allow it");
    } finally {
      await setLanguage(p, null);
      await p.context().close();
    }
  }, 60_000);

  it("waiting for a pick: says nothing is filed, and opens Unclear matches", async () => {
    if (skip()) return;
    const { p, puts } = await page(() => ({
      ok: true,
      project: "north",
      hub: null,
      pick: true,
      connected: true,
      suggestions: [
        { ...BACK, why: "repo" },
        { ...BLOG, why: "repo" },
      ],
      projects: [BLOG, BACK],
    }));
    expect(await hubState(p)).toBe("pick");
    expect(await rowText(p)).toContain(
      "nothing is filed for north until you pick one",
    );
    expect(
      await hubRow(p)
        .locator('a[href^="/settings#agents"]')
        .getAttribute("href"),
    ).toBe("/settings#agents.hub_link_all");
    expect(puts).toEqual([]);
    expect(await fits(p)).toBeLessThanOrEqual(0);
    await p.context().close();
  }, 60_000);

  it("the project's header shows its Hub project, linking to Project setup", async () => {
    if (skip()) return;
    const ctx = await browser!.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await ctx.addInitScript((v) => {
      try {
        for (const k of ["den-changelog-seen", "acme-changelog-seen"])
          localStorage.setItem(k, v);
      } catch {
        /* empty */
      }
    }, latest);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/api/workspaces", async (r) => {
      const res = await r.fetch();
      const b = (await res.json()) as {
        workspaces: Record<string, Record<string, unknown>>;
      };
      if (b.workspaces?.north) b.workspaces.north.hub_project = BACK;
      return r.fulfill({ response: res, body: JSON.stringify(b) });
    });
    await signInPage(p, s!.stateDir, s!.base, "/?ws=north");
    await p.waitForSelector("#content #ws-hub-project");
    expect(await p.textContent("#ws-hub-project")).toBe("Hub: Back office");
    expect(await p.getAttribute("#ws-hub-project", "href")).toBe(
      "/settings?project=north#workspace",
    );
    await p.goto(`${s!.base}/?ws=south`);
    await p.waitForSelector(".content-header #ws-open-graph");
    expect(await p.$("#ws-hub-project")).toBeNull();
    await ctx.close();
  }, 60_000);

  it("issue 646: the chip names the company (the company alone on a phone); a link to another Hub reads Another Hub", async () => {
    if (skip()) return;
    const open = async (width: number, away: boolean) => {
      const ctx = await browser!.newContext({
        viewport: { width, height: 900 },
      });
      await ctx.addInitScript((v) => {
        try {
          for (const k of ["den-changelog-seen", "acme-changelog-seen"])
            localStorage.setItem(k, v);
        } catch {
          /* empty */
        }
      }, latest);
      const p = await ctx.newPage();
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/api/workspaces", async (r) => {
        const res = await r.fetch();
        const b = (await res.json()) as {
          workspaces: Record<string, Record<string, unknown>>;
          hubElsewhere?: Record<string, true>;
        };
        if (b.workspaces?.north) b.workspaces.north.hub_project = BACK;
        if (away) b.hubElsewhere = { north: true };
        return r.fulfill({ response: res, body: JSON.stringify(b) });
      });
      await p.route(
        (u) => u.pathname === "/api/hub",
        (r) =>
          r.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              configured: true,
              connected: true,
              state: "connected",
              url: "https://hub.example.test",
              team: "Acme Co",
            }),
          }),
      );
      await signInPage(p, s!.stateDir, s!.base, "/?ws=north");
      await p.waitForSelector("#content #ws-hub-project");
      return p;
    };
    const tr = (pg: Page, key: string, vars: Record<string, string> = {}) =>
      pg.evaluate(
        ([k, v]) =>
          Object.entries(v).reduce(
            (a, [n, x]) => a.split(`{${n}}`).join(x),
            String(
              (
                window as unknown as { denShell: { t: (k: string) => string } }
              ).denShell.t(k),
            ),
          ),
        [key, vars] as const,
      );
    const v = { company: "Acme Co", name: BACK.name, host: "hub.example.test" };
    let p = await open(1440, false);
    await p.waitForFunction(
      () =>
        document.getElementById("ws-hub-project")?.dataset.hubChip ===
          "linked" && !!document.querySelector("#ws-hub-project [data-hub-co]"),
    );
    expect((await p.textContent("#ws-hub-project"))?.trim()).toBe(
      await tr(p, "ws.hubChipCo", v),
    );
    expect(await p.getAttribute("#ws-hub-project", "title")).toBe(
      await tr(p, "ws.hubChipTip", v),
    );
    await p.context().close();
    p = await open(390, false);
    await p.waitForSelector("#ws-hub-project [data-hub-co]");
    expect(await p.isVisible("#ws-hub-project [data-hub-pj]")).toBe(false);
    expect(await p.isVisible("#ws-hub-project [data-hub-co]")).toBe(true);
    await p.context().close();
    p = await open(1440, true);
    expect(await p.getAttribute("#ws-hub-project", "data-hub-chip")).toBe(
      "elsewhere",
    );
    expect((await p.textContent("#ws-hub-project"))?.trim()).toBe(
      await tr(p, "ws.hubAway"),
    );
    expect(await p.getAttribute("#ws-hub-project", "href")).toBe(
      "/settings?project=north#workspace",
    );
    expect(await p.textContent("#content h2")).not.toContain(BACK.name);
    await p.context().close();
  }, 90_000);

  it("no page errors", () => {
    expect(errors).toEqual([]);
  });
});
