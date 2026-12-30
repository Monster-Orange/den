import { afterAll, describe, expect, it } from "@jest/globals";
import { execFileSync, spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const ROOT = process.cwd();
const GATES = ".github/workflows/release-gates.yml";
const SCRIPT = "scripts/release-gates-same.mjs";
const gates = fs.readFileSync(path.join(ROOT, GATES), "utf8");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gates-same-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function plant(text: string, from: string, to: string): string {
  expect(text.split(from).length).toBeGreaterThan(1);
  return text.replace(from, () => to);
}
const PACK = "npm pack --ignore-scripts --pack-destination release";
const planted = plant(gates, PACK, "npm pack --pack-destination release");

function compare(main: string, tag: string) {
  const dir = fs.mkdtempSync(path.join(tmp, "c-"));
  fs.writeFileSync(path.join(dir, "main.yml"), main);
  fs.writeFileSync(path.join(dir, "tag.yml"), tag);
  const r = spawnSync(
    process.execPath,
    [path.join(ROOT, SCRIPT), "main.yml", "tag.yml"],
    { cwd: dir, encoding: "utf8", timeout: 60000 },
  );
  return { status: r.status, out: r.stdout.trim().split("\n") };
}

describe("release-gates-same: main's gates are the tag's (issue 3326)", () => {
  it("passes on the same file, and on one that differs in comments only", () => {
    expect(compare(gates, gates).status).toBe(0);
    expect(compare(gates, `# a note\n${gates}\n# another\n`).status).toBe(0);
  });

  it.each([
    ["pack", PACK, "npm pack --pack-destination release"],
    ["checks", "- run: npm run lint", "- run: npm run lint:other"],
    ["quarantine", "node scripts/release-quarantine.mjs", "true"],
  ])("goes red and names the job %s", (job, from, to) => {
    const r = compare(gates, plant(gates, from, to));
    expect(r.status).toBe(1);
    expect(r.out.join("\n")).toMatch(
      new RegExp(`^gates_differ job=${job} `, "m"),
    );
  });

  it("names the step only main has", () => {
    const step = "      - name: Planted\n        run: echo planted\n";
    const main = plant(
      gates,
      "      - run: npm ci\n      - name: Every",
      `      - run: npm ci\n${step}      - name: Every`,
    );
    const r = compare(main, gates);
    expect(r.status).toBe(1);
    expect(r.out).toContain(
      'gates_differ job=pack side=main step="name: Planted"',
    );
  });

  it("leaves the unit suite's job alone: the release never runs it", () => {
    const other = plant(
      gates,
      "npm test -- --shard=${{ matrix.shard }}/10",
      "npm test",
    );
    expect(compare(gates, other).status).toBe(0);
  });

  it.each(['env:\n  X: "1"', "defaults:\n  run:\n    shell: sh"])(
    "goes red on a top-level key only one copy has: %s",
    (block) => {
      for (const [a, b] of [
        [`${gates}\n${block}\n`, gates],
        [gates, plant(gates, "\njobs:\n", `\n${block}\njobs:\n`)],
      ]) {
        const r = compare(a, b);
        expect(r.status).toBe(1);
        expect(r.out).toContain("gates_differ top_level");
      }
    },
  );

  it("goes red on changed workflow permissions", () => {
    const other = plant(
      gates,
      "\npermissions:\n  contents: read\n",
      "\npermissions:\n  contents: write\n",
    );
    expect(compare(gates, other).out).toContain("gates_differ top_level");
  });

  it.each(["extra", "tests"])(
    "goes red on a job only one copy has: %s",
    (job) => {
      const more = `${gates}\n  added-${job}:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n`;
      for (const [a, b, side] of [
        [more, gates, "main"],
        [gates, more, "tag"],
      ]) {
        const r = compare(a, b);
        expect(r.status).toBe(1);
        expect(r.out).toContain(`gates_differ job=added-${job} only=${side}`);
      }
    },
  );

  it("goes red when the unit suite's job is gone from one copy", () => {
    const without = gates.replace(
      /\n {2}tests:\n[\s\S]*?(?=\n {2}# The tarball)/,
      "\n",
    );
    expect(without).not.toBe(gates);
    expect(compare(gates, without).out).toContain(
      "gates_differ job=tests only=main",
    );
  });

  it.each(["if: always()", "if: false"])(
    "goes red on the unit suite's job settings: %s",
    (to) => {
      const r = compare(gates, plant(gates, "if: inputs.tests", to));
      expect(r.status).toBe(1);
      expect(r.out).toContain("gates_differ job=tests side=tag settings");
    },
  );

  it("goes red when a file has no such job, never green on nothing", () => {
    expect(compare(gates, "jobs:\n").status).toBe(1);
    expect(compare("", "").status).toBe(2);
  });

  it("the dry run's own step goes red on a planted pack difference", () => {
    const wf = yaml.parse(
      fs.readFileSync(
        path.join(ROOT, ".github/workflows/release-dry-run.yml"),
        "utf8",
      ),
    ) as {
      jobs: Record<
        string,
        {
          steps: { run?: string; "continue-on-error"?: boolean; if?: string }[];
        }
      >;
    };
    const step = wf.jobs.plan.steps.find((s) => s.run?.includes(SCRIPT));
    expect(step).toBeDefined();
    expect(step?.["continue-on-error"]).toBeUndefined();
    expect(step?.if).toBeUndefined();

    const git = (cwd: string, ...a: string[]) =>
      execFileSync(
        "git",
        [
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@example.test",
          "-c",
          "commit.gpgsign=false",
          ...a,
        ],
        { cwd, stdio: "pipe", timeout: 60000 },
      );
    const run = (mainGates: string) => {
      const origin = fs.mkdtempSync(path.join(tmp, "origin-"));
      fs.mkdirSync(path.join(origin, ".github/workflows"), { recursive: true });
      fs.mkdirSync(path.join(origin, "scripts"));
      fs.writeFileSync(path.join(origin, GATES), mainGates);
      fs.copyFileSync(path.join(ROOT, SCRIPT), path.join(origin, SCRIPT));
      git(origin, "init", "-q", "-b", "main");
      git(origin, "add", "-A");
      git(origin, "commit", "-qm", "main");
      const tag = fs.mkdtempSync(path.join(tmp, "tag-"));
      git(tmp, "clone", "-q", origin, tag);
      fs.writeFileSync(path.join(tag, GATES), gates);
      git(tag, "remote", "set-url", "origin", path.join(tmp, "unreachable"));
      return spawnSync("bash", ["-eo", "pipefail", "-c", String(step?.run)], {
        cwd: tag,
        encoding: "utf8",
        env: {
          ...process.env,
          RUNNER_TEMP: fs.mkdtempSync(path.join(tmp, "rt-")),
        },
        timeout: 60000,
      });
    };
    expect(run(gates).status).toBe(0);
    const red = run(planted);
    expect(red.status).toBe(1);
    expect(red.stdout).toContain("gates_differ job=pack ");
  });

  it("the promotion's step goes red on a planted pack difference, before the tag", () => {
    type Job = {
      needs?: string | string[];
      steps: { run?: string; "continue-on-error"?: boolean; if?: string }[];
    };
    const wf = yaml.parse(
      fs.readFileSync(path.join(ROOT, ".github/workflows/release.yml"), "utf8"),
    ) as { jobs: Record<string, Job> };
    const step = wf.jobs.tested.steps.find((s) => s.run?.includes(SCRIPT));
    expect(step).toBeDefined();
    expect(step?.["continue-on-error"]).toBeUndefined();
    expect(step?.if).toBeUndefined();
    expect([wf.jobs.gates.needs].flat()).toContain("tested");
    expect([wf.jobs.tag.needs].flat()).toContain("gates");

    const run = (promotedGates: string) => {
      const dir = fs.mkdtempSync(path.join(tmp, "promo-"));
      fs.mkdirSync(path.join(dir, ".release-main/.github/workflows"), {
        recursive: true,
      });
      fs.mkdirSync(path.join(dir, ".release-main/scripts"));
      fs.mkdirSync(path.join(dir, ".github/workflows"), { recursive: true });
      fs.writeFileSync(path.join(dir, ".release-main", GATES), gates);
      fs.copyFileSync(
        path.join(ROOT, SCRIPT),
        path.join(dir, ".release-main", SCRIPT),
      );
      fs.writeFileSync(path.join(dir, GATES), promotedGates);
      return spawnSync("bash", ["-eo", "pipefail", "-c", String(step?.run)], {
        cwd: dir,
        encoding: "utf8",
        timeout: 60000,
      });
    };
    expect(run(gates).status).toBe(0);
    const red = run(planted);
    expect(red.status).toBe(1);
    expect(red.stdout).toContain("gates_differ job=pack ");
  });
});
