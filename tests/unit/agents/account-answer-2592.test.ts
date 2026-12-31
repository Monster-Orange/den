import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import * as ops from "../../../src/agents/agent-ops.js";
import { listRecords } from "../../../src/shared/agents/records.js";
import { RestartQueue } from "../../../src/shared/agents/restart-queue.js";
import {
  ACCOUNT_CARRY_ON,
  ACCOUNT_CARRY_ON_FRESH,
  carryOnFor,
  accountRestartsSettled,
} from "../../../src/agents/account-restart.js";
import { sharedOutbox } from "../../../src/outbox/shared.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { loginAccount } from "../../../src/shared/agents/login-account.js";
import { pairKey } from "../../../src/shared/agents/account-dialog.js";
import { settingKind } from "../../../src/ui/cli/setting-change.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(async () => {
  await accountRestartsSettled();
  await cleanupRigs();
});

const CLEAR = "\x1b[2J\x1b[H";
const HELD =
  CLEAR +
  "This session belongs to another account, so nothing was sent.\r\n" +
  "Send a message to choose which account to use.\r\n> ";
const dialog = (title: string) =>
  `${HELD}\r\n\r\n${title}\r\n\r\n❯ 1. Yes\r\n  2. No\r\n\r\nEnter to confirm · Esc to cancel\r\n`;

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

const transcriptOf = (r: Rig, id = "be-dev") => {
  const dir = path.join(r.dir, "claude-config", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${readRecord(r.stateDir, id)!.resumeToken}.jsonl`);
};
const turn = (stop: string) =>
  JSON.stringify({ type: "assistant", message: { stop_reason: stop } }) + "\n";

const said = new WeakMap<Rig, string>();

const listsItsSession = (r: Rig, id: string) => {
  const dir = path.join(r.dir, "claude-config", "sessions");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${process.pid}.json`),
    JSON.stringify({
      pid: process.pid,
      sessionId: readRecord(r.stateDir, id)!.resumeToken,
    }),
  );
};

const idle = (r: Rig, stop = "stop_sequence", id = "be-dev") => {
  listsItsSession(r, id);
  fs.writeFileSync(transcriptOf(r, id), (said.get(r) ?? "") + turn(stop));
};

const recordsWhatIsTyped = (r: Rig) => {
  const keep = (pty: Rig["made"][number]) => {
    const put = pty.write.bind(pty);
    let box = "";
    pty.write = (b: Buffer) => {
      put(b);
      const typed = b.toString();
      box += typed.replaceAll("\x1b[200~", "").replaceAll("\x1b[201~", "");
      if (!typed.endsWith("\r") || typed.endsWith("\x1b\r")) return;
      const content = box.replace(/\r$/, "");
      box = "";
      if (!content) return;
      const line =
        JSON.stringify({
          type: "user",
          timestamp: new Date().toISOString(),
          message: { role: "user", content },
        }) + "\n";
      said.set(r, (said.get(r) ?? "") + line);
      fs.appendFileSync(transcriptOf(r), line + turn("end_turn"));
    };
  };
  r.made.forEach(keep);
  const push = r.made.push.bind(r.made);
  r.made.push = (...ptys) => {
    ptys.forEach(keep);
    return push(...ptys);
  };
};

const exitsOnKill = (pty: Rig["made"][number]) => {
  const kill = pty.kill.bind(pty);
  pty.kill = (s: string) => {
    kill(s);
    setTimeout(() => pty.exit(0), 10);
  };
};

async function held(r: Rig, screen = HELD) {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg(r) };
  login(r, "first");
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "be-dev"], r.deps),
  ).toBe(0);
  await settle();
  const pty = r.made.at(-1)!;
  exitsOnKill(pty);
  r.deps.stopWaitMs = 2000;
  idle(r);
  const from = hash(r);
  login(r, "second");
  pty.emit(screen);
  await settle();
  const pair = pairKey(from, hash(r));
  return { d: ops.resolveAgentsDeps(r.deps), pair, pty, from };
}

const audit: string[] = [];
const now = () =>
  new RestartQueue({
    config: () => ({ batch: 0, gapMs: 0, loadCeiling: 0 }),
    load: () => 0,
    sleep: async () => undefined,
  });
const manual = () => {
  const jobs: { id: string; run: () => Promise<unknown> }[] = [];
  return {
    jobs,
    add(job: { id: string; run: () => Promise<unknown> }) {
      jobs.push(job);
      return new Promise<unknown>((res) => {
        const run = job.run;
        job.run = () => run().then((v) => (res(v), v));
      });
    },
  };
};
const control = (...pairs: string[]) => ({
  queue: now() as Pick<RestartQueue, "add">,
  pairs: () => pairs,
  declined: (): string[] => [],
  audit: (s: string) => void audit.push(s),
});
const tick = async (
  d: ReturnType<typeof ops.resolveAgentsDeps>,
  c: ReturnType<typeof control>,
) => {
  await ops.accountTick(d, c);
  await accountRestartsSettled();
  await settle();
};

