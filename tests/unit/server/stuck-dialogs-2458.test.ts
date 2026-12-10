import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import {
  NotificationStore,
  readNotificationConfig,
} from "../../../src/notifications/notifications";
import {
  screensOf,
  STUCK_SUBJECT,
  StuckDialogs,
  type ScreenSeen,
} from "../../../src/notifications/stuck-dialogs";
import { denClaude } from "../../../src/shared/agents/den-claude";
import { dialogLine } from "../../../src/shared/agents/trust-prompt";
import type { AgentRecord } from "../../../src/shared/agents/records";
import { agentPagePath } from "../../../src/shared/agent-links";
import { enCatalog, langCatalog } from "./helpers/en-catalog.js";

const TITLE = "Your account changed";
const BOXED = "Pick one";
const RULE = "─".repeat(40);
const BOX = `${RULE}\r\n❯ \r\n${RULE}\r\n  ? for shortcuts\r\n`;
const SWITCH = [
  "● Reading the issue",
  RULE,
  ` ${TITLE}`,
  " Choose how to go on with this session.",
  "",
  " ❯ 1. Switch to the new account",
  "   2. Sign out",
  "",
  " Enter to confirm · Esc to cancel",
  "",
].join("\r\n");
const IDLE = `● Done.\r\n${BOX}`;
const QUOTED = `● The options are:\r\n> 1. keep it\r\n  Enter to confirm\r\n${BOX}`;
const WORKING = `● Running tests\r\n✻ Working… (12s · esc to interrupt)\r\n${BOX}`;

const MIN = 60_000;
let dir = "";
let clock = 0;
let seen: ScreenSeen[] | null = [];

const screen = (
  agent: string,
  text: string,
  more: Partial<ScreenSeen> = {},
): ScreenSeen => ({
  agent,
  workspace: "north",
  name: agent.toUpperCase(),
  screen: text,
  rt: denClaude,
  ...more,
});

function mk() {
  const store = new NotificationStore(dir, () => new Date(clock));
  const watch = new StuckDialogs({
    store,
    now: () => clock,
    minutes: () => 5,
    screens: async () => seen,
  });
  const rows = () => store.list().filter((n) => n.subject === STUCK_SUBJECT);
  const after = async (minutes: number) => {
    clock += minutes * MIN;
    await watch.check();
  };
  return { store, watch, rows, after };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2458-"));
  clock = Date.parse("2026-12-10T08:00:00Z");
  seen = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("issue 2458: the dialog on a screen", () => {
  it("gives the dialog's first line", () => {
    expect(dialogLine(SWITCH, denClaude)).toBe(TITLE);
  });

  it("reads a boxed dialog without its border", () => {
    const boxed = [
      "╭──────────╮",
      `│ ${BOXED} │`,
      "│ ❯ 1. Yes │",
      "╰──────────╯",
    ].join("\r\n");
    expect(dialogLine(boxed, undefined)).toBe(BOXED);
  });

  it("is null at an idle prompt, a quoted list above it, or at work", () => {
    for (const s of [IDLE, QUOTED, WORKING, ""])
      expect(dialogLine(s, denClaude)).toBeNull();
  });
});

describe("issue 2458: one stuck agent", () => {
  it("raises one entry with the first line and its terminal's link after N minutes", async () => {
    const { rows, after } = mk();
    seen = [screen("builder", SWITCH)];
    await after(0);
    await after(4);
    expect(rows()).toHaveLength(0);
    await after(1);
    await after(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      kind: "waiting",
      scope: "workspace/north",
      link: agentPagePath("north", "builder"),
      msg: {
        key: "bell.m.stuckDialog",
        vars: { name: "BUILDER", line: TITLE },
      },
    });
  });

  it("starts the clock again when the agent has taken a turn", async () => {
    const { rows, after } = mk();
    seen = [screen("builder", SWITCH)];
    await after(0);
    await after(4);
    seen = [screen("builder", SWITCH, { turnAt: clock })];
    await after(2);
    expect(rows()).toHaveLength(0);
    await after(5);
    expect(rows()).toHaveLength(1);
  });
});

describe("issue 2458: several stuck agents", () => {
  it("make one entry that lists them all, each with its link", async () => {
    const { rows, after } = mk();
    seen = [screen("builder", SWITCH), screen("reviewer", SWITCH)];
    await after(0);
    await after(6);
    await after(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0].msg).toEqual({
      key: "bell.m.stuckDialogs",
      vars: { n: 2 },
    });
    expect(rows()[0].links?.map((l) => l.href)).toEqual([
      agentPagePath("north", "builder"),
      agentPagePath("north", "reviewer"),
    ]);
  });

  it("stays read when one of them is answered", async () => {
    const { store, rows, after } = mk();
    seen = [screen("builder", SWITCH), screen("reviewer", SWITCH)];
    await after(0);
    await after(6);
    store.markRead({ id: rows()[0].id });
    seen = [screen("builder", SWITCH), screen("reviewer", IDLE)];
    await after(1);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      read: true,
      msg: { key: "bell.m.stuckDialog" },
    });
  });
});

