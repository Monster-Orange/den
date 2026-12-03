import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  agentSandboxPolicy,
  sandboxReadsFile,
} from "../../../src/shared/agents/sandbox.js";
import { REPO_SECRETS_FILE } from "../../../src/secrets/credential-paths.js";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dsr-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const state = path.join(tmp, "state");
const denied = path.join(tmp, "proof");
const policy = () =>
  agentSandboxPolicy({
    stateDir: state,
    distRoot: path.join(tmp, "root"),
    gateDir: path.join(tmp, "gate"),
    agentId: "a1",
    deniedDirs: [denied],
  });
const put = (f: string) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "x");
  return f;
};

describe("sandboxReadsFile: the agent sandbox's read rule, for a path Den checks on an agent's behalf", () => {
  it("refuses Den's state folder, its hidden files and another agent's folder", () => {
    for (const f of [
      put(path.join(state, "web-sessions.json")),
      put(path.join(state, "github", "follow-ups.json")),
      put(path.join(state, "agent-files", "a2", "notes.md")),
      path.join(state, "not-there-yet.json"),
    ])
      expect([f, sandboxReadsFile(f, policy())]).toEqual([f, false]);
  });

  it("refuses a denied folder and a repo's secrets file", () => {
    expect(sandboxReadsFile(put(path.join(denied, "k.pem")), policy())).toBe(
      false,
    );
    expect(
      sandboxReadsFile(put(path.join(tmp, "repo", REPO_SECRETS_FILE)), policy()),
    ).toBe(false);
  });

  it("allows the agent's own folder and a path outside Den's folders", () => {
    for (const f of [
      put(path.join(state, "agent-files", "a1", "verdict.md")),
      put(path.join(tmp, "beds", "auto", "v1", "verdict.md")),
      path.join(tmp, "beds", "auto", "v2", "verdict.md"),
    ])
      expect([f, sandboxReadsFile(f, policy())]).toEqual([f, true]);
  });

  it("follows a link: one in the agent's folder that points into the state folder is refused", () => {
    const link = path.join(state, "agent-files", "a1", "peek");
    fs.symlinkSync(path.join(state, "web-sessions.json"), link);
    expect(sandboxReadsFile(link, policy())).toBe(false);
  });
});
