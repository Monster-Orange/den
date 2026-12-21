import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { unknownKeyChecks } from "../../../src/doctor/doctor-agent-commits";
import { signingLines } from "../../../src/doctor/doctor-command";
import { agentGitBlockInForce } from "../../../src/shared/agents/agent-commit-env";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function repo(name: string, signs: boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `den-2541d-${name}-`));
  tmps.push(dir);
  spawnSync("git", ["init", "-q", dir], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
  if (signs)
    spawnSync("git", ["-C", dir, "config", "commit.gpgsign", "true"], {
      timeout: 90_000,
      killSignal: "SIGKILL",
    });
  return { repo: name, path: dir };
}

describe("Doctor names a repo whose signing key agents don't have (issue 2541)", () => {
  it("one warn row per repo that signs, none for the others", () => {
    const rows = unknownKeyChecks([repo("signs", true), repo("plain", false)]);
    expect(rows.map((r) => [r.id, r.status])).toEqual([
      ["agents:commit-key:signs", "warn"],
    ]);
  });

  it("shows with no agents' key, not when signing is off", () => {
    const rows = () => unknownKeyChecks([repo("signs", true)]);
    const ids = (git: undefined | { off: true }) =>
      signingLines("Den", () => git, undefined, rows).checks.map((c) => c.id);
    expect(ids(undefined)).toContain("agents:commit-key:signs");
    expect(ids({ off: true })).not.toContain("agents:commit-key:signs");
  });
});

describe("the key the agents' GitHub identity names is the one in force (issue 2541)", () => {
  function userFile(body: object) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2541d-user-"));
    tmps.push(dir);
    const file = path.join(dir, "user.yml");
    fs.writeFileSync(file, JSON.stringify(body));
    return file;
  }

  it("agents.github over agents.git, field by field", () => {
    const file = userFile({
      agents: { github: { signing_key: "/k/machine", name: "Machine" } },
    });
    expect(
      agentGitBlockInForce(
        { signingKey: "/k/den", email: "den@example.invalid" },
        file,
      ),
    ).toEqual({
      signingKey: "/k/machine",
      name: "Machine",
      email: "den@example.invalid",
    });
  });

  it("with no agents.github, agents.git as it is", () => {
    expect(agentGitBlockInForce({ off: true }, userFile({}))).toEqual({
      off: true,
    });
  });
});
