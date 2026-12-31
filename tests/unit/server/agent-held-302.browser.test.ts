import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { attentionOf } from "../../../src/shared/agents/guardrails/attention-hook.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  bindActorSession,
  mintActorToken,
} from "../../../src/sign-in/actor-token.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn, signInPage } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

const ENGINES = ["chromium", "webkit"] as const;
const AGENTS = ["scout", "maker"] as const;

const browsers = new Map<(typeof ENGINES)[number], Browser>();
let s: AgentsPageServer;
const sid: Record<string, string> = {};
const token: Record<string, string> = {};

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const engine of ENGINES)
      browsers.set(engine, await launchBrowser(pw[engine]));
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer({ userYml: "approvals:\n  policy: ask\n" });
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  for (const id of AGENTS) {
    const sessionName = `acme-north:${id}`;
    const info = await host.start({
      name: sessionName,
      cwd: s.wsDir("north"),
      argv: ["sh"],
      env: {},
      cols: 80,
      rows: 24,
    });
    sid[id] = info.ref.id;
    s.seed({
      id,
      persona: "builder",
      runtime: "den-claude",
      workspace: "north",
      session: { backend: "den-pty", id: info.ref.id },
      sessionName,
    });
    const minted = mintActorToken(s.stateDir, {
      agentId: id,
      workspace: "north",
      sessionName,
    });
    bindActorSession(s.stateDir, minted.key, info.ref.id);
    token[id] = minted.token;
  }
  host.close();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [...browsers.values()], servers: [s] });
});

