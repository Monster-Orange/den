import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as yaml from "yaml";
import {
  FORK_CAN_EDIT,
  MANAGED_FILES,
  backfill,
  managedText,
  syncRepo,
  type ManagedDeps,
  type OpenPrAsk,
  type UpdatePrAsk,
} from "../../../src/projects/managed-files/managed-files";
import {
  gather,
  managedDoctorRow,
  ringFindings,
} from "../../../src/projects/managed-files/managed-checks";
import { managedFilesDoctor } from "../../../src/projects/managed-files/managed-doctor";
import {
  dailyTick,
  joinTick,
  updatePrViaClone,
} from "../../../src/projects/managed-files/managed-run";
import type { GhResponse } from "../../../src/github/watch/gh-http";
import { tempDirs } from "../../temp-dirs";

const makeTemp = tempDirs();
const CLOSE = "close-on-merge.yml";
const REF = "pr-issue-ref.yml";
const NOW = Date.parse("2027-01-02T12:00:00Z");
const DAY = 86_400_000;
const HEAD = "den/managed-files-1";

interface Repo {
  private?: boolean;
  runner?: string;
  orgRunner?: string;
  variablesStatus?: number;
  files?: Record<string, Record<string, string>>;
  openPr?: { number: number; head: string; from?: string };
}

const ok = (body: unknown): GhResponse => ({ status: 200, headers: {}, body });
const status = (n: number): GhResponse => ({
  status: n,
  headers: {},
  body: null,
});

function fake(repos: Record<string, Repo>) {
  const opened: OpenPrAsk[] = [];
  const updated: UpdatePrAsk[] = [];
  const answer = (name: string, r: Repo, rest: string): GhResponse => {
    if (!rest)
      return ok({
        default_branch: "main",
        private: r.private === true,
        pushed_at: new Date(NOW - DAY).toISOString(),
      });
    if (rest === "actions/variables/CI_RUNNER") {
      if (r.variablesStatus) return status(r.variablesStatus);
      return r.runner === undefined ? status(404) : ok({ value: r.runner });
    }
    if (rest.startsWith("actions/organization-variables"))
      return ok({
        variables:
          r.orgRunner === undefined
            ? []
            : [{ name: "CI_RUNNER", value: r.orgRunner }],
      });
    if (rest.startsWith("contents/")) {
      const [file, ref] = rest.slice(9).split("?ref=");
      const text =
        r.files?.[decodeURIComponent(ref)]?.[
          file.replace(".github/workflows/", "")
        ];
      return text === undefined
        ? status(404)
        : ok({
            encoding: "base64",
            content: Buffer.from(text).toString("base64"),
          });
    }
    if (rest.startsWith("pulls?state=open"))
      return ok(
        r.openPr
          ? [
              {
                number: r.openPr.number,
                head: {
                  ref: r.openPr.head,
                  repo: { full_name: r.openPr.from ?? name },
                },
              },
            ]
          : [],
      );
    if (rest.startsWith("pulls?")) return ok([]);
    return status(404);
  };
  const deps: ManagedDeps = {
    get: async (p) => {
      const m = /^repos\/([^/]+\/[^/?]+)(?:\/(.*))?$/.exec(p);
      const r = m && repos[m[1]];
      return m && r ? answer(m[1], r, m[2] ?? "") : status(404);
    },
    mayCall: () => true,
    noteAnswer: () => {},
    openPr: async (a) => {
      opened.push(a);
      return { ok: true, number: 100 + opened.length, url: "u" };
    },
    updatePr: async (a) => {
      updated.push(a);
      return { ok: true };
    },
    now: () => NOW,
  };
  return { deps, opened, updated };
}

const runsOn = (text: string, runner: string) =>
  text.replace(/runs-on: .*/, `runs-on: ${runner}`);
const both = (runner?: string) =>
  Object.fromEntries(
    [CLOSE, REF].map((f) => [
      f,
      runner ? runsOn(managedText(f), runner) : managedText(f),
    ]),
  );

describe("issue 2433: each managed workflow takes its runner from CI_RUNNER", () => {
  it.each([CLOSE, REF])("%s reads the variable for the repo's own pull requests, else ubuntu-latest", (f) => {
    const jobs = Object.values(yaml.parse(managedText(f)).jobs) as {
      "runs-on": string;
    }[];
    expect(jobs.map((j) => j["runs-on"])).toEqual([
      `\${{ (github.event.pull_request.head.repo.full_name == github.repository && vars.CI_RUNNER) && fromJSON(vars.CI_RUNNER) || 'ubuntu-latest' }}`,
    ]);
  });
});

