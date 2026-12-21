import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = process.cwd();

interface Step {
  name?: string;
  run?: string;
  uses?: string;
  id?: string;
  env?: Record<string, string>;
  "continue-on-error"?: boolean;
}

interface Check {
  ci: string | string[];
  ciRun?: string[];
  name: string;
  quick: boolean;
  run?: string[];
  builtin?: string;
  ciOnlyTests?: { run: string[]; reason: string };
}

const list = JSON.parse(
  fs.readFileSync(path.join(ROOT, "scripts", "pr-checks.json"), "utf-8"),
) as { checks: Check[]; ciOnly: { ci: string; reason: string }[] };

const jobs = (
  yaml.parse(
    fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
  ) as { jobs: Record<string, { steps: Step[] }> }
).jobs;

const key = (s: Step): string =>
  s.name ?? (s.run ? s.run.split("\n")[0] : (s.uses ?? "").split("@")[0]);

const steps = ["pr", "pr-shards"]
  .flatMap((j) => jobs[j].steps)
  .map((s) => ({ key: key(s), run: s.run ?? "" }));

const NO_CODE_ACTIONS = [
  "actions/checkout",
  "actions/setup-node",
  "actions/cache",
  "actions/upload-artifact",
];
const NO_CODE_LINES = [
  /^npm ci$/,
  /^bash scripts\/ci-pw-install\.sh( version >> "\$GITHUB_OUTPUT")?$/,
  /^bash scripts\/ci-prepull-images\.sh$/,
  /^echo "[^`]*"$/,
  /^exit 1$/,
  /^sleep \d+$/,
  /^cat [\w.-]+$/,
  /^\w+="[^"`]*"$/,
  /^printf '[^']*' .* > [\w.-]+\.json$/,
];

const lines = (run: string): string[] =>
  run
    .replace(/\\\n\s*/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

const summaryOf = (job: Step[]): Step | undefined =>
  job.find(
    (s) =>
      /^node scripts\/ci-ok\.mjs --steps\b/.test(s.run ?? "") &&
      s.env?.STEPS === "${{ toJSON(steps) }}",
  );

const notBlocking = (job: Step[]): string[] => {
  const m = /--not-blocking (\S+)/.exec(summaryOf(job)?.run ?? "");
  return m ? m[1].split(",") : [];
};

const unreported = (job: Step[]): string[] =>
  job
    .filter((s) => s["continue-on-error"] === true)
    .filter((s) => !s.id || !summaryOf(job))
    .map((s) => key(s));

const checksNoCode = (s: Step, job: Step[] = [s]): boolean => {
  if (
    s.uses?.startsWith("actions/checkout@") &&
    s.id?.startsWith("checkout-try-")
  )
    return true;
  if (s["continue-on-error"] === true)
    return (
      !!s.id &&
      notBlocking(job).includes(s.id) &&
      s.env?.DEN_TEST_QUARANTINE === "only"
    );
  if (s.uses) return NO_CODE_ACTIONS.includes(s.uses.split("@")[0]);
  return lines(s.run ?? "").every(
    (l) =>
      !/&&|\|\||;|(^|[^|])\|([^|]|$)/.test(l) &&
      !/\$\((?!git rev-parse )/.test(l) &&
      NO_CODE_LINES.some((r) => r.test(l)),
  );
};
const cis = (c: Check): string[] => ([] as string[]).concat(c.ci);
const local = new Set(list.checks.flatMap(cis));
const ciOnly = new Set(list.ciOnly.map((c) => c.ci));

const QUICK = [
  "Guardrail lint",
  "Structure lint",
  "node scripts/shim-imports.mjs",
  "node scripts/brittle-ratchet.mjs --base \"${{ github.event_name == 'merge_group' && github.event.merge_group.base_sha || 'HEAD^1' }}\"",
  "node scripts/affected-map.mjs --check",
  "node scripts/kit-version.mjs",
];

interface Workflow {
  jobs: Record<string, { needs?: string[]; steps: Step[] }>;
}

const visualGaps = (ci: Workflow, run: string[]): string[] => {
  const gaps: string[] = [];
  const VISUAL = "node scripts/visual-tests.mjs";
  const list = run.join(" ");
  const job = ci.jobs["den-ui-nav"]?.steps ?? [];
  const step = job.find((s) => /visual-tests\.mjs/.test(s.run ?? ""));
  const text = step?.run ?? "";
  const MADE = `mapfile -t files < <(${VISUAL})`;
  const made = text.includes(MADE);
  if (list !== VISUAL || !made) gaps.push("list-command");
  const JEST = "npx jest";
  const jest = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.split(" ").slice(0, 2).join(" ") === JEST);
  if (jest.length !== 1 || !/ "\$\{files\[@\]\}"$/.test(jest.join("")))
    gaps.push("extra-files");
  const gate = (ci.jobs.fast?.steps ?? []).some((s) =>
    (s.run ?? "").includes(`${VISUAL} --in affected.txt`),
  );
  if (!gate) gaps.push("nav-gate");
  if (!(ci.jobs["ci-ok"]?.needs ?? []).includes("den-ui-nav"))
    gaps.push("not-required");
  return gaps;
};

describe("issue 2191: every step of CI's pr job and pr-shards has a local equivalent", () => {
  it("each pr-job step is a local check or on the CI-only list", () => {
    const missing = steps
      .map((s) => s.key)
      .filter((k) => !local.has(k) && !ciOnly.has(k));
    expect(missing).toEqual([]);
  });

  it("each entry names a step the pr job has, once", () => {
    const keys = new Set(steps.map((s) => s.key));
    const named = [
      ...list.checks.flatMap(cis),
      ...list.ciOnly.map((c) => c.ci),
    ];
    expect(named.filter((k) => !keys.has(k))).toEqual([]);
    expect(named.length).toBe(new Set(named).size);
  });

  it("the tests' exact commands are lines of a pr-shards step", () => {
    const lines = new Set(
      jobs["pr-shards"].steps.flatMap((s) =>
        (s.run ?? "").split("\n").map((l) => l.trim()),
      ),
    );
    const want = list.checks.flatMap((c) => c.ciRun ?? []);
    expect(want.length).toBeGreaterThan(0);
    expect(want.filter((l) => !lines.has(l))).toEqual([]);
  });

  it("a CI-only step has a reason and checks no code", () => {
    for (const c of list.ciOnly) {
      expect([c.ci, c.reason.length > 0]).toEqual([c.ci, true]);
      for (const j of ["pr", "pr-shards"])
        for (const s of jobs[j].steps.filter((x) => key(x) === c.ci))
          expect([c.ci, checksNoCode(s, jobs[j].steps)]).toEqual([c.ci, true]);
    }
  });

  it("an exemption can't cover a step that checks code", () => {
    const planted: Step[] = [
      { name: "Lint", run: "npx eslint ." },
      { name: "Types", run: "npx tsc --noEmit" },
      { name: "Tests", run: "npx jest --forceExit" },
      { name: "Script", run: "bash scripts/dist-smoke.sh" },
      { name: "Hidden", run: 'echo "$(npx tsc)"' },
      { name: "Chained", run: "npm ci && npx eslint ." },
      { name: "Action", uses: "github/super-linter@v7" },
      { name: "Guardrail", run: "node scripts/guardrail-lint/mo-gates.mjs" },
      { name: "Hidden red", "continue-on-error": true, run: "npx eslint ." },
      {
        name: "Counted",
        id: "lint",
        "continue-on-error": true,
        run: "npx eslint .",
      },
    ];
    expect(planted.filter((s) => checksNoCode(s)).map((s) => s.name)).toEqual(
      [],
    );
    const summary: Step = {
      name: "Checks that failed",
      env: { STEPS: "${{ toJSON(steps) }}" },
      run: "node scripts/ci-ok.mjs --steps --not-blocking lint,quarantined",
    };
    const lint: Step = {
      id: "lint",
      "continue-on-error": true,
      run: "npx eslint .",
    };
    expect(checksNoCode(lint, [lint, summary])).toBe(false);
  });

  it("every continue-on-error step has an id its job's summary reports", () => {
    for (const j of ["pr", "pr-shards"])
      expect([j, unreported(jobs[j].steps)]).toEqual([j, []]);
    const hidden: Step = { "continue-on-error": true, run: "npx eslint ." };
    expect(unreported([hidden])).toEqual(["npx eslint ."]);
    expect(unreported([{ ...hidden, id: "lint" }])).toEqual(["npx eslint ."]);
  });

  it("a check's command names a script that exists", () => {
    for (const c of list.checks) {
      expect([c.name, Boolean(c.run) !== Boolean(c.builtin)]).toEqual([
        c.name,
        true,
      ]);
      if (c.run && c.run[0] === "node")
        expect([c.name, fs.existsSync(path.join(ROOT, c.run[1]))]).toEqual([
          c.name,
          true,
        ]);
    }
  });

  it("the tests leave out only a listed CI-only set, with a reason", () => {
    const tests = list.checks.filter((c) => c.builtin === "tests");
    expect(tests.length).toBe(1);
    const only = tests[0].ciOnlyTests;
    expect(only?.reason.length).toBeGreaterThan(0);
    expect(only?.run[0]).toBe("node");
    expect(fs.existsSync(path.join(ROOT, only?.run[1] ?? ""))).toBe(true);
  });

  it("the failure summary runs last", () => {
    expect(list.checks[list.checks.length - 1].builtin).toBe("summary");
  });

  it("the quick set is the six pre-push runs", () => {
    expect(
      list.checks
        .filter((c) => c.quick)
        .flatMap(cis)
        .sort(),
    ).toEqual([...QUICK].sort());
  });

  it("pr-checks.mjs --list prints every check, and --quick --list the quick ones", () => {
    const names = (args: string[]) => {
      const r = spawnSync(
        process.execPath,
        [path.join(ROOT, "scripts", "pr-checks.mjs"), "--list", ...args],
        {
          timeout: 90_000,
          killSignal: "SIGKILL",
          cwd: ROOT,
          encoding: "utf-8",
        },
      );
      expect(r.status).toBe(0);
      return r.stdout.split("\n").filter(Boolean);
    };
    expect(names([])).toEqual(list.checks.map((c) => c.name));
    expect(names(["--quick"])).toEqual(
      list.checks.filter((c) => c.quick).map((c) => c.name),
    );
  });

  it("with no base branch (a fork, a shallow clone) --quick steps aside and the full run stops", () => {
    const status = (args: string[]) =>
      spawnSync(
        process.execPath,
        [
          path.join(ROOT, "scripts", "pr-checks.mjs"),
          "--base",
          "refs/no/such-base",
          ...args,
        ],
        {
          timeout: 90_000,
          killSignal: "SIGKILL",
          cwd: ROOT,
          encoding: "utf-8",
        },
      ).status;
    expect(status(["--quick"])).toBe(0);
    expect(status(["--no-tests"])).toBe(2);
  });

  it(".husky/pre-push runs the quick checks, with DEN_PREPUSH_PR=0 to skip them", () => {
    const hook = fs.readFileSync(
      path.join(ROOT, ".husky", "pre-push"),
      "utf-8",
    );
    expect(hook).toContain("scripts/pr-checks.mjs");
    expect(hook).toContain("--quick");
    expect(hook).toMatch(/DEN_PREPUSH_PR:-1\}" != "0"/);
  });

  describe("the hook, run", () => {
    let dir = "";
    beforeAll(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-pr-hook-"));
      fs.mkdirSync(path.join(dir, "scripts"));
      fs.writeFileSync(
        path.join(dir, "scripts", "pr-checks.mjs"),
        'console.error("planted-pr-failure"); process.exit(1);\n',
      );
      fs.writeFileSync(
        path.join(dir, "scripts", "org-names.js"),
        "export const orgPatterns = () => [];\n",
      );
    });
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    const push = (env: Record<string, string>) =>
      spawnSync("sh", [path.join(ROOT, ".husky", "pre-push")], {
        timeout: 90_000,
        killSignal: "SIGKILL",
        cwd: ROOT,
        input: "",
        encoding: "utf-8",
        env: {
          PATH: process.env.PATH ?? "",
          DEN_HOOK_ROOT: dir,
          DEN_PREPUSH_FAST: "0",
          ...env,
        },
      });

    it("a failing quick check stops the push", () => {
      const r = push({});
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("planted-pr-failure");
      expect(r.stderr).toContain("DEN_PREPUSH_PR=0");
    });

    it("DEN_PREPUSH_PR=0 skips them", () => {
      const r = push({ DEN_PREPUSH_PR: "0" });
      expect(r.status).toBe(0);
      expect(r.stderr).not.toContain("planted-pr-failure");
    });
  });
});

describe("issue 2191: the specs left to CI are the ones CI's visual job runs", () => {
  const ci = yaml.parse(
    fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf-8"),
  ) as Workflow;
  const run = list.checks.find((c) => c.builtin === "tests")?.ciOnlyTests
    ?.run ?? [""];
  const edit = (f: (w: Workflow) => void): Workflow => {
    const w = structuredClone(ci);
    f(w);
    return w;
  };
  const visualStep = (w: Workflow): Step =>
    w.jobs["den-ui-nav"].steps.find((s) =>
      /visual-tests\.mjs/.test(s.run ?? ""),
    ) ?? {};

  it("today the two lists come from one command, and the job always runs and blocks", () => {
    expect(visualGaps(ci, run)).toEqual([]);
  });

  it("a spec added to one side only is caught", () => {
    const extra = edit((w) => {
      const s = visualStep(w);
      s.run = (s.run ?? "").replace(
        '--maxWorkers=1 "${files[@]}"',
        '--maxWorkers=1 "${files[@]}" tests/unit/den-ui/extra.browser.test.ts',
      );
    });
    expect(visualGaps(extra, run)).toEqual(["extra-files"]);
    expect(visualGaps(ci, [...run, "--in", "picked.txt"])).toEqual([
      "list-command",
    ]);
  });

  it("a visual job that may not run, or doesn't block, is caught", () => {
    const gate = edit((w) => {
      for (const s of w.jobs.fast.steps)
        if (s.run) s.run = s.run.replace("visual-tests.mjs --in", "true --in");
    });
    expect(visualGaps(gate, run)).toEqual(["nav-gate"]);
    const loose = edit((w) => {
      w.jobs["ci-ok"].needs = (w.jobs["ci-ok"].needs ?? []).filter(
        (n) => n !== "den-ui-nav",
      );
    });
    expect(visualGaps(loose, run)).toEqual(["not-required"]);
  });
});
