import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type AgentState,
  type DeliveryHub,
} from "../../../src/hub-link/hub-delivery-loop";
import {
  appendJournal,
  journalPage,
  type JournalEntry,
} from "../../../src/hub-link/hub-delivery-journal";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3045-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const raw = (id: string) => ({
  id,
  agent: "ag-1",
  project: "web",
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: "https://hub.example.test/a/doc",
    artifact: "Pricing page",
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat Example",
    kind: "person",
    verified: "hub_session",
  },
  body: "Make it shorter.",
  created_at: "2026-11-12T18:00:00Z",
});

function setup(
  state: { s: AgentState; away: boolean; t: number },
  events: JournalEntry[],
) {
  const hub: DeliveryHub = {
    stream: () => {
      throw Object.assign(new Error("no stream"), { kind: "refused" });
    },
    list: async () => [],
    ack: async () => undefined,
  };
  return new DeliveryLoop({
    hub,
    agents: {
      state: async (a: string) => (a === "ag-1" ? state.s : "missing"),
      why: async () => null,
      notAtPrompt: () => state.away,
      type: async () => true,
    },
    owner: () => ({ ownerId: "u_me", company: "Acme" }),
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
    journal: (e: JournalEntry) => events.push(e),
    now: () => state.t,
  } as ConstructorParameters<typeof DeliveryLoop>[0]);
}

describe("issue 3045: every delivery has received before any held", () => {
  it("one restored from the saved queue gets received first", async () => {
    const st = { s: "busy" as AgentState, away: false, t: 1_000_000 };
    const first: JournalEntry[] = [];
    const a = setup(st, first);
    await a.take(raw("d1"));
    const events: JournalEntry[] = [];
    const b = setup(st, events);
    await b.pump();
    const mine = events.filter((e) => e.id === "d1").map((e) => e.outcome);
    expect(mine[0]).toBe("received");
    expect(mine).toContain("held");
    expect(mine.indexOf("received")).toBeLessThan(mine.indexOf("held"));
  });
});

describe("issue 3045: held retries back off", () => {
  it("a busy / not-at-prompt flip every second writes a few rows, with counts", async () => {
    const st = { s: "busy" as AgentState, away: false, t: 1_000_000 };
    const events: JournalEntry[] = [];
    const loop = setup(st, events);
    await loop.take(raw("d1"));
    for (let i = 0; i < 80; i++) {
      st.t += 1000;
      st.away = i % 2 === 1;
      await loop.pump();
    }
    const held = events.filter((e) => e.outcome === "held");
    expect(held.length).toBeLessThanOrEqual(6);
    expect(held.map((e) => e.why)).toEqual(
      expect.arrayContaining(["busy", "not_at_prompt"]),
    );
    expect(held.reduce((n, e) => n + (e.count ?? 1), 0)).toBeGreaterThan(40);
    expect(held.some((e) => (e.count ?? 1) > 1)).toBe(true);
  });
});

describe("issue 3045: the gap between held rows doubles up to an hour", () => {
  it("3 hours of flipping writes one reason's rows at 0, 1, 3, 7, 15, 31, 63 and 123 minutes", async () => {
    const t0 = 1_000_000;
    const st = { s: "busy" as AgentState, away: false, t: t0 };
    const events: JournalEntry[] = [];
    const loop = setup(st, events);
    await loop.take(raw("d1"));
    for (let i = 1; i <= 1000; i++) {
      st.t = t0 + i * 10_000;
      st.away = i % 2 === 1;
      await loop.pump();
    }
    const rows = events.filter((e) => e.outcome === "held" && e.why === "busy");
    expect(
      rows.map((e) => [Math.round((Date.parse(e.at) - t0) / 60_000), e.count]),
    ).toEqual([
      [0, undefined],
      [1, 3],
      [3, 6],
      [7, 12],
      [15, 24],
      [31, 48],
      [63, 96],
      [123, 180],
    ]);
  });
});

describe("issue 3045: the journal folds held rows with the same reason", () => {
  it("journalPage shows one row per delivery and reason, with a count", async () => {
    const file = path.join(dir, "deliveries.jsonl");
    const row = (at: number, outcome: string, why?: string, count?: number) =>
      appendJournal(file, {
        at: new Date(at).toISOString(),
        id: "d1",
        agent: "ag-1",
        outcome: outcome as JournalEntry["outcome"],
        ...(why ? { why } : {}),
        ...(count ? { count } : {}),
      });
    row(1000, "received");
    row(2000, "held", "busy");
    row(3000, "held", "not_at_prompt");
    row(4000, "held", "busy");
    row(5000, "held", "not_at_prompt", 4);
    row(6000, "held", "busy");
    row(7000, "typed");
    const page = await journalPage(file, { agent: "ag-1" });
    const held = page.events.filter((e) => e.outcome === "held");
    expect(held.map((e) => [e.why, e.count])).toEqual([
      ["busy", 3],
      ["not_at_prompt", 5],
    ]);
    expect(page.events.map((e) => e.outcome)).toEqual([
      "typed",
      "held",
      "held",
      "received",
    ]);
    expect(page.counts.held).toBe(8);
  });
});

describe("issue 3045: the journal's rotation keeps unfinished deliveries", () => {
  it("drops finished deliveries' old rows, never an unfinished one's", () => {
    const file = path.join(dir, "deliveries.jsonl");
    const max = 4000;
    const row = (id: string, outcome: string, n: number) =>
      appendJournal(
        file,
        {
          at: new Date(1_000_000 + n * 1000).toISOString(),
          id,
          agent: "ag-1",
          outcome: outcome as JournalEntry["outcome"],
        },
        max,
      );
    row("open", "received", 0);
    row("open", "held", 1);
    let n = 2;
    for (let i = 0; i < 60; i++) {
      row(`f${i}`, "received", n++);
      row(`f${i}`, "done", n++);
    }
    const ids = fs
      .readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as JournalEntry);
    expect(ids.filter((e) => e.id === "open").map((e) => e.outcome)).toEqual([
      "received",
      "held",
    ]);
    expect(ids.some((e) => e.id === "f0")).toBe(false);
    expect(fs.statSync(file).size).toBeLessThanOrEqual(max);
  });
});
