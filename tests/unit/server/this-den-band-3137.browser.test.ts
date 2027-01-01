import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost, type HostClient } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

import { NotificationStore } from "../../../src/notifications/notifications.js";

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
let browser: Browser | null = null;
const sid: Record<string, string> = {};

beforeAll(async () => {
  try {
    const { chromium } = await import("playwright");
    browser = await launchBrowser(chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({});
  host = await connectHost(sessionPaths(s.stateDir).socket);
  await run("north", "ada");
  await run("north", "cy");
  await run("den-server", "server");
}, 120_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [host, s] });
});

async function run(ws: string, id: string): Promise<void> {
  const info = await host!.start({
    name: `acme-${ws}:${id}`,
    cwd: ws === "north" ? s!.wsDir(ws) : s!.tmp,
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  sid[id] = info.ref.id;
  s!.seed({
    id,
    persona: "planner",
    workspace: ws,
    session: { backend: "den-pty", id: info.ref.id },
    sessionName: `acme-${ws}:${id}`,
    startedAt: "2026-11-15T01:00:00.000Z",
  });
}

const DEN_AGENT = "Acme agent";

async function open(path: string, now?: string): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
    ...(now ? { timezoneId: "UTC" } : {}),
  });
  await seeWhatsNew(ctx, s!.base);
  const p = await ctx.newPage();
  if (now) await p.clock.setFixedTime(new Date(now));
  await p.route("**/api/coach/worth", (r) =>
    r.fulfill({
      contentType: "application/json",
      json: { ok: true, on: true, ranAt: "x", worth: ["a", "b", "c"] },
    }),
  );
  await signInPage(p, s!.stateDir, s!.base, path);
  await p.waitForSelector("#agl button[data-id]", { timeout: 20_000 });
  return p;
}

const bandsInOrder = (p: Page) =>
  p.evaluate(() =>
    [
      ...document.querySelectorAll(
        "#agl [data-band], #agl [role='group'][data-ws]",
      ),
    ].map(
      (e) =>
        (e as HTMLElement).dataset.band ??
        `project:${(e as HTMLElement).dataset.ws}`,
    ),
  );

describe("3137 Agents list: This Den band is first in every view", () => {
  for (const by of ["need", "project", "mine"]) {
    it(`view ${by}: first, once, with the Coach line, not draggable`, async () => {
      if (!browser) return;
      const p = await open("/agents");
      await p.locator(`[data-by-switch] button[data-by="${by}"]`).click();
      await p
        .locator(
          `[data-by-switch] button[data-by="${by}"][aria-pressed="true"]`,
        )
        .waitFor();
      await p
        .locator('#agl [data-band="this-den"] a[data-coach-line]')
        .waitFor();
      expect(await bandsInOrder(p)).toEqual(
        expect.arrayContaining(["this-den"]),
      );
      expect((await bandsInOrder(p)).indexOf("this-den")).toBe(0);
      expect(
        await p.locator('#agl [data-band="this-den"] [data-id]').count(),
      ).toBe(1);
      expect(await p.locator(`#agl [data-id="${sid.server}"]`).count()).toBe(1);
      expect(
        await p
          .locator(
            '#agl [data-band="this-den"] a[href="/server-agent?tab=coach"]',
          )
          .count(),
      ).toBe(1);
      expect(
        await p.locator('#agl [data-band="this-den"] [data-grip]').count(),
      ).toBe(0);
      await p.context().close();
    }, 60_000);
  }

  it("with a project picked it is still first", async () => {
    if (!browser) return;
    const p = await open("/agents?ws=north");
    expect(await bandsInOrder(p)).toEqual(expect.arrayContaining(["this-den"]));
    expect((await bandsInOrder(p)).indexOf("this-den")).toBe(0);
    await p.context().close();
  }, 60_000);

  it("the Coach line sits inset in the band, not against its edge", async () => {
    if (!browser) return;
    const p = await open("/agents");
    const band = (await p
      .locator('#agl [data-band="this-den"]')
      .boundingBox())!;
    const line = (await p
      .locator('#agl [data-band="this-den"] a[data-coach-line]')
      .boundingBox())!;
    expect(line.x - band.x).toBeGreaterThanOrEqual(12);
    await p.context().close();
  }, 60_000);

  it("the Den agent's row says its name once", async () => {
    if (!browser) return;
    s!.seed({
      id: "server",
      persona: "server",
      displayName: DEN_AGENT,
      workspace: "den-server",
    });
    const p = await open("/agents");
    const name = p.locator('#agl [data-band="this-den"] [data-name]');
    expect((await name.textContent())!.trim()).toBe(DEN_AGENT);
    await p.context().close();
  }, 60_000);

  it("the Coach's bell note stands outside Needs you, with an Open Coach button", async () => {
    if (!browser) return;
    const ranAt = "2026-12-31T23:59:59.000Z";
    new NotificationStore(s!.stateDir).add({
      kind: "finished",
      subject: "record:coach:worth",
      scope: "den/coach",
      text: "x",
      msg: {
        key: "bell.m.coachWorth",
        vars: {
          count: 3,
          id: "polling:a",
          agent: "a",
          kind: "polling",
          ranAt,
        },
      },
      link: "/server-agent?tab=coach",
    });
    const p = await open("/agents", "2026-12-31T23:59:59.900Z");
    await p.locator("#den-bell").click();
    await p.waitForSelector("[data-coach-note]");
    expect(await p.$('[data-sec="needs"] [data-coach-note]')).toBeNull();
    expect(await p.locator("#den-bell [data-coach-dot]").isVisible()).toBe(
      true,
    );
    expect(await p.locator("#den-bell").innerText()).toBe("");
    const button = p.locator("[data-coach-note] a[data-coach-open]");
    expect(await button.getAttribute("href")).toBe("/server-agent?tab=coach");
    const note = (await p.locator("[data-coach-note]").boundingBox())!;
    expect((await button.boundingBox())!.width).toBeLessThan(note.width / 3);
    expect(
      await p.locator("[data-coach-note] [data-coach-icon] svg").count(),
    ).toBe(1);
    const time = p.locator("[data-coach-note] a[data-bell=open] time");
    expect(await time.getAttribute("datetime")).toBe(ranAt);
    expect(await time.getAttribute("data-today")).toBe("true");
    const title = (await p.locator("[data-coach-note] b").boundingBox())!;
    expect((await time.boundingBox())!.y).toBeGreaterThanOrEqual(
      title.y + title.height - 1,
    );
    await p.context().close();
    const next = await open("/agents", "2027-01-01T00:00:01.000Z");
    await next.locator("#den-bell").click();
    await next.waitForSelector("[data-coach-note]");
    const after = next.locator("[data-coach-note] a[data-bell=open] time");
    expect(await after.getAttribute("datetime")).toBe(ranAt);
    expect(await after.getAttribute("data-today")).toBe("false");
    expect(await after.innerText()).toContain("2026");
    await next.context().close();
  }, 60_000);

  it("Clear read takes a read Coach note away", async () => {
    if (!browser) return;
    const store = new NotificationStore(s!.stateDir);
    store.add({
      kind: "finished",
      subject: "record:coach:worth",
      scope: "den/coach",
      text: "x",
      link: "/server-agent?tab=coach",
    });
    store.markRead({ all: true });
    const p = await open("/agents");
    await p.locator("#den-bell").click();
    await p.waitForSelector("[data-coach-note]");
    await p.locator('[data-bell="clear"]').click();
    await p.waitForSelector("[data-coach-note]", { state: "detached" });
    await p.context().close();
  }, 60_000);
});
