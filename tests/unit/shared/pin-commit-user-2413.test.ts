import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readServerAgentConfig } from "../../../src/shared/den-config.js";
import {
  settingChangeKeys,
  settingKind,
} from "../../../src/ui/cli/setting-change.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-2413-"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const mode = (team?: "push" | "pr" | "off", user?: unknown) =>
  readServerAgentConfig(
    { server_agent: { pin_commit: team } } as Parameters<
      typeof readServerAgentConfig
    >[0],
    root,
    user === undefined ? {} : { server_agent: { pin_commit: user } },
  ).pinCommit;

describe("server_agent.pin_commit set on this install (issue 2413)", () => {
  it("wins over the team's, which still applies when unset", () => {
    expect(mode()).toBe("push");
    expect(mode("pr")).toBe("pr");
    expect(mode("pr", "off")).toBe("off");
    expect(mode(undefined, "pr")).toBe("pr");
    expect(() => mode("pr", "always")).toThrow(/server_agent\.pin_commit/);
  });

  it("is a setting an agent may ask for, and asks as widening", () => {
    expect(settingChangeKeys()).toContain("server_agent.pin_commit");
    expect(settingKind("server_agent.pin_commit")).toEqual(
      expect.objectContaining({ widens: true }),
    );
  });
});
