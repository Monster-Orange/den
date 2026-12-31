import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SeenDeliveries } from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type AgentState,
} from "../../../src/hub-link/hub-delivery-loop";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-noresume-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const dv = (id: string) => ({
  id,
  agent: "ag-1",
  project: "web",
  thread: {
    kind: "comment",
    id: `th_${id}`,
    url: `https://hub.example.test/a/doc#th_${id}`,
  },
  author: {
    id: "u_me",
    login: "pat",
    name: "Pat Example",
    kind: "person",
    verified: "hub_session",
  },
  body: `comment ${id}`,
  created_at: "2026-11-12T18:00:00Z",
});

function world() {
  const w = {
    state: "stopped" as AgentState,
    lost: false,
    typed: [] as string[],
    gone: [] as { agent: string; n: number; why: string }[],
  };
  const loop = () =>
    new DeliveryLoop({
      hub: {
        stream: () => {
          throw Object.assign(new Error("no stream"), { kind: "refused" });
        },
        list: async () => [],
        ack: async () => undefined,
      },
      agents: {
        state: async () => w.state,
        cannotResume: () => w.lost,
        type: async (_a, text) => {
          w.typed.push(text);
          return true;
        },
      },
      owner: () => ({ ownerId: "u_me" }),
      seen: new SeenDeliveries(path.join(dir, "seen.json")),
      gone: (agent, n, why) => w.gone.push({ agent, n, why }),
    });
  return Object.assign(w, { loop });
}

const failed = (l: DeliveryLoop) => l.notDelivered().map((g) => [g.id, g.why]);

describe("issue 2886: an agent that can't be resumed fails what waits for it", () => {
  it("gives the waiting items up, with the reason", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    await l.take(dv("d2"));
    expect(failed(l)).toEqual([]);
    w.lost = true;
    await l.pump();
    expect(failed(l)).toEqual([
      ["d1", "cannot_resume"],
      ["d2", "cannot_resume"],
    ]);
    expect(w.gone).toEqual([{ agent: "ag-1", n: 2, why: "cannot_resume" }]);
    w.lost = false;
    w.state = "idle";
    await l.pump();
    expect(w.typed).toEqual([]);
  });

  it("keeps holding a merely stopped agent's items, then types them once", async () => {
    const w = world();
    const l = w.loop();
    await l.take(dv("d1"));
    await l.pump();
    expect(failed(l)).toEqual([]);
    w.state = "idle";
    await l.pump();
    expect(w.typed).toHaveLength(1);
  });

  it("still has them as not delivered after a Den restart", async () => {
    const w = world();
    const first = w.loop();
    await first.take(dv("d1"));
    w.lost = true;
    await first.pump();
    expect(failed(w.loop())).toEqual([["d1", "cannot_resume"]]);
  });

  it("fails an item held across a Den restart once resume is refused", async () => {
    const w = world();
    await w.loop().take(dv("d1"));
    const after = w.loop();
    w.lost = true;
    await after.take(dv("d1"));
    await after.pump();
    expect(failed(after)).toEqual([["d1", "cannot_resume"]]);
  });
});
