import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop";
import type { HeldCode } from "../../../src/hub-link/hub-delivery-types";
import type { JournalEntry } from "../../../src/hub-link/hub-delivery-journal";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-type-refused-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function setup() {
  const st = {
    accept: false,
    why: "draft" as HeldCode | null,
    atPrompt: true,
  };
  const events: JournalEntry[] = [];
  const logs: string[] = [];
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      state: async () => "idle",
      why: async () => st.why,
      notAtPrompt: () => !st.atPrompt,
      type: async () => st.accept,
    },
    journal: (e: JournalEntry) => events.push(e),
    log: (m: string) => logs.push(m),
    owner: () => null,
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  return { loop, st, events, logs };
}

const notice = embedDelivery({
  id: "watch-1",
  agent: "ag-1",
  project: "web",
  origin: "Den GitHub watch",
  text: "watch-one-done",
  at: Date.now(),
});

const held = (events: JournalEntry[]) =>
  events.filter((e) => e.outcome === "held").map((e) => e.why);
const refusals = (logs: string[]) =>
  logs.filter((l) => l.includes("couldn't type"));

describe("issue 3034: why a notice Den could not type is held", () => {
  it("journals one held event with the reason, however many tries", async () => {
    const t = setup();
    await t.loop.takeLocal(notice);
    for (let i = 0; i < 4; i++) await t.loop.pump();
    expect(held(t.events)).toEqual(["draft"]);
  });

  it("journals again when the reason changes", async () => {
    const t = setup();
    await t.loop.takeLocal(notice);
    await t.loop.pump();
    await t.loop.pump();
    t.st.why = null;
    t.st.atPrompt = false;
    await t.loop.pump();
    await t.loop.pump();
    expect(held(t.events)).toEqual(["draft", "not_at_prompt"]);
  });

  it("puts the reason in the log line of every refused try", async () => {
    const t = setup();
    await t.loop.takeLocal(notice);
    await t.loop.pump();
    await t.loop.pump();
    const lines = refusals(t.logs);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l).toContain("reason=draft");
  });

  it("a notice that is typed has no held event", async () => {
    const t = setup();
    t.st.accept = true;
    await t.loop.takeLocal(notice);
    await t.loop.pump();
    expect(held(t.events)).toEqual([]);
    expect(refusals(t.logs)).toEqual([]);
  });
});
