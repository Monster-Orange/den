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
import { launchBrowser, type BrowserEngine } from "../helpers/browser.js";

const ENGINES: BrowserEngine[] = ["chromium", "webkit"];
type Layout = "none" | "focus" | "tabs" | "tile";

let s: AgentsPageServer | null = null;
let host: HostClient | null = null;
const sids: string[] = [];
const southSids: string[] = [];
const browsers: Partial<Record<BrowserEngine, Browser>> = {};

const LONG = (n: number) => `releasecoordinatorforthenorthandsouthprojects${n}`;
const IDS = Array.from({ length: 14 }, (_, i) =>
  i % 2 ? LONG(i) : `agent-${i}`,
);
const RUNNING = [LONG(91), LONG(92), "runner-3"];
const SOUTH = ["south-a", "south-b"];

const GROUPS = Array.from({ length: 9 }, (_, g) => {
  const slug = `group-${g}`;
  const name =
    g % 3 === 0
      ? `The quality-and-release-readiness working group number ${g}`
      : `Group ${g}`;
  const members = [...RUNNING, ...IDS]
    .filter((_, i) => i % 9 === g)
    .map((id) => ({
      role: "member",
      address: `${slug}/${id}`,
      name: id,
      kind: "agent",
      agentId: id,
      here: true,
    }));
  return {
    name,
    slug,
    all: `${slug}/all`,
    address: `${slug}/lead`,
    lead:
      g % 2
        ? {
            role: "lead",
            address: `${slug}/lead`,
            name: "quality.and.release.readiness.lead@example-company.test",
            kind: "person",
          }
        : members[0]
          ? { ...members[0], role: "lead" }
          : null,
    members,
    open: `https://hub.example.test/acme/groups/${slug}`,
    compose: `https://hub.example.test/acme/compose?to=${slug}/all`,
  };
});

