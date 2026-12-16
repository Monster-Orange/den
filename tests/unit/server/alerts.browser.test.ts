import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import {
  footerSaved,
  pressFooterSave,
  settledPane,
} from "./helpers/settings-popup.js";
import { kitT } from "../../../packages/den-ui/src/strings.js";
import { signInPage } from "./helpers/signed-in.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { actorTokenOf } from "../../../src/sign-in/actor-token.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { startPushStub, type PushStub } from "./helpers/push-stub.js";
import { launchBrowser } from "../helpers/browser.js";

let browser: Browser | null = null;
let s: AgentsPageServer | null = null;
let token = "";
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
  const r = await asPerson(s!.stateDir, () =>
    fetch(`${s!.base}/api/workspaces/north/agents`, {
      method: "POST",
      headers: { ...denAuth(s!.stateDir), "content-type": "application/json" },
      body: JSON.stringify({ persona: "planner" }),
    }),
  );
  expect(r.status).toBe(200);
  token = actorTokenOf(s.made.at(-1)!.opts.env) ?? "";
  s.made.at(-1)!.emit("> ");
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [browser], servers: [s] });
});

const skip = () => !browser;

const asAgent = (p: string, body: unknown) =>
  fetch(`${s!.base}${p}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });

async function open(
  path: string,
  o: {
    permission: string;
    front: boolean;
    hidden?: boolean;
    sub?: PushStub["subscription"];
  },
): Promise<Page> {
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 860 },
    reducedMotion: "reduce",
  });
  await ctx.addInitScript(
    ({ v, permission, front, hidden, sub }) => {
      try {
        for (const k of ["den-changelog-seen", "acme-changelog-seen"])
          localStorage.setItem(k, v);
      } catch {
        /* empty */
      }
      const w = window as unknown as Record<string, unknown>;
      const shown: Record<string, unknown>[] = [];
      w.__shown = shown;
      w.__asked = 0;
      class FakeNotification {
        static permission = permission;
        static async requestPermission() {
          w.__asked = (w.__asked as number) + 1;
          FakeNotification.permission = "granted";
          return "granted";
        }
        title: string;
        body: string;
        tag: string;
        onclick: null | (() => void) = null;
        constructor(title: string, o: { body?: string; tag?: string }) {
          this.title = title;
          this.body = o?.body ?? "";
          this.tag = o?.tag ?? "";
          shown.push(this as unknown as Record<string, unknown>);
        }
        close() {}
      }
      w.Notification = FakeNotification;
      Document.prototype.hasFocus = () => front;
      if (hidden)
        Object.defineProperty(Document.prototype, "visibilityState", {
          get: () => "hidden",
        });
      if (sub) {
        let subscribed = false;
        const subscription = {
          endpoint: sub.endpoint,
          toJSON: () => sub,
          unsubscribe: async () => {
            subscribed = false;
            return true;
          },
        };
        const pushManager = {
          getSubscription: async () => (subscribed ? subscription : null),
          subscribe: async (opt: { applicationServerKey: Uint8Array }) => {
            w.__appKey = opt.applicationServerKey.length;
            subscribed = true;
            return subscription;
          },
        };
        const reg = { pushManager };
        w.PushManager = function PushManager() {};
        Object.defineProperty(navigator, "serviceWorker", {
          configurable: true,
          value: {
            register: async (url: string) => {
              w.__swUrl = url;
              return reg;
            },
            ready: Promise.resolve(reg),
            getRegistration: async () => reg,
          },
        });
      }
    },
    { v: latest, ...o, sub: o.sub ?? null },
  );
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await signInPage(p, s!.stateDir, s!.base, path);
  return p;
}

const ACCT = "dialog#dn-account[open]";
const entry = (p: Page, id: string) =>
  p.locator(`${ACCT} [data-entry="${id}"]`);
const sw = (p: Page, id: string) =>
  entry(p, id).locator('input[role="switch"]');
const said = (p: Page, key: string) =>
  p.evaluate(
    (k) =>
      (
        window as unknown as { denShell: { t: (k: string) => string } }
      ).denShell.t(k),
    key,
  );

const PUSH_SW = `${ACCT} [data-entry="notifications.phone|on"] input[role="switch"]`;

const firstRead = (p: Page) =>
  p.waitForResponse((r) => r.url().includes("/api/alerts"), {
    timeout: 15_000,
  });

describe("issue 172 S1: desktop alerts from an open tab", () => {
  it("in the background: a new wait shows one notification; a click opens the agent", async () => {
    if (skip()) return;
    const p = await open("/services", { permission: "granted", front: false });
    await firstRead(p);
    expect(
      (
        await asAgent("/api/agents/self/attention", {
          event: "waiting",
          why: "permission",
          what: "Bash: echo sk-live-77",
          hooked: true,
        })
      ).status,
    ).toBe(200);
    await p.waitForFunction(
      () => (window as unknown as { __shown: unknown[] }).__shown.length > 0,
      null,
      { timeout: 20_000 },
    );
    const shown = await p.evaluate(() =>
      (
        window as unknown as {
          __shown: { title: string; body: string; tag: string }[];
        }
      ).__shown.map((n) => ({ title: n.title, body: n.body, tag: n.tag })),
    );
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe("planner needs your permission");
    expect(shown[0].body).toBe("north");
    await p.waitForFunction(() => document.title.startsWith("(1) "), null, {
      timeout: 15_000,
    });
    await p.waitForFunction(
      () =>
        (
          document.getElementById("den-favicon")?.getAttribute("href") ?? ""
        ).startsWith("data:image/png"),
      null,
      { timeout: 15_000 },
    );
    expect(shown[0].tag).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(shown)).not.toContain("sk-live");
    await p.evaluate(() =>
      (
        window as unknown as { __shown: { onclick: () => void }[] }
      ).__shown[0].onclick(),
    );
    await p.waitForURL(/\/agents\?project=north&agent=planner$/, {
      timeout: 15_000,
    });
    await asAgent("/api/agents/self/attention", {
      event: "resumed",
      from: "session",
    });
    await p.context().close();
  }, 90_000);

  it("in front: none (the bell and the Allow dialog say it)", async () => {
    if (skip()) return;
    const p = await open("/services", { permission: "granted", front: true });
    await firstRead(p);
    const r = await asAgent("/api/approvals", {
      action: "workspace_create",
      args: { name: "eastward" },
      ask: true,
      note: "pick a name",
    });
    expect(r.status).toBe(202);
    for (let i = 0; i < 2; i++)
      await p.waitForResponse((x) => x.url().includes("/api/alerts?after="), {
        timeout: 15_000,
      });
    expect(
      await p.evaluate(
        () => (window as unknown as { __shown: unknown[] }).__shown.length,
      ),
    ).toBe(0);
    await p.locator("#den-ap-deny").click();
    await p.locator("#den-ap-dlg").waitFor({ state: "hidden" });
    await p.context().close();
  }, 90_000);

  it("Settings › Notifications › Desktop alerts asks the browser and saves", async () => {
    if (skip()) return;
    const p = await open("/?settings=notifications", {
      permission: "default",
      front: true,
    });
    await settledPane(p);
    const desk = sw(p, "notifications.desktop");
    await desk.waitFor({ timeout: 20_000 });
    expect(await desk.isChecked()).toBe(false);
    await desk.click();
    await pressFooterSave(p);
    await footerSaved(p, kitT("en", "kit.dn.savedNow"));
    await p.waitForFunction(
      () => (window as unknown as { __asked: number }).__asked === 1,
    );
    await p.waitForFunction(
      (sel) =>
        (document.querySelector(sel) as HTMLInputElement | null)?.checked ===
        true,
      `${ACCT} [data-entry="notifications.desktop"] input[role="switch"]`,
      { timeout: 10_000 },
    );
    expect(await s!.settingsGet()).toMatchObject({
      alerts: { desktop: true },
    });
    expect(
      await p.evaluate(
        (sel) => document.activeElement?.matches(sel) ?? false,
        `${ACCT} [data-entry="notifications.desktop"] input[role="switch"]`,
      ),
    ).toBe(true);
    const half = p.locator(
      `${ACCT} [data-dn-preview="notifications.quiet_from"] [role="status"]`,
    );
    await entry(p, "notifications.quiet_from")
      .locator("select")
      .selectOption("22:00");
    await pressFooterSave(p);
    await footerSaved(p, kitT("en", "kit.dn.savedNow"));
    await half.waitFor();
    await entry(p, "notifications.quiet_to")
      .locator("select")
      .selectOption("07:00");
    await pressFooterSave(p);
    await half.waitFor({ state: "detached" });
    await footerSaved(p, kitT("en", "kit.dn.savedNow"));
    expect(await s!.settingsGet()).toMatchObject({
      alerts: { quiet_from: "22:00", quiet_to: "07:00" },
    });
    await s!.settings({ alerts: { quiet_from: null, quiet_to: null } });
    const fin = sw(p, "notifications.alert_finished");
    expect(await fin.isChecked()).toBe(false);
    await fin.click();
    await sw(p, "notifications.alert_sound").click();
    await p
      .locator(
        `${ACCT} [data-dn-action="notifications.alert_sound|play|finished"]`,
      )
      .click();
    await pressFooterSave(p);
    const count = sw(p, "notifications.tab_count");
    expect(await count.isChecked()).toBe(true);
    const end = Date.now() + 10_000;
    while (
      ((await s!.settingsGet()).alerts as { sound?: boolean } | undefined)
        ?.sound !== true &&
      Date.now() < end
    )
      await new Promise((r) => setTimeout(r, 50));
    expect(await s!.settingsGet()).toMatchObject({
      alerts: { finished: true, sound: true, tab_count: true },
    });
    await s!.settings({ alerts: { finished: null, sound: null } });
    expect(errors).toEqual([]);
    await p.context().close();
  }, 90_000);

  it("S2: Alerts on this device by push subscribes it; the next need reaches it by push, not as a tab's notification", async () => {
    if (skip()) return;
    const stub = await startPushStub();
    try {
      const p = await open("/?settings=notifications", {
        permission: "default",
        front: false,
        hidden: true,
        sub: stub.subscription,
      });
      await settledPane(p);
      const push = sw(p, "notifications.phone|on");
      await push.waitFor({ timeout: 20_000 });
      expect(await push.isChecked()).toBe(false);
      await push.click();
      await pressFooterSave(p);
      await p.waitForFunction(
        (sel) => {
          const w = window as unknown as Record<string, unknown>;
          const el = document.querySelector(sel) as HTMLInputElement | null;
          return (
            w.__appKey !== undefined && el?.checked === true && !el.disabled
          );
        },
        PUSH_SW,
        { timeout: 15_000 },
      );
      for (
        let i = 0;
        i < 100 &&
        ((await s!.settingsGet()).alerts as { phone?: boolean } | undefined)
          ?.phone !== true;
        i++
      )
        await p.waitForTimeout(100);
      expect(
        await p.evaluate(() => {
          const w = window as unknown as Record<string, unknown>;
          return [w.__swUrl, w.__appKey, w.__asked];
        }),
      ).toEqual([expect.stringMatching(/^\/den-sw\.js(\?v=.+)?$/), 65, 1]);
      expect(await s!.settingsGet()).toMatchObject({ alerts: { phone: true } });
      await firstRead(p);
      expect(
        (
          await asAgent("/api/agents/self/attention", {
            event: "waiting",
            why: "permission",
            hooked: true,
          })
        ).status,
      ).toBe(200);
      for (let i = 0; i < 100 && !stub.received.length; i++)
        await p.waitForTimeout(100);
      expect(stub.received).toHaveLength(1);
      expect(stub.received[0].vapidOk).toBe(true);
      expect(JSON.parse(stub.received[0].text!)).toMatchObject({
        title: "planner needs your permission",
        body: "north",
        link: "/agents?project=north&agent=planner",
      });
      for (let i = 0; i < 2; i++)
        await p.waitForResponse((x) => x.url().includes("/api/alerts?after="), {
          timeout: 15_000,
        });
      expect(
        await p.evaluate(
          () => (window as unknown as { __shown: unknown[] }).__shown.length,
        ),
      ).toBe(0);
      const forgot = p.waitForResponse((x) =>
        x.url().endsWith("/api/alerts/unsubscribe"),
      );
      await push.click();
      await pressFooterSave(p);
      expect((await forgot).status()).toBe(200);
      await p.waitForFunction(
        (sel) =>
          (document.querySelector(sel) as HTMLInputElement | null)?.checked ===
          false,
        PUSH_SW,
      );
      await asAgent("/api/agents/self/attention", {
        event: "resumed",
        from: "session",
      });
      await asAgent("/api/agents/self/attention", {
        event: "waiting",
        why: "permission",
        hooked: true,
      });
      await p.waitForTimeout(1500);
      expect(stub.received).toHaveLength(1);
      await asAgent("/api/agents/self/attention", {
        event: "resumed",
        from: "session",
      });
      expect(errors).toEqual([]);
      await p.context().close();
    } finally {
      await stub.close();
    }
  }, 120_000);

  it("Devices that get push: this device shows up; Send a test alert reaches it and says so; Forget removes it", async () => {
    if (skip()) return;
    const stub = await startPushStub();
    try {
      const p = await open("/?settings=notifications", {
        permission: "granted",
        front: true,
        sub: stub.subscription,
      });
      await settledPane(p);
      const row = entry(p, "notifications.push_devices");
      const test = p.locator(
        `${ACCT} [data-dn-action="notifications.push_devices|test"]`,
      );
      const forget = row.locator(
        '[data-dn-action^="notifications.push_devices|forget|"]',
      );
      await test.waitFor({ timeout: 20_000 });
      expect(await forget.count()).toBe(0);
      expect(await test.isDisabled()).toBe(true);
      await sw(p, "notifications.phone|on").click();
      await pressFooterSave(p);
      await forget.waitFor({ timeout: 15_000 });
      expect(await forget.count()).toBe(1);
      const shown = (await row.textContent()) ?? "";
      expect(shown).toContain(await said(p, "set.notifications.svc.other"));
      expect(shown).toContain(await said(p, "set.notifications.devices.this"));
      await test.click();
      const reached = await said(p, "set.notifications.test.reached");
      await p.waitForFunction(
        ([sel, want]) =>
          [...document.querySelectorAll(sel)].some(
            (el) => el.textContent === want,
          ),
        [
          `${ACCT} [data-entry="notifications.push_devices"] [role="status"]`,
          reached,
        ],
        { timeout: 15_000 },
      );
      expect(stub.received).toHaveLength(1);
      expect(JSON.parse(stub.received[0].text!)).toMatchObject({
        body: "Test alert: this device gets alerts when an agent needs you.",
        link: "/settings#notifications",
      });
      await forget.click();
      await forget.waitFor({ state: "detached", timeout: 15_000 });
      expect(await test.isDisabled()).toBe(true);
      expect(
        (
          (await (
            await asPerson(s!.stateDir, () =>
              fetch(`${s!.base}/api/alerts/devices`, {
                headers: denAuth(s!.stateDir),
              }),
            )
          ).json()) as { devices: unknown[] }
        ).devices,
      ).toEqual([]);
      expect(errors).toEqual([]);
      await p.context().close();
    } finally {
      await stub.close();
    }
  }, 120_000);

  it("S2: the manifest and the service worker are served", async () => {
    if (skip()) return;
    const m = await asPerson(s!.stateDir, () =>
      fetch(`${s!.base}/manifest.webmanifest`, {
        headers: denAuth(s!.stateDir),
      }),
    );
    expect(m.headers.get("content-type")).toContain("manifest+json");
    expect(await m.json()).toMatchObject({ display: "standalone", scope: "/" });
    const w = await asPerson(s!.stateDir, () =>
      fetch(`${s!.base}/den-sw.js`, {
        headers: denAuth(s!.stateDir),
      }),
    );
    expect(w.status).toBe(200);
    expect(await w.text()).toContain('addEventListener("push"');
  });
});
