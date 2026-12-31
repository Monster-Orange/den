import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Browser, Page, Route } from "playwright";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { closeBrowserSuite } from "../../browser-teardown.js";
import { signIn } from "./helpers/signed-in.js";
import { launchBrowser } from "../helpers/browser.js";
import { seeWhatsNew } from "./helpers/whats-new-seen.js";

const ENGINES = ["chromium", "webkit"] as const;
type Engine = (typeof ENGINES)[number];
const PHONES = [
  [390, 664],
  [430, 739],
] as const;

const browsers = new Map<Engine, Browser>();
let s: AgentsPageServer;
let sid = "";

beforeAll(async () => {
  try {
    const pw = await import("playwright");
    for (const engine of ENGINES)
      browsers.set(engine, await launchBrowser(pw[engine]));
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return;
    throw err;
  }
  s = await startAgentsPageServer();
  const host = await connectHost(sessionPaths(s.stateDir).socket);
  const info = await host.start({
    name: "acme-north:scout",
    cwd: s.wsDir("north"),
    argv: ["sh"],
    env: {},
    cols: 80,
    rows: 24,
  });
  host.close();
  sid = info.ref.id;
  s.seed({
    id: "scout",
    persona: "builder",
    runtime: "den-claude",
    workspace: "north",
    session: { backend: "den-pty", id: sid },
    sessionName: "acme-north:scout",
  });
}, 90_000);

afterAll(async () => {
  await closeBrowserSuite({ browsers: [...browsers.values()], servers: [s] });
});

const PAGE_OF = {
  supported: true,
  older: null,
  items: [
    { id: "0.0", kind: "incoming", text: "Why is the total wrong?" },
    { id: "10.0", kind: "tool", tool: "Read", text: "src/cart/total.ts" },
    { id: "10.1", kind: "tool", tool: "Bash", text: "npm test cart" },
    {
      id: "20.0",
      kind: "text",
      text: `## What is wrong\n\n- one\n- two\n\n\`\`\`\nconst x = "${"y".repeat(200)}";\n\`\`\`\n\n| Items | Orders | Off | Largest | Smallest | Median |\n|---|---|---|---|---|---|\n| 3 to 5 | 2,304 | 41 | 0.01 | 0.00 | 0.01 |\n\n<img src=x onerror="window.pwned=1">`,
    },
  ],
};

async function openAgent(
  engine: Engine,
  width: number,
  height: number,
  answer: object,
) {
  const ctx = await browsers.get(engine)!.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
    reducedMotion: "reduce",
  });
  await signIn(ctx, s.stateDir, s.base);
  await seeWhatsNew(ctx, s.base);
  await ctx.route(/\/agents\/scout\/conversation/, (r) =>
    r.fulfill({ json: answer }),
  );
  const p = await ctx.newPage();
  await p.goto(`${s.base}/agents`);
  await p.locator(`#agl [data-id="${sid}"]`).tap();
  await p.locator(`[data-id="${sid}"] form textarea`).waitFor();
  return p;
}

const pane = () => `section[data-id="${sid}"]`;

const facts = (p: Page) =>
  p.evaluate((sel) => {
    const el = document.querySelector(sel)!;
    const read = el.querySelector<HTMLElement>('[data-agread="box"]')!;
    const shown = (n: Element) =>
      getComputedStyle(n).visibility !== "hidden" &&
      n.getBoundingClientRect().height > 0;
    return {
      read: shown(read),
      term: shown(el.querySelector("[data-term]")!),
      share: read.clientHeight / window.innerHeight,
      sideways:
        document.scrollingElement!.scrollWidth > window.innerWidth ||
        read.scrollWidth > read.clientWidth,
      small: [...el.querySelectorAll("button, summary")]
        .filter((b) => b.getBoundingClientRect().height > 0)
        .map((b) => {
          const r = b.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          const reach = (dx: number, dy: number) => {
            let n = 0;
            while (
              n < 60 &&
              b.contains(
                document.elementFromPoint(x + dx * (n + 1), y + dy * (n + 1)),
              )
            )
              n++;
            return n;
          };
          const w = reach(-1, 0) + reach(1, 0) + 1;
          const h = reach(0, -1) + reach(0, 1) + 1;
          return w < 43 || h < 43 ? `${b.className} ${w}x${h}` : "";
        })
        .filter(Boolean),
    };
  }, pane());