describe("issue 2433: a private repo gets no workflow that costs money", () => {
  it("no CI_RUNNER: no pull request, and the row says why", async () => {
    const f = fake({ "o/p": { private: true } });
    const r = await syncRepo("o/p", f.deps);
    expect(r.code).toBe("no-runner");
    expect(r.error).toContain("CI_RUNNER");
    expect(f.opened).toEqual([]);
  });

  it("an empty CI_RUNNER counts as none", async () => {
    const f = fake({ "o/p": { private: true, runner: " " } });
    expect((await syncRepo("o/p", f.deps)).code).toBe("no-runner");
  });

  it.each([
    ["its own", { runner: '"self-hosted"' }],
    ["its organization's", { orgRunner: '"self-hosted"' }],
  ])("%s CI_RUNNER: it gets the pull request", async (_n, v) => {
    const f = fake({ "o/p": { private: true, ...v } });
    expect((await syncRepo("o/p", f.deps)).code).toBe("opened");
    expect(f.opened).toHaveLength(1);
  });

  it("a variable Den can't read is an error, never a pull request", async () => {
    const f = fake({ "o/p": { private: true, variablesStatus: 500 } });
    expect((await syncRepo("o/p", f.deps)).code).toBe("error");
    expect(f.opened).toEqual([]);
  });

  it("a public repo needs no variable", async () => {
    const f = fake({ "o/pub": {} });
    expect((await syncRepo("o/pub", f.deps)).code).toBe("opened");
  });

  it("the backfill lists it and opens nothing", async () => {
    const f = fake({ "o/p": { private: true } });
    const rows = await backfill(["o/p"], f.deps, {
      sleep: async () => {},
      pauseMs: 0,
      idleDays: 90,
    });
    expect(rows.map((r) => r.code)).toEqual(["no-runner"]);
    expect(f.opened).toEqual([]);
  });

  it("a repo that joins gets none, then gets one the day after CI_RUNNER is set", async () => {
    const repos: Record<string, Repo> = { "o/p": { private: true } };
    const f = fake(repos);
    const dir = makeTemp("mf-2433-");
    let t = NOW;
    const tick = () =>
      joinTick({
        stateDir: dir,
        repos: () => ["o/p"],
        deps: f.deps,
        sleep: async () => {},
        now: () => t,
        log: () => {},
      });
    expect((await tick()).opened).toEqual([]);
    repos["o/p"].runner = '"self-hosted"';
    t += DAY + 1;
    expect((await tick()).opened).toEqual(["o/p"]);
  });

  it("Doctor names the variable, and the bell stays quiet", async () => {
    const f = fake({ "o/p": { private: true } });
    const row = await managedDoctorRow("proj", ["o/p"], f.deps);
    expect(row.lines.join("\n")).toContain("CI_RUNNER");
    const rung: string[] = [];
    ringFindings(await gather(["o/p"], f.deps), (k) => rung.push(k) > 0);
    expect(rung).toEqual([]);
  });
});

describe("issue 2433: a CI_RUNNER that is not JSON is said, not used", () => {
  const BAD = ["self-hosted", "[self-hosted, linux]", "[]", '[""]', "{}", "7"];

  it.each(BAD)("%s: no pull request, and the row says how to write it", async (runner) => {
    for (const isPrivate of [true, false]) {
      const f = fake({ "o/p": { private: isPrivate, runner } });
      const r = await syncRepo("o/p", f.deps);
      expect(r.code).toBe("no-runner");
      expect(r.error).toContain('["self-hosted","linux"]');
      expect(f.opened).toEqual([]);
    }
  });

  it("Doctor warns of it in a repo that already has the files", async () => {
    const f = fake({ "o/p": { private: true, runner: "self-hosted", files: { main: both() } } });
    const row = await managedDoctorRow("proj", ["o/p"], f.deps);
    expect(row.check.status).toBe("warn");
    expect(row.lines.join("\n")).toContain('["self-hosted","linux"]');
  });

  it("the unset line gives the same example", async () => {
    const f = fake({ "o/p": { private: true } });
    expect((await syncRepo("o/p", f.deps)).error).toContain('["self-hosted","linux"]');
  });
});

