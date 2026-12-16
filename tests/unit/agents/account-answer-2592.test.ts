import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { listRecords } from "../../../src/shared/agents/records.js";
import * as ops from "../../../src/agents/agent-ops.js";
import {
  ACCOUNT_NUDGE,
  allowAccountPair,
} from "../../../src/agents/account-held.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { pairKey } from "../../../src/shared/agents/account-dialog.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const CLEAR = "\x1b[2J\x1b[H";
const HELD =
  CLEAR +
  "This session belongs to another account, so nothing was sent.\r\n" +
  "Send a message to choose which account to use.\r\n> ";
const CHOOSER =
  CLEAR + "FAKE account chooser\r\n> FAKE continue\r\n  FAKE stop\r\n";
const SIGN_IN =
  CLEAR +
  "Sign in to continue\r\n\r\n❯ 1. Yes, continue\r\n  2. No\r\n\r\nEnter to confirm\r\n";
const FAKE = {
  yes: /FAKE continue/,
  no: /FAKE stop/,
  title: /FAKE account chooser/,
} as never;
const FROM = "org-first";
const TO = "org-second";
const PAIR = pairKey(FROM, TO);

interface Note {
  id: string;
  read?: unknown;
  subject: string;
  actions?: Array<{ key: string; pair?: string }>;
}

function notes(r: Rig): Note[] {
  const f = path.join(r.stateDir, "notifications.json");
  if (!fs.existsSync(f)) return [];
  return (
    JSON.parse(fs.readFileSync(f, "utf-8")) as { items: Note[] }
  ).items.filter((n) => n.subject === "record:agents-account-dialog");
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
  expect(listRecords(r.stateDir)).toHaveLength(2);
  return { ptys, d: ops.resolveAgentsDeps(r.deps) };
}

const show = async (ptys: Array<{ emit(s: string): void }>, text: string) => {
  for (const p of ptys) p.emit(text);
  await settle();
};

const control = (allowed: string[]) => ({
  orgs: () => ({ from: FROM, to: TO }),
  pairs: () => ({ allowed, declined: [] as string[] }),
  chooser: FAKE,
});

describe("issue 2592: an allowed pair continues with no person's input", () => {
  it("sends the nudge, then presses continue on the chooser, for every held agent", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, HELD);
    const before = ptys.map((p) => p.writes.length);

    await ops.accountTick(d, control([PAIR]));
    expect(ptys.map((p) => p.writes.slice(before[0]))).toEqual(
      ptys.map(() => [ACCOUNT_NUDGE]),
    );

    await show(ptys, CHOOSER);
    const mid = ptys.map((p) => p.writes.length);
    await ops.accountTick(d, control([PAIR]));
    expect(ptys.map((p, i) => p.writes.slice(mid[i]))).toEqual(
      ptys.map(() => ["\r"]),
    );
    expect(notes(r)).toEqual([]);
  }, 30_000);
});

describe("issue 2592: an undecided pair is one note with one Allow", () => {
  it("the note carries the pair, nothing is typed, and Allow frees every agent", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, HELD);
    const typed = ptys.map((p) => p.writes.length);

    await ops.accountTick(d, control([]));
    await ops.accountTick(d, control([]));
    expect(ptys.map((p) => p.writes.length)).toEqual(typed);
    expect(notes(r)).toHaveLength(1);
    expect(notes(r)[0].actions).toEqual([{ key: "allow", pair: PAIR }]);

    const pairs = { allowed: [] as string[], declined: [] as string[] };
    allowAccountPair(pairs, PAIR);
    expect(pairs.allowed).toEqual([PAIR]);

    await ops.accountTick(d, control(pairs.allowed));
    expect(ptys.map((p) => p.writes.slice(typed[0]))).toEqual(
      ptys.map(() => [ACCOUNT_NUDGE]),
    );
  }, 30_000);
});

describe("issue 2592: other dialogs are never answered", () => {
  it("a sign-in dialog gets no key even when the pair is allowed", async () => {
    const r = await rig();
    const { ptys, d } = await two(r);
    await show(ptys, SIGN_IN);
    const typed = ptys.map((p) => p.writes.length);
    await ops.accountTick(d, control([PAIR]));
    expect(ptys.map((p) => p.writes.length)).toEqual(typed);
    expect(notes(r)).toEqual([]);
  }, 30_000);
});
