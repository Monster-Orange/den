
import { describe, expect, it } from "@jest/globals";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const REPO_ROOT = process.cwd();

function scrubbedEnv(): NodeJS.ProcessEnv {
  const copy = { ...process.env };
  delete copy.env;
  delete copy.JOURNEYS_MODEL;
  return copy;
}

async function runMake(
  args: string[],
): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await execFileAsync("make", args, {
      cwd: REPO_ROOT,
      env: scrubbedEnv(),
      timeout: 15_000,
    });
    return { code: 0, output: `${stdout}\n${stderr}` };
  } catch (error) {
    const failure = error as {
      code?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      code: failure.code ?? 1,
      output: `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`,
    };
  }
}

describe("make/journeys.mk explicit-env guard", () => {
  it("test-jrn-all fails without env= on the command line (rejects the Makefile default)", async () => {
    const { code, output } = await runMake(["test-jrn-all"]);
    expect(code).not.toBe(0);
    expect(output).toMatch(/explicit env=<name>/i);
    expect(output).not.toMatch(/npx tsx/);
  });

  it("test-jrn-<name> fails without env= on the command line", async () => {
    const { code, output } = await runMake(["test-jrn-user-first-item"]);
    expect(code).not.toBe(0);
    expect(output).toMatch(/explicit env=<name>/i);
  });
});
