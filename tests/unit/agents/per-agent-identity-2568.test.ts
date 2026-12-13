import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { cleanupRigs, rig } from "./helpers/rig.js";
import { readAgentGithub } from "../../../src/secrets/agent-github.js";
import { githubIdentityRows } from "../../../src/doctor/doctor-agent-github.js";
import type { UserConfig } from "../../../src/shared/den-config.js";

const DEN_TOKEN = "fake-gh-token-2568-den-aaaaaaaaaaaa";
const PLANNER_TOKEN = "fake-gh-token-2568-planner-bbbbbbbb";

const user = (agents: Record<string, unknown>) =>
  ({ agents }) as unknown as UserConfig;

const both = {
  github: { token: "env:DEN_FAKE_A", name: "Machine", email: "m@den.invalid" },
  github_agents: {
    planner: { token: "env:DEN_FAKE_B", name: "Planner Bot" },
  },
};

afterEach(cleanupRigs);

describe("an agent's own GitHub identity (issue 2568)", () => {
  it("wins over the Den's, field by field", () => {
    expect(readAgentGithub(user(both), "planner")).toEqual({
      token: "env:DEN_FAKE_B",
      name: "Planner Bot",
      email: "m@den.invalid",
    });
  });

  it("is never another agent's, nor the Den's", () => {
    const den = {
      token: "env:DEN_FAKE_A",
      name: "Machine",
      email: "m@den.invalid",
    };
    expect(readAgentGithub(user(both), "scout")).toEqual(den);
    expect(readAgentGithub(user(both), "constructor")).toEqual(den);
    expect(readAgentGithub(user(both))).toEqual(den);
  });

  it("an override that can't be read never falls back to the Den's token", () => {
    for (const github_agents of [{ planner: "file:/x" }, "planner"])
      expect(
        readAgentGithub(user({ github: both.github, github_agents }), "planner")
          .token,
      ).toBe("");
  });
});

describe("an agent that is started (issue 2568)", () => {
  async function started(persona: string) {
    const r = await rig();
    const config = r.deps.userConfigFile!();
    fs.mkdirSync(path.dirname(config), { recursive: true });
    fs.writeFileSync(config, JSON.stringify({ agents: both }));
    r.deps.env = {
      ...r.deps.env,
      DEN_FAKE_A: DEN_TOKEN,
      DEN_FAKE_B: PLANNER_TOKEN,
    };
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", persona], r.deps),
    ).toBe(0);
    return r.made[0]!.opts.env as Record<string, string>;
  }

  it("gets its own token and commit name", async () => {
    const env = await started("planner");
    expect(env.GH_TOKEN).toBe(PLANNER_TOKEN);
    expect(env.GIT_AUTHOR_NAME).toBe("Planner Bot");
    expect(env.GIT_COMMITTER_EMAIL).toBe("m@den.invalid");
  });

  it("another agent gets the Den's, and none of the first one's", async () => {
    const env = await started("reviewer");
    expect(env.GH_TOKEN).toBe(DEN_TOKEN);
    expect(env.GIT_AUTHOR_NAME).toBe("Machine");
    expect(Object.values(env)).not.toContain(PLANNER_TOKEN);
  });
});

describe("Doctor (issue 2568)", () => {
  it("adds one row for each agent with its own identity", async () => {
    const r = await githubIdentityRows({ PATH: "/usr/bin:/bin" }, () =>
      user({ github_agents: { planner: { token: "env:DEN_UNSET" } } }),
    );
    expect(r.checks.map((c) => [c.id, c.code, c.status])).toEqual([
      ["agents-github", "own", "ok"],
      ["agents:github:planner", "unreadable", "warn"],
    ]);
  });
});
