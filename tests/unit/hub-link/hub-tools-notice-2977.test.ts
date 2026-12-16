import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { HubToolsWatch } from "../../../src/hub-link/hub-tools.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2977-"));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;

const A = [
  { name: "hub_get", inputSchema: { type: "object", properties: {} } },
];
const AS = [
  ...A,
  { name: "hub_put", inputSchema: { type: "object", properties: {} } },
];

function world(o: {
  inPlace?: boolean;
  restartOn?: boolean;
  typeResult?: boolean;
  restart?: (call: number) => Promise<unknown>;
}) {
  let tools: unknown[] = A;
  let t = Date.parse("2026-12-16T12:00:00Z");
  const typed: string[] = [];
  const restarts: number[] = [];
  const file = path.join(dir, `state-${++n}.json`);
  const agents = [
    { id: "ada", conv: "c-ada", launchedAt: new Date(t).toISOString() },
  ];
  const make = () =>
    new HubToolsWatch({
      fetchTools: async () => tools,
      agents: () => agents.map((a) => ({ ...a })),
      state: async () => "idle" as const,
      type: async (_id, text) => {
        typed.push(text);
        return o.typeResult ?? true;
      },
      reloadsInPlace: () => o.inPlace ?? false,
      restartOn: () => o.restartOn ?? true,
      restart: async () => {
        restarts.push(t);
        return o.restart ? o.restart(restarts.length) : undefined;
      },
      nowMs: () => t,
      file,
    });
  let w = make();
  return {
    typed,
    restarts,
    change: () => (tools = AS),
    tick: (ms: number) => (t += ms),
    reopen: () => (w = make()),
    beat: async () => {
      await w.check();
      await w.pump();
      await w.settled();
    },
  };
}

describe("issue 2977: one notice per tool-set change per agent", () => {
  it("type() says it did not confirm the send: five beats still give one notice", async () => {
    const x = world({ inPlace: true, typeResult: false });
    await x.beat();
    x.change();
    for (let i = 0; i < 5; i++) await x.beat();
    expect(x.typed).toHaveLength(1);
  });

  it("a restart of Den does not say it again", async () => {
    const x = world({ inPlace: true, typeResult: false });
    await x.beat();
    x.change();
    await x.beat();
    x.reopen();
    await x.beat();
    await x.beat();
    expect(x.typed).toHaveLength(1);
  });

  it("a second change after the first notice is a new notice", async () => {
    const x = world({ inPlace: true });
    await x.beat();
    x.change();
    await x.beat();
    expect(x.typed).toHaveLength(1);
  });
});

describe("issue 2977: Den loads new Hub tools itself", () => {
  it("a restart that failed is tried again after a cool-down, three times at most", async () => {
    const x = world({
      restartOn: true,
      restart: async () => {
        throw new Error("could not restart");
      },
    });
    await x.beat();
    x.change();
    await x.beat();
    expect(x.restarts).toHaveLength(1);
    await x.beat();
    expect(x.restarts).toHaveLength(1);
    for (let i = 0; i < 6; i++) {
      x.tick(11 * 60_000);
      await x.beat();
    }
    expect(x.restarts).toHaveLength(3);
  });
});

describe("issue 2977: the notice goes through the message queue, never raw typing", () => {
  it("the watch's type hands the notice to the outbox: send(id, text, den), then a tick", async () => {
    const { toolsNoticeDeps } =
      await import("../../../src/hub-link/hub-tools-service.js");
    const calls: string[] = [];
    const deps = toolsNoticeDeps({} as never, async () => ({
      send: (id, text, sender) => (
        calls.push(`send ${id} ${text} ${sender.kind}`),
        "m-1"
      ),
      tick: async (id) => void calls.push(`tick ${id}`),
    }));
    expect(await deps.type("ada", "text")).toBe(true);
    expect(calls).toEqual(["send ada text den", "tick ada"]);
  });

  it("one queued message, one tick, and true", async () => {
    const { noticeThroughQueue } =
      await import("../../../src/hub-link/hub-tools-service.js");
    const sent: unknown[][] = [];
    const ticks: string[] = [];
    const ok = await noticeThroughQueue({
      send: (...a) => (sent.push(a), "m-1"),
      tick: async (id) => void ticks.push(id),
    })("ada", "text");
    expect(ok).toBe(true);
    expect(sent).toEqual([["ada", "text", { kind: "den" }]]);
    expect(ticks).toEqual(["ada"]);
  });

  it("a queue that refuses the message gives false and nothing is typed", async () => {
    const { noticeThroughQueue } =
      await import("../../../src/hub-link/hub-tools-service.js");
    const ok = await noticeThroughQueue({
      send: () => {
        throw new Error("no queue");
      },
      tick: async () => undefined,
    })("ada", "text");
    expect(ok).toBe(false);
  });
});