describe("issue 2458: the entry clears", () => {
  async function two() {
    const m = mk();
    seen = [screen("builder", SWITCH), screen("reviewer", SWITCH)];
    await m.after(0);
    await m.after(6);
    return m;
  }

  it("when the prompts are answered", async () => {
    const { rows, after } = await two();
    seen = [screen("builder", IDLE), screen("reviewer", WORKING)];
    await after(1);
    expect(rows()).toHaveLength(0);
  });

  it("when the agents stop", async () => {
    const { rows, after } = await two();
    seen = [];
    await after(1);
    expect(rows()).toHaveLength(0);
  });

  it("not when the terminals can't be read", async () => {
    const { rows, after } = await two();
    seen = null;
    await after(1);
    expect(rows()).toHaveLength(1);
  });

  it("keeps the entry across a restart while the dialog is still up", async () => {
    await two();
    const again = mk();
    await again.after(0);
    expect(again.rows()).toHaveLength(1);
    seen = [screen("builder", IDLE), screen("reviewer", IDLE)];
    await again.after(1);
    expect(again.rows()).toHaveLength(0);
  });
});

describe("issue 2458: after the person clears the entry", () => {
  it("comes back only for a newly stuck agent", async () => {
    const { store, rows, after } = mk();
    seen = [screen("builder", SWITCH)];
    await after(0);
    await after(6);
    store.remove((n) => n.subject === STUCK_SUBJECT);
    await after(1);
    expect(rows()).toHaveLength(0);
    seen = [screen("builder", SWITCH), screen("reviewer", SWITCH)];
    await after(1);
    await after(6);
    expect(rows()).toHaveLength(1);
  });
});

describe("issue 2458: nothing is raised", () => {
  it("for agents working, or idle with no prompt", async () => {
    const { store, after } = mk();
    seen = [screen("a", WORKING), screen("b", IDLE), screen("c", QUOTED)];
    await after(0);
    await after(60);
    expect(store.list()).toHaveLength(0);
  });

  it("for a dialog the bell already names", async () => {
    const { store, after } = mk();
    seen = [screen("a", SWITCH, { named: true })];
    await after(0);
    await after(60);
    expect(store.list()).toHaveLength(0);
  });
});

describe("issue 2458: which screens are read", () => {
  const record = (id: string, more: Record<string, unknown> = {}) =>
    ({
      id,
      workspace: "north",
      runtime: "den-claude",
      persona: id,
      session: { id: `s-${id}` },
      ...more,
    }) as unknown as AgentRecord;
  const permission = `Do you want to run this?\r\n ❯ 1. Yes\r\n   2. No\r\n`;

  it("reads live agents and marks the dialogs the bell already names", async () => {
    const screens: Record<string, string> = {
      "s-live": SWITCH,
      "s-perm": permission,
      "s-account": SWITCH,
      "s-ask": SWITCH,
    };
    const out = await screensOf(
      {
        list: async () =>
          Object.keys(screens)
            .concat("s-gone")
            .map((id) => ({ ref: { id }, exited: id === "s-gone" })),
        scrollback: async (id: string) => Buffer.from(screens[id]),
      },
      [
        record("live"),
        record("perm"),
        record("account"),
        record("ask"),
        record("gone"),
        record("stopped", { stoppedAt: "2026-12-10T00:00:00Z" }),
      ],
      {
        waiting: (id) =>
          id === "perm" || id === "account"
            ? "permission"
            : id === "ask"
              ? "ask-dialog"
              : undefined,
        turnAt: () => undefined,
      },
    );
    expect(out.map((s) => [s.agent, !!s.named])).toEqual([
      ["live", false],
      ["perm", true],
      ["account", false],
      ["ask", true],
    ]);
  });
});

describe("issue 2458: the setting and the words", () => {
  it("notifications.dialog_minutes defaults to 5 and takes the person's", () => {
    expect(readNotificationConfig({}, {}).dialogMinutes).toBe(5);
    expect(
      readNotificationConfig({}, { notifications: { dialog_minutes: 12 } })
        .dialogMinutes,
    ).toBe(12);
    expect(() =>
      readNotificationConfig({}, { notifications: { dialog_minutes: 0 } }),
    ).toThrow();
  });

  it("both rows have words in en, es and ja", () => {
    for (const lang of ["en", "es", "ja"] as const) {
      const c = lang === "en" ? enCatalog() : langCatalog(lang);
      expect(c["bell.m.stuckDialog"]).toEqual(expect.any(String));
      expect(c["bell.m.stuckDialogs"]).toEqual(expect.any(String));
    }
  });
});

describe("issue 2458: the bell row", () => {
  const g = globalThis as unknown as { window?: unknown };
  const had = g.window;
  beforeAll(() => {
    g.window = { denShell: { t: (k: string) => `[${k}]` } };
  });
  afterAll(() => {
    g.window = had;
  });

  it("links every listed agent's terminal", async () => {
    const { bellPanel } = await import("../../../src/ui/server/public/bell.js");
    const hrefs = [
      agentPagePath("north", "builder"),
      agentPagePath("north", "reviewer"),
    ];
    const item = {
      id: "x",
      kind: "waiting",
      subject: STUCK_SUBJECT,
      scope: "workspace/north",
      text: "t",
      link: hrefs[0],
      links: hrefs.map((href) => ({ href, label: href })),
      at: new Date().toISOString(),
      read: false,
    };
    const p = bellPanel({
      groups: [
        {
          scope: item.scope,
          subjects: [{ subject: item.subject, items: [item] }],
        },
      ],
      unread: 1,
    });
    for (const href of hrefs)
      expect((p as { sections: { needs: string } }).sections.needs).toContain(
        `data-bell="open-one" href="${href.replace(/&/g, "&amp;")}"`,
      );
  });
});
