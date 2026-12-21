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
