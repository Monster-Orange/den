import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { agentSandboxPolicy } from "../../../src/shared/agents/sandbox.js";
import { ensureWebSecret } from "../../../src/sign-in/web-secret.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  createPersona,
  listPersonas,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const SHIPPED_BEFORE = [
  "be-dev",
  "devops",
  "fe-dev",
  "orchestrator",
  "planner",
  "reviewer",
  "tester",
  "ux-designer",
];

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const listed = (r: Rig) => listPersonas(resolveAgentsDeps(r.deps));
const ids = (r: Rig) => listed(r).map((p) => p.id);
const kept = (r: Rig, id: string) =>
  path.join(r.stateDir, "came-with-den", `${id}.md`);

async function bare(): Promise<Rig> {
  const r = await rig();
  for (const f of ["came-with-den", "came-with-den.json"])
    fs.rmSync(path.join(r.stateDir, f), { recursive: true, force: true });
  return r;
}

async function fromBefore(): Promise<Rig> {
  const r = await bare();
  fs.writeFileSync(path.join(r.stateDir, "web.secret"), Buffer.alloc(32, 7), {
    mode: 0o600,
  });
  return r;
}

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const own = (id: string, said: string) =>
  `---\nname: ${id}\nrole: reviewer\ndescription: ${said}\n---\n\n${said}\n`;

describe("2153: updating an install keeps every persona it had", () => {
  it("the shipped ones, its own and its edited copies, unchanged", async () => {
    const r = await fromBefore();
    const mine = new Map([
      [
        path.join(r.stateDir, "personas", "reviewer.md"),
        own("reviewer", "my edited copy"),
      ],
      [path.join(r.stateDir, "personas", "helper.md"), own("helper", "mine")],
    ]);
    for (const [f, text] of mine) put(f, text);
    ensureWebSecret(r.stateDir);
    expect(ids(r)).toEqual([...SHIPPED_BEFORE, "helper"].sort());
    for (const [f, text] of mine)
      expect(fs.readFileSync(f, "utf-8")).toBe(text);
    const by = new Map(listed(r).map((p) => [p.id, p]));
    expect(by.get("reviewer")).toMatchObject({ origin: "local" });
    expect(by.get("planner")).toMatchObject({
      origin: "builtin",
      standing: true,
    });
  });

  it("an install that only ever used the command line counts too", async () => {
    const r = await bare();
    writeRecord(r.stateDir, {
      id: "planner",
      persona: "planner",
      workspace: "north",
      runtime: "den-claude",
    } as never);
    expect(ids(r)).toEqual(SHIPPED_BEFORE);
  });

  it("copies over nothing already there", async () => {
    const r = await fromBefore();
    put(kept(r, "planner"), own("planner", "kept from a half-done run"));
    ids(r);
    expect(fs.readFileSync(kept(r, "planner"), "utf-8")).toBe(
      own("planner", "kept from a half-done run"),
    );
  });

  it("a copied persona deleted later stays deleted", async () => {
    const r = await fromBefore();
    expect(ids(r)).toContain("planner");
    fs.rmSync(kept(r, "planner"));
    ensureWebSecret(r.stateDir);
    expect(ids(r)).not.toContain("planner");
    expect(ids(r)).toContain("tester");
  });

  it("a project pointing at a shipped id keeps working", async () => {
    const r = await fromBefore();
    expect(await agents(r, "start", "-w", "north", "--persona", "be-dev")).toBe(
      0,
    );
    expect(readRecord(r.stateDir, "be-dev")).toMatchObject({
      persona: "be-dev",
      personaOrigin: "builtin",
    });
  });
});

describe("2153: a fresh install has none", () => {
  it.each([
    ["listing first", ["list", "serve"]],
    ["the web server first", ["serve", "list"]],
  ])("none offered, %s", async (_, order) => {
    const r = await bare();
    for (const step of order)
      if (step === "serve") ensureWebSecret(r.stateDir);
      else expect(ids(r)).toEqual([]);
    expect(ids(r)).toEqual([]);
    expect(fs.existsSync(path.join(r.stateDir, "came-with-den"))).toBe(false);
  });

  it("starting a shipped id is a plain refusal", async () => {
    const r = await bare();
    expect(
      await agents(r, "start", "-w", "north", "--persona", "planner"),
    ).toBe(2);
    expect(r.made).toHaveLength(0);
  });

  it("New persona works, and its agent starts", async () => {
    const r = await bare();
    ensureWebSecret(r.stateDir);
    const made = createPersona(resolveAgentsDeps(r.deps), {
      displayName: "First",
      role: "reviewer",
      category: "engineering",
      description: "My first.",
      instructions: "Review.",
      runtime: "den-claude",
    });
    expect(ids(r)).toEqual([made.id]);
    expect(await agents(r, "start", "-w", "north", "--persona", made.id)).toBe(
      0,
    );
  });
});

describe("2153: a sandboxed agent reads the personas, and can't write them", () => {
  it("the carried and Hub folders are readable, never writable", async () => {
    const r = await rig();
    const state = fs.realpathSync(r.stateDir);
    const p = agentSandboxPolicy({
      stateDir: state,
      distRoot: r.dir,
      gateDir: path.join(r.dir, "gate"),
      agentId: "planner",
    });
    for (const d of ["came-with-den", "hub-personas"]) {
      expect(p.readable).toContain(path.join(state, d));
      expect(p.writable).not.toContain(path.join(state, d));
    }
    expect(p.readableFiles).toContain(path.join(state, "came-with-den.json"));
    expect(p.readOnly).toContain(state);
  });
});
