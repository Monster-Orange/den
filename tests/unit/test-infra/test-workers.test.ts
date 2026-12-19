import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = path.join(__dirname, "../../..");

function merged(env: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(env))
    if (v === undefined) delete out[k];
    else out[k] = v;
  return out;
}

function workersWith(env: Record<string, string | undefined>): unknown {
  env = { DEN_TEST_WORKERS: undefined, DEN_GATE_WORKERS: undefined, ...env };
  const out = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "const c = (await import('./jest.config.js')).default; console.log(JSON.stringify({ w: c.maxWorkers ?? null }));",
    ],
    {
      timeout: 300_000,
      killSignal: "SIGKILL",
      cwd: ROOT,
      env: merged(env),
      encoding: "utf-8",
    },
  );
  return (JSON.parse(out.trim()) as { w: unknown }).w;
}

describe("jest workers (den#143)", () => {
  it("come from DEN_TEST_WORKERS, a number or a percentage", () => {
    expect(workersWith({ DEN_TEST_WORKERS: "8" })).toBe(8);
    expect(workersWith({ DEN_TEST_WORKERS: "50%" })).toBe("50%");
  });

  it("unset or blank: jest's own default", () => {
    expect(workersWith({ DEN_TEST_WORKERS: undefined })).toBeNull();
    expect(workersWith({ DEN_TEST_WORKERS: "" })).toBeNull();
  });

  it("issue 1048: DEN_TEST_WORKERS unset or blank, the gate's DEN_GATE_WORKERS", () => {
    expect(
      workersWith({ DEN_TEST_WORKERS: undefined, DEN_GATE_WORKERS: "3" }),
    ).toBe(3);
    expect(workersWith({ DEN_TEST_WORKERS: " ", DEN_GATE_WORKERS: "3" })).toBe(
      3,
    );
    expect(workersWith({ DEN_TEST_WORKERS: "8", DEN_GATE_WORKERS: "3" })).toBe(
      8,
    );
  });

  it("preflight asks for 8 unless the setting is there", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package.json"), "utf-8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts.preflight).toContain(
      "DEN_TEST_WORKERS=${DEN_TEST_WORKERS:-8}",
    );
  });

  it("CI's test shards cap the workers through the setting (issue 196, 197, 198, 195)", () => {
    for (const f of ["ci.yml", "release-gates.yml"]) {
      const doc = yaml.parse(
        fs.readFileSync(path.join(ROOT, ".github", "workflows", f), "utf-8"),
      ) as { jobs: { tests: { env?: Record<string, unknown> } } };
      expect([f, doc.jobs.tests.env?.DEN_TEST_WORKERS]).toEqual([f, "2"]);
    }
  });
});
