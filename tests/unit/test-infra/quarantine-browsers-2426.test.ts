import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = path.join(__dirname, "../../..");
const SCRIPT = "scripts/quarantine-browsers.mjs";

type Step = {
  run?: string;
  env?: Record<string, string>;
  "continue-on-error"?: unknown;
  "timeout-minutes"?: number;
};
type Job = { "timeout-minutes": number; steps: Step[] };

const ci = yaml.parse(
  fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
) as { jobs: Record<string, Job> };

const quarantineSteps = Object.entries(ci.jobs).flatMap(([name, job]) =>
  job.steps
    .filter((s) => s.env?.DEN_TEST_QUARANTINE === "only")
    .map((step) => [name, job, step] as const),
);

describe("issue 2426: the quarantine step gets its browsers before it runs", () => {
  it("covers both jobs that run quarantined tests", () => {
    expect(quarantineSteps.map(([name]) => name).sort()).toEqual([
      "pr-shards",
      "tests",
    ]);
  });

  it.each(quarantineSteps)(
    "%s: the guard runs first, on the shard jest then runs",
    (_name, _job, step) => {
      const [guard, jest] = (step.run ?? "").trim().split("\n");
      const shard = / (--shard=.+) --passWithNoTests$/.exec(jest ?? "")?.[1];
      expect(shard).toBeTruthy();
      expect(guard).toBe(`node ${SCRIPT} ${shard}`);
    },
  );

  it.each(quarantineSteps)(
    "%s: the step still can't block, and a slow install can't run the job out",
    (_name, job, step) => {
      expect(step["continue-on-error"]).toBe(true);
      const limit = step["timeout-minutes"] ?? 0;
      expect(limit).toBeGreaterThan(0);
      expect(job["timeout-minutes"] - limit).toBeGreaterThanOrEqual(15);
    },
  );
});

describe("issue 2426: scripts/quarantine-browsers.mjs", () => {
  const run = (files: string[], present: string[], installs: string[]) => {
    const r = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { ensureBrowsers } from "./${SCRIPT}";
         const have = new Set(${JSON.stringify(present)});
         let installed = 0;
         const result = await ensureBrowsers({
           files: ${JSON.stringify(files)},
           launch: async (engine) => {
             if (!have.has(engine)) throw new Error("Executable doesn't exist");
           },
           install: () => {
             installed += 1;
             for (const e of ${JSON.stringify(installs)}) have.add(e);
           },
         });
         process.stdout.write("\\n" + JSON.stringify({ ...result, installed }));`,
      ],
      { timeout: 300_000, killSignal: "SIGKILL", cwd: ROOT, encoding: "utf-8" },
    );
    expect([r.status, r.stderr]).toEqual([0, ""]);
    return JSON.parse(r.stdout.split("\n").pop() ?? "") as {
      code: string;
      missing: string[];
      installed: number;
    };
  };
  const SPEC = ["a.browser.test.ts"];

  it("no browser file on this shard: installs nothing", () => {
    expect(run([], [], [])).toEqual({
      code: "no_browser_tests",
      missing: [],
      installed: 0,
    });
  });

  it("browsers already there: installs nothing", () => {
    expect(run(SPEC, ["chromium", "webkit"], [])).toEqual({
      code: "browsers_ready",
      missing: [],
      installed: 0,
    });
  });

  it("a browser is missing: installs once, then passes", () => {
    expect(run(SPEC, ["chromium"], ["webkit"])).toEqual({
      code: "browsers_ready",
      missing: [],
      installed: 1,
    });
  });

  it("still missing after the install: names it", () => {
    expect(run(SPEC, ["chromium"], [])).toEqual({
      code: "browser_missing",
      missing: ["webkit"],
      installed: 1,
    });
  });

  it("the command fails when the browser executables are missing", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-2426-"));
    try {
      const spec = fs
        .readdirSync(path.join(ROOT, "tests", "unit", "server"))
        .find((f) => f.endsWith(".browser.test.ts"));
      const list = path.join(tmp, "quarantine.json");
      fs.writeFileSync(
        list,
        JSON.stringify({
          entries: [{ file: `tests/unit/server/${spec}`, test: "x" }],
        }),
      );
      const r = spawnSync(
        process.execPath,
        [SCRIPT, "--shard=1/1", "--no-install"],
        {
          timeout: 300_000,
          killSignal: "SIGKILL",
          cwd: ROOT,
          encoding: "utf-8",
          env: {
            ...process.env,
            DEN_TEST_QUARANTINE_FILE: list,
            PLAYWRIGHT_BROWSERS_PATH: path.join(tmp, "none"),
          },
        },
      );
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/browser_missing/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 60000);
});
