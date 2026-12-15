import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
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

async function started(on: boolean) {
  const r = await rig();
  const cfg = path.join(r.dir, "claude-config");
  fs.mkdirSync(cfg);
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cfg };
  r.config.skillPacks = {
    den: undefined,
    user: { on: false },
    hub: [undefined, { url: URL, skills: on }],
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

  it("off: the agent is given none", async () => {
    const { dirs } = await started(false);
    expect(dirs).toEqual([]);
  });
});
