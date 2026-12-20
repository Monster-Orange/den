import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  listRecords,
  readRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import * as ops from "../../../src/agents/agent-ops.js";
import {
  followLogin,
  loginFollowSettled,
} from "../../../src/agents/login-follow.js";
import { ACCOUNT_CARRY_ON } from "../../../src/agents/account-restart.js";
import { RestartQueue } from "../../../src/shared/agents/restart-queue.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { loginAccount } from "../../../src/shared/agents/login-account.js";
import { ACCOUNT_SUBJECT } from "../../../src/agents/account-held.js";
import { pairKey } from "../../../src/shared/agents/account-dialog.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  clearDraft,
  noteInput,
} from "../../../src/shared/agents/draft-input.js";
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

const turn = (r: Rig, stop: string, more: object = {}) => {
  const dir = path.join(cfg(r), "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${rec(r).resumeToken}.jsonl`),
    JSON.stringify({
      type: "assistant",
      message: { stop_reason: stop },
      ...more,
    }) + "\n",
  );
};

async function running(r: Rig) {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg(r) };
  const hashes = ["second", "third", "first"].map((name) => {
    login(r, name);
    return hash(r);
  });
  const [second, third, first] = hashes as [string, string, string];
  allowed = [pairKey(first, second), pairKey(first, third)];
  declined = [];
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
let allowed: string[] = [];
let declined: string[] = [];
const carried = (r: Rig) => {
  const file = path.join(r.stateDir, "outbox.json");
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, "utf-8").split(ACCOUNT_CARRY_ON).length - 1;
};
const PAIR_NOTE = `${ACCOUNT_SUBJECT}-`;
const pairNotes = (r: Rig) =>
  new NotificationStore(r.stateDir)
    .list()
    .filter((n) => n.subject.startsWith(PAIR_NOTE));