const notes = (r: Rig) => {
  const f = path.join(r.stateDir, "notifications.json");
  if (!fs.existsSync(f)) return [];
  const { items } = JSON.parse(fs.readFileSync(f, "utf-8")) as {
    items: {
      subject: string;
      msg?: { key: string; vars: Record<string, number> };
      pair?: { from: number; to: number };
      links?: unknown[];
    }[];
  };
  return items.filter((n) => n.subject.startsWith("record:agents-account-"));
};
const queued = (r: Rig): { text: string }[] => {
  const f = path.join(r.stateDir, "outbox.json");
  return fs.existsSync(f)
    ? ((JSON.parse(fs.readFileSync(f, "utf-8")) as Record<string, never>)[
        "be-dev"
      ] ?? [])
    : [];
};
const carryOns = (r: Rig) =>
  queued(r).filter((m) => m.text === ACCOUNT_CARRY_ON);

describe("issue 2592: an allowed account pair restarts a held agent", () => {
  it("restarts it, queues one carry-on, types no key into the notice, records the pair", async () => {
    const r = await rig();
    const { d, pair, pty } = await held(r);
    const typed = pty.writes.length;
    const before = r.made.length;
    audit.length = 0;
    await tick(d, control(pair));
    expect(r.made).toHaveLength(before + 1);
    expect(pty.writes.length).toBe(typed);
    expect(carryOns(r)).toHaveLength(1);
    expect(audit).toEqual(["login restart be-dev 1>2"]);
    await tick(d, control(pair));
    expect(notes(r)).toEqual([]);
    expect(carryOns(r)).toHaveLength(1);
  }, 60_000);

  it("a pair nobody allowed (the default) restarts nothing and leaves the note", async () => {
    const r = await rig();
    const { d } = await held(r);
    const before = r.made.length;
    await tick(d, control());
    expect(r.made).toHaveLength(before);
    expect(notes(r)).toHaveLength(1);
  }, 60_000);

  it("a message already waiting still arrives, once", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    recordsWhatIsTyped(r);
    const outbox = sharedOutbox(d);
    outbox.send("be-dev", "waiting-before-the-restart", { kind: "den" });
    await outbox.tick("be-dev");
    await tick(d, control(pair));
    idle(r, "end_turn");
    r.made.at(-1)!.emit(`${CLEAR}> `);
    const typedIn = () =>
      r.made
        .map((p) => p.writes.join(""))
        .join("")
        .split("waiting-before-the-restart").length - 1;
    for (let i = 0; i < 20 && typedIn() === 0; i++) {
      await new Promise((done) => setTimeout(done, 500));
      await outbox.tick("be-dev");
    }
    const carried = () =>
      r.made
        .map((p) => p.writes.join(""))
        .join("")
        .split("the Claude login moved").length - 1;
    for (let i = 0; i < 20 && carried() === 0; i++) {
      idle(r, "end_turn");
      r.made.at(-1)!.emit(`${CLEAR}> `);
      await new Promise((done) => setTimeout(done, 500));
      await outbox.tick("be-dev");
    }
    await outbox.tick("be-dev");
    expect(typedIn()).toBe(1);
    expect(carried()).toBe(1);
  }, 60_000);

  it("a message the record never shows fails as could-not-confirm, and the carry-on still arrives, once", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const outbox = sharedOutbox(d);
    const lost = outbox.send("be-dev", "never-recorded", { kind: "den" });
    await outbox.tick("be-dev");
    await tick(d, control(pair));
    const times = (words: string) =>
      r.made
        .map((p) => p.writes.join(""))
        .join("")
        .split(words).length - 1;
    const waitIsOver = () => {
      const file = path.join(r.stateDir, "outbox.json");
      const all = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<
        string,
        { state: string; handedAt?: number }[]
      >;
      for (const m of all["be-dev"]!)
        if (m.state === "handed" && m.handedAt) m.handedAt -= 130_000;
      fs.writeFileSync(file, JSON.stringify(all));
    };
    const row = () => outbox.status("be-dev").find((m) => m.id === lost)!;
    for (let i = 0; i < 30 && times("the Claude login moved") === 0; i++) {
      idle(r, "end_turn");
      r.made.at(-1)!.emit(`${CLEAR}> `);
      await new Promise((done) => setTimeout(done, 500));
      if (i % 3 === 2) waitIsOver();
      await outbox.tick("be-dev");
    }
    await outbox.tick("be-dev");
    expect(row()).toMatchObject({
      state: "failed",
      reason: "could-not-confirm",
    });
    expect(row().handovers).toBeLessThanOrEqual(4);
    expect(times("the Claude login moved")).toBe(1);
  }, 60_000);

  it("once per account switch, also after a restart of Den", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    await tick(d, control(pair));
    const after = r.made.length;
    r.made.at(-1)!.emit(HELD);
    await settle();
    await tick(ops.resolveAgentsDeps(r.deps), control(pair));
    expect(r.made).toHaveLength(after);
    expect(notes(r)).toHaveLength(1);
    expect(readRecord(r.stateDir, "be-dev")!.accountRestart?.to).toBe(hash(r));
  }, 60_000);
});