describe("issue 2433: a public repo with its own runner", () => {
  const files = { main: both() };
  const lines = async (r: Repo) => {
    const stateDir = makeTemp("mf-2433d-");
    await dailyTick({
      stateDir,
      projects: () => ({ proj: ["o/r"] }),
      deps: fake({ "o/r": r }).deps,
      bell: () => ({ add: () => null }) as never,
      now: () => NOW,
    });
    const doctor = managedFilesDoctor(stateDir, { who: () => null, repos: () => [] });
    const said = doctor.lines.join("\n");
    expect(said).toContain("✓ proj");
    expect((doctor.checks[0].notes ?? []).some((n) => /fork/.test(n))).toBe(/fork/.test(said));
    return said;
  };

  it("Doctor says a fork can edit the workflow and pick that runner", async () => {
    expect(await lines({ files, runner: '"box"' })).toMatch(/o\/r: public.*fork/);
    expect(await lines({ files, orgRunner: '"box"' })).toMatch(/o\/r: public.*fork/);
  });

  it("no line for a private repo, an unset variable or one Den can't read", async () => {
    expect(await lines({ files, private: true, runner: '"box"' })).not.toMatch(/fork/);
    expect(await lines({ files })).not.toMatch(/fork/);
    expect(await lines({ files, variablesStatus: 403 })).not.toMatch(/fork/);
  });

  it("the pull request Den opens says it too", async () => {
    const f = fake({ "o/r": {} });
    await syncRepo("o/r", f.deps);
    expect(f.opened[0].body).toContain(FORK_CAN_EDIT);
  });
});

describe("issue 2433: a repo's own runner is kept", () => {
  const OWN = "github.event.pull_request.head.repo.full_name == github.repository";

  it.each([
    `\${{ ${OWN} && 'my-box' || 'ubuntu-latest' }}`,
    `\${{ ${OWN} && fromJSON('["self-hosted","box"]') || 'ubuntu-latest' }}`,
  ])("a copy with its own runner that sends a fork to GitHub is current: %s", async (on) => {
    const f = fake({ "o/p": { files: { main: both(on) } } });
    expect((await syncRepo("o/p", f.deps)).code).toBe("current");
  });

  it.each([
    "[self-hosted, box]",
    "my-box",
    "${{ vars.CI_RUNNER && fromJSON(vars.CI_RUNNER) || 'ubuntu-latest' }}",
    `\${{ ${OWN} && 'my-box' || 'other-box' }}`,
    `\${{ ${OWN} && 'my-box' || 'other-box' || 'ubuntu-latest' }}`,
    `\${{ (${OWN} && 'x') == false && 'my-box' || 'ubuntu-latest' }}`,
    `\${{ 'my-box' || ${OWN} && 'x' || 'ubuntu-latest' }}`,
    `my-box # \${{ ${OWN} && 'my-box' || 'ubuntu-latest' }}`,
  ])("a copy whose runner a fork would reach is old: %s", async (on) => {
    const f = fake({ "o/pub": { files: { main: both(on) } } });
    expect((await syncRepo("o/pub", f.deps)).code).toBe("opened");
  });

  it("the old copy, fixed to ubuntu-latest, is replaced", async () => {
    const f = fake({
      "o/p": {
        private: true,
        runner: '"self-hosted"',
        files: { main: both("ubuntu-latest") },
      },
    });
    expect((await syncRepo("o/p", f.deps)).code).toBe("opened");
    expect(f.opened[0].files.map((x) => x.path)).toEqual(
      MANAGED_FILES.map((x) => x.path),
    );
  });

  it("any other difference is still an old copy", async () => {
    const files = both(`\${{ ${OWN} && 'my-box' || 'ubuntu-latest' }}`);
    files[CLOSE] += "# more\n";
    const f = fake({ "o/pub": { files: { main: files } } });
    expect((await syncRepo("o/pub", f.deps)).code).toBe("opened");
    expect(f.opened[0].files.map((x) => x.path)).toEqual([
      MANAGED_FILES[0].path,
    ]);
  });
});

