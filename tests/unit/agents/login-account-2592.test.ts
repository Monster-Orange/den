import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as ops from "../../../src/agents/agent-ops.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import {
  restartMany,
  restartStateOf,
  type RestartOutcome,
} from "../../../src/agents/restart-many.js";
import { onOtherAccount } from "../../../src/shared/agents/login-account.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { toolsStale } from "../../../src/ui/server/public/agent-groups.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

type Messages = Record<string, Record<string, string>>;

async function messages(lang: string): Promise<Record<string, string>> {
  const g = globalThis as { window?: { denMessages?: Messages } };
  g.window ??= {};
  await import(`../../../src/ui/server/public/i18n/${lang}.js`);
  const all = g.window.denMessages![lang]!;
  delete g.window;
  return all;
}

const UUID = "11111111-aaaa-bbbb-cccc-000000000001";
const UUID_2 = "22222222-aaaa-bbbb-cccc-000000000002";
const EMAIL = "someone@example.test";

const config = (r: Rig) => path.join(r.dir, "claude-config");
const login = (r: Rig, uuid: string) => {
  fs.mkdirSync(config(r), { recursive: true });
  fs.writeFileSync(
    path.join(config(r), ".claude.json"),
    JSON.stringify({
      oauthAccount: {
        accountUuid: uuid,
        organizationUuid: `org-${uuid}`,
        emailAddress: EMAIL,
      },
    }),
  );
};

async function started(r: Rig) {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: config(r) };
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "be-dev"], r.deps),
  ).toBe(0);
  await settle();
  for (const pty of r.made) {
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  }
  r.deps.stopWaitMs = 2000;
  return ops.resolveAgentsDeps(r.deps);
}

function idleTurn(r: Rig, stop = "end_turn"): void {
  const dir = path.join(config(r), "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${rec(r).resumeToken}.jsonl`),
    `${JSON.stringify({
      type: "assistant",
      message: {
        stop_reason: stop,
        content: [{ type: "text", text: "ok" }],
      },
    })}\n`,
  );
}

const rec = (r: Rig) => readRecord(r.stateDir, "be-dev")!;
const patch = (r: Rig, change: Record<string, unknown>) =>
  writeRecord(r.stateDir, { ...rec(r), ...change });
const listed = async (d: ops.AgentsResolved) =>
  (await ops.staleAgents(d)).map((a) => ({ id: a.id, ...a.stale }));

describe("issue 2592 stopgap: agents started on another Claude account count as needing a restart", () => {
  it("records a hash of the account at start, never the uuid or the email", async () => {
    const r = await rig();
    login(r, UUID);
    await started(r);
    expect(rec(r).account).toMatch(/^[0-9a-f]{16}$/);
    const stored = JSON.stringify(rec(r));
    expect(stored).not.toContain(UUID);
    expect(stored).not.toContain(EMAIL);
  });

  it("the same account is not counted; another account is, with its reason", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    expect(await listed(d)).toEqual([]);
    login(r, UUID_2);
    expect(await listed(d)).toEqual([
      { id: "be-dev", adds: [], drops: [], account: true },
    ]);
  });

  it("an unrecorded session counts only when Den sees the notice on it", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { account: undefined });
    login(r, UUID_2);
    expect(await listed(d)).toEqual([]);
    patch(r, { accountHeld: new Date().toISOString() });
    expect((await listed(d))[0]).toMatchObject({ account: true });
  });

  it("a session recorded on the current account is not counted, notice or not", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { accountHeld: new Date().toISOString() });
    expect(await listed(d)).toEqual([]);
  });

  it("nobody is counted when the current account can't be read", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { accountHeld: new Date().toISOString() });
    fs.writeFileSync(path.join(config(r), ".claude.json"), "{not json");
    expect(await listed(d)).toEqual([]);
  });

  it("an agent with both reasons is listed once", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { denVersion: "0.0.1" });
    login(r, UUID_2);
    const rows = await listed(d);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ account: true });
  });

  it("a new session on the current account clears it", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    idleTurn(r);
    login(r, UUID_2);
    expect(await listed(d)).toHaveLength(1);
    expect(await cmdAgents(["stop", "be-dev"], r.deps)).toBe(0);
    await settle();
    expect(await cmdAgents(["resume", "be-dev"], r.deps)).toBe(0);
    await settle();
    expect(await listed(d)).toEqual([]);
  });

  it("the row and the bar: its own reason, in every language", async () => {
    const row = { kind: "agent", state: "running" };
    expect(toolsStale({ ...row, mcpStale: { account: true } })).toBe("account");
    expect(toolsStale(row)).toBeNull();
    for (const lang of ["en", "es", "ja"]) {
      const dict = await messages(lang);
      expect(dict["ag.mcp.account"]).toBeTruthy();
      expect(dict["ag.mcp.accountTip"]).toBeTruthy();
    }
  });
});

