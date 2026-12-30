import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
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
import { getRuntime } from "../../../src/shared/agents/runtimes";
import { denClaude } from "../../../src/shared/agents/den-claude";
import { dialogLine } from "../../../src/shared/agents/trust-prompt";
import { Attention } from "../../../src/notifications/attention";
import {
  bellDialogMinutes,
  patchBellDialogMinutes,
  bellSettings,
} from "../../../src/notifications/bell-prefs";
import { handleNotificationRoutes } from "../../../src/notifications/notification-routes";
import { SAMPLE_MAX } from "../../../src/notifications/screen-sample";
import { REDACTED } from "../../../src/secrets/redact";
import * as denConfig from "../../../src/shared/den-config";
import type { UserConfig } from "../../../src/shared/den-config";
import {
  setPrincipal,
  type Principal,
} from "../../../src/sign-in/request-guard";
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
const QUOTED = `● The options are:\r\n> 1. keep it\r\n> 2. drop it\r\n${BOX}`;
const UNNUMBERED = `${RULE}\r\n ${TITLE}\r\n\r\n ❯ Stay\r\n   Leave\r\n`;
const NO_LIST = `${RULE}\r\n ${TITLE}\r\n Press Enter to confirm · Esc to cancel\r\n`;
const ONE_LINE = `❯ npm test\r\n\r\nok\r\n`;
const SECRET = `ghp_${"a".repeat(36)}`;
const LEAKY = `${"x".repeat(9000)}\r\ntoken=hunter2hunter2 ${SECRET}\r\n${SWITCH}`;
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
      "│   2. No  │",
      "╰──────────╯",
    ].join("\r\n");
    expect(dialogLine(boxed, denClaude)).toBe(BOXED);
  });

  it("matches the choice list's shape, numbered or not", () => {
    expect(dialogLine(UNNUMBERED, denClaude)).toBe(TITLE);
    for (const s of [NO_LIST, ONE_LINE])
      expect(dialogLine(s, denClaude)).toBeNull();
  });

  it("is null at an idle prompt, a quoted list above it, or at work", () => {
    for (const s of [IDLE, QUOTED, WORKING, ""])
      expect(dialogLine(s, denClaude)).toBeNull();
  });
});

const ECHOED = [
  "› 1. fix the login bug",
  "",
  "• Fixed it in login.ts.",
  "",
  "› ",
].join("\r\n");
const MENTIONED = [
  "• Run the installer, then press Enter to continue when it asks.",
  "",
  "› ",
].join("\r\n");

describe("issue 2458: a runtime with no known input box", () => {
  for (const id of ["codex", "gemini", "grok", "antigravity"])
    for (const [probe, text] of [
      ["A", ECHOED],
      ["B", MENTIONED],
    ])
      it(`${id}: probe ${probe} raises nothing`, () => {
        const rt = getRuntime(id);
        expect(rt?.id).toBe(id);
        expect(dialogLine(text, rt)).toBeNull();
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
        vars: { name: "BUILDER", line: expect.stringContaining(TITLE) },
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

describe("issue 2458: the saved screen", () => {
  it("is redacted, capped and never logged", async () => {
    const logged = (["log", "warn", "error", "info", "debug"] as const).map(
      (k) => jest.spyOn(console, k),
    );
    const { rows, after } = mk();
    seen = [screen("builder", LEAKY)];
    await after(0);
    await after(6);
    const saved = rows()[0].links?.[0].screen ?? "";
    expect(saved).toContain(TITLE);
    expect(saved).toContain(REDACTED);
    expect(saved).not.toContain(SECRET);
    expect(saved).not.toContain("hunter2");
    expect(saved.length).toBeLessThanOrEqual(SAMPLE_MAX);
    for (const spy of logged) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it("goes to the person and never to an agent", async () => {
    const { store, after } = mk();
    seen = [screen("builder", SWITCH)];
    await after(0);
    await after(6);
    const read = async (who: Principal) => {
      const r = Object.assign(new PassThrough(), {
        method: "GET",
        url: "/api/notifications",
        headers: {},
      }) as unknown as IncomingMessage;
      setPrincipal(r, who);
      let body = "";
      const res = {
        setHeader: () => undefined,
        writeHead: () => res,
        end: (b?: string) => {
          body = b ?? "";
        },
      } as unknown as ServerResponse;
      await handleNotificationRoutes(r, res, "/api/notifications", {
        store,
        attention: new Attention({
          store,
          outputMark: async () => null,
          nameOf: (id: string) => id,
        } as ConstructorParameters<typeof Attention>[0]),
      } as Parameters<typeof handleNotificationRoutes>[3]);
      return body;
    };
    const person = await read({ kind: "person", actor: "person:p" });
    const agent = await read({
      kind: "agent",
      actor: "agent:other",
      workspace: "north",
      grants: [],
      session: { name: "s" },
    });
    expect(person).toContain('"screen"');
    expect(agent).toContain(STUCK_SUBJECT);
    expect(agent).not.toContain('"screen"');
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

  it("is a Setting the person saves", () => {
    const user = {} as UserConfig;
    expect(patchBellDialogMinutes(user, 9).ok).toBe(true);
    expect(bellDialogMinutes({}, user)).toBe(9);
    expect(patchBellDialogMinutes(user, 0).ok).toBe(false);
    expect(patchBellDialogMinutes(user, null).ok).toBe(true);
    expect(bellDialogMinutes({}, user)).toBe(5);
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

  it("shows a saved screen closed, and a click in it opens no link", async () => {
    const { agentLinks } =
      await import("../../../src/ui/server/public/bell-links.js");
    const html = agentLinks(
      { links: [{ href: "/a", label: "A", screen: "<b>" }] },
      (s: string) => s.replace(/</g, "&lt;"),
    );
    expect(html).toContain('<details class="den-bell-one" data-bell="screen">');
    expect(html).toContain("&lt;b>");
    expect(html).not.toContain("open-one");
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

describe("issue 2458: an invalid den.yml", () => {
  it.each([
    [{}, 5],
    [{ notifications: { dialog_minutes: 9 } }, 9],
  ])("leaves the bell settings readable", (user, minutes) => {
    const spy = jest
      .spyOn(denConfig, "readDenConfig")
      .mockImplementation(() => {
        throw new Error("invalid");
      });
    try {
      expect(bellSettings(user as UserConfig).bell_dialog_minutes).toBe(
        minutes,
      );
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
