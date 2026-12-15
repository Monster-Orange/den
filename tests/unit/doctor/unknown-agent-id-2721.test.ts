import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { githubIdentityRows } from "../../../src/doctor/doctor-agent-github.js";
import type { UserConfig } from "../../../src/shared/den-config.js";

const TOKEN = "fake-gh-token-2721-typo-cccccccccccc";
const env = { PATH: "/usr/bin:/bin" };
const user = () =>
  ({
    agents: {
      github_agents: {
        "planner-1": { token: "env:DEN_UNSET_2721" },
        "plannr-1": { token: TOKEN },
      },
    },
  }) as unknown as UserConfig;

describe("a github_agents id that no agent has (issue 2721)", () => {
  const before = process.env.DEN_HOME;
  let state: string;

  beforeEach(() => {
    state = fs.mkdtempSync(path.join(os.tmpdir(), "den-2721-"));
    fs.mkdirSync(path.join(state, "agents"));
    fs.writeFileSync(
      path.join(state, "agents", "planner-1.json"),
      JSON.stringify({ id: "planner-1", session: {} }),
    );
    process.env.DEN_HOME = state;
  });

  afterEach(() => {
    if (before === undefined) delete process.env.DEN_HOME;
    else process.env.DEN_HOME = before;
    fs.rmSync(state, { recursive: true, force: true });
  });

  it("warns for that id by name, and not for an id that has a record", async () => {
    const r = await githubIdentityRows(env, user);
    expect(r.checks.map((c) => [c.id, c.code, c.status]).slice(1)).toEqual([
      ["agents:github:planner-1", "unreadable", "warn"],
      ["agents:github:plannr-1", "unknown_agent", "warn"],
    ]);
    expect(r.checks[2]!.detail).toContain("plannr-1");
  });

  it("never prints the token", async () => {
    const r = await githubIdentityRows(env, user);
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });
});
