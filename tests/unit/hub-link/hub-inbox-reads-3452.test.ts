import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  INBOX_ANSWER_MS,
  INBOX_BACKSTOP_SECONDS,
  INBOX_CATCHUP_MS,
  InboxWatcher,
  streamHealthy,
} from "../../../src/hub-link/hub-inbox-watch";
import {
  inboxPollSetByPerson,
  readInboxConfig,
} from "../../../src/hub-link/hub-inbox-config";
import { journalDelivery } from "../../../src/hub-link/hub-delivery-service";
import { setInboxSource } from "../../../src/hub-link/hub-inbox-answers";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";

jest.mock("../../../src/hub-link/hub-delivery-journal", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub-delivery-journal"),
  appendJournal: () => undefined,
}));

const T0 = Date.parse("2026-11-15T10:00:00Z");
const ALL = ["comment", "approved", "changes"] as const;
const AGENTS = Array.from({ length: 40 }, (_, i) => `ag-${i}`);

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3452-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function setup(
  o: {
    carries?: readonly string[];
    pollSet?: boolean;
    pollSeconds?: number;
    owner?: () => { ownerLogin: string } | null;
    install?: (after?: string) => Promise<unknown>;
  } = {},
) {
  let clock = T0;
  let healthy = true;
  const reads: { agent: string; at: number }[] = [];
  const answers: Record<string, unknown> = {};
  const taken: string[] = [];
  const seen = new Set<string>();
  const logs: string[] = [];
  const to: string[] = [];
  const watcher = new InboxWatcher({
    fetchInbox: async (agent) => {
      reads.push({ agent, at: clock });
      return answers[agent] ?? { yours: 0, threads: [] };
    },
    agents: () => AGENTS,
    loop: {
      seenLocal: (id) => seen.has(id),
      passLocal: (id) => void seen.add(id),
      coveredThread: () => false,
      takeLocal: async (dv) => {
        seen.add(dv.id);
        taken.push(dv.id);
        to.push(`${dv.agent} ${dv.thread.id}`);
        return true;
      },
    },
    owner: o.owner ?? (() => ({ ownerLogin: "pat" })),
    settings: () => ({
      on: true,
      pollSeconds: o.pollSeconds ?? 30,
      pollSet: o.pollSet,
      backoffMaxSeconds: 600,
    }),
    stateFile: path.join(dir, "inbox-watch.json"),
    now: () => clock,
    random: () => 0.5,
    log: (l) => logs.push(l),
    feedCarries: () => new Set((o.carries ?? ALL) as typeof ALL),
    streamHealthy: () => healthy,
    ...(o.install ? { installRead: () => true, fetchInstall: o.install } : {}),
  });
  const run = async (seconds: number) => {
    for (let s = 0; s < seconds; s += 2) {
      clock += 2000;
      await watcher.tick();
    }
  };
  return {
    watcher,
    reads,
    answers,
    taken,
    to,
    logs,
    run,
    stream: (v: boolean) => (healthy = v),
    pass: (ms: number) => (clock += ms),
    since: (from: number) => reads.filter((r) => r.at >= from),
    clock: () => clock,
  };
}

const settle = 60 + INBOX_CATCHUP_MS / 1000;

