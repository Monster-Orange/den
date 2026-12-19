import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import * as ops from "../../../src/agents/agent-ops.js";
import {
  followLogin,
  loginFollowSettled,
} from "../../../src/agents/login-follow.js";
import { ACCOUNT_CARRY_ON } from "../../../src/agents/account-restart.js";
import { RestartQueue } from "../../../src/shared/agents/restart-queue.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { loginAccount } from "../../../src/shared/agents/login-account.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(async () => {
  await loginFollowSettled();
  await cleanupRigs();
});

const cfg = (r: Rig) => path.join(r.dir, "claude-config");
const login = (r: Rig, name: string) => {
  fs.mkdirSync(cfg(r), { recursive: true });
  fs.writeFileSync(
    path.join(cfg(r), ".claude.json"),
    JSON.stringify({
      oauthAccount: { accountUuid: name, organizationUuid: `org-${name}` },
    }),
  );
};
const hash = (r: Rig) => loginAccount(r.deps.env!)!;
const rec = (r: Rig) => readRecord(r.stateDir, "be-dev")!;

const turn = (r: Rig, stop: string) => {
  const dir = path.join(cfg(r), "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${rec(r).resumeToken}.jsonl`),
    JSON.stringify({ type: "assistant", message: { stop_reason: stop } }) +
      "\n",
  );
};

async function running(r: Rig) {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg(r) };
  login(r, "first");
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "be-dev"], r.deps),
  ).toBe(0);
  await settle();
  const pty = r.made.at(-1)!;
  const kill = pty.kill.bind(pty);
  pty.kill = (s: string) => {
    kill(s);
    setTimeout(() => pty.exit(0), 10);
  };
  r.deps.stopWaitMs = 2000;
  turn(r, "end_turn");
  return ops.resolveAgentsDeps(r.deps);
}

const said: string[] = [];
let clock = 0;
const control = () => ({
  queue: new RestartQueue({
    config: () => ({ batch: 0, gapMs: 0, loadCeiling: 0 }),
    load: () => 0,
    sleep: async () => undefined,
  }),
  audit: (s: string) => void said.push(s),
  now: () => clock,
  settleMs: 1000,
});
const tick = async (d: ReturnType<typeof ops.resolveAgentsDeps>, later = 0) => {
  clock += later;
  await followLogin(d, control());
  await loginFollowSettled();
  await settle();
};
async function changed(r: Rig, d: ReturnType<typeof ops.resolveAgentsDeps>) {
  said.length = 0;
  clock = Date.now();
  await tick(d);
  login(r, "second");
  await tick(d);
}
const patch = (r: Rig, p: object) =>
  writeRecord(r.stateDir, { ...rec(r), ...p });

describe("issue 3219: a running agent moves to the new Claude login", () => {
  it("restarts an idle agent once, keeps its conversation, logs it", async () => {
    const r = await rig();
    const d = await running(r);
    const token = rec(r).resumeToken;
    const before = r.made.length;
    await changed(r, d);
    expect(r.made).toHaveLength(before);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
    expect(rec(r).account).toBe(hash(r));
    expect(rec(r).resumeToken).toBe(token);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("be-dev");
    const outbox = fs.readFileSync(
      path.join(r.stateDir, "outbox.json"),
      "utf-8",
    );
    expect(outbox.split(ACCOUNT_CARRY_ON)).toHaveLength(2);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
  }, 60_000);

  it("waits for a busy agent to be idle", async () => {
    const r = await rig();
    const d = await running(r);
    turn(r, "tool_use");
    const before = r.made.length;
    await changed(r, d);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
    turn(r, "end_turn");
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
  }, 60_000);

  it("two changes before it goes idle mean one restart, onto the newest login", async () => {
    const r = await rig();
    const d = await running(r);
    turn(r, "tool_use");
    const before = r.made.length;
    await changed(r, d);
    await tick(d, 2000);
    login(r, "third");
    await tick(d);
    await tick(d, 2000);
    turn(r, "end_turn");
    await tick(d, 2000);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
    expect(rec(r).account).toBe(hash(r));
    expect(said).toHaveLength(1);
  }, 60_000);

  it("leaves an agent with its own sign-in alone", async () => {
    const r = await rig();
    const d = await running(r);
    patch(r, { signIn: { id: "s1", label: "own" } });
    const before = r.made.length;
    await changed(r, d);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
  }, 60_000);

  it("leaves an agent waiting on the account notice to issue 2592", async () => {
    const r = await rig();
    const d = await running(r);
    patch(r, { accountHeld: new Date().toISOString() });
    const before = r.made.length;
    await changed(r, d);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
  }, 60_000);

  it("leaves an agent issue 2592 already moved to this login", async () => {
    const r = await rig();
    const d = await running(r);
    const before = r.made.length;
    await changed(r, d);
    patch(r, { accountRestart: { to: hash(r) } });
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
  }, 60_000);

  it("an agent with no stamp counts as old only if it started before the change", async () => {
    const r = await rig();
    const d = await running(r);
    const { account: _a, ...bare } = rec(r);
    writeRecord(r.stateDir, bare);
    const before = r.made.length;
    await changed(r, d);
    patch(r, { resumedAt: new Date(clock + 500).toISOString() });
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
    patch(r, { resumedAt: new Date(clock - 60_000).toISOString() });
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
  }, 60_000);

  it("a login that switches back right away, or can't be read, changes nothing", async () => {
    const r = await rig();
    const d = await running(r);
    const { account: _a, ...bare } = rec(r);
    writeRecord(r.stateDir, bare);
    const before = r.made.length;
    await changed(r, d);
    login(r, "first");
    await tick(d, 10);
    await tick(d, 2000);
    fs.writeFileSync(path.join(cfg(r), ".claude.json"), "{");
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
    expect(said).toEqual([]);
  }, 60_000);
});