describe.each(
  ENGINES.flatMap((e) => PHONES.map(([w, h]) => [e, w, h] as const)),
)("issue 302: reading an agent: %s at %i by %i", (engine, width, height) => {
  let p: Page;
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  it("opens as text that gets most of the page, with no sideways scroll", async () => {
    if (!browsers.size) return;
    p = await openAgent(engine, width, height, PAGE_OF);
    await p.locator(`${pane()}[data-reading] [data-agread="said"]`).waitFor();
    const f = await facts(p);
    expect([f.read, f.term, f.sideways, f.small]).toEqual([
      true,
      false,
      false,
      [],
    ]);
    expect(f.share).toBeGreaterThanOrEqual(0.8);
    const read = p.locator(`${pane()} [data-agread="box"]`);
    expect(await read.locator("li").count()).toBe(2);
    expect(await read.locator("pre, table").count()).toBe(2);
    expect(await read.locator("img").count()).toBe(0);
    expect(await read.locator('[data-agread="steps"] > div').count()).toBe(2);
    expect(await p.evaluate("window.pwned")).toBeUndefined();
  }, 60_000);

  it("shows the terminal and back again on the one button", async () => {
    if (!browsers.size) return;
    const toggle = p.locator(`${pane()} [data-read="terminal"]`);
    await toggle.tap();
    let f = await facts(p);
    expect([f.read, f.term]).toEqual([false, true]);
    await toggle.tap();
    f = await facts(p);
    expect([f.read, f.term]).toEqual([true, false]);
  }, 60_000);

  it("adds a new message by itself, and the message box grows with its text", async () => {
    if (!browsers.size) return;
    await p.context().route(/\/agents\/scout\/conversation/, (r) =>
      r.fulfill({
        json: {
          ...PAGE_OF,
          items: [
            ...PAGE_OF.items,
            { id: "30.0", kind: "text", text: "newest-marker" },
          ],
        },
      }),
    );
    await p
      .locator(`${pane()} [data-agread="said"]`, { hasText: "newest-marker" })
      .waitFor();
    const box = p.locator(`${pane()} form textarea`);
    const high = () => box.evaluate((e) => e.getBoundingClientRect().height);
    const one = await high();
    expect(one).toBeLessThanOrEqual(56);
    await box.fill("a\nb\nc\nd");
    expect(await high()).toBeGreaterThan(one + 40);
    await box.fill("");
    expect(await high()).toBe(one);
  }, 60_000);

  it("shows markup in every formatting position as text, adding no element", async () => {
    if (!browsers.size) return;
    const bad =
      '<img src=x onerror="window.pwned=1"><script>window.pwned=1</script>';
    const answer = [
      `## ${bad}`,
      bad,
      `**${bad}** and \`${bad}\``,
      `- ${bad}\n- **${bad}**`,
      `| ${bad} | \`${bad}\` |\n|---|---|\n| **${bad}** | ${bad} |`,
      `\`\`\`\n${bad}\n\`\`\``,
      "markup-marker",
    ].join("\n\n");
    await p.context().route(/\/agents\/scout\/conversation/, (r) =>
      r.fulfill({
        json: {
          ...PAGE_OF,
          items: [
            { id: "40.0", kind: "incoming", text: bad },
            { id: "41.0", kind: "tool", tool: bad, text: bad },
            { id: "42.0", kind: "text", text: answer },
          ],
        },
      }),
    );
    const read = p.locator(`${pane()} [data-agread="box"]`);
    await read.getByText("markup-marker").waitFor();
    expect(await read.locator("img, script").count()).toBe(0);
    expect(await p.evaluate("window.pwned")).toBeUndefined();
    const shown = (await read.textContent())!.split(bad).length - 1;
    expect(shown).toBeGreaterThanOrEqual(14);
  }, 60_000);

  it("an agent Den can't read stays on its terminal, says why, and has no button", async () => {
    if (!browsers.size) return;
    await p.context().close();
    p = await openAgent(engine, width, height, {
      supported: false,
      reason: "runtime",
    });
    await p.locator(`${pane()} [data-agread="why"]:not(:empty)`).waitFor();
    const said = await p.evaluate(
      (runtime) =>
        (
          window as unknown as { denMessages: { en: Record<string, string> } }
        ).denMessages.en["ag.read.cant"].replace("{runtime}", runtime),
      "Claude Code",
    );
    expect(await p.locator(`${pane()} [data-agread="why"]`).textContent()).toBe(
      said,
    );
    const f = await facts(p);
    expect([f.read, f.term]).toEqual([false, true]);
    expect(await p.locator(`${pane()} [data-read]`).count()).toBe(0);
  }, 60_000);
});

