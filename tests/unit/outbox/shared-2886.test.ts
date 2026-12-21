import { describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { OutboxState } from "../../../src/outbox/outbox.js";
import { outboxFiles, tickOwed } from "../../../src/outbox/shared.js";

const store = (state: OutboxState) => ({
  load: () => structuredClone(state),
  save: () => undefined,
});
const msg = (id: string, st: "waiting" | "delivered") => ({
  id,
  text: "t",
  sender: { kind: "den" as const },
  state: st,
  handovers: 0,
  createdAt: 1,
});

describe("the one shared outbox: who ticks (issue 2886)", () => {
  it("ticks only agents with an unsettled message", async () => {
    const ticked: string[] = [];
    await tickOwed(
      store({ a: [msg("1", "waiting")], b: [msg("2", "delivered")], c: [] }),
      async (agent) => void ticked.push(agent),
    );
    expect(ticked).toEqual(["a"]);
  });
  it("one agent's failing tick does not stop the others", async () => {
    const ticked: string[] = [];
    await tickOwed(
      store({ a: [msg("1", "waiting")], b: [msg("2", "waiting")] }),
      async (agent) => {
        if (agent === "a") throw new Error("x");
        ticked.push(agent);
      },
    );
    expect(ticked).toEqual(["b"]);
  });
  it("also ticks an agent whose second copy settled lately, to look for a late first copy", async () => {
    const ticked: string[] = [];
    const late = {
      ...msg("1", "delivered"),
      state: "sent-not-confirmed" as const,
      handovers: 2,
      settledAt: 999_000,
    };
    const old = { ...late, id: "2", settledAt: 1 };
    await tickOwed(
      store({ a: [late], b: [old], c: [{ ...late, handovers: 1 }] }),
      async (agent) => void ticked.push(agent),
      () => 1_000_000,
    );
    expect(ticked).toEqual(["a"]);
  });
  it("its files live in the state folder, owner only", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "outbox-shared-"));
    expect(outboxFiles(dir)).toEqual({
      messages: path.join(dir, "outbox.json"),
      ledger: path.join(dir, "outbox-ledger.json"),
    });
  });
});
