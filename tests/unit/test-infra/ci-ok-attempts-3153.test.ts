import { afterEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, "scripts", "ci-ok.mjs");
const FILE = "tests/unit/a.test.ts";

interface Step {
  uses?: string;
  with?: Record<string, unknown>;
}
const ci = yaml.parse(
  fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8"),
) as { jobs: Record<string, { steps: Step[] }> };

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function artifact(shard: number, attempt: number): string {
  const up = ci.jobs["pr-shards"].steps.find(
    (s) =>
      /upload-artifact/.test(s.uses ?? "") &&
      String(s.with?.name).startsWith("shard-times-"),
  );
  return String(up?.with?.name)
    .replace("${{ matrix.shard }}", String(shard))
    .replace("${{ github.run_attempt }}", String(attempt));
}

function judge(runs: [number, number, "passed" | "failed"][]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-ok-3153-"));
  dirs.push(dir);
  for (const [shard, attempt, status] of runs) {
    const at = path.join(dir, "shards", artifact(shard, attempt));
    if (fs.existsSync(at)) continue;
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(
      path.join(at, "times-skip.json"),
      JSON.stringify({
        testResults: [{ name: `/runner/work/den/den/${FILE}`, status }],
      }),
    );
  }
  const ok = { result: "success", outputs: {} };
  const p = spawnSync(process.execPath, [SCRIPT], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    encoding: "utf8",
    env: {
      ...process.env,
      GITHUB_STEP_SUMMARY: "",
      RESULTS: dir,
      NEEDS: JSON.stringify({
        fast: ok,
        pr: ok,
        "den-ui-nav": ok,
        "pr-shards": ok,
        "pr-node22": ok,
        "os-user-linux": ok,
      }),
    },
  });
  return { status: p.status, named: p.stdout.includes(FILE) };
}

describe("ci-ok reads each shard's newest attempt (issue 3153)", () => {
  it("names each attempt's artifact apart", () => {
    expect(artifact(4, 1)).not.toBe(artifact(4, 2));
  });

  it("failed on attempt 1, passed on attempt 2: green", () => {
    expect(
      judge([
        [4, 1, "failed"],
        [4, 2, "passed"],
      ]),
    ).toEqual({ status: 0, named: false });
  });

  it("passed on attempt 1, failed on attempt 2: red", () => {
    expect(
      judge([
        [4, 1, "passed"],
        [4, 2, "failed"],
      ]),
    ).toEqual({ status: 1, named: true });
  });

  it("orders attempts as numbers, not as text", () => {
    expect(
      judge([
        [4, 9, "failed"],
        [4, 10, "passed"],
      ]),
    ).toEqual({ status: 0, named: false });
  });

  it("a shard that was not re-run still counts", () => {
    expect(
      judge([
        [3, 1, "failed"],
        [4, 1, "failed"],
        [4, 2, "passed"],
      ]),
    ).toEqual({ status: 1, named: true });
  });
});
