import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  embedDelivery,
  SeenDeliveries,
} from "../../../src/hub-link/hub-delivery";
import { DeliveryLoop } from "../../../src/hub-link/hub-delivery-loop";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-late-age-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const MIN = 60_000;

function setup() {
  const st = { state: "stopped" as "stopped" | "idle" };
  const typed: string[] = [];
  const loop = new DeliveryLoop({
    hub: {
      stream: () => {
        throw Object.assign(new Error("no stream"), { kind: "refused" });
      },
      list: async () => [],
      ack: async () => undefined,
    },
    agents: {
      state: async () => st.state,
      type: async (_a, text) => {
        typed.push(text);
        return true;
      },
    },
    log: () => undefined,
    owner: () => null,
    seen: new SeenDeliveries(path.join(dir, "seen.json")),
  });
  return { loop, st, typed };
}

const notice = (id: string, text: string, agoMin: number) =>
  embedDelivery({
    id,
    agent: "ag-1",
    project: "web",
    origin: "Den GitHub watch",
    text,
    at: Date.now() - agoMin * MIN,
  });

describe("issue 3034: a notice that waited says how long ago it was sent", () => {
  it("a notice held 47 minutes is typed with its age on it", async () => {
    const t = setup();
    await t.loop.takeLocal(notice("w-1", "watch-one-done", 47));
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toHaveLength(1);
    expect(t.typed[0]).toContain("watch-one-done");
    expect(t.typed[0]).toMatch(/\b4[78]\b/);
  });

  it("a fresh notice is typed as it is", async () => {
    const t = setup();
    await t.loop.takeLocal(notice("w-2", "watch-two-done", 0));
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toEqual(["watch-two-done"]);
  });

  it("a batch gives each notice its own age, the fresh one none", async () => {
    const t = setup();
    await t.loop.takeLocal(notice("w-3", "old-three", 95));
    await t.loop.takeLocal(notice("w-4", "new-four", 0));
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toHaveLength(1);
    const [oldPart, newPart] = t.typed[0].split("\n\n---\n\n").slice(-2);
    expect(oldPart).toContain("old-three");
    expect(oldPart).toMatch(/\b9[56]\b/);
    expect(newPart).toBe("new-four");
  });

  it("a notice that starts with a from: line keeps that line first", async () => {
    const t = setup();
    await t.loop.takeLocal(
      notice("w-5", "from: Pat (verified)\nplease-look-five", 30),
    );
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toHaveLength(1);
    const [first, second, ...rest] = t.typed[0].split("\n");
    expect(first).toBe("from: Pat (verified)");
    expect(second).toMatch(/\b30\b/);
    expect(rest).toEqual(["please-look-five"]);
  });

  it("a notice under two minutes old is typed as it is", async () => {
    const t = setup();
    await t.loop.takeLocal(notice("w-6", "just-now-six", 1.5));
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toEqual(["just-now-six"]);
  });

  it("a notice two minutes old gets its age", async () => {
    const t = setup();
    await t.loop.takeLocal(notice("w-7", "two-min-seven", 2.1));
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toHaveLength(1);
    expect(t.typed[0]).toContain("two-min-seven");
    expect(t.typed[0]).toMatch(/\b2\b/);
  });

  it("a notice with a createdAt that is no date is typed as it is", async () => {
    const t = setup();
    await t.loop.takeLocal({
      ...notice("w-8", "no-date-eight", 0),
      createdAt: "not-a-date",
    });
    t.st.state = "idle";
    await t.loop.pump();
    expect(t.typed).toEqual(["no-date-eight"]);
  });
});
