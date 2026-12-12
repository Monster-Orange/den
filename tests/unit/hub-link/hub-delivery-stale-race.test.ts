import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type DeliveryLoopDeps,
} from "../../../src/hub-link/hub-delivery-loop";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-stale-race-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const dv = (id: string, project: string) => ({
  id,
  agent: "ag-1",
  project,
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: `https://hub.example.test/a#${id}`,
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat",
    kind: "person",
    verified: "hub_session",
  },
  body: `comment ${id}`,
  createdAt: "2026-12-08T09:59:00Z",
});

describe("a delivery that arrives while a dropped one is being reported", () => {
  it("is not lost: it is still queued, then typed exactly once", async () => {
    const state = "idle";
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => (release = r));
    const typed: string[] = [];
    const refused: string[] = [];
    const loop = new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no stream"), { kind: "refused" });
        },
        list: async () => [],
        ack: async (id: string, body: { state: string }) => {
          if (body.state !== "refused") return undefined;
          refused.push(id);
          await held;
          return undefined;
        },
      },
      agents: {
        state: async () => state,
        type: async (_a: string, text: string) => {
          typed.push(text);
          return true;
        },
        owns: async (_a: string, p: string) => p === "web",
      },
      owner: () => ({ ownerId: "u_me" }),
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      now: () => Date.parse("2026-12-08T10:00:00Z"),
    } as unknown as DeliveryLoopDeps);

    const first = loop.take(dv("stale1", "api"));
    for (let i = 0; i < 50 && !refused.length; i++)
      await new Promise((r) => setTimeout(r, 10));
    expect(refused).toEqual(["stale1"]);

    const arrived = loop.take(dv("fresh2", "web"));
    await new Promise((r) => setTimeout(r, 100));
    release();
    await Promise.all([first, arrived]);
    await loop.pump();

    expect(typed).toHaveLength(1);
    expect(typed[0]).toContain("fresh2");
    expect(typed[0]).not.toContain("stale1");
  }, 30_000);
});