describe("issue 2433: Den's own open pull request is brought up to date", () => {
  const openPr = { number: 7, head: HEAD };

  it("an old copy on its branch is replaced there, with no second pull request", async () => {
    const f = fake({
      "o/pub": { openPr, files: { [HEAD]: both("ubuntu-latest") } },
    });
    const r = await syncRepo("o/pub", f.deps);
    expect(r).toMatchObject({ code: "updated", pr: 7 });
    expect(f.opened).toEqual([]);
    expect(f.updated).toEqual([
      expect.objectContaining({
        repo: "o/pub",
        branch: HEAD,
        files: MANAGED_FILES.map((x) => ({
          path: x.path,
          text: managedText(x.source),
        })),
      }),
    ]);
  });

  it("a current one is left alone", async () => {
    const f = fake({ "o/pub": { openPr, files: { [HEAD]: both() } } });
    expect((await syncRepo("o/pub", f.deps)).code).toBe("open-pr");
    expect(f.updated).toEqual([]);
  });

  it("a file the person took out of it is not put back", async () => {
    const f = fake({
      "o/pub": { openPr, files: { [HEAD]: { [REF]: managedText(REF) } } },
    });
    expect((await syncRepo("o/pub", f.deps)).code).toBe("open-pr");
    expect(f.updated).toEqual([]);
  });

  it("one from a fork is never written to", async () => {
    const f = fake({
      "o/pub": {
        openPr: { ...openPr, from: "x/pub" },
        files: { [HEAD]: both("ubuntu-latest") },
      },
    });
    expect((await syncRepo("o/pub", f.deps)).code).toBe("open-pr");
    expect(f.updated).toEqual([]);
  });

  it("the update is one signed commit on top of the branch", async () => {
    const root = makeTemp("mf-2433g-");
    const sh = (cwd: string, ...a: string[]) =>
      execFileSync("git", a, {
        timeout: 90_000,
        killSignal: "SIGKILL",
        cwd,
        encoding: "utf8",
      }).trim();
    const bare = path.join(root, "remote.git");
    const clone = path.join(root, "clone");
    sh(root, "init", "-q", "--bare", "-b", "main", bare);
    sh(root, "clone", "-q", bare, clone);
    sh(clone, "config", "user.email", "t@t.invalid");
    sh(clone, "config", "user.name", "t");
    sh(clone, "config", "commit.gpgsign", "false");
    fs.writeFileSync(path.join(clone, "a.txt"), "a");
    sh(clone, "add", "a.txt");
    sh(clone, "commit", "-q", "-m", "a");
    sh(clone, "push", "-q", "origin", "main", `main:refs/heads/${HEAD}`);
    const before = sh(bare, "rev-parse", HEAD);
    const key = path.join(root, "k");
    execFileSync(
      "ssh-keygen",
      ["-q", "-t", "ed25519", "-N", "", "-C", "t", "-f", key],
      { timeout: 90_000, killSignal: "SIGKILL" },
    );
    const r = await updatePrViaClone(
      () => clone,
      () => ({ name: "n", email: "n@noreply.invalid", signingKey: key }),
    )({
      repo: "o/r",
      branch: HEAD,
      title: "t",
      files: [{ path: ".github/workflows/x.yml", text: "x" }],
    });
    expect(r).toEqual({ ok: true });
    expect(sh(bare, "rev-parse", `${HEAD}^`)).toBe(before);
    expect(sh(bare, "show", `${HEAD}:.github/workflows/x.yml`)).toBe("x");
    expect(sh(bare, "cat-file", "-p", HEAD)).toContain("SSH SIGNATURE");
    expect(sh(bare, "rev-parse", "main")).toBe(before);
    expect(sh(clone, "branch", "--list", "den/managed-files*")).toBe("");
  });
});

describe("issue 2433: what counts as naming an issue, in the managed workflow", () => {
  const check = async (body: string, labels: string[] = []) => {
    const script = yaml.parse(managedText(REF)).jobs["issue-ref"].steps[0].with
      .script as string;
    const failed: string[] = [];
    await new Function(
      "context",
      "core",
      `return (async () => { ${script} })();`,
    )(
      {
        payload: {
          pull_request: {
            body,
            user: { type: "User" },
            head: { ref: "feat/x" },
            labels: labels.map((name) => ({ name })),
          },
        },
      },
      { setFailed: (m: string) => failed.push(m) },
    );
    return failed.length === 0;
  };

  it("Part of #N, with or without the repo, names an issue", async () => {
    expect(await check("Part of #4")).toBe(true);
    expect(await check("part of o/r#4")).toBe(true);
    expect(await check("Part of the work")).toBe(false);
  });

  it("the no-issue label passes without the line; another label does not", async () => {
    expect(await check("", ["no-issue"])).toBe(true);
    expect(await check("", ["bug"])).toBe(false);
  });

  it("runs again when a label is added or taken off", () => {
    expect(yaml.parse(managedText(REF)).on.pull_request.types).toEqual(
      expect.arrayContaining(["labeled", "unlabeled"]),
    );
  });
});
