import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  pruneStopped,
  removeAgent,
  resolveAgentsDeps,
  restoreAgents,
  stopAgent,
} from "../../../src/agents/agent-ops.js";
import {
  serverAgentStatus,
  startServerAgent,
  type ServerAgentDeps,
} from "../../../src/ui/cli/server-agent-ops.js";
import { purgeRemoved } from "../../../src/shared/agents/records.js";
import {
  SERVER_AGENT_PRESENT,
  SERVER_SCOPE,
} from "../../../src/shared/agents/server-agent.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const server: ServerAgentDeps = {
  title: () => "Acme",
  fresh: () => false,
  readSetting: () => undefined,
  saveSetting: () => undefined,
  readModel: () => undefined,
  saveModel: () => undefined,
  root: () => "/home/x/acme",
};

const d = (r: Rig) => resolveAgentsDeps(r.deps);
const mark = (r: Rig) => path.join(r.stateDir, SERVER_AGENT_PRESENT);
const record = (r: Rig) => path.join(r.stateDir, "agents", "server.json");
const status = (r: Rig) => serverAgentStatus(d(r), server);

async function ran(): Promise<Rig> {
  const r = await rig();
  await startServerAgent(d(r), {}, server);
  await stopAgent(d(r), "server", SERVER_SCOPE, { wait: false });
  r.made[0].exit(0);
  await settle();
  return r;
}

const purge = (r: Rig) => purgeRemoved(r.stateDir, 0, Date.now() + 1000);

describe("issue 2257: Den keeps a mark that its agent was not removed", () => {
  it("a start writes the mark", async () => {
    const r = await ran();
    expect(fs.existsSync(mark(r))).toBe(true);
    expect((await status(r)).kept).toBe(false);
  });

  it("an install with a record gets the mark at the first look", async () => {
    const r = await ran();
    fs.rmSync(mark(r));
    await status(r);
    expect(fs.existsSync(mark(r))).toBe(true);
  });

  it("removed: hidden, also after the hour's purge", async () => {
    const r = await ran();
    await removeAgent(d(r), "server", SERVER_SCOPE);
    expect(await status(r)).toMatchObject({ state: "none", kept: false });
    purge(r);
    expect(await status(r)).toMatchObject({ state: "none", kept: false });
    expect(fs.existsSync(mark(r))).toBe(false);
  });

  it("undoing the removal, or starting again, sets it again", async () => {
    const r = await ran();
    await removeAgent(d(r), "server", SERVER_SCOPE);
    restoreAgents(d(r), ["server"]);
    expect(fs.existsSync(mark(r))).toBe(true);
    await removeAgent(d(r), "server", SERVER_SCOPE);
    await startServerAgent(d(r), {}, server);
    expect(fs.existsSync(mark(r))).toBe(true);
  });

  it("pruned by age: not running, with the mark left", async () => {
    const r = await ran();
    await pruneStopped(d(r), 1, Date.now() + 3 * 86_400_000);
    expect(await status(r)).toMatchObject({ state: "none", kept: true });
  });

  it("no record and no mark: an old removal stays hidden", async () => {
    const r = await ran();
    fs.rmSync(record(r));
    fs.rmSync(mark(r));
    expect((await status(r)).kept).toBe(false);
  });

  it("an unreadable record is not known to be gone", async () => {
    const r = await ran();
    fs.writeFileSync(record(r), "{not json");
    expect((await status(r)).kept).toBe(false);
  });

  it("a failed agent list is not known to be gone", async () => {
    const r = await ran();
    fs.rmSync(record(r));
    const broken = {
      ...d(r),
      connectExisting: () => Promise.reject(new Error("host down")),
    };
    expect((await serverAgentStatus(broken, server)).kept).toBe(false);
  });

  it("a mark that can't be written doesn't fail the status read", async () => {
    const r = await ran();
    fs.rmSync(mark(r));
    fs.chmodSync(path.dirname(mark(r)), 0o500);
    try {
      expect((await status(r)).state).not.toBe("none");
    } finally {
      fs.chmodSync(path.dirname(mark(r)), 0o700);
    }
    expect(fs.existsSync(mark(r))).toBe(false);
  });
});
