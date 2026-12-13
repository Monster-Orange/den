import { afterEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("fs");

import * as fs from "fs";
import { readMcpConfig } from "../../../src/shared/den-config.js";

const mockReadFileSync = fs.readFileSync as jest.MockedFunction<
  typeof fs.readFileSync
>;

function mockOrgConfig(contents: string | null) {
  mockReadFileSync.mockImplementation((filePath: unknown): unknown => {
    const p = String(filePath);
    if (contents !== null && p.endsWith("config/den.yml")) return contents;
    const err = new Error(`ENOENT: ${p}`) as NodeJS.ErrnoException;
    err.code = "ENOENT";
    throw err;
  });
}

afterEach(() => {
  jest.resetAllMocks();
});

describe("readMcpConfig", () => {
  it("with no mcp: block: no actions, run_tests on local only, local logs only", () => {
    mockOrgConfig("environments: [local, dev]\n");
    expect(readMcpConfig()).toEqual({
      actions: ["service_up", "service_down", "service_restart"],
      runTestsEnvs: ["local"],
      logsRemote: false,
      approvals: true,
      features: { verify: false, releases: false },
    });
  });

  it("reads the named actions, run_tests envs and logs.remote", () => {
    mockOrgConfig(
      [
        "environments: [local, dev]",
        "mcp:",
        "  actions: [service_up, run_tests]",
        "  run_tests:",
        "    envs: [local, dev]",
        "  logs:",
        "    remote: true",
      ].join("\n"),
    );
    expect(readMcpConfig(undefined, {})).toEqual({
      actions: ["service_up", "service_down", "service_restart"],
      notReadFromOrg: ["mcp.actions"],
      runTestsEnvs: ["local", "dev"],
      logsRemote: true,
      approvals: true,
      features: { verify: false, releases: false },
    });
  });

  it("refuses an unknown action name loudly", () => {
    expect(() =>
      readMcpConfig({ environments: [] } as never, {
        mcp: { actions: ["service_up", "deploy"] },
      }),
    ).toThrow(/unknown action "deploy"/);
  });

  it("refuses an unknown run_tests env", () => {
    mockOrgConfig("mcp:\n  run_tests:\n    envs: [local, moon]\n");
    expect(() => readMcpConfig()).toThrow(/unknown environment "moon"/);
  });

  it("only an explicit true turns remote logs on", () => {
    mockOrgConfig("mcp:\n  logs:\n    remote: 'yes'\n");
    expect(readMcpConfig().logsRemote).toBe(false);
  });

  it("the held writes are on by default; mcp.approvals: false turns them off", () => {
    mockOrgConfig("mcp:\n  approvals: false\n");
    expect(readMcpConfig().approvals).toBe(false);
    mockOrgConfig("mcp:\n  approvals: true\n");
    expect(readMcpConfig().approvals).toBe(true);
  });

  it("refuses a non-boolean mcp.approvals: a typo must not silently keep them on", () => {
    mockOrgConfig("mcp:\n  approvals: 'no'\n");
    expect(() => readMcpConfig()).toThrow(/mcp\.approvals: true or false/);
  });

  it("a leading - turns one of the default verbs off (issue 2448)", () => {
    mockOrgConfig("environments: [local]\n");
    expect(
      readMcpConfig(undefined, {
        mcp: { actions: ["-service_restart", "run_tests"] },
      }).actions,
    ).toEqual(["service_up", "service_down", "run_tests"]);
  });
});