describe("issue 2592: who is never restarted", () => {
  const none = async (r: Rig, d: never, pair: string) => {
    const before = r.made.length;
    await tick(d, control(pair));
    await tick(d, control(pair));
    expect(r.made).toHaveLength(before);
    expect(carryOns(r)).toEqual([]);
  };
  const toldWithoutAllow = (r: Rig) => {
    expect(notes(r).map((n) => n.msg?.key)).toEqual(["bell.m.accountWaiting"]);
    expect(notes(r).map((n) => n.pair)).toEqual([undefined]);
    expect(notes(r)[0]!.links).toHaveLength(1);
  };

  it("an agent that is working", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    idle(r, "tool_use");
    await none(r, d as never, pair);
    toldWithoutAllow(r);
  }, 60_000);

  it.each([
    ["sign-in", "Sign in to continue"],
    ["payment", "Add a payment method to continue"],
    ["permission", "Do you want to proceed?"],
  ])(
    "an agent waiting on a %s dialog",
    async (_k, title) => {
      const r = await rig();
      const { d, pair } = await held(r, dialog(title));
      await none(r, d as never, pair);
      toldWithoutAllow(r);
    },
    60_000,
  );

  it("an agent not on the notice", async () => {
    const r = await rig();
    const { d, pair } = await held(r, `${CLEAR}> `);
    await none(r, d as never, pair);
  }, 60_000);

  it("an agent with no recorded account", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const { account: _a, ...rest } = readRecord(r.stateDir, "be-dev")!;
    writeRecord(r.stateDir, rest);
    await none(r, d as never, pair);
  }, 60_000);
});

describe("issue 2592: the setting", () => {
  it("allowing a pair needs the person's Allow", () => {
    expect(settingKind("agents.account_pairs", "personal").widens).toBe(true);
    expect(settingKind("agents.account_pairs", "strict").widens).toBe(true);
  });
});

describe("issue 2592: the pair to allow can be found", () => {
  it("records each unallowed pair once", async () => {
    const r = await rig();
    const { d } = await held(r);
    audit.length = 0;
    await tick(d, control());
    await tick(d, control());
    await tick(ops.resolveAgentsDeps(r.deps), control());
    expect(audit).toEqual(["login pair not allowed 1>2 be-dev"]);
  }, 60_000);
});

describe("issue 2592: restarts wait their turn", () => {
  it("restarts nothing until the queue runs the job", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const queue = manual();
    const before = r.made.length;
    await ops.accountTick(d, { ...control(pair), queue });
    await ops.accountTick(d, { ...control(pair), queue });
    expect(queue.jobs.map((j) => j.id)).toEqual(["be-dev"]);
    expect(r.made).toHaveLength(before);
    expect(notes(r)).toEqual([]);
    await queue.jobs[0].run();
    expect(r.made).toHaveLength(before + 1);
    expect(carryOns(r)).toHaveLength(1);
  }, 60_000);

  it("leaves alone an agent a person answered while it waited", async () => {
    const r = await rig();
    const { d, pair, pty } = await held(r);
    const queue = manual();
    const before = r.made.length;
    await ops.accountTick(d, { ...control(pair), queue });
    pty.emit(`${CLEAR}> `);
    await settle();
    await queue.jobs[0].run();
    expect(r.made).toHaveLength(before);
    expect(carryOns(r)).toEqual([]);
    expect(readRecord(r.stateDir, "be-dev")!.accountRestart).toBeUndefined();
  }, 60_000);

  it("queues every held agent instead of restarting them together", async () => {
    const r = await rig();
    const { d, pair, from } = await held(r);
    login(r, "first");
    expect(
      await cmdAgents(["start", "-w", "south", "--persona", "be-dev"], r.deps),
    ).toBe(0);
    await settle();
    const second = listRecords(r.stateDir).find((x) => x.id !== "be-dev")!;
    expect(second.account).toBe(from);
    exitsOnKill(r.made.at(-1)!);
    r.made.at(-1)!.emit(HELD);
    login(r, "second");
    await settle();
    idle(r, "stop_sequence", second.id);
    const queue = manual();
    const before = r.made.length;
    await ops.accountTick(d, { ...control(pair), queue });
    expect(queue.jobs.map((j) => j.id).sort()).toEqual(
      ["be-dev", second.id].sort(),
    );
    expect(r.made).toHaveLength(before);
    for (const j of queue.jobs) await j.run();
    expect(r.made).toHaveLength(before + 2);
  }, 60_000);
});