beforeAll(async () => {
  for (const engine of ENGINES) {
    try {
      const pw = await import("playwright");
      browsers[engine] = await launchBrowser(pw[engine]);
    } catch (err) {
      if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
      throw err;
    }
  }
  s = await startAgentsPageServer({});
  host = await connectHost(sessionPaths(s.stateDir).socket);
  for (const [i, id] of RUNNING.entries()) {
    const info = await host.start({
      name: `acme-north:${id}`,
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    sids.push(info.ref.id);
    s.seed({
      id,
      persona:
        i < 2 ? "apersonawithaverylongnamethatcannotbreakanywhere" : "planner",
      model:
        i < 2
          ? "claude-model-with-a-very-long-pinned-version-name-20261124"
          : undefined,
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-north:${id}`,
      startedAt: `2026-11-13T10:0${i}:00.000Z`,
    });
    s.made[s.made.length - 1].emit(`${id} ready\r\n$ `);
  }
  for (const [i, id] of SOUTH.entries()) {
    const info = await host.start({
      name: `acme-south:${id}`,
      cwd: s.wsDir("south"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    southSids.push(info.ref.id);
    s.seed({
      id,
      persona: "planner",
      workspace: "south",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName: `acme-south:${id}`,
      startedAt: `2026-11-13T11:0${i}:00.000Z`,
    });
    s.made[s.made.length - 1].emit(`${id} ready\r\n$ `);
  }
  IDS.forEach((id, i) =>
    s!.seed({
      id,
      persona: i % 3 ? "planner" : "a-persona-with-a-very-long-name-too",
      workspace: i % 2 ? "north" : "south",
      startedAt: `2026-11-13T09:${String(i).padStart(2, "0")}:00.000Z`,
      stoppedAt: `2026-11-13T09:${String(i).padStart(2, "0")}:30.000Z`,
    }),
  );
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: Object.values(browsers),
    servers: [host, s],
  });
});

async function open(
  engine: BrowserEngine,
  width: number,
  by: "project" | "group",
  layout: Layout = "none",
  height = 800,
  path?: string,
): Promise<Page> {
  const ctx = await browsers[engine]!.newContext({
    viewport: { width, height },
  });
  const p = await ctx.newPage();
  await p.route("**/api/changelog", (r) => r.fulfill({ json: [] }));
  await p.route("**/api/hub/groups*", (r) =>
    r.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        ok: true,
        state: "ok",
        rule: "",
        groups: GROUPS,
        hub: "https://hub.example.test/acme",
        groupsUrl: "https://hub.example.test/acme/groups",
      }),
    }),
  );
  await p.addInitScript(
    ({ by, shut }) => {
      try {
        localStorage.setItem("den-agents-by", by);
        if (shut) localStorage.setItem("den-agents-stopped-open", "0");
      } catch {
        /* empty */
      }
    },
    { by, shut: !!path },
  );
  await signInPage(
    p,
    s!.stateDir,
    s!.base,
    path ??
      (layout === "none"
        ? "/agents"
        : `/agents?open=${sids.join(",")}&layout=${layout}`),
  );
  await p.waitForSelector("[data-by-switch]");
  await p.waitForFunction(
    (n) => document.body.textContent!.includes(n),
    path ? SOUTH[1] : IDS[1],
  );
  if (layout !== "none") {
    await p.waitForFunction(
      (n) =>
        Array.from(
          document.querySelectorAll("#agl button[data-kind][aria-pressed]"),
        ).some((b) => b.getAttribute("aria-pressed") === "true") ||
        document.body.textContent!.includes(n),
      "runner-3 ready",
    );
  }
  return p;
}

const skip = () =>
  !Object.keys(browsers).length && process.env.DEN_SKIP_BROWSER_TESTS === "1";

describe("the agents page's list", () => {
  for (const engine of ENGINES)
    it(`${engine}: a view pressed with the keyboard keeps focus on its button (issue 2795)`, async () => {
      if (skip()) return;
      const p = await open(engine, 1280, "project");
      try {
        for (const view of ["group", "need"]) {
          const button = `[data-by-switch] button[data-by="${view}"]`;
          await p.focus(button);
          await p.keyboard.press("Enter");
          await p.waitForSelector(`${button}[aria-pressed="true"]:enabled`);
          expect(
            await p.evaluate(() => {
              const at = document.activeElement as HTMLElement | null;
              return {
                inSwitch: !!at?.closest("[data-by-switch]"),
                by: at?.dataset.by ?? null,
              };
            }),
          ).toEqual({ inSwitch: true, by: view });
        }
      } finally {
        await p.context().close();
      }
    }, 120_000);
  for (const engine of ENGINES)
    it(`${engine}: Other groups stays open across a reload, under its own key (issue 2293)`, async () => {
      if (skip()) return;
      const p = await open(engine, 1280, "group");
      try {
        await p.route("**/api/hub/groups*", (r) =>
          r.fulfill({
            contentType: "application/json",
            body: JSON.stringify({
              ok: true,
              state: "ok",
              rule: "",
              groups: [
                ...GROUPS,
                { ...GROUPS[1], slug: "elsewhere", lead: null, members: [] },
              ],
              hub: "https://hub.example.test/acme",
              groupsUrl: "https://hub.example.test/acme/groups",
            }),
          }),
        );
        const fold = "details[data-groups-other]";
        const kept = () =>
          p.evaluate(() => ({
            other: localStorage.getItem("den-agents-other-groups-open"),
            stopped: localStorage.getItem("den-agents-stopped-open"),
          }));
        await p.reload();
        await p.waitForSelector(`${fold}:not([open])`);
        const before = await kept();
        await p.click(`${fold} > summary`);
        await p.waitForSelector(`${fold}[open]`);
        expect(await kept()).toEqual({ other: "1", stopped: before.stopped });
        await p.reload();
        await p.waitForSelector(`${fold}[open]`);
      } finally {
        await p.context().close();
      }
    }, 60_000);

  for (const engine of ENGINES)
    it(`${engine}: the view switch is centred above the list, the layout switch's size`, async () => {
      if (skip()) return;
      const p = await open(engine, 1280, "group");
      try {
        const m = await p.evaluate(() => {
          const sw = document.querySelector("[data-by-switch]")!;
          const list = document.getElementById("agl")!;
          const box = list.getBoundingClientRect();
          const r = sw.getBoundingClientRect();
          const by = sw.querySelector("button")!;
          const lay = document.querySelector("[data-layouts] button")!;
          const cs = (e: Element) => {
            const c = getComputedStyle(e);
            return {
              font: c.fontSize,
              pad: `${c.paddingTop} ${c.paddingRight}`,
              height: Math.round(e.getBoundingClientRect().height),
            };
          };
          return {
            centred: Math.abs(r.left - box.left - (box.right - r.right)) <= 2,
            by: cs(by),
            layout: cs(lay),
          };
        });
        expect(m.centred).toBe(true);
        expect(m.by).toEqual(m.layout);
      } finally {
        await p.context().close();
      }
    }, 60_000);

  for (const engine of ENGINES)
    for (const by of ["project", "group"] as const)
      it(`${engine}, 390x1000, By ${by}, an agent open: the list keeps three whole rows in view (two By group, under its long group headers)`, async () => {
        if (skip()) return;
        const p = await open(engine, 390, by, "focus", 1000);
        try {
          const m = await p.evaluate(() => {
            const list = document.getElementById("agl")!;
            list.scrollTop = 0;
            list.scrollTop =
              list.querySelector<HTMLElement>('[data-band="this-den"]')
                ?.offsetHeight ?? 0;
            const box = list.getBoundingClientRect();
            const rows = Array.from(
              list.querySelectorAll("button[data-kind]"),
            ).filter((r) => {
              const b = r.getBoundingClientRect();
              return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5;
            });
            return {
              rows: rows.length,
              listHeight: Math.round(box.height),
            };
          });
          expect(m.rows).toBeGreaterThanOrEqual(by === "project" ? 3 : 2);
        } finally {
          await p.context().close();
        }
      }, 60_000);

  for (const engine of ENGINES)
    it(`${engine}, 390x844, By project, an agent open, the runs dock shut: two whole rows in view`, async () => {
      if (skip()) return;
      const p = await open(engine, 390, "project", "focus", 844);
      try {
        const rows = await p.evaluate(() => {
          const list = document.getElementById("agl")!;
          list.scrollTop = 0;
          list.scrollTop =
            list.querySelector<HTMLElement>('[data-band="this-den"]')
              ?.offsetHeight ?? 0;
          const box = list.getBoundingClientRect();
          return Array.from(list.querySelectorAll("button[data-kind]")).filter(
            (r) => {
              const b = r.getBoundingClientRect();
              return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5;
            },
          ).length;
        });
        expect(rows).toBeGreaterThanOrEqual(2);
      } finally {
        await p.context().close();
      }
    }, 60_000);

  for (const engine of ENGINES)
    for (const long of [false, true])
      it(`${engine}, 390x844, By project, an agent open, the runs dock open, ${long ? "long" : "short"} names: the To line stays above the dock, the list keeps a whole row`, async () => {
        if (skip()) return;
        const p = await open(engine, 390, "project", "focus", 844);
        try {
          if (long)
            await p.evaluate(() => {
              for (const crumb of document.querySelectorAll(
                '[data-nav-role="crumb"]',
              )) {
                const value = Array.from(crumb.querySelectorAll("span"))
                  .filter(
                    (e) =>
                      !e.children.length &&
                      e.getAttribute("aria-hidden") !== "true" &&
                      e.textContent?.trim(),
                  )
                  .at(-1);
                if (value)
                  value.textContent =
                    "Northwind Trading Company customer-portal-migration-2026";
              }
            });
          const saved = () =>
            p.waitForResponse(
              (r) =>
                r.url().endsWith("/api/settings") &&
                r.request().method() === "POST",
            );
          const isOpen = () => p.locator("#den-dock-out").count();
          if (!(await isOpen())) {
            const wrote = saved();
            await p.click('[data-act="dock"]');
            await p.waitForSelector("#den-dock-out");
            await wrote;
          }
          const look = () =>
            p.evaluate(() => {
              const list = document.getElementById("agl")!;
              list.scrollTop = 0;
              list.scrollTop =
                list.querySelector<HTMLElement>('[data-band="this-den"]')
                  ?.offsetHeight ?? 0;
              const c = document.getElementById("den-content")!;
              c.scrollTop = c.scrollHeight;
              window.scrollTo(0, document.documentElement.scrollHeight);
              const box = list.getBoundingClientRect();
              const rows = Array.from(
                list.querySelectorAll("button[data-kind]"),
              ).filter((r) => {
                const b = r.getBoundingClientRect();
                return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5;
              }).length;
              const to = Array.from(
                document.querySelectorAll("#agr [data-to]"),
              ).find((e) => e.getBoundingClientRect().height > 0)!;
              return {
                rows,
                to: to.getBoundingClientRect().bottom,
                dock: document
                  .getElementById("den-dock")!
                  .getBoundingClientRect().top,
              };
            });
          await p.evaluate(
            () =>
              new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              ),
          );
          const m = await look();
          expect(m.to).toBeLessThanOrEqual(m.dock + 0.5);
          expect(m.rows).toBeGreaterThanOrEqual(1);
        } finally {
          if (await p.locator("#den-dock-out").count()) {
            const wrote = p.waitForResponse(
              (r) =>
                r.url().endsWith("/api/settings") &&
                r.request().method() === "POST",
            );
            await p.click('[data-act="dock"]');
            await wrote;
          }
          await p.context().close();
        }
      }, 60_000);

  for (const engine of ENGINES) {
    it(`${engine}, 390x844, two running agents and a shut Stopped, one open: both running rows whole`, async () => {
      if (skip()) return;
      const p = await open(
        engine,
        390,
        "project",
        "focus",
        844,
        `/agents?project=south&open=${southSids[0]}&layout=focus`,
      );
      try {
        const m = await p.evaluate(() => {
          const list = document.getElementById("agl")!;
          list.scrollTop = 0;
          list.scrollTop =
            list.querySelector<HTMLElement>('[data-band="this-den"]')
              ?.offsetHeight ?? 0;
          const box = list.getBoundingClientRect();
          const whole = Array.from(
            list.querySelectorAll('button[data-kind][data-state="running"]'),
          ).filter((r) => {
            const b = r.getBoundingClientRect();
            return b.top >= box.top - 0.5 && b.bottom <= box.bottom + 0.5;
          }).length;
          return {
            whole,
            floor: document
              .getElementById("agx")!
              .style.getPropertyValue("--agl-floor"),
          };
        });
        expect(m).toEqual({
          whole: 2,
          floor: expect.stringMatching(/^\d+px$/),
        });
      } finally {
        await p.context().close();
      }
    }, 60_000);

    it(`${engine}, 390x844, two running agents and a shut Stopped, none open: the floor ends at the last drawn row, never negative`, async () => {
      if (skip()) return;
      const p = await open(
        engine,
        390,
        "project",
        "none",
        844,
        "/agents?project=south",
      );
      try {
        const m = await p.evaluate(() => {
          const el = document.getElementById("agl")!;
          const card = document.getElementById("aglc")!;
          const top = card.getBoundingClientRect().top - el.scrollTop;
          const border = card.offsetHeight - card.clientHeight;
          const running = Array.from(
            el.querySelectorAll('button[data-kind][data-state="running"]'),
          );
          const last = running[running.length - 1].getBoundingClientRect();
          return {
            floor: parseFloat(
              document
                .getElementById("agx")!
                .style.getPropertyValue("--agl-floor"),
            ),
            want: Math.max(96, Math.ceil(last.bottom - top + border)),
          };
        });
        expect(m.floor).toBeGreaterThanOrEqual(0);
        expect(Math.abs(m.floor - m.want)).toBeLessThanOrEqual(1);
      } finally {
        await p.context().close();
      }
    }, 60_000);
  }
});
