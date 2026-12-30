import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import type { ScriptedPty } from "../sessions/helpers/fake-pty.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";
import {
  closePaneSocket,
  markPaneWire,
  paneCaughtUp,
  paneSocketOpen,
  watchPaneWire,
} from "./helpers/pane-wire.js";

const RULE = "\u2500".repeat(20);
const PROMPT = `\x1b[2J\x1b[Hready\r\n${RULE}\r\n> \r\n${RULE}\r\n`;
let browser: Browser | undefined;
let s: AgentsPageServer;

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = await launchBrowser(pw.chromium);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({
    browsers: browser ? [browser] : [],
    servers: [s],
  });
});

async function agent(name: string) {
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: `acme-north:${name}`,
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  const sid = info.ref.id;
  const pty: ScriptedPty = s.made[s.made.length - 1]!;
  s.seed({
    id: name,
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: sid },
    sessionName: `acme-north:${name}`,
  });
  return {
    sid,
    pty,
    written: () => Buffer.concat(pty.writes).toString("utf8"),
  };
}

async function onThePane(
  name: string,
  run: (p: Page, a: Awaited<ReturnType<typeof agent>>) => Promise<void>,
) {
  const a = await agent(name);
  const ctx = await browser!.newContext({
    viewport: { width: 1280, height: 900 },
  });
  try {
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    await watchPaneWire(ctx);
    const p = await ctx.newPage();
    await p.goto(`${s.base}/agents`);
    await p.locator(`#agl [data-id="${a.sid}"]`).click();
    await paneSocketOpen(p);
    a.pty.emit(PROMPT);
    await shows(p, a.sid, "ready");
    await p.locator(`[data-id="${a.sid}"] [data-term="screen"]`).click();
    await markPaneWire(p);
    await run(p, a);
  } finally {
    await ctx.close();
  }
}

const shows = (p: Page, sid: string, text: string) =>
  p
    .locator(`[data-id="${sid}"] [data-term="screen"]`)
    .filter({ hasText: text })
    .waitFor();

const reopened = async (p: Page) => {
  await paneCaughtUp(p, 2);
  await paneSocketOpen(p);
};

const wrote = (pty: ScriptedPty, ends: string) =>
  new Promise<void>((done) => {
    const write = pty.write.bind(pty);
    const look = () => {
      if (Buffer.concat(pty.writes).toString("utf8").endsWith(ends)) done();
    };
    pty.write = (d: Buffer) => {
      write(d);
      look();
    };
    look();
  });

describe("keys typed while a pane reconnects", () => {
  it("are sent once, in order, when the same screen is back", async () => {
    if (!browser) return;
    await onThePane("short", async (p, a) => {
      await closePaneSocket(p);
      await p.keyboard.type("abc");
      await p.keyboard.press("Enter");
      await wrote(a.pty, "\r");
      expect(a.written()).toBe("abc\r");
    });
  }, 60_000);

  it("are not sent when the screen changed meanwhile", async () => {
    if (!browser) return;
    await onThePane("changed", async (p, a) => {
      await closePaneSocket(p);
      await p.keyboard.type("y");
      a.pty.emit("\r\nDelete everything? [y/N] ");
      await reopened(p);
      await p.keyboard.type("n");
      await wrote(a.pty, "n");
      expect(a.written()).toBe("n");
    });
  }, 60_000);

  it("send nothing when y and Enter were pressed twice", async () => {
    if (!browser) return;
    await onThePane("twice", async (p, a) => {
      await closePaneSocket(p);
      for (const k of ["y", "Enter", "y", "Enter"]) await p.keyboard.press(k);
      await paneCaughtUp(p, 2);
      await p.keyboard.type("n");
      await wrote(a.pty, "n");
      expect(a.written()).toBe("n");
    });
  }, 60_000);

  it("send nothing to a menu, not even one digit", async () => {
    if (!browser) return;
    await onThePane("menu", async (p, a) => {
      a.pty.emit("\x1b[2J\x1b[HDelete it?\r\n\u276f 1. Yes\r\n  2. No\r\n");
      await shows(p, a.sid, "Delete it?");
      await closePaneSocket(p);
      await p.keyboard.type("1");
      await paneCaughtUp(p, 2);
      await p.keyboard.type("n");
      await wrote(a.pty, "n");
      expect(a.written()).toBe("n");
    });
  }, 60_000);

  it("are not sent after the agent's session ended", async () => {
    if (!browser) return;
    await onThePane("ended", async (p, a) => {
      await closePaneSocket(p);
      await p.keyboard.type("y");
      a.pty.exit(0);
      await paneCaughtUp(p, 2);
      expect(a.written()).toBe("");
    });
  }, 60_000);

  it("are never sent to another agent's pane", async () => {
    if (!browser) return;
    const other = await agent("other");
    await onThePane("first", async (p, a) => {
      await closePaneSocket(p);
      await p.keyboard.type("y");
      await p.locator(`#agl [data-id="${other.sid}"]`).click();
      await paneSocketOpen(p);
      await p.locator(`[data-id="${other.sid}"] [data-term="screen"]`).click();
      await p.keyboard.type("z");
      await wrote(other.pty, "z");
      expect(other.written()).toBe("z");
      expect(["", "y"]).toContain(a.written());
    });
  }, 60_000);

  let planner: Awaited<ReturnType<typeof agent>> | undefined;
  const openPeek = async (p: Page) => {
    if (!(await p.locator("#den-bell-pop").isVisible()))
      await p.click("#den-bell");
    await p
      .locator(`#den-bell-pop a[data-bell="open"][data-peek="planner"]`)
      .click();
    await p.locator('dialog#den-peek[open] [data-term="screen"]').waitFor();
    await paneSocketOpen(p);
    await p
      .locator('dialog#den-peek [data-term="screen"]')
      .filter({ hasText: "ready" })
      .waitFor();
    await p.locator('dialog#den-peek [data-term="screen"]').click();
  };

  async function onThePeek(
    run: (p: Page, written: () => string) => Promise<void>,
  ) {
    const a = (planner ??= await agent("planner"));
    const from = a.pty.writes.length;
    a.pty.emit(PROMPT);
    const notices = new NotificationStore(s.stateDir);
    if (!notices.list().some((n) => n.subject === "agent:planner"))
      notices.add({
        kind: "waiting",
        subject: "agent:planner",
        scope: "workspace/north",
        text: "planner needs your permission",
        link: "/agents?project=north&agent=planner",
        source: "hub",
      });
    const ctx = await browser!.newContext({
      viewport: { width: 1280, height: 900 },
    });
    try {
      await signIn(ctx, s.stateDir, s.base);
      await seeWhatsNew(ctx, s.base);
      await watchPaneWire(ctx);
      const p = await ctx.newPage();
      await p.route("**/api/notifications/read", (r) =>
        r.fulfill({ json: { ok: true } }),
      );
      await p.goto(`${s.base}/services`);
      await openPeek(p);
      await run(p, () =>
        Buffer.concat(a.pty.writes.slice(from)).toString("utf8"),
      );
    } finally {
      await ctx.close();
    }
  }

  it("are sent from the peek view too, once the same screen is back", async () => {
    if (!browser) return;
    await onThePeek(async (p, written) => {
      await closePaneSocket(p);
      await p.keyboard.type("hi");
      await wrote(planner!.pty, "hi");
      expect(written()).toBe("hi");
    });
  }, 60_000);

  it("are never sent once the view is closed, not even when it is opened again", async () => {
    if (!browser) return;
    await onThePeek(async (p, written) => {
      await closePaneSocket(p);
      await p.keyboard.type("y");
      await p.keyboard.press("Escape");
      await p.locator("dialog#den-peek[open]").waitFor({ state: "detached" });
      await openPeek(p);
      await paneCaughtUp(p, 2);
      await p.keyboard.type("n");
      await wrote(planner!.pty, "n");
      expect(written()).toBe("n");
    });
  }, 60_000);
});

