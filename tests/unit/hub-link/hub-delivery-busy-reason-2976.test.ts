import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import {
  DeliveryLoop,
  type DeliveryHub,
} from "../../../src/hub-link/hub-delivery-loop";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-busy-why-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function setup() {
  const st = { state: "busy" as "busy" | "idle", why: "recent_output" };
  const logs: string[] = [];
  const typed: string[] = [];
  const hub: DeliveryHub = {
    stream: () => {
      throw Object.assign(new Error("no stream"), { kind: "refused" });
    },
    list: async () => [],
    ack: async () => undefined,
  };
  const loop = new DeliveryLoop({
    hub,
    agents: {
      state: async () => st.state,
      busyReason: () => (st.state === "busy" ? st.why : null),
      type: async (_a, text) => {
        typed.push(text);
        return true;
      },
    },
    log: (m: string) => logs.push(m),
    owner: () => null,
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  return { loop, st, logs, typed };
}

const grant = embedDelivery({
  id: "gate-cpu-1-granted-1",
  agent: "ag-1",
  project: "web",
  origin: "Den gate slots",
  text: "granted",
  at: Date.now(),
});

const reasons = (logs: string[]) =>
  logs.flatMap((l) => {
    const m = /holding .* for ag-1: reason=(\w+)/.exec(l);
    return m ? [m[1]] : [];
  });

describe("issue 2976: why a notice is held for a busy agent", () => {
  it("names the exact busy reason, once per change", async () => {
    const t = setup();
    await t.loop.takeLocal(grant);
    await t.loop.pump();
    await t.loop.pump();
    expect(reasons(t.logs)).toEqual(["recent_output"]);
    t.st.why = "draft";
    await t.loop.pump();
    await t.loop.pump();
    expect(reasons(t.logs)).toEqual(["recent_output", "draft"]);
    expect(t.typed).toEqual([]);
  });
});
