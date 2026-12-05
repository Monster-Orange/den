import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";

interface Step {
  uses?: string;
  with?: { script?: string };
}
interface Workflow {
  on: { pull_request?: { types?: string[] } } & Record<string, unknown>;
  permissions: Record<string, string>;
  jobs: Record<string, { if?: string; steps: Step[] }>;
}
const file = path.join(process.cwd(), ".github/workflows/close-on-merge.yml");
const wf = (): Workflow =>
  yaml.parse(fs.readFileSync(file, "utf8")) as Workflow;
const script = (): string => {
  const step = Object.values(wf().jobs)[0].steps.find((s) =>
    s.uses?.startsWith("actions/github-script@"),
  );
  return step?.with?.script ?? "";
};

interface Issue {
  state: "open" | "closed";
  pr?: boolean;
  reason?: string;
  comments: string[];
}
const AsyncFunction = Object.getPrototypeOf(async () => 0).constructor;

const run = async (
  body: string | null,
  issues: Record<number, Issue>,
  failOn?: number,
) => {
  const missing = (): never => {
    throw Object.assign(new Error("Not Found"), { status: 404 });
  };
  const github = {
    rest: {
      issues: {
        get: async ({ issue_number: n }: { issue_number: number }) => {
          const i = issues[n] ?? missing();
          return {
            data: { state: i.state, ...(i.pr ? { pull_request: {} } : {}) },
          };
        },
        createComment: async ({
          issue_number: n,
          body: b,
        }: {
          issue_number: number;
          body: string;
        }) => {
          if (n === failOn) throw new Error("boom");
          issues[n].comments.push(b);
        },
        update: async ({
          issue_number: n,
          state,
          state_reason,
        }: {
          issue_number: number;
          state: "closed";
          state_reason: string;
        }) => {
          issues[n].state = state;
          issues[n].reason = state_reason;
        },
      },
    },
  };
  const context = {
    repo: { owner: "o", repo: "r" },
    payload: {
      pull_request: { number: 77, merge_commit_sha: "abcdef1234567890", body },
    },
  };
  const core = { warning: () => undefined, setFailed: () => undefined };
  await new AsyncFunction("github", "context", "core", script())(
    github,
    context,
    core,
  );
};
const open = (): Issue => ({ state: "open", comments: [] });

describe("close-on-merge workflow", () => {
  it("runs on a closed pull request that merged, for any base, with issues: write only", () => {
    const w = wf();
    expect(w.on.pull_request?.types).toEqual(["closed"]);
    expect(w.on).not.toHaveProperty("pull_request_target");
    expect(w.on.pull_request).not.toHaveProperty("branches");
    expect(w.permissions).toEqual({ issues: "write" });
    const job = Object.values(w.jobs)[0];
    expect(job.if).toBe("github.event.pull_request.merged");
    expect(job.steps.filter((s) => s.uses?.startsWith("actions/checkout"))).toEqual([]);
  });

  it("Fixes #1, closes #3 and Refs #2 closes 1 and 3 and leaves 2 open", async () => {
    const issues = { 1: open(), 2: open(), 3: open() };
    await run("Fixes #1, closes #3\nRefs #2", issues);
    expect([1, 2, 3].map((n) => issues[n as 1].state)).toEqual([
      "closed",
      "open",
      "closed",
    ]);
    expect(issues[1].reason).toBe("completed");
    expect(issues[1].comments).toEqual([
      "Merged in #77 (abcdef1); ships in the next release.",
    ]);
    expect(issues[2].comments).toEqual([]);
  });

  it("takes Resolves, any case, and an issue named twice is closed once", async () => {
    const issues = { 4: open(), 5: open() };
    await run("RESOLVES #4\nfixes #5 and Fixes #5", issues);
    expect(issues[4].state).toBe("closed");
    expect(issues[5].comments).toHaveLength(1);
  });

  it("skips a pull request number, a missing issue and a closed issue, and does not fail", async () => {
    const issues: Record<number, Issue> = {
      1: { ...open(), pr: true },
      3: { ...open(), state: "closed" },
      4: open(),
    };
    await run("Fixes #1, fixes #2, fixes #3, fixes #4", issues);
    expect(issues[1]).toMatchObject({ state: "open", comments: [] });
    expect(issues[3].comments).toEqual([]);
    expect(issues[4].state).toBe("closed");
  });

  it("a failing issue does not stop the next one", async () => {
    const issues = { 1: open(), 2: open() };
    await run("Fixes #1, fixes #2", issues, 1);
    expect(issues[2].state).toBe("closed");
  });

  it("an empty body closes nothing", async () => {
    const issues = { 1: open() };
    await run(null, issues);
    expect(issues[1].state).toBe("open");
  });
});
