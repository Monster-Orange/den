import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  HubAgentTokens,
  type HubAgentTokensDeps,
} from "../../../src/hub-link/hub-agent-tokens.js";
import { agentsNotCovered } from "../../../src/hub-link/hub-agent-grant.js";
import { HubCallError } from "../../../src/hub-link/hub.js";
import { hubAgentTokenLines } from "../../../src/doctor/doctor-command.js";
import { readAgentTokenProblems } from "../../../src/hub-link/hub-agent-tokens.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const HUB = { url: "https://hub.example.test", token: "install_TESTONLY_1" };
const ada = { id: "ada", name: "Ada", workspace: "north" };

const forbidden = () =>
  new HubCallError("forbidden", "no", "agents_not_covered", 403);
const revoked = () => new HubCallError("rejected", "no", undefined, 401);
const outage = () => new HubCallError("unreachable", "no");
const absent = () => new HubCallError("refused", "no", "not_found", 404);

function rig(o: Partial<HubAgentTokensDeps> = {}) {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-retry-"));
  dirs.push(stateDir);
  const s = { now: 1_000_000, fail: [] as (() => Error)[], mints: 0 };
  let covered = 0;
  const make = () =>
    new HubAgentTokens({
      stateDir: () => stateDir,
      settings: () => ({ enabled: true, retrySeconds: 60, maxAgeDays: 0 }),
      now: () => s.now,
      mint: async () => {
        s.mints += 1;
        const f = s.fail.shift();
        if (f) throw f();
        return { token: `agent_TESTONLY_${s.mints}`, tokenId: `t${s.mints}` };
      },
      sleep: async () => undefined,
      onCovered: () => void (covered += 1),
      log: () => undefined,
      ...o,
    });
  return { stateDir, s, make, covered: () => covered };
}

describe("an agent's own Hub token is asked for again", () => {
  it("a refusal is retried with a growing wait, and success clears the mark", async () => {
    const r = rig();
    const b = r.make();
    r.s.fail = [forbidden, forbidden];
    expect(await b.tokenFor(HUB, ada)).toBeNull();
    expect(agentsNotCovered(r.stateDir, HUB.url)).toBe(true);
    r.s.now += 4_000;
    expect(await b.tokenFor(HUB, ada)).toBeNull();
    expect(r.s.mints).toBe(1);
    r.s.now += 2_000;
    expect(await b.tokenFor(HUB, ada)).toBeNull();
    expect(r.s.mints).toBe(2);
    r.s.now += 9_000;
    expect(await b.tokenFor(HUB, ada)).toBeNull();
    expect(r.s.mints).toBe(2);
    r.s.now += 2_000;
    expect(await b.tokenFor(HUB, ada)).toBe("agent_TESTONLY_3");
    expect(agentsNotCovered(r.stateDir, HUB.url)).toBe(false);
    expect(r.covered()).toBe(1);
  });

  it("a restart asks at once", async () => {
    const r = rig();
    r.s.fail = [forbidden];
    expect(await r.make().tokenFor(HUB, ada)).toBeNull();
    expect(await r.make().tokenFor(HUB, ada)).toBe("agent_TESTONLY_2");
    expect(agentsNotCovered(r.stateDir, HUB.url)).toBe(false);
  });

  it("a revoked connection stops the asking until Den has a new install token", async () => {
    const r = rig();
    const b = r.make();
    r.s.fail = [revoked];
    expect(await b.tokenFor(HUB, ada)).toBeNull();
    expect(agentsNotCovered(r.stateDir, HUB.url)).toBe(true);
    r.s.now += 86_400_000;
    expect(await b.tokenFor(HUB, { ...ada, id: "bob" })).toBeNull();
    expect(r.s.mints).toBe(1);
    expect(
      await b.tokenFor({ ...HUB, token: "install_TESTONLY_2" }, ada),
    ).toBe("agent_TESTONLY_2");
  });

  it("a short outage is retried inside the same call", async () => {
    const r = rig();
    r.s.fail = [outage, outage];
    expect(await r.make().tokenFor(HUB, ada)).toBe("agent_TESTONLY_3");
  });

  it("the install token stands in only for the server agent, the setting turned off, or a Hub without agent tokens", async () => {
    const r = rig();
    const b = r.make();
    r.s.fail = [forbidden];
    await b.tokenFor(HUB, ada);
    expect(b.installTokenAllowed(HUB, ada)).toBe(false);
    expect(
      b.installTokenAllowed(HUB, { id: "server", workspace: "north" }),
    ).toBe(true);
    const off = rig({
      settings: () => ({ enabled: false, retrySeconds: 60, maxAgeDays: 0 }),
    }).make();
    expect(off.installTokenAllowed(HUB, ada)).toBe(true);
    const old = rig();
    const o = old.make();
    old.s.fail = [absent];
    expect(await o.tokenFor(HUB, ada)).toBeNull();
    expect(o.installTokenAllowed(HUB, ada)).toBe(true);
  });
});

describe("which refusals keep the install token", () => {
  const roleCannotMint = () =>
    new HubCallError("forbidden", "no", "agents_manage_missing", 403);
  const plain403 = () => new HubCallError("forbidden", "no", "other_code", 403);
  const bare403 = () => new HubCallError("forbidden", "no", undefined, 403);
  const roleSentence = () =>
    new HubCallError("forbidden", "no", "A sentence naming the role", 403);

  it("a 403 with any other code, or none, does not put the install token back", async () => {
    for (const refuse of [plain403, bare403, roleSentence]) {
      const r = rig();
      const b = r.make();
      r.s.fail = [refuse];
      expect(await b.sendToken(HUB, ada)).toBeNull();
      expect(b.installTokenAllowed(HUB, ada)).toBe(false);
      expect(agentsNotCovered(r.stateDir, HUB.url)).toBe(false);
      r.s.now += 6_000;
      expect(await b.sendToken(HUB, ada)).toBe("agent_TESTONLY_2");
    }
  });

  it("the role that cannot mint: the install token stands, one log line says so, and no token is logged", async () => {
    const lines: string[] = [];
    const r = rig({ log: (l) => void lines.push(l) });
    const b = r.make();
    r.s.fail = [roleCannotMint, roleCannotMint];
    expect(await b.sendToken(HUB, ada)).toBe(HUB.token);
    r.s.now += 6_000;
    expect(await b.sendToken(HUB, ada)).toBe(HUB.token);
    expect(lines.filter((l) => l.includes("hub_role_cannot_mint"))).toHaveLength(
      1,
    );
    expect(lines.join("\n")).not.toContain(HUB.token);
  });

  it("den doctor says it for that role, and still fails for a plain refusal", async () => {
    const r = rig();
    const b = r.make();
    r.s.fail = [roleCannotMint];
    await b.tokenFor(HUB, ada);
    let d = hubAgentTokenLines(readAgentTokenProblems(r.stateDir));
    expect(d.lines.join("\n")).toContain("hub_role_cannot_mint");
    expect(d.checks[0]).toMatchObject({
      id: "hub:agent-token:ada",
      status: "warn",
    });
    const q = rig();
    const c = q.make();
    q.s.fail = [plain403];
    await c.tokenFor(HUB, ada);
    d = hubAgentTokenLines(readAgentTokenProblems(q.stateDir));
    expect(d.lines.join("\n")).not.toContain("hub_role_cannot_mint");
    expect(d.checks[0]).toMatchObject({ status: "fail" });
  });
});