async function ask(agent: string, name: string) {
  const r = await fetch(`${s.base}/api/approvals`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token[agent]}`,
    },
    body: JSON.stringify({ action: "workspace_create", args: { name } }),
  });
  const a = (await r.json()) as { id: string; state: string };
  expect([r.status, a.state]).toEqual([202, "pending"]);
  return a.id;
}

const stateOf = async (agent: string, id: string) =>
  (
    (await (
      await fetch(`${s.base}/api/approvals/${id}`, {
        headers: { authorization: `Bearer ${token[agent]}` },
      })
    ).json()) as { state: string }
  ).state;

describe.each(ENGINES)("issue 302: a held request: %s", (engine) => {
  let p: Page;
  const dialog = () => p.locator("#den-ap-dlg");
  const card = () => p.locator('[data-agcard="card"][data-kind="held"]');
  const open = () => dialog().waitFor({ state: "visible", timeout: 30_000 });
  const closed = () => dialog().waitFor({ state: "hidden", timeout: 30_000 });
  const poll = () =>
    p.evaluate(() => window.dispatchEvent(new Event("den:approvals-poll")));
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  it("keeps the pop-up shut on the asking agent's screen, and only there", async () => {
    if (!browsers.size) return;
    const ctx = await browsers.get(engine)!.newContext({
      viewport: { width: 390, height: 664 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: "reduce",
    });
    await seeWhatsNew(ctx, s.base);
    p = await ctx.newPage();
    await signInPage(p, s.stateDir, s.base, "/agents");
    await p.locator(`#agl [data-id="${sid.scout}"]`).tap();
    await p.locator(`[data-id="${sid.scout}"] form textarea`).waitFor();
    const own = await ask("scout", `own-${engine}`);
    await card().waitFor({ timeout: 30_000 });
    await poll();
    await p.waitForResponse((r) => r.url().endsWith("/api/approvals"), {
      timeout: 30_000,
    });
    expect(await dialog().count()).toBeLessThanOrEqual(1);
    expect(await dialog().isVisible()).toBe(false);

    const more = card().locator('[data-agcard="more"]');
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await more.tap();
    await open();
    await p.locator("#den-ap-later").tap();
    await closed();
    expect(await stateOf("scout", own)).toBe("pending");
    expect(await card().getAttribute("data-ap")).toBe(own);

    await more.tap();
    await open();
    await p.locator("#den-ap-deny").tap();
    await card().waitFor({ state: "detached", timeout: 30_000 });
    expect(await stateOf("scout", own)).not.toBe("pending");

    for (const [verb, state] of [
      ["allow", "done"],
      ["deny", "denied"],
    ]) {
      const id = await ask("scout", `${verb}-${engine}`);
      const mine = p.locator(`[data-agcard="card"][data-ap="${id}"]`);
      await mine.waitFor({ timeout: 30_000 });
      await mine.locator(`[data-agcard="${verb}"]`).tap();
      await mine.waitFor({ state: "detached", timeout: 30_000 });
      expect(await stateOf("scout", id)).toBe(state);
    }

    const other = await ask("maker", `other-${engine}`);
    await poll();
    await open();
    await p.locator("#den-ap-deny").tap();
    await closed();
    expect(await stateOf("maker", other)).not.toBe("pending");

    await p.locator(`[data-id="${sid.scout}"] [data-act="back"]`).tap();
    await ask("scout", `list-${engine}`);
    await poll();
    await open();
    await p.locator("#den-ap-deny").tap();
    await closed();
  }, 150_000);

  it("loads nothing for the sign-in banner while nothing waits", async () => {
    if (!browsers.size) return;
    const ctx = await browsers.get(engine)!.newContext();
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    const page = await ctx.newPage();
    const loaded: string[] = [];
    page.on("request", (r) => loaded.push(new URL(r.url()).pathname));
    const read = () =>
      page.waitForResponse((r) => r.url().includes("/api/approvals"), {
        timeout: 30_000,
      });
    const first = read();
    await page.goto(`${s.base}/agents`);
    await first;
    for (let poll = 0; poll < 2; poll++) {
      const next = read();
      await page.evaluate(() =>
        window.dispatchEvent(new Event("den:approvals-poll")),
      );
      await next;
    }
    expect(loaded).not.toContain("/page-frame/ui/allow-choice.js");
    await ctx.close();
  }, 90_000);

  it.each(["held back", "failing"])(
    "shows a styled pop-up that decides with its choices module %s",
    async (how) => {
      if (!browsers.size) return;
      const ctx = await browsers.get(engine)!.newContext({
        viewport: { width: 390, height: 664 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
      });
      await seeWhatsNew(ctx, s.base);
      let asked = 0;
      await ctx.route(/\/page-frame\/ui\/allow-choice\.js/, async (r) => {
        asked++;
        if (how === "failing") await r.abort();
      });
      const page = await ctx.newPage();
      await signInPage(page, s.stateDir, s.base, "/");
      const linked = page.locator('link[href="/persona-ui.css"]');
      expect(await linked.count()).toBe(0);
      const popup = page.locator("#den-ap-dlg");
      for (const [verb, state] of [
        ["deny", "denied"],
        ["allow", "done"],
      ]) {
        const name = `${verb}-${how.replace(" ", "-")}-${engine}`;
        const id = await ask("maker", name);
        await page.evaluate(() =>
          window.dispatchEvent(new Event("den:approvals-poll")),
        );
        await popup.waitFor({ state: "visible", timeout: 30_000 });
        const look = await popup.evaluate((el) => {
          const of = (id: string) => getComputedStyle(el.querySelector(id)!);
          return [
            of("#den-ap-what").fontWeight,
            of("#den-ap-what").fontSize,
            of("#den-ap-allow").order,
            of("#den-ap-deny").order,
          ];
        });
        expect(look).toEqual(["600", "14.5px", "1", "3"]);
        await popup.locator(`#den-ap-${verb}`).tap();
        await popup.waitFor({ state: "hidden", timeout: 30_000 });
        expect(await stateOf("maker", id)).toBe(state);
      }
      expect(asked).toBeGreaterThan(0);
      await ctx.close();
    },
    120_000,
  );

  it("gives a terminal question no link to the pop-up", async () => {
    if (!browsers.size) return;
    const r = await fetch(`${s.base}/api/agents/self/attention`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token.scout}`,
      },
      body: JSON.stringify(
        attentionOf({
          session_id: "held302",
          cwd: s.wsDir("north"),
          permission_mode: "default",
          hook_event_name: "Stop",
          stop_hook_active: false,
          last_assistant_message: "Shall I ship it?",
        }),
      ),
    });
    expect(r.status).toBeLessThan(300);
    await p.locator(`#agl [data-id="${sid.scout}"]`).tap();
    await p
      .locator('[data-agcard="card"][data-kind="question"]')
      .waitFor({ timeout: 30_000 });
    expect(await p.locator('[data-agcard="more"]').count()).toBe(0);
  }, 90_000);
});
