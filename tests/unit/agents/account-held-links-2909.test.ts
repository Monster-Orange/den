import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { listRecords } from "../../../src/shared/agents/records.js";
import * as ops from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  isNeedsYouRow,
  listedSessions,
} from "../../../src/sessions/session-routes.js";
import { agentPagePath } from "../../../src/shared/agent-links.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const CLEAR = "\x1b[2J\x1b[H";
const HELD =
  CLEAR +
  "This session belongs to another account, so nothing was sent.\r\n" +
  "Send a message to choose which account to use.\r\n> ";
const IDLE = CLEAR + "╭ Claude Code ╮\r\n> \r\n";
const SUBJECT = "record:agents-account-dialog";

interface Note {
  subject: string;
  link?: string;
  links?: { href: string; label: string }[];
}

function note(r: Rig): Note | undefined {
  const f = path.join(r.stateDir, "notifications.json");
  if (!fs.existsSync(f)) return undefined;
  return (
    JSON.parse(fs.readFileSync(f, "utf-8")) as { items: Note[] }
  ).items.find((n) => n.subject === SUBJECT);
}

async function two(r: Rig) {
  r.deps.env = {
    ...r.deps.env,
    CLAUDE_CONFIG_DIR: path.join(r.dir, "claude-config"),
  };
  const ptys = [];
  for (const ws of ["north", "south"]) {
    expect(
      await cmdAgents(["start", "-w", ws, "--persona", "be-dev"], r.deps),
    ).toBe(0);
    ptys.push(r.made[r.made.length - 1]);
  }
  const recs = listRecords(r.stateDir).sort((a, b) => a.id.localeCompare(b.id));
  return { ptys, recs, d: ops.resolveAgentsDeps(r.deps) };
}

const show = async (ptys: Array<{ emit(s: string): void }>, text: string) => {
  for (const p of ptys) p.emit(text);
  await settle();
};

describe("issue 2909: the account warning names each held agent", () => {
  it("links every held agent's own page, in a stable order", async () => {
    const r = await rig();
    const { ptys, recs, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);

    const want = recs.map((x) => agentPagePath(x.workspace, x.id)).sort();
    const got = note(r)?.links?.map((l) => l.href) ?? [];
    expect([...got].sort()).toEqual(want);
    expect(note(r)?.link).toBe(got[0]);
    for (const l of note(r)?.links ?? [])
      expect(l.label.length).toBeGreaterThan(0);
  }, 30_000);

  it("drops an agent's link when it leaves, keeping the others", async () => {
    const r = await rig();
    const { ptys, recs, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);
    await show([ptys[0]], IDLE);
    await ops.accountTick(d);

    const rest = listRecords(r.stateDir).filter((x) => x.accountHeld);
    expect(rest).toHaveLength(1);
    expect(note(r)?.links?.map((l) => l.href)).toEqual([
      agentPagePath(rest[0].workspace, rest[0].id),
    ]);
    expect(recs).toHaveLength(2);
  }, 30_000);

  it("counts a held agent in the needs-you total", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, HELD);
    await ops.accountTick(d);
    const c = await r.deps.connect!();
    const sessions = await c.list();
    c.close();
    const rows = listedSessions(sessions, {
      stateDir: () => r.stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north", "south"],
    });
    expect(rows.filter((x) => isNeedsYouRow(x))).toHaveLength(2);
  }, 30_000);
});