describe("issue 3452: inbox reads while the delivery stream is healthy", () => {
  test("many agents, a healthy stream: reads fall to the backstop pace", async () => {
    const s = setup();
    await s.run(settle);
    const from = s.clock() + 1;
    await s.run(INBOX_BACKSTOP_SECONDS);
    expect(s.since(from).length).toBeLessThanOrEqual(AGENTS.length);
  });

  test("the backstop still reads every agent", async () => {
    const s = setup();
    await s.run(settle);
    const from = s.clock() + 1;
    await s.run(INBOX_BACKSTOP_SECONDS * 2);
    expect(new Set(s.since(from).map((r) => r.agent)).size).toBe(AGENTS.length);
  });

  test.each([
    ["a Hub without deliveries.decisions", { carries: ["comment"] }],
    [
      "a Hub without deliveries.all_comments",
      { carries: ["approved", "changes"] },
    ],
    ["a person's own inbox_poll_seconds", { pollSet: true }],
  ])("%s keeps today's pace", async (_what, o) => {
    const s = setup(o);
    await s.run(settle);
    const from = s.clock() + 1;
    await s.run(300);
    expect(s.since(from).length).toBeGreaterThanOrEqual(AGENTS.length * 9);
  });

  test("stream down: today's pace at once; back: each agent read once, within the rate", async () => {
    const s = setup();
    await s.run(settle);
    s.stream(false);
    let from = s.clock() + 1;
    await s.run(30);
    expect(new Set(s.since(from).map((r) => r.agent)).size).toBe(AGENTS.length);
    s.stream(true);
    from = s.clock() + 1;
    await s.run(settle);
    const back = s.since(from);
    expect(back.map((r) => r.agent).sort()).toEqual([...AGENTS].sort());
    const perTick = new Map<number, number>();
    for (const r of back) perTick.set(r.at, (perTick.get(r.at) ?? 0) + 1);
    expect(Math.max(...perTick.values())).toBeLessThanOrEqual(4);
  });

  test("an item only the backstop finds is delivered once and logged", async () => {
    const s = setup();
    await s.run(settle);
    s.answers["ag-3"] = {
      events: [
        {
          id: "ev-9",
          kind: "comment",
          agent: "ag-3",
          by: "pat",
          thread: "th-9",
          body: "x",
          at: new Date(s.clock()).toISOString(),
        },
      ],
    };
    await s.run(INBOX_BACKSTOP_SECONDS * 3);
    expect(s.taken).toHaveLength(1);
    expect(s.logs.filter((l) => l.includes("ev-9"))).toHaveLength(1);
  });

  test("an item waiting for the owner is read again at today's pace", async () => {
    let owner: { ownerLogin: string } | null = null;
    const s = setup({ owner: () => owner, carries: ALL });
    s.answers["ag-3"] = {
      events: [
        {
          id: "ev-8",
          kind: "comment",
          agent: "ag-3",
          by: "pat",
          thread: "th-8",
          body: "x",
          at: new Date(T0 + 1000).toISOString(),
        },
      ],
    };
    await s.run(settle);
    owner = { ownerLogin: "pat" };
    await s.run(40);
    expect(s.taken).toHaveLength(1);
  });
});

describe("issue 3452: what Den can answer the Stop hook from", () => {
  test("a read under 10 s old answers, even at today's pace; an older one doesn't", async () => {
    const s = setup({ carries: [] });
    await s.run(2);
    expect(s.watcher.answer("ag-0")).toEqual({ yours: 0, threads: [] });
    s.pass(INBOX_ANSWER_MS);
    expect(s.watcher.answer("ag-0")).toBeNull();
  });

  test("with a healthy stream an older read still answers, until a delivery or the agent's own call", async () => {
    const s = setup();
    await s.run(INBOX_CATCHUP_MS / 1000 + 4);
    s.pass(20_000);
    expect(s.watcher.answer("ag-0")).not.toBeNull();
    s.watcher.outdate("ag-0");
    expect(s.watcher.answer("ag-0")).toBeNull();
    expect(s.watcher.answer("ag-1")).not.toBeNull();
    s.stream(false);
    expect(s.watcher.answer("ag-1")).toBeNull();
  });
});

describe("issue 3452: what counts as a healthy stream, and what outdates an answer", () => {
  const up = { streamOpen: true, stale: null, lastOkAt: T0 };
  test.each([
    ["open and heard from", up, true],
    ["down or refused", { ...up, streamOpen: false }, false],
    ["silent", { ...up, lastOkAt: T0 - 120_000 }, false],
    ["one keep-alive missed", { ...up, lastOkAt: T0 - 36_000 }, false],
    ["between keep-alives", { ...up, lastOkAt: T0 - 30_000 }, true],
    ["never heard from", { ...up, lastOkAt: null }, false],
    ["holding deliveries back", { ...up, stale: { waiting: 1 } }, false],
  ])("%s", (_what, health, ok) => {
    expect(streamHealthy(health, T0)).toBe(ok);
  });

  test("a delivery is journalled as received for its agent", async () => {
    const arrived: string[] = [];
    const loop = new DeliveryLoop({
      hub: {
        stream: () => {
          throw new Error("unused");
        },
        list: async () => [],
        ack: async () => ({}) as never,
      },
      agents: { state: async () => "missing", type: async () => true },
      owner: () => null,
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      journal: (e) => {
        if (e.outcome === "received") arrived.push(e.agent);
      },
    });
    await loop.take({
      id: "d-1",
      agent: "ag-7",
      project: "",
      thread: { kind: "comment", id: "th-1", url: "" },
      author: {
        id: "u-1",
        login: "pat",
        name: "Pat",
        kind: "person",
        verified: "hub_token",
      },
      body: "x",
      createdAt: new Date(T0).toISOString(),
    });
    expect(arrived).toEqual(["ag-7"]);
  });
});

