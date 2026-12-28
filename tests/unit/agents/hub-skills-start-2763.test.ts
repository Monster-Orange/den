import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { resolveAgentsDeps } from "../../../src/agents/agent-ops.js";
import { startAgent } from "../../../src/agents/start-cli.js";
import { startFresh } from "../../../src/agents/lifecycle-cli.js";
import { hubPersonaRoute } from "../../../src/agents/hub-persona-routes.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import {
  hubSkillsKey,
  keepHubBlob,
  writeHubSkills,
  type HubSkill,
} from "../../../src/shared/agents/hub-skills-store.js";
import { cleanupRigs, rig, type Rig } from "./helpers/rig.js";

jest.setTimeout(30_000);
afterEach(cleanupRigs);

const URL = "https://hub.example.test";

function skill(r: Rig, name: string, more: Partial<HubSkill> = {}): HubSkill {
  const key = hubSkillsKey(URL);
  const sha256 = createHash("sha256").update(name).digest("hex");
  keepHubBlob(r.stateDir, key, sha256, Buffer.from(name));
  return {
    pack: "acme",
    name,
    version: 1,
    draft: false,
    description: name,
    hasCode: false,
    codeHash: null,
    from: [{ kind: "company" }],
    files: [{ path: "SKILL.md", sha256, bytes: name.length, code: false }],
    key,
    ...more,
  };
}

async function started(on: boolean | undefined, url: string = URL) {
  const r = await rig();
  const cfg = path.join(r.dir, "claude-config");
  fs.mkdirSync(cfg);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg };
  r.config.skillPacks = {
    den: undefined,
    user: { on: false },
    hub: [undefined, { url, ...(on === undefined ? {} : { skills: on }) }],
  };
  writeHubSkills(r.stateDir, {
    skills: [skill(r, "notes"), skill(r, "deploy", { hasCode: true })],
    onlyPersonas: [],
  });
  const code = await cmdAgents(
    ["start", "-w", "north", "--persona", "planner"],
    r.deps,
  );
  expect(code).toBe(0);
  const args = r.made[0].args;
  const dirs = args.filter((_, i) => args[i - 1] === "--plugin-dir");
  return { r, dirs, args, said: r.err.join("\n") };
}

describe("2763: skills from Hub at an agent's start", () => {
  it("on: the pack is a plugin folder the agent can't edit", async () => {
    const { r, dirs, args, said } = await started(true);
    expect(said).toContain("acme:deploy");
    expect(dirs).toHaveLength(1);
    expect(fs.readdirSync(path.join(dirs[0], "skills"))).toEqual(["notes"]);
    const settings = fs.readFileSync(
      args[args.indexOf("--settings") + 1],
      "utf-8",
    );
    expect(JSON.parse(settings).permissions.deny).toContain(
      `Edit(/${path.resolve(dirs[0])}/**)`,
    );
    expect(dirs[0].startsWith(r.stateDir)).toBe(true);
  });

  it("unset with a Hub linked: the agent is given them", async () => {
    const { dirs } = await started(undefined);
    expect(dirs).toHaveLength(1);
  });

  it("unset with no Hub url: the agent is given none", async () => {
    const { dirs } = await started(undefined, "");
    expect(dirs).toEqual([]);
  });

  it("off: the agent is given none", async () => {
    const { dirs } = await started(false);
    expect(dirs).toEqual([]);
  });
});

async function rigWith(on = true) {
  const r = await rig();
  const cfg = path.join(r.dir, "claude-config");
  fs.mkdirSync(cfg, { recursive: true });
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg };
  r.deps.stopWaitMs = 3_000;
  r.config.skillPacks = {
    den: undefined,
    user: { on: false },
    hub: [undefined, { url: URL, skills: on }],
  };
  writeHubSkills(r.stateDir, {
    skills: [
      skill(r, "notes"),
      skill(r, "tidy"),
      skill(r, "deploy", { hasCode: true }),
    ],
    onlyPersonas: [],
  });
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
  return r;
}

const plugged = (r: Rig, i: number) => {
  const a = r.made[i].args;
  return fs.readdirSync(path.join(a[a.indexOf("--plugin-dir") + 1], "skills"));
};

describe("2763: the choice made in Start agent", () => {
  it("an unticked skill stays off for that agent, now and after a resume", async () => {
    const r = await rigWith();
    await startAgent(resolveAgentsDeps(r.deps), {
      workspace: "north",
      persona: "planner",
      skillsOff: ["acme:notes"],
    });
    expect(plugged(r, 0)).toEqual(["tidy"]);
    expect(readRecord(r.stateDir, "planner")).toMatchObject({
      skillsOff: ["acme:notes"],
    });
    expect(await cmdAgents(["stop", "planner"], r.deps)).toBe(0);
    expect(await cmdAgents(["resume", "planner"], r.deps)).toBe(0);
    expect(plugged(r, 1)).toEqual(["tidy"]);
  });

  it("a fresh start of a stopped agent keeps the choice", async () => {
    const r = await rigWith();
    await startAgent(resolveAgentsDeps(r.deps), {
      workspace: "north",
      persona: "planner",
      skillsOff: ["acme:notes"],
    });
    expect(await cmdAgents(["stop", "planner"], r.deps)).toBe(0);
    await startFresh(resolveAgentsDeps(r.deps), "planner");
    expect(plugged(r, 1)).toEqual(["tidy"]);
    expect(readRecord(r.stateDir, "planner")).toMatchObject({
      skillsOff: ["acme:notes"],
    });
  });

  it("with nothing unticked, every skill without code is given", async () => {
    const r = await rigWith();
    await startAgent(resolveAgentsDeps(r.deps), {
      workspace: "north",
      persona: "planner",
    });
    expect(plugged(r, 0)).toEqual(["notes", "tidy"]);
    expect(readRecord(r.stateDir, "planner")?.skillsOff).toBeUndefined();
  });
});

function asked(r: Rig, query: string) {
  let body = "";
  let status = 0;
  const res = {
    setHeader: () => undefined,
    writeHead: (s: number) => {
      status = s;
    },
    end: (b: string) => {
      body = b;
    },
  };
  return hubPersonaRoute(
    {
      url: `/api/hub/skills/offered?${query}`,
      method: "GET",
      headers: {},
    } as never,
    res as never,
    "/api/hub/skills/offered",
    () => resolveAgentsDeps(r.deps),
  ).then(() => ({ status, body: JSON.parse(body || "null") }));
}

describe("2763: the list the Skills field shows", () => {
  it("rows for the persona, with the held one marked and the runtime's answer", async () => {
    const r = await rigWith();
    const got = await asked(
      r,
      "workspace=north&persona=planner&runtime=den-claude",
    );
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ ok: true, on: true, runtimeGets: true });
    expect(
      got.body.skills.map((x: { id: string; held?: string }) => [
        x.id,
        x.held ?? null,
      ]),
    ).toEqual([
      ["acme:notes", null],
      ["acme:tidy", null],
      ["acme:deploy", "code"],
    ]);
  });

  it("a runtime that doesn't get skills says so; the switch off lists none", async () => {
    const r = await rigWith(false);
    const got = await asked(
      r,
      "workspace=north&persona=planner&runtime=antigravity",
    );
    expect(got.body).toMatchObject({
      on: false,
      runtimeGets: false,
      skills: [],
    });
  });

  it("an unknown persona is a 404 with a code", async () => {
    const r = await rigWith();
    const got = await asked(r, "workspace=north&persona=nobody");
    expect(got.status).toBe(404);
    expect(got.body.code).toBe("unknown_persona");
  });
});