const own = (id: string, text: string, more: object = {}) => ({
  id,
  kind: "incoming",
  text,
  from: { kind: "you" },
  ...more,
});
const WHO = {
  supported: true,
  older: null,
  items: [
    own("0.0", "first-own", { state: "delivered" }),
    own("10.0", "typed-own"),
    {
      id: "20.0",
      kind: "incoming",
      text: "agent-words\nsecond line",
      from: { kind: "agent", name: "planner" },
    },
    { id: "30.0", kind: "incoming", text: "hub-words", from: { kind: "hub" } },
    { id: "40.0", kind: "incoming", text: "den-words", from: { kind: "den" } },
    {
      id: "50.0",
      kind: "incoming",
      text: "summary-words",
      from: { kind: "summary" },
    },
    {
      id: "60.0",
      kind: "incoming",
      text: "nobody-words",
      from: { kind: "unknown" },
    },
    own("70.0", "last-own", { state: "delivered" }),
  ],
  pending: [
    {
      id: "m2",
      text: "lost-own",
      state: "failed",
      reason: "could-not-confirm",
    },
    { id: "m3", text: "queued-own", state: "waiting" },
    {
      id: "m4",
      text: "hidden-own",
      state: "failed",
      reason: "expired",
      redacted: true,
    },
  ],
};

describe.each(ENGINES)("issue 302: who sent each message: %s", (engine) => {
  let p: Page;
  const said: string[] = [];
  beforeAll(async () => {
    if (!browsers.size) return;
    p = await openAgent(engine, 390, 664, WHO);
    await p.context().route(/\/agents\/scout\/say/, (r) => {
      said.push((r.request().postDataJSON() as { text: string }).text);
      return r.fulfill({ json: { ok: true } });
    });
    await p
      .locator(`${pane()} [data-agread="you"]`, { hasText: "first-own" })
      .waitFor();
  }, 60_000);
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  const box = () => p.locator(`${pane()} [data-agread="box"]`);

  it("keeps the bubble for the person's own words and folds every other sender", async () => {
    if (!browsers.size) return;
    expect(
      await box()
        .locator('[data-agread="you"] [data-agread="words"]')
        .allTextContents(),
    ).toEqual([
      "first-own",
      "typed-own",
      "last-own",
      "lost-own",
      "queued-own",
      "hidden-own",
    ]);
    const others = box().locator("details[data-from]");
    expect(
      await others.evaluateAll((all) =>
        all.map((d) => [
          d.getAttribute("data-from"),
          (d as HTMLDetailsElement).open,
        ]),
      ),
    ).toEqual([
      ["agent", false],
      ["hub", false],
      ["den", false],
      ["summary", false],
      ["unknown", false],
    ]);
    expect(
      await box().locator('details[data-from="agent"] summary').textContent(),
    ).toContain("planner");
  }, 60_000);

  it("says where your last message is, and every one not delivered", async () => {
    if (!browsers.size) return;
    expect(
      await box()
        .locator('[data-agread="you"]')
        .evaluateAll((all) =>
          all.map((b) => {
            const s = b.querySelector('[data-agread="state"]');
            return s
              ? [s.getAttribute("data-state"), s.getAttribute("data-why")]
              : null;
          }),
        ),
    ).toEqual([
      null,
      null,
      ["delivered", null],
      ["failed", "could-not-confirm"],
      ["waiting", null],
      ["failed", "expired"],
    ]);
    expect(
      await box()
        .locator('[data-agread="you"]', { hasText: "hidden-own" })
        .locator('[data-agread="again"]')
        .count(),
    ).toBe(0);
    const reach = await box()
      .locator("summary, button")
      .evaluateAll((all) =>
        all.map((c) => {
          c.scrollIntoView({ block: "center" });
          const r = c.getBoundingClientRect();
          const x = r.x + r.width / 2;
          return (
            r.width >= 44 &&
            r.height >= 44 &&
            [r.top + 1, r.bottom - 1].every((y) =>
              c.contains(document.elementFromPoint(x, y)),
            )
          );
        }),
      );
    expect(reach).toEqual([true, true, true, true, true, true]);
  }, 60_000);

  it("sends a failed message again only on the tap", async () => {
    if (!browsers.size) return;
    expect(said).toEqual([]);
    await Promise.all([
      p.waitForRequest(/\/agents\/scout\/say/),
      box().locator('[data-agread="again"]').tap(),
    ]);
    expect(said).toEqual(["lost-own"]);
  }, 60_000);
});

