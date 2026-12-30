import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  readsLeft,
  rememberAsked,
  takeBackReads,
} from "../../../src/coach/undo-reads.js";
import { addReadGrant, readGrants } from "../../../src/agents/read-grants.js";
import type { ApplyLink } from "../../../src/coach/applies.js";

const who = { workspace: "shop", agent: "worker" };
const home = path.join(fs.realpathSync(os.tmpdir()), "den-undo-home");
const folder = { full: path.join(home, "brand"), ...who };
const read = { approval: "a1", path: "~/brand" };
const link = (reads = [read]): ApplyLink => ({
  approval: "a1",
  at: "2026-11-23T00:00:00.000Z",
  reads,
});

let stateDir = "";
let restarted: string[] = [];
let withdrawn: string[] = [];
let state = "done";

const grant = () =>
  addReadGrant(stateDir, who, {
    path: folder.full,
    by: "coach",
    at: "2026-11-23T00:00:00.000Z",
  });

const deps = (settle: () => void = () => {}) => ({
  stateDir,
  home,
  finding: () => who,
  restart: (agent: string) => void restarted.push(agent),
  queue: () => ({
    get: () => ({ state, actor: "p", coach: {}, args: {} }),
    withdraw: (id: string) => {
      withdrawn.push(id);
      return { ok: true };
    },
    settled: async () => {
      settle();
      state = "done";
    },
  }),
});

beforeEach(() => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-undo-reads-"));
  restarted = [];
  withdrawn = [];
  state = "done";
  for (const approval of ["a1", "a2"])
    rememberAsked(stateDir, approval, folder);
});
afterEach(() => fs.rmSync(stateDir, { recursive: true, force: true }));

describe("Undo takes back the folder access of its Apply", () => {
  it("restarts the agent when access is removed", async () => {
    grant();
    const r = await takeBackReads(deps(), "f1", link(), []);
    expect(r.cut).toEqual([read.path]);
    expect(restarted).toEqual(["worker"]);
    expect(readGrants(stateDir, who)).toEqual([]);
  });

  it("removes access allowed while Undo was running", async () => {
    state = "running";
    const r = await takeBackReads(deps(grant), "f1", link(), []);
    expect(r.cut).toEqual([read.path]);
    expect(readGrants(stateDir, who)).toEqual([]);
  });

  it("keeps a folder another applied finding also asked for", async () => {
    grant();
    const other = link([{ ...read, approval: "a2" }]);
    const r = await takeBackReads(deps(), "f1", link(), [["f2", other]]);
    expect(r).toEqual({ cut: [], back: [], still: [read.path] });
    expect(restarted).toEqual([]);
    expect(readGrants(stateDir, who)).toHaveLength(1);
  });

  it("does not withdraw a waiting request another finding shares", async () => {
    state = "pending";
    await takeBackReads(deps(), "f1", link(), [["f2", link()]]);
    expect(withdrawn).toEqual([]);
  });

  it("finds the folder from the finding when the request and its record are gone", async () => {
    fs.rmSync(path.join(stateDir, "coach", "asked-reads.json"));
    grant();
    const d = deps();
    const gone = { ...d, queue: () => ({ ...d.queue(), get: () => null }) };
    const r = await takeBackReads(gone, "f1", link(), []);
    expect(r.cut).toEqual([read.path]);
    expect(readGrants(stateDir, who)).toEqual([]);
  });

  it("says the agent can still read when a folder above is allowed", async () => {
    grant();
    addReadGrant(stateDir, who, {
      path: home,
      by: "person",
      at: "2026-11-23T00:00:00.000Z",
    });
    const r = await takeBackReads(deps(), "f1", link(), []);
    expect(r).toEqual({ cut: [], back: [], still: [read.path] });
    expect(readGrants(stateDir, who).map((g) => g.path)).toEqual([home]);
    expect(readsLeft(stateDir, "f1")).toEqual([read.path]);
  });
});
