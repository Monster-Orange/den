import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { listRecords, writeRecord } from "../../../src/shared/agents/records.js";
import * as ops from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { waitingLines } from "../../../src/doctor/waiting-lines.js";
import { screensOf } from "../../../src/notifications/stuck-dialogs.js";
import { dialogLine } from "../../../src/shared/agents/trust-prompt.js";
import { denClaude } from "../../../src/shared/agents/den-claude.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const CLEAR = "\x1b[2J\x1b[H";
const HELD =
  CLEAR +
  "This session belongs to another account, so nothing was sent.\r\n" +
  "Send a message to choose which account to use.\r\n> ";
const SIGN_IN =
  CLEAR +
  "Sign in to continue\r\n\r\n❯ 1. Yes, continue\r\n  2. No\r\n\r\nEnter to confirm\r\n";
const IDLE = CLEAR + "╭ Claude Code ╮\r\n> \r\n";

interface Note {
  id: string;
  read?: unknown;
  subject: string;
  kind: string;
  msg?: { key: string; vars?: { n?: number } };
}

function notes(r: Rig): Note[] {
  const f = path.join(r.stateDir, "notifications.json");
  if (!fs.existsSync(f)) return [];
  return (
    JSON.parse(fs.readFileSync(f, "utf-8")) as { items: Note[] }
  ).items.filter((n) => n.subject === "record:agents-account-dialog");
}

async function rows(r: Rig) {
  const c = await r.deps.connect!();
  const sessions = await c.list();
  c.close();
  return listedSessions(sessions, {
    stateDir: () => r.stateDir,
    dist: () => "acme",
    activeWorkspaces: () => ["north", "south"],
  });
}

const waitsOnAccount = async (r: Rig) =>
  (await rows(r))
    .filter((x) => x.waitingWhy === "account")
    .map((x) => x.agent)
    .sort();

async function two(r: Rig) {
  r.deps.env = {
    ...r.deps.env,
    CLAUDE_CONFIG_DIR: path.join(r.dir, "claude-config"),
  };
  const agents = [];
  for (const ws of ["north", "south"]) {
    expect(
      await cmdAgents(["start", "-w", ws, "--persona", "be-dev"], r.deps),
    ).toBe(0);
    agents.push(r.made[r.made.length - 1]);
  }
  const ids = listRecords(r.stateDir)
    .map((x) => x.id)
    .sort();
  expect(ids).toHaveLength(2);
  return { ptys: agents, ids, d: ops.resolveAgentsDeps(r.deps) };
}

const show = async (ptys: Array<{ emit(s: string): void }>, text: string) => {
  for (const p of ptys) p.emit(text);
  await settle();
};

describe("issue 2592: agents held on the other-account dialog", () => {
  it("one bell note covers every held agent, both rows say why, and no key is pressed", async () => {
    const r = await rig();
    const { ptys, ids, d } = await two(r);
    await show(ptys, HELD);
    const typed = ptys.map((p) => p.writes.length);

    expect(await ops.accountTick(d)).toEqual(ids);
    await ops.accountTick(d);

    expect(notes(r)).toHaveLength(1);
    expect(notes(r)[0]).toMatchObject({
      kind: "waiting",
      msg: { key: "bell.m.accountWaiting", vars: { n: 2 } },
    });
    expect(await waitsOnAccount(r)).toEqual(ids);
    expect(ptys.map((p) => p.writes.length)).toEqual(typed);
  }, 30_000);

  it("the count follows agents leaving, and the note goes with the last", async () => {
    const r = await rig();
    const { ptys, ids, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);

    await show([ptys[0]], IDLE);
    expect(await ops.accountTick(d)).toHaveLength(1);
    expect(notes(r)).toHaveLength(1);
    expect(notes(r)[0].msg?.vars?.n).toBe(1);

    ptys[1].exit(0);
    await settle();
    expect(await ops.accountTick(d)).toEqual([]);
    expect(notes(r)).toEqual([]);
    expect(await waitsOnAccount(r)).toEqual([]);
    expect(ids).toHaveLength(2);
  }, 30_000);

  it("a sign-in dialog is not counted and not answered", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, SIGN_IN);
    const typed = ptys.map((p) => p.writes.length);

    expect(await ops.accountTick(d)).toEqual([]);

    expect(notes(r)).toEqual([]);
    expect(ptys.map((p) => p.writes.length)).toEqual(typed);
  }, 30_000);

  it("Doctor counts them and names them", async () => {
    const r = await rig();
    const { ptys, ids, d } = await two(r);
    expect(waitingLines(r.stateDir)).toEqual([]);
    await show(ptys, HELD);
    await ops.accountTick(d);

    const text = waitingLines(r.stateDir).join("\n");
    for (const id of ids) expect(text).toContain(id);
    expect(text).toMatch(/\b2\b/);
  }, 30_000);

  it("a screen read that fails keeps the hold", async () => {
    const r = await rig();
    const { ptys, ids, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);
    const [before] = notes(r);

    const unreadable = {
      ...d,
      connectExisting: async () => {
        const c = await d.connectExisting();
        if (c) c.scrollback = () => Promise.reject(new Error("unreadable"));
        return c;
      },
    };
    expect(await ops.accountTick(unreadable)).toEqual(ids);

    expect(notes(r).map((n) => n.id)).toEqual([before.id]);
    expect(await waitsOnAccount(r)).toEqual(ids);
  }, 30_000);

  it("a note already read is not raised again when the count drops", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);
    const [before] = notes(r);
    new NotificationStore(r.stateDir).markRead({ id: before.id });

    await show([ptys[0]], IDLE);
    expect(await ops.accountTick(d)).toHaveLength(1);

    expect(notes(r).map((n) => n.id)).toEqual([before.id]);
    expect(notes(r)[0].read).toBeTruthy();
  }, 30_000);

  it("Doctor leaves out an agent stopped since the last look", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);
    const [gone, kept] = listRecords(r.stateDir);
    writeRecord(r.stateDir, { ...gone, stoppedAt: new Date().toISOString() });

    const text = waitingLines(r.stateDir).join("\n");

    expect(text).toContain(kept.id);
    expect(text).not.toContain(gone.id);
  }, 30_000);
});

describe("a screen the other-login note covers", () => {
  const LIST =
    CLEAR +
    "This session belongs to another account, so nothing was sent.\r\n" +
    "Send a message to choose which account to use.\r\n\r\n" +
    " ❯ 1. Stay\r\n   2. Switch\r\n\r\n" +
    " Enter to confirm · Esc to cancel\r\n";

  it("gets no second stuck-dialog note", async () => {
    expect(dialogLine(LIST, denClaude)).not.toBeNull();
    const [seen] = await screensOf(
      {
        list: () => Promise.resolve([{ ref: { id: "s1" } }]),
        scrollback: () => Promise.resolve(Buffer.from(LIST)),
      },
      [
        {
          id: "a1",
          workspace: "w",
          runtime: "claude",
          session: { id: "s1" } as never,
          persona: "p",
        },
      ],
      { waiting: () => undefined, turnAt: () => undefined },
    );
    expect(seen.named).toBe(true);
  });
});