describe("issue 2592 stopgap: only sessions that use the Claude sign-in", () => {
  it("another runtime, or a sign-in of its own, is never counted", () => {
    const base = { account: "a".repeat(16), runtime: "claude" };
    expect(onOtherAccount(base, "b".repeat(16))).toBe(true);
    for (const runtime of ["codex", "gemini", "grok"])
      expect(onOtherAccount({ ...base, runtime }, "b".repeat(16))).toBe(false);
    expect(
      onOtherAccount(
        { ...base, signIn: { id: "k", label: "k" } },
        "b".repeat(16),
      ),
    ).toBe(false);
    expect(onOtherAccount(base, null)).toBe(false);
  });

  it("an agent held on the notice restarts now, though its turn can't be read", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { accountHeld: new Date().toISOString() });
    expect((await restartStateOf(d, "be-dev", "north")).state).toBe("now");
  });
});

describe("issue 2592 stopgap: Restart all really restarts a held agent", () => {
  it("a held agent is restarted on the current account and drops off the list", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    const before = rec(r).session!.id;
    idleTurn(r, "stop_sequence");
    login(r, UUID_2);
    patch(r, { accountHeld: new Date().toISOString() });
    const done = new Promise<RestartOutcome>((resolve) => {
      void restartMany(d, [{ id: "be-dev", workspace: "north" }], {
        pollMs: 20,
        maxMs: 3000,
        onDone: resolve,
      });
    });
    expect(await done).toMatchObject({ id: "be-dev", outcome: "restarted" });
    await settle();
    expect(rec(r).session!.id).not.toBe(before);
    expect(await listed(d)).toEqual([]);
  }, 30_000);
});

describe("issue 2592 stopgap: a working agent is not cut off", () => {
  it.each([
    ["mid-turn", false],
    ["mid-turn with a stale notice mark", true],
  ])("on another account and %s, its restart waits", async (_n, held) => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    login(r, UUID_2);
    if (held) patch(r, { accountHeld: new Date().toISOString() });
    const dir = path.join(config(r), "projects", "p");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${rec(r).resumeToken}.jsonl`),
      `${JSON.stringify({
        type: "assistant",
        message: {
          stop_reason: "tool_use",
          content: [{ type: "text", text: "ok" }],
        },
      })}\n`,
    );
    expect((await restartStateOf(d, "be-dev", "north")).state).toBe("turn");
  });
});

const HELD =
  "\x1b[2J\x1b[HThis session belongs to another account, so nothing was sent.\r\n" +
  "Send a message to choose which account to use.\r\n> ";

const accountNotes = (r: Rig) => {
  const f = path.join(r.stateDir, "notifications.json");
  if (!fs.existsSync(f)) return [];
  const { items } = JSON.parse(fs.readFileSync(f, "utf-8")) as {
    items: { subject: string }[];
  };
  return items.filter((n) => n.subject === "record:agents-account-dialog");
};

describe("issue 2592 stopgap: the Agents page and the bell", () => {
  it("the Agents page's list (/api/sessions) gives the account reason", async () => {
    const r = await rig();
    login(r, UUID);
    await started(r);
    login(r, UUID_2);
    const c = await r.deps.connect!();
    const sessions = await c.list();
    c.close();
    const d = {
      stateDir: () => r.stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north"],
      env: r.deps.env!,
    };
    const row = listedSessions(sessions, d, undefined, null).find(
      (x) => x.agent === "be-dev",
    )!;
    expect(toolsStale(row)).toBe("account");
  });

  it("the bell note about held agents goes once the restarted agent is free", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    idleTurn(r, "stop_sequence");
    r.made.at(-1)!.emit(HELD);
    await settle();
    await ops.accountTick(d);
    expect(accountNotes(r)).toHaveLength(1);
    login(r, UUID_2);
    expect(await cmdAgents(["stop", "be-dev"], r.deps)).toBe(0);
    await settle();
    expect(await cmdAgents(["resume", "be-dev"], r.deps)).toBe(0);
    await settle();
    await ops.accountTick(d);
    expect(accountNotes(r)).toEqual([]);
    expect(await listed(d)).toEqual([]);
  });
});
