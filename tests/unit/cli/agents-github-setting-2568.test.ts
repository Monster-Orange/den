import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkSettingChange,
  runSettingChange,
  type SettingChangeDeps,
} from "../../../src/ui/cli/setting-change.js";
import type { DenConfig } from "../../../src/shared/den-config.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

const audited: string[] = [];
function deps(user: string): SettingChangeDeps {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-gh-set-2568-"));
  dirs.push(dir);
  const userFile = path.join(dir, "user.yml");
  fs.writeFileSync(userFile, user);
  return {
    userFile,
    backupDir: path.join(dir, "backups"),
    denConfig: () => ({}) as DenConfig,
    audit: (d) => audited.push(d),
    now: () => "2026-12-13T00:00:00.000Z",
  };
}
const ask = (key: string, value: unknown) => ({
  key,
  value,
  reason: "a machine account",
});
const SET = "agents:\n  github:\n    token: env:OLD_2568\n";

describe("issue 2568 part 3: an agent asks to change the identity", () => {
  it.each([
    ["agents.github.token", "env:GH_2568"],
    ["agents.github.token", "file:/tmp/gh-2568"],
    ["agents.github.token", "keychain:den-agents-github"],
    ["agents.github.token", null],
    ["agents.github.name", "Den Bot"],
    ["agents.github.email", "bot@example.org"],
    ["agents.github.signing_key", "/keys/agents_ed25519"],
    ["agents.github_agents.planner.token", "env:PLANNER_2568"],
    ["agents.github_agents.planner.name", "Planner Bot"],
    ["agents.github_agents.planner.signing_key", "~/keys/planner"],
  ])("%s = %j waits for the person's Allow", (key, value) => {
    const user = value === null ? SET : "install_mode: personal\n";
    const c = checkSettingChange(deps(user), ask(key, value), {
      agent: "planner",
    });
    expect(c).toMatchObject({
      ok: true,
      personOnly: true,
      kind: { category: "agent_powers", widens: true },
    });
  });

  it("is written only when run, keeping the rest of the block", () => {
    const d = deps(SET);
    expect(runSettingChange(d, ask("agents.github.name", "Den Bot")).ok).toBe(
      true,
    );
    expect(yaml.parse(fs.readFileSync(d.userFile, "utf-8")).agents).toEqual({
      github: { token: "env:OLD_2568", name: "Den Bot" },
    });
  });

  it("a token instead of a reference is refused, and never repeated", () => {
    const secret = "fake-gh-token-2568-pasted-by-mistake";
    audited.length = 0;
    const d = deps("");
    const c = checkSettingChange(d, ask("agents.github.token", secret));
    expect(c.ok).toBe(false);
    expect(JSON.stringify([c, audited])).not.toContain(secret);
    expect(fs.readFileSync(d.userFile, "utf-8")).toBe("");
  });

  it.each([
    ["agents.github.name", "two\nlines"],
    ["agents.github.email", "nobody"],
    ["agents.github.signing_key", "relative/key"],
    ["agents.github.other", "x"],
    ["agents.github_agents.planner.token", "ghp_pasted2568"],
    ["agents.github_agents.planner.other", "x"],
  ])("%s = %j is refused", (key, value) => {
    expect(checkSettingChange(deps(""), ask(key, value)).ok).toBe(false);
  });
});