describe.each(ENGINES)(
  "issue 302: the phone's edges and header: %s",
  (engine) => {
    let p: Page;
    beforeAll(async () => {
      if (!browsers.size) return;
      p = await openAgent(engine, 390, 664, {
        supported: false,
        reason: "runtime",
      });
      await p.locator(`${pane()} [data-agread="why"]:not(:empty)`).waitFor();
    }, 60_000);
    afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

    it("keeps the message box one line on a terminal Den can't read", async () => {
      if (!browsers.size) return;
      const high = await p
        .locator(`${pane()} form textarea`)
        .evaluate((e) => e.getBoundingClientRect().height);
      expect(high).toBeLessThanOrEqual(56);
    }, 60_000);

    it("keeps controls off the screen's edges and shows one status dot and no colour rule", async () => {
      if (!browsers.size) return;
      const f = await p.evaluate((sel) => {
        const el = document.querySelector(sel)!;
        const box = (q: string) => el.querySelector(q)!.getBoundingClientRect();
        const bar = el.querySelector("[data-pane-bar]")!;
        return {
          input: box("form textarea").left >= 8,
          send:
            window.innerWidth - box('form button[type="submit"]').right >= 8,
          more: (() => {
            const glyph = document.createRange();
            glyph.selectNodeContents(el.querySelector('[data-act="more"]')!);
            return window.innerWidth - glyph.getBoundingClientRect().right >= 8;
          })(),
          dots: [...bar.querySelectorAll("*")].filter((d) => {
            const r = d.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.width <= 12 &&
              r.width === r.height &&
              getComputedStyle(d).borderRadius === "50%"
            );
          }).length,
          rule: getComputedStyle(bar).borderBottomWidth,
        };
      }, pane());
      expect(f).toEqual({
        input: true,
        send: true,
        more: true,
        dots: 1,
        rule: "1px",
      });
    }, 60_000);
  },
);

describe.each(ENGINES)("issue 302: connection lost: %s", (engine) => {
  let p: Page;
  const posts: string[] = [];
  beforeAll(async () => {
    if (!browsers.size) return;
    p = await openAgent(engine, 390, 664, PAGE_OF);
    await p.context().route(/\/agents\/scout\/say/, (r) => {
      posts.push("say");
      return r.fulfill({ json: { ok: true } });
    });
    await p.locator(`${pane()}[data-reading] [data-agread="said"]`).waitFor();
  }, 60_000);
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  it("keeps the words on screen and in the box, and turns Send off until Den answers", async () => {
    if (!browsers.size) return;
    const send = p.locator(`${pane()} form button[type="submit"]`);
    const box = p.locator(`${pane()} form textarea`);
    const lost = p.locator(`${pane()} [data-agread="lost"]`);
    await box.fill("still-here");
    const down = (r: Route) => r.abort();
    await p.context().route(/\/agents\/scout\/conversation/, down);
    await lost.waitFor();
    expect(await send.isDisabled()).toBe(true);
    expect(await box.inputValue()).toBe("still-here");
    expect(
      await p.locator(`${pane()} [data-agread="said"]`).count(),
    ).toBeGreaterThan(0);
    await box.press("Meta+Enter");
    await box.press("Control+Enter");
    expect(posts).toEqual([]);
    await p.context().unroute(/\/agents\/scout\/conversation/, down);
    await lost.waitFor({ state: "detached" });
    expect(await send.isDisabled()).toBe(false);
    expect(await box.inputValue()).toBe("still-here");
  }, 90_000);
});

describe.each(ENGINES)("issue 302: a folded line that is cut: %s", (engine) => {
  let p: Page;
  const hub = (id: string, text: string) => ({
    id,
    kind: "incoming",
    text,
    from: { kind: "hub" },
  });
  afterAll(() => closeBrowserSuite({ contexts: [p?.context()] }));

  it("ends in an ellipsis only when words were left out", async () => {
    if (!browsers.size) return;
    p = await openAgent(engine, 390, 664, {
      supported: true,
      older: null,
      items: [hub("0.0", "word ".repeat(30)), hub("10.0", "x".repeat(80))],
    });
    const line = (id: string) =>
      p.locator(`${pane()} details[data-id="${id}"] summary`);
    await line("10.0").waitFor();
    const cut = (await line("0.0").textContent())!;
    const whole = (await line("10.0").textContent())!;
    expect(cut.endsWith("\u2026")).toBe(true);
    expect(whole.endsWith("x".repeat(80))).toBe(true);
  }, 90_000);
});
