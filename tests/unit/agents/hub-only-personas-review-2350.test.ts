import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { personaFor } from "../../../src/agents/persona-pin.js";
import { reconcileAgentPersonas } from "../../../src/agents/persona-reconcile.js";
import { addPersonaNewer, personas } from "../../../src/agents/personas-cli.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import {
  listRecords,
  readRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { hubOffers } from "./helpers/hub-offers.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(60_000);
afterEach(cleanupRigs);

async function runningOn(r: Rig, persona: string, id: string): Promise<void> {
  expect(
    await cmdAgents(
      ["start", "-w", "north", "--persona", persona, "--id", id],
      r.deps,
    ),
  ).toBe(0);
}

function dropLocal(r: Rig): void {
  fs.rmSync(path.join(r.stateDir, "personas"), { recursive: true });
  for (const rec of listRecords(r.stateDir))
    writeRecord(r.stateDir, { ...rec, personaOrigin: "builtin" });
}

const gone = (r: Rig) =>
  new NotificationStore(r.stateDir)
    .list()
    .filter((n) => n.msg?.key === "bell.m.personaGone");

describe("2350 review: only an approved Hub offer is moved to", () => {
  it("a draft-only id neither moves the agent nor flags it", async () => {
    const r = await rig();
    await runningOn(r, "planner", "a1");
    dropLocal(r);
    const before = readRecord(r.stateDir, "a1");
    await hubOffers(r, ["planner"], ["planner"]);
    const d = resolveAgentsDeps(r.deps);
    const out = reconcileAgentPersonas(d);
    expect(out.moved).toEqual([]);
    expect(out.flagged).toEqual([]);
    expect(gone(r)).toHaveLength(0);
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    expect(
      personaFor(d, readRecord(r.stateDir, "a1"), personas(d, "north")),
    ).toBeUndefined();
  });

  it("an approved offer of another id still moves its agent", async () => {
    const r = await rig();
    await runningOn(r, "planner", "a1");
    await runningOn(r, "reviewer", "a2");
    dropLocal(r);
    await hubOffers(r, ["planner", "reviewer"], ["planner"]);
    const out = reconcileAgentPersonas(resolveAgentsDeps(r.deps));
    expect(out.moved).toEqual([
      { agent: "a2", from: "reviewer", to: "hub.reviewer" },
    ]);
  });
});

describe("2350 review: a local hub.<slug> file is not a Hub offer", () => {
  it("the agent does not move to it, and resolves to nothing there", async () => {
    const r = await rig();
    await runningOn(r, "planner", "a1");
    fs.rmSync(path.join(r.stateDir, "personas", "planner.md"));
    fs.writeFileSync(
      path.join(r.stateDir, "personas", "hub.planner.md"),
      "---\nname: hub.planner\nrole: reviewer\ndescription: mine\n---\n\nMine.\n",
    );
    await hubOffers(r, ["reviewer"]);
    const d = resolveAgentsDeps(r.deps);
    const before = readRecord(r.stateDir, "a1");
    const out = reconcileAgentPersonas(d);
    expect(out.moved).toEqual([]);
    expect(readRecord(r.stateDir, "a1")).toEqual(before);
    expect(
      personaFor(d, readRecord(r.stateDir, "a1"), personas(d, "north")),
    ).toBeUndefined();
  });
});

describe("2350 review: a moved agent still shows the newer text on offer", () => {
  it("keeps its launched hash, has no pin or tag, and its row says newer", async () => {
    const r = await rig();
    await runningOn(r, "reviewer", "a1");
    const launched = readRecord(r.stateDir, "a1")!;
    dropLocal(r);
    await hubOffers(r, ["reviewer"]);
    const d = resolveAgentsDeps(r.deps);
    reconcileAgentPersonas(d);
    const rec = readRecord(r.stateDir, "a1")!;
    expect(rec).toMatchObject({
      persona: "hub.reviewer",
      personaOrigin: "hub",
      personaHash: launched.personaHash,
    });
    expect(rec.personaPin).toBeUndefined();
    expect(rec.personaHubTag).toBeUndefined();
    const rows = [{ agent: "a1" }] as unknown as Parameters<
      typeof addPersonaNewer
    >[1];
    addPersonaNewer(d, rows, [rec], "north");
    expect(
      (rows[0] as unknown as { personaNewer?: { hash: string } }).personaNewer
        ?.hash,
    ).toMatch(/^[0-9a-f]{64}$/);
  });
});