describe("issue 2592: the carry-on message", () => {
  it("claims the same conversation only when it is one", () => {
    expect(carryOnFor({ fresh: false })).toBe(ACCOUNT_CARRY_ON);
    expect(carryOnFor({ fresh: true })).toBe(ACCOUNT_CARRY_ON_FRESH);
  });
});

describe("issue 2592: a restart that failed", () => {
  it("is not tried again for the same switch", async () => {
    const r = await rig();
    const { d, pair, pty } = await held(r);
    pty.kill = () => {
      throw new Error("no kill");
    };
    const before = r.made.length;
    audit.length = 0;
    await tick(d, control(pair));
    await tick(d, control(pair));
    await tick(d, control(pair));
    expect(r.made).toHaveLength(before);
    expect(readRecord(r.stateDir, "be-dev")!.stoppedAt).toBeUndefined();
    expect(audit).toEqual([
      "login restart be-dev 1>2",
      expect.stringContaining("failed be-dev 1>2"),
    ]);
    expect(notes(r)).toHaveLength(1);
  }, 60_000);
});

describe("issue 2592: the bell asks once per pair", () => {
  const raw = (r: Rig) =>
    fs.readFileSync(path.join(r.stateDir, "notifications.json"), "utf-8");

  it("carries both login numbers and the agents, never an id", async () => {
    const r = await rig();
    const { d, pair, from } = await held(r);
    await tick(d, control());
    await tick(d, control());
    expect(notes(r)).toEqual([
      expect.objectContaining({
        msg: { key: "bell.m.accountPair", vars: { n: 1, from: 1, to: 2 } },
        pair: { from: 1, to: 2 },
      }),
    ]);
    expect(notes(r)[0]!.links).toHaveLength(1);
    expect(raw(r)).not.toContain(from);
    expect(raw(r)).not.toContain(pair);
  }, 60_000);

  it("says nothing for a pair that is not allowed by choice", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    await tick(d, { ...control(), declined: () => [pair] });
    expect(notes(r)).toEqual([]);
  }, 60_000);

  it("does not restart for a pair in both lists", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const made = r.made.length;
    await tick(d, { ...control(pair), declined: () => [pair] });
    expect(r.made).toHaveLength(made);
    expect(carryOns(r)).toEqual([]);
  }, 60_000);

  it("says an agent is still stopped after Den restarted it", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    await tick(d, control(pair));
    r.made.at(-1)!.emit(HELD);
    await settle();
    await tick(d, control(pair));
    expect(notes(r).map((n) => n.msg)).toEqual([
      { key: "bell.m.accountStill", vars: { n: 1 } },
    ]);
  }, 60_000);
});

describe("issue 2592: review follow-ups on the queued restart", () => {
  it("claims nothing when the waiting job did not restart it", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const queue = { add: async () => undefined };
    await tick(d, { ...control(pair), queue });
    expect(carryOns(r)).toEqual([]);
    expect(readRecord(r.stateDir, "be-dev")!.accountRestart).toBeUndefined();
  }, 60_000);

  it("does not restart, or unstop, an agent stopped while it was checked", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const queue = manual();
    const before = r.made.length;
    let stop = false;
    const pairs = () => {
      if (stop)
        writeRecord(r.stateDir, {
          ...readRecord(r.stateDir, "be-dev")!,
          stoppedAt: "2026-12-19T00:00:00.000Z",
        });
      return [pair];
    };
    await ops.accountTick(d, { ...control(pair), pairs, queue });
    stop = true;
    await queue.jobs[0].run();
    expect(r.made).toHaveLength(before);
    expect(readRecord(r.stateDir, "be-dev")!.stoppedAt).toBeDefined();
  }, 60_000);

  it("still tells it to carry on when another restart was already waiting", async () => {
    const r = await rig();
    const { d, pair } = await held(r);
    const queue = {
      add: async () => {
        const rec = readRecord(r.stateDir, "be-dev")!;
        writeRecord(r.stateDir, {
          ...rec,
          session: { ...rec.session, id: "another-restart" },
        });
      },
    };
    await tick(d, { ...control(pair), queue });
    expect(carryOns(r)).toHaveLength(1);
    expect(readRecord(r.stateDir, "be-dev")!.accountRestart?.to).toBe(hash(r));
  }, 60_000);
});