describe("issue 3452: a person's own poll seconds are told from the default", () => {
  test.each([
    ["unset", {}, false],
    ["null", { inbox_poll_seconds: null }, false],
    ["set, even to the default", { inbox_poll_seconds: 30 }, true],
  ])("%s", (_what, hub, set) => {
    readInboxConfig(hub, (v, _key, dflt) => (typeof v === "number" ? v : dflt));
    expect(inboxPollSetByPerson()).toBe(set);
  });
});

const thread = (id: string, agents: string[]) => ({
  thread: id,
  title: "Pricing spec",
  last_by: "pat",
  last_at: new Date(T0 + 1000).toISOString(),
  url: "https://hub.example.test/a/pricing-spec",
  agents,
});

describe("issue 3452: one inbox read per install", () => {
  const pages: Record<string, unknown> = {
    "": {
      team: "acme",
      waiting: 4,
      threads: [thread("th-a", ["ag-0"]), thread("th-b", ["ag-1"])],
      agents: { "ag-0": { yours: 2 }, "ag-1": { yours: 70 } },
      next: "p2",
    },
    p2: {
      threads: [thread("th-ab", ["ag-0", "ag-1"]), thread("th-none", [])],
      next: null,
    },
  };
  const ids = (body: unknown) =>
    (body as { threads: { thread: string }[] }).threads.map((t) => t.thread);

  test("each agent gets its own threads and count from both pages, and no other's", async () => {
    const asked: (string | undefined)[] = [];
    const s = setup({
      carries: [],
      install: async (after) => (asked.push(after), pages[after ?? ""]),
    });
    await s.run(2);
    expect(asked).toEqual([undefined, "p2"]);
    expect(s.reads).toEqual([]);
    expect(ids(s.watcher.answer("ag-0"))).toEqual(["th-a", "th-ab"]);
    expect(ids(s.watcher.answer("ag-1"))).toEqual(["th-b", "th-ab"]);
    expect(ids(s.watcher.answer("ag-2"))).toEqual([]);
    expect(s.watcher.answer("ag-0")).toMatchObject({ yours: 2 });
    expect(s.watcher.answer("ag-1")).toMatchObject({ yours: 50 });
    expect(s.watcher.answer("ag-2")).toMatchObject({ yours: 0 });
    expect(s.to).toEqual(["ag-0 th-a", "ag-0 th-ab", "ag-1 th-b"]);
  });

  test("a token refused for the install read goes back to one read per agent", async () => {
    let tried = 0;
    const s = setup({
      install: async () => {
        tried++;
        throw new Error("403 inbox_install_scope");
      },
    });
    await s.run(40);
    expect(tried).toBe(1);
    expect(new Set(s.reads.map((r) => r.agent)).size).toBe(AGENTS.length);
  });

  test("many pages don't hand the next read a full burst", async () => {
    let calls = 0;
    const s = setup({
      carries: [],
      pollSeconds: 2,
      install: async () => ({ threads: [], next: ++calls % 20 ? "n" : null }),
    });
    await s.run(2);
    expect(calls).toBe(20);
    await s.run(6);
    expect(calls).toBe(20);
  });
});

describe("issue 3452: a delivery outdates every agent's saved answer", () => {
  afterEach(() => setInboxSource(null));

  test("two agents on one doc: a delivery to one leaves neither answered from before it", async () => {
    const s = setup({ carries: [] });
    await s.run(2);
    setInboxSource(s.watcher);
    expect(s.watcher.answer("ag-1")).not.toBeNull();
    const loop = new DeliveryLoop({
      hub: {
        stream: () => {
          throw new Error("unused");
        },
        list: async () => [],
        ack: async () => ({}) as never,
      },
      agents: { state: async () => "missing", type: async () => true },
      owner: () => null,
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      journal: journalDelivery,
    });
    await loop.take({
      id: "d-2",
      agent: "ag-0",
      project: "",
      thread: { kind: "comment", id: "th-1", url: "" },
      author: {
        id: "u-1",
        login: "pat",
        name: "Pat",
        kind: "person",
        verified: "hub_token",
      },
      body: "x",
      createdAt: new Date(T0).toISOString(),
    });
    expect(s.watcher.answer("ag-1")).toBeNull();
    expect(s.watcher.answer("ag-0")).toBeNull();
  });
});