const control = () => ({
  pairs: () => allowed,
  declined: () => declined,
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
    expect(carried(r)).toBe(0);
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

  it("an agent with no login stamp stays", async () => {
    const r = await rig();
    const d = await running(r);
    const { account: _a, ...bare } = rec(r);
    writeRecord(r.stateDir, bare);
    const before = r.made.length;
    await changed(r, d);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before);
  }, 60_000);

  it("a login that switches back right away, or can't be read, changes nothing", async () => {
    const r = await rig();
    const d = await running(r);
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

  it("tells an agent to carry on only when its last turn was cut off", async () => {
    const r = await rig();
    const d = await running(r);
    turn(r, "stop_sequence", { isApiErrorMessage: true, error: "rate_limit" });
    const before = r.made.length;
    await changed(r, d);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
    expect(carried(r)).toBe(1);
  }, 60_000);

  it("an undecided pair: agents stay, one note counts them, Allow moves them", async () => {
    const r = await rig();
    const d = await running(r);
    const pair = allowed[0]!;
    allowed = [];
    const before = r.made.length;
    await changed(r, d);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toEqual([]);
    await tick(d, 2000);
    await ops.accountTick(d, control());
    await ops.accountTick(d, control());
    expect(r.made).toHaveLength(before);
    expect(pairNotes(r)).toHaveLength(1);
    expect(pairNotes(r)[0]!.msg?.vars?.n).toBe(1);
    allowed = [pair];
    await tick(d, 2000);
    await ops.accountTick(d, control());
    expect(r.made).toHaveLength(before + 1);
    expect(pairNotes(r)).toEqual([]);
  }, 60_000);

  it("a note the person cleared is not asked again", async () => {
    const r = await rig();
    const d = await running(r);
    allowed = [];
    await changed(r, d);
    await tick(d, 2000);
    await ops.accountTick(d, control());
    const store = new NotificationStore(r.stateDir);
    expect(store.remove((n) => n.subject.startsWith(PAIR_NOTE))).toBe(1);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toEqual([]);
  }, 60_000);

  it.each([
    ["declined", false],
    ["both allowed and declined", true],
  ])(
    "leaves an agent on a pair that is %s",
    async (_name, both) => {
      const r = await rig();
      const d = await running(r);
      declined = [...allowed];
      if (!both) allowed = [];
      const before = r.made.length;
      await changed(r, d);
      await tick(d, 2000);
      expect(r.made).toHaveLength(before);
    },
    60_000,
  );

  it("a pair declined while the restart is queued stays", async () => {
    const r = await rig();
    const d = await running(r);
    const before = r.made.length;
    await changed(r, d);
    clock += 2000;
    await followLogin(d, {
      ...control(),
      queue: {
        add: async (job) => {
          declined = [...allowed];
          return job.run();
        },
      } as Pick<RestartQueue, "add">,
    });
    await loginFollowSettled();
    expect(r.made).toHaveLength(before);
  }, 60_000);

  it("tries a failed restart again, and gives up after three", async () => {
    const r = await rig();
    const d = await running(r);
    let broken = true;
    let failures = 0;
    const flaky: typeof d = {
      ...d,
      connect: async () => {
        if (broken && (rec(r).loginTries?.n ?? 0) > failures) {
          failures++;
          throw new Error("host gone");
        }
        return d.connect();
      },
    };
    const before = r.made.length;
    await changed(r, flaky);
    await tick(flaky, 2000);
    expect(failures).toBe(1);
    await tick(flaky, 2000);
    await tick(flaky, 2000);
    await tick(flaky, 2000);
    expect(failures).toBe(3);
    broken = false;
    await tick(flaky, 2000);
    expect(r.made).toHaveLength(before);
    login(r, "third");
    await tick(flaky);
    await tick(flaky, 2000);
    expect(r.made).toHaveLength(before + 1);
  }, 60_000);

  it("a Stop that lands while the restart is queued stays a Stop", async () => {
    const r = await rig();
    const d = await running(r);
    const stoppedAt = new Date().toISOString();
    let inJob = false;
    const stopping: typeof d = {
      ...d,
      connectExisting: async () => {
        if (inJob) patch(r, { stoppedAt });
        return d.connectExisting();
      },
    };
    const before = r.made.length;
    await changed(r, d);
    clock += 2000;
    await followLogin(stopping, {
      ...control(),
      queue: {
        add: async (job) => {
          inJob = true;
          return job.run();
        },
      } as Pick<RestartQueue, "add">,
    });
    await loginFollowSettled();
    expect(rec(r).stoppedAt).toBe(stoppedAt);
    expect(r.made).toHaveLength(before);
  }, 60_000);

  it("waits while a person has half-typed text in the terminal", async () => {
    const r = await rig();
    const d = await running(r);
    const sid = rec(r).session.id;
    noteInput(sid, Buffer.from("half a thought"));
    const before = r.made.length;
    try {
      await changed(r, d);
      await tick(d, 2000);
      expect(r.made).toHaveLength(before);
    } finally {
      clearDraft(sid);
    }
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
  }, 60_000);

  it.each([
    ["at its prompt", "You've hit your limit · resets 3pm\r\n\r\n> ", 1],
    [
      "on a menu",
      "You've hit your limit · resets 3pm\r\n\r\nWhat do you want to do?\r\n\r\n❯ 1. Stop and wait for limit to reset\r\n  2. Add funds\r\n\r\nEnter to confirm · Esc to cancel\r\n",
      0,
    ],
  ])(
    "an agent waiting at a usage limit %s",
    async (_name, screen, moved) => {
      const r = await rig();
      const d = await running(r);
      turn(r, "stop_sequence", {
        isApiErrorMessage: true,
        error: "rate_limit",
      });
      r.made.at(-1)!.emit(`\x1b[2J\x1b[H${screen}`);
      await settle();
      const before = r.made.length;
      await changed(r, d);
      await tick(d, 2000);
      expect(r.made).toHaveLength(before + moved);
      expect(carried(r)).toBe(moved);
    },
    60_000,
  );

  async function mixed(r: Rig) {
    const d = await running(r);
    expect(
      await cmdAgents(["start", "-w", "south", "--persona", "be-dev"], r.deps),
    ).toBe(0);
    await settle();
    const other = listRecords(r.stateDir).find((x) => x.id !== "be-dev")!;
    const pty = r.made.at(-1)!;
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
    fs.writeFileSync(
      path.join(cfg(r), "projects", "p", `${other.resumeToken}.jsonl`),
      JSON.stringify({
        type: "assistant",
        message: { stop_reason: "end_turn" },
      }) + "\n",
    );
    const pair = allowed[0]!;
    allowed = [];
    said.length = 0;
    clock = Date.now();
    await tick(d);
    login(r, "second");
    r.made
      .at(-2)!
      .emit(
        "\x1b[2J\x1b[HThis session belongs to another account, so nothing was sent.\r\nSend a message to choose which account to use.\r\n> ",
      );
    await settle();
    await tick(d);
    await tick(d, 2000);
    return { d, pair, other: other.id };
  }
  const linked = (r: Rig) =>
    new NotificationStore(r.stateDir)
      .list()
      .filter((n) => n.subject.startsWith(ACCOUNT_SUBJECT))
      .map((n) => (n.links ?? []).map((l) => l.href));

  it("one note counts a stopped and a running agent, and one Allow moves each once", async () => {
    const r = await rig();
    const { d, pair } = await mixed(r);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
    expect(pairNotes(r)[0]!.msg?.vars?.n).toBe(2);
    expect(new Set(linked(r).flat()).size).toBe(2);
    const before = r.made.length;
    allowed = [pair];
    await ops.accountTick(d, control());
    await ops.accountRestartsSettled();
    await tick(d, 2000);
    await ops.accountTick(d, control());
    await ops.accountRestartsSettled();
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 2);
  }, 60_000);

  it("no agent is named in two notes", async () => {
    const r = await rig();
    const { d } = await mixed(r);
    await ops.accountTick(d, control());
    patch(r, { accountRestart: { to: hash(r), told: true } });
    await ops.accountTick(d, control());
    const all = linked(r);
    expect(all).toHaveLength(2);
    expect(new Set(all.flat()).size).toBe(all.flat().length);
  }, 60_000);

  const dies = (r: Rig) => {
    const pty = r.made.at(-1)!;
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  };
  const noticed = async (r: Rig) => {
    r.made
      .at(-1)!
      .emit(
        "\x1b[2J\x1b[HThis session belongs to another account, so nothing was sent.\r\nSend a message to choose which account to use.\r\n> ",
      );
    await settle();
  };

  it("moves it again after it came back to the first login", async () => {
    const r = await rig();
    const d = await running(r);
    await changed(r, d);
    await tick(d, 2000);
    dies(r);
    login(r, "first");
    await ops.restartAgent(d, "be-dev", rec(r).workspace, "after-turn");
    await settle();
    dies(r);
    const before = r.made.length;
    await tick(d);
    await tick(d, 2000);
    login(r, "second");
    await tick(d);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
    expect(rec(r).account).toBe(hash(r));
    expect(rec(r).loginTries).toBeUndefined();
  }, 60_000);

  it("moves it after Den stopped in the middle of a move", async () => {
    const r = await rig();
    const d = await running(r);
    const before = r.made.length;
    await changed(r, d);
    const left = { loginMoved: hash(r), loginTries: { to: hash(r), n: 1 } };
    patch(r, left);
    await tick(d, 2000);
    expect(r.made).toHaveLength(before + 1);
  }, 60_000);

  it("forgets a notice restart's mark once the login is another one", async () => {
    const r = await rig();
    const d = await running(r);
    await changed(r, d);
    patch(r, { accountRestart: { to: hash(r), told: true } });
    login(r, "first");
    await ops.accountTick(d, control());
    expect(rec(r).accountRestart).toBeUndefined();
  }, 60_000);

  async function asked(r: Rig) {
    const d = await running(r);
    allowed = [];
    await changed(r, d);
    await tick(d, 2000);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
    return d;
  }
  const clear = (r: Rig) =>
    new NotificationStore(r.stateDir).remove((n) =>
      n.subject.startsWith(PAIR_NOTE),
    );

  it("a login that can't be read leaves the pair note", async () => {
    const r = await rig();
    const d = await asked(r);
    const file = path.join(cfg(r), ".claude.json");
    const was = fs.readFileSync(file);
    fs.writeFileSync(file, "{");
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
    fs.writeFileSync(file, was);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
  }, 60_000);

  it("a cleared note comes back once when an agent stops on that pair", async () => {
    const r = await rig();
    const d = await asked(r);
    expect(clear(r)).toBe(1);
    await noticed(r);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
    expect(clear(r)).toBe(1);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toEqual([]);
  }, 60_000);

  it("no note comes back after Don't Allow", async () => {
    const r = await rig();
    const d = await running(r);
    const pair = allowed[0]!;
    allowed = [];
    await changed(r, d);
    await tick(d, 2000);
    await ops.accountTick(d, control());
    declined = [pair];
    await ops.accountTick(d, control());
    await noticed(r);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toEqual([]);
  }, 60_000);

  const noSessions = (d: ReturnType<typeof ops.resolveAgentsDeps>) => ({
    ...d,
    connectExisting: async () => {
      const c = (await d.connectExisting())!;
      c.list = async () => [];
      return c;
    },
  });

  it("a note Den removed for one empty session list comes back", async () => {
    const r = await rig();
    const d = await asked(r);
    await ops.accountTick(noSessions(d), control());
    expect(pairNotes(r)).toEqual([]);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
  }, 60_000);

  it("asks again when an Allow is taken back before the move", async () => {
    const r = await rig();
    const d = await running(r);
    const pair = allowed[0]!;
    allowed = [];
    turn(r, "tool_use");
    await changed(r, d);
    await tick(d, 2000);
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
    allowed = [pair];
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toEqual([]);
    allowed = [];
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toHaveLength(1);
  }, 60_000);

  it("a cleared note stays cleared through an empty session list", async () => {
    const r = await rig();
    const d = await asked(r);
    await noticed(r);
    await ops.accountTick(d, control());
    expect(clear(r)).toBe(1);
    await ops.accountTick(noSessions(d), control());
    await ops.accountTick(d, control());
    expect(pairNotes(r)).toEqual([]);
  }, 60_000);
});
