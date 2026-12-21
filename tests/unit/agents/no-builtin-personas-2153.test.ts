import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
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

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const listed = (r: Rig) => listPersonas(resolveAgentsDeps(r.deps));
const ids = (r: Rig) => listed(r).map((p) => p.id);

async function bare(): Promise<Rig> {
  const r = await rig();
  fs.rmSync(path.join(r.stateDir, "personas"), {
    recursive: true,
    force: true,
  });
  return r;
}

describe("2153: a Den has no persona of its own", () => {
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

  it("an install from before keeps the personas it has, and adds none", async () => {
    const r = await bare();
    fs.writeFileSync(path.join(r.stateDir, "web.secret"), Buffer.alloc(32, 7), {
      mode: 0o600,
    });
    const file = path.join(r.stateDir, "personas", "helper.md");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      "---\nname: helper\nrole: reviewer\ndescription: mine\n---\n\nmine\n",
    );
    ensureWebSecret(r.stateDir);
    expect(ids(r)).toEqual(["helper"]);
    expect(fs.existsSync(path.join(r.stateDir, "came-with-den"))).toBe(false);
    expect(fs.existsSync(path.join(r.stateDir, "came-with-den.json"))).toBe(
      false,
    );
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
  it("the Hub and own folders are readable, never writable", async () => {
    const r = await rig();
    const state = fs.realpathSync(r.stateDir);
    const p = agentSandboxPolicy({
      stateDir: state,
      distRoot: r.dir,
      gateDir: path.join(r.dir, "gate"),
      agentId: "planner",
    });
    for (const d of ["personas", "hub-personas"]) {
      expect(p.readable).toContain(path.join(state, d));
      expect(p.writable).not.toContain(path.join(state, d));
    }
    expect(p.readable).not.toContain(path.join(state, "came-with-den"));
    expect(p.readOnly).toContain(state);
  });
});
