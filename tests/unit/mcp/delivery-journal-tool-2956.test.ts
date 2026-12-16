import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { DenApi } from "../../../src/ui/mcp/api.js";
import type { McpScope } from "../../../src/ui/mcp/scope.js";
import { callTool, toolsFor } from "../../../src/mcp/tools.js";
import {
  appendJournal,
  JOURNAL_PAGE_MAX,
  journalPage,
  type JournalEntry,
} from "../../../src/hub-link/hub-delivery-journal.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const api = {
  baseUrl: "http://localhost:7777",
  async get(p: string) {
    if (p === "/api/workspaces")
      return { active: ["north"], focus: "north", workspaces: { north: {} } };
    throw new Error(`no API call expected: ${p}`);
  },
  async stream() {
    throw new Error("no stream here");
  },
} as unknown as DenApi;

const cfg = {
  actions: [],
  runTestsEnvs: ["local" as const],
  logsRemote: false,
  approvals: true,
};

const SCOPE: McpScope = { workspace: "north", actor: "agent:lead", grants: [] };

function install(entries: JournalEntry[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-journal2956-"));
  tmps.push(dir);
  for (const e of entries)
    appendJournal(path.join(dir, "hub", "deliveries.jsonl"), e);
  return dir;
}

const call = (
  a: Record<string, unknown>,
  dir: string,
  scope: McpScope | null = SCOPE,
) =>
  callTool("delivery_journal", a, {
    api,
    cfg,
    cli: "acme",
    install: dir,
    ...(scope ? { scope } : {}),
  });

const at = (min: number) =>
  new Date(Date.parse("2026-12-16T18:00:00Z") + min * 60_000).toISOString();

const SECRET = "https://hub.example/thread/secret-url";

const MINE: JournalEntry[] = [
  {
    at: at(0),
    id: "d1",
    agent: "lead",
    outcome: "received",
    kind: "comment",
    version: 3,
    thread: "t-9",
    url: SECRET,
    held: ["h1"],
  },
  { at: at(1), id: "d1", agent: "lead", outcome: "held", why: "busy" },
  { at: at(2), id: "d1", agent: "lead", outcome: "typed", kind: "comment" },
  { at: at(50), id: "d1", agent: "lead", outcome: "repeat", kind: "comment" },
  { at: at(51), id: "d1", agent: "lead", outcome: "done" },
  { at: at(3), id: "d2", agent: "lead", outcome: "typed" },
  { at: at(4), id: "d1", agent: "other", outcome: "typed" },
];

describe("the delivery_journal tool (issue 2956)", () => {
  it("is a read tool, there with no mcp.actions", () => {
    expect(toolsFor(cfg).map((t) => t.name)).toContain("delivery_journal");
  });

  it("returns the calling agent's events for one delivery id, newest first, with counts", async () => {
    const r = await call({ delivery_id: "d1" }, install(MINE));
    expect(r.isError).toBeFalsy();
    const body = JSON.parse(r.text) as {
      delivery_id: string;
      events: { at: string; outcome: string; why?: string }[];
      counts: Record<string, number>;
    };
    expect(body.delivery_id).toBe("d1");
    expect(body.events.map((e) => e.outcome)).toEqual([
      "done",
      "repeat",
      "typed",
      "held",
      "received",
    ]);
    expect(body.events.map((e) => e.at)).toEqual([
      at(51),
      at(50),
      at(2),
      at(1),
      at(0),
    ]);
    expect(body.events[3]!.why).toBe("busy");
    expect(body.counts).toMatchObject({ typed: 1, repeat: 1, held: 1 });
  });

  it("never returns another agent's events, even for the same id", async () => {
    const r = await call({ delivery_id: "d1" }, install(MINE), {
      workspace: "north",
      actor: "agent:other",
      grants: [],
    });
    const body = JSON.parse(r.text) as { events: { outcome: string }[] };
    expect(body.events.map((e) => e.outcome)).toEqual(["typed"]);
  });

  it("an id that is not this agent's gets no events", async () => {
    const r = await call({ delivery_id: "d1" }, install(MINE), {
      workspace: "north",
      actor: "agent:nobody",
      grants: [],
    });
    expect(JSON.parse(r.text)).toMatchObject({ events: [], counts: {} });
  });

  it("returns ids, times and kinds only: no thread, link, held ids or agent", async () => {
    const r = await call({ delivery_id: "d1" }, install(MINE));
    const events = (JSON.parse(r.text) as { events: object[] }).events;
    for (const e of events)
      expect(
        Object.keys(e).every((k) =>
          ["at", "outcome", "kind", "version", "why"].includes(k),
        ),
      ).toBe(true);
    expect(r.text).not.toContain(SECRET);
    expect(r.text).not.toContain("t-9");
    expect(r.text).not.toContain("h1");
  });

  it("with no journal file yet: no events, not an error", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-journal2956-"));
    tmps.push(dir);
    const r = await call({ delivery_id: "d1" }, dir);
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(r.text)).toMatchObject({ events: [], counts: {} });
  });

  it("is refused where there is no agent to scope to", async () => {
    const r = await call({ delivery_id: "d1" }, install(MINE), null);
    expect(r.isError).toBe(true);
  });

  it("with a delivery_id, only that delivery's events; without one, all of the agent's", async () => {
    const dir = install(MINE);
    const one = JSON.parse((await call({ delivery_id: "d1" }, dir)).text) as {
      events: { outcome: string }[];
    };
    expect(one.events).toHaveLength(5);
    const all = JSON.parse((await call({}, dir)).text) as {
      events: { outcome: string }[];
      counts: Record<string, number>;
    };
    expect(all.events).toHaveLength(6);
    expect(all.counts.typed).toBe(2);
  });

  it("pages newest first with a limit and a cursor; counts cover the whole set, not the page", async () => {
    const dir = install(MINE);
    type Page = {
      events: { at: string }[];
      counts: Record<string, number>;
      next?: string;
    };
    const first = JSON.parse(
      (await call({ delivery_id: "d1", limit: 2 }, dir)).text,
    ) as Page;
    expect(first.events.map((e) => e.at)).toEqual([at(51), at(50)]);
    expect(first.next).toEqual(expect.any(String));
    expect(first.counts).toMatchObject({
      typed: 1,
      repeat: 1,
      held: 1,
      done: 1,
    });
    const second = JSON.parse(
      (await call({ delivery_id: "d1", limit: 2, cursor: first.next }, dir))
        .text,
    ) as Page;
    expect(second.events.map((e) => e.at)).toEqual([at(2), at(1)]);
    expect(second.counts).toEqual(first.counts);
    const third = JSON.parse(
      (await call({ delivery_id: "d1", limit: 2, cursor: second.next }, dir))
        .text,
    ) as Page;
    expect(third.events.map((e) => e.at)).toEqual([at(0)]);
    expect(third.next).toBeUndefined();
  });

  it("the default page is 50 events, and a bad cursor is refused", async () => {
    const dir = install(
      Array.from({ length: 60 }, (_, i) => ({
        at: at(i),
        id: "many",
        agent: "lead",
        outcome: "repeat" as const,
      })),
    );
    const r = JSON.parse((await call({ delivery_id: "many" }, dir)).text) as {
      events: unknown[];
      counts: Record<string, number>;
      next?: string;
    };
    expect(r.events).toHaveLength(50);
    expect(r.counts.repeat).toBe(60);
    expect(r.next).toEqual(expect.any(String));
    const bad = await call({ delivery_id: "many", cursor: "x-y" }, dir);
    expect(bad.isError).toBe(true);
  });

  it("a why that holds text or a link is left out; a code is kept", async () => {
    const dir = install([
      {
        at: at(0),
        id: "w1",
        agent: "lead",
        outcome: "refused",
        why: "see https://hub.example/secret?x=1 for why",
      },
      { at: at(1), id: "w1", agent: "lead", outcome: "refused", why: "A b" },
      {
        at: at(2),
        id: "w1",
        agent: "lead",
        outcome: "held",
        why: "not_at_prompt",
      },
    ]);
    const r = JSON.parse((await call({ delivery_id: "w1" }, dir)).text) as {
      events: { outcome: string; why?: string }[];
    };
    expect(r.events.map((e) => e.why)).toEqual([
      "not_at_prompt",
      undefined,
      undefined,
    ]);
    expect(JSON.stringify(r)).not.toContain("hub.example");
  });

  it("a page asked for beyond the maximum is the maximum", async () => {
    const dir = install(
      Array.from({ length: 230 }, (_, i) => ({
        at: at(i),
        id: "big",
        agent: "lead",
        outcome: "repeat" as const,
      })),
    );
    const page = await journalPage(path.join(dir, "hub", "deliveries.jsonl"), {
      agent: "lead",
      limit: 1000,
    });
    expect(page.events).toHaveLength(JOURNAL_PAGE_MAX);
    expect(page.next).toEqual(expect.any(String));
  });
});