describe("the server agent page, where the reconnect line takes a row", () => {
  it("sends the kept keys that were typed while the line showed", async () => {
    if (!browser) return;
    const own = await startAgentsPageServer({ fresh: true });
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    try {
      await signIn(ctx, own.stateDir, own.base);
      await seeWhatsNew(ctx, own.base);
      await watchPaneWire(ctx);
      const p = await ctx.newPage();
      await p.goto(`${own.base}/server-agent`);
      await p.locator('#sa-body [data-act="start"]').click();
      await p.locator('#sa-pane [data-term="screen"]').waitFor();
      await paneSocketOpen(p);
      const pty = own.made[0]!;
      pty.emit(PROMPT);
      await p
        .locator('#sa-pane [data-term="screen"]')
        .filter({ hasText: "ready" })
        .waitFor();
      await p.locator('#sa-pane [data-term="screen"]').click();
      const from = pty.writes.length;
      await closePaneSocket(p);
      await p.waitForFunction(
        `document.querySelector('#sa-pane [role="status"]')?.textContent !== ""`,
      );
      await p.keyboard.type("hi");
      await wrote(pty, "hi");
      expect(Buffer.concat(pty.writes.slice(from)).toString("utf8")).toBe("hi");
    } finally {
      await closeBrowserSuite({ contexts: [ctx], servers: [own] });
    }
  }, 90_000);
});

async function onThePhoneKeys(
  name: string,
  run: (p: Page, a: Awaited<ReturnType<typeof agent>>) => Promise<void>,
) {
  const a = await agent(name);
  const ctx = await browser!.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  try {
    await signIn(ctx, s.stateDir, s.base);
    await seeWhatsNew(ctx, s.base);
    await watchPaneWire(ctx);
    const p = await ctx.newPage();
    await p.goto(`${s.base}/agents`);
    await p.locator(`#agl [data-id="${a.sid}"]`).tap();
    await paneSocketOpen(p);
    a.pty.emit(PROMPT);
    await shows(p, a.sid, "ready");
    await p
      .locator(`[data-id="${a.sid}"] [data-pane-bar] [data-act="more"]`)
      .tap();
    await p.locator("[data-menu-key='keys']").tap();
    await p.locator(`[data-id="${a.sid}"] [data-key="esc"]`).waitFor();
    await markPaneWire(p);
    await run(p, a);
  } finally {
    await ctx.close();
  }
}

const tapKey = (p: Page, sid: string, key: string) =>
  p.locator(`[data-id="${sid}"] [data-key="${key}"]`).tap();

describe("the phone's key bar tapped while the pane reconnects", () => {
  it("never sends Esc or an arrow later; a tap after it is back arrives", async () => {
    if (!browser) return;
    await onThePhoneKeys("barkeys", async (p, a) => {
      await closePaneSocket(p);
      await tapKey(p, a.sid, "esc");
      await tapKey(p, a.sid, "up");
      await reopened(p);
      await tapKey(p, a.sid, "tab");
      await wrote(a.pty, "\t");
      expect(a.written()).toBe("\t");
    });
  }, 60_000);

  it("sends a single Enter once, when the same prompt is back", async () => {
    if (!browser) return;
    await onThePhoneKeys("barenter", async (p, a) => {
      await closePaneSocket(p);
      await tapKey(p, a.sid, "enter");
      await wrote(a.pty, "\r");
      await tapKey(p, a.sid, "tab");
      await wrote(a.pty, "\t");
      expect(a.written()).toBe("\r\t");
    });
  }, 60_000);
});
