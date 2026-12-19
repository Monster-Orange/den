import { afterEach, describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import {
  listRecords,
  readRecord,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import { rotationInfo } from "../../../src/shared/agents/rotation.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import {
  resolveAgentsDeps,
  rotationTick,
} from "../../../src/agents/agent-ops.js";
import { listAgents } from "../../../src/agents/rows-cli.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { recentActions } from "../../../src/logs-audit/audit.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { setPoc } from "../../../src/shared/agents/standing.js";
import { typeMessage } from "../../../src/ui/server/agent-say.js";
import { savedWork } from "../../../src/agents/saved-work.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const PR = "https://github.com/acme/notes/pull/7";
const BRANCH = "w/7-export";
const OTHER = "https://github.com/acme/notes/pull/2";
const T0 = new Date("2026-11-10T12:00:00.000Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const rec = (r: Rig) => readRecord(r.stateDir, "planner")!;

async function started(r: Rig, standing = false): Promise<void> {
  setRotateValue(r.stateDir, "install", undefined, "on_pr_merged", true);
  const packs = path.join(r.dir, "personas");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(
    path.join(packs, "planner.md"),
    `---\nname: planner\nstanding: ${standing}\nden_hooks: true\n---\nYou plan.\n`,
  );
  r.config.personaPacks = ["personas"];
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
  r.deps.stopWaitMs = 2000;
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  for (const pty of r.made) {
    const kill = pty.kill.bind(pty);
    pty.kill = (sig: string) => {
      kill(sig);
      setTimeout(() => pty.exit(0), 10);
    };
  }
  onBranch(r, BRANCH);
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r).session.id, Buffer.from("plan\r"));
  await settle();
  c.close();
}

function onBranch(r: Rig, branch: string): void {
  const cwd = rec(r).cwd;
  execFileSync("git", ["init", "-q"], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd,
  });
  execFileSync("git", ["symbolic-ref", "HEAD", `refs/heads/${branch}`], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd,
  });
  fs.writeFileSync(path.join(cwd, ".git", "info", "exclude"), "*\n");
}

function git(cwd: string, ...args: string[]): void {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "commit.gpgsign=false",
    ].concat(args),
    { timeout: 90_000, killSignal: "SIGKILL", cwd },
  );
}

const commit = (cwd: string) =>
  git(cwd, "commit", "-q", "--allow-empty", "-m", "work");

function ran(command: string, out: string) {
  return [
    {
      type: "assistant",
      message: {
        content: [
          { type: "tool_use", id: "tu_1", name: "Bash", input: { command } },
        ],
      },
    },
    {
      type: "user",
      message: {
        content: [{ type: "tool_result", tool_use_id: "tu_1", content: out }],
      },
    },
  ];
}

function turn(
  r: Rig,
  o: { busy?: boolean; pr?: string; ran?: [string, string] } = {},
): void {
  const dir = path.join(r.dir, "cc", "projects", "p");
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    ...(o.pr ? [{ type: "pr-link", prUrl: o.pr }] : []),
    ...(o.ran ? ran(...o.ran) : []),
    {
      type: "assistant",
      message: {
        stop_reason: o.busy ? "tool_use" : "end_turn",
        content: [{ type: "text", text: "ok" }],
      },
    },
  ];
  fs.writeFileSync(
    path.join(dir, `${rec(r).resumeToken}.jsonl`),
    lines.map((l) => JSON.stringify(l)).join("\n") + "\n",
  );
}

function github(
  state: string | null,
  others: Record<string, string> = {},
  issue: "OPEN" | "CLOSED" | "unreadable" = "CLOSED",
) {
  const asked: string[] = [];
  const issuesAsked: number[] = [];
  const more: { gate: string[]; head?: string } = { gate: [] };
  return {
    more,
    asked,
    issuesAsked,
    issueState: async (n: number) => {
      issuesAsked.push(n);
      if (issue === "unreadable") throw new Error("offline");
      return issue;
    },
    branchPr: async (branch: string) => {
      asked.push(branch);
      return state === null ? null : { url: PR, state, headRefOid: more.head };
    },
    prState: async (url: string) => ({
      state: others[url] ?? state ?? "MERGED",
    }),
  };
}

async function ticks(
  r: Rig,
  gh: ReturnType<typeof github>,
  ...mins: number[]
): Promise<string[]> {
  const kinds: string[] = [];
  for (const m of mins) {
    const events = await rotationTick(resolveAgentsDeps(r.deps), at(m), {
      branchPr: gh.branchPr,
      prState: gh.prState,
      gateActors: () => gh.more.gate,
      issueState: gh.issueState,
      send: async () => true,
    });
    kinds.push(...events.map((e) => e.kind));
  }
  return kinds;
}

async function stays(r: Rig, gh = github("MERGED")): Promise<void> {
  expect(await ticks(r, gh, 0, 11, 30)).toEqual([]);
  expect(rec(r).stoppedAt).toBeUndefined();
}

describe("a worker ends with its pull request", () => {
  it.each(["MERGED", "CLOSED"])(
    "stops once its pull request is %s and the grace has passed",
    async (state) => {
      const r = await rig();
      await started(r);
      turn(r);
      const gh = github(state);
      expect(await ticks(r, gh, 0, 5)).toEqual([]);
      expect(rec(r).stoppedAt).toBeUndefined();
      expect(await ticks(r, gh, 11)).toEqual(["ended"]);
      expect(rec(r).stoppedAt).toBeDefined();
      expect(rec(r).endedFor).toEqual([PR]);
      expect(gh.asked[0]).toBe(BRANCH);
    },
  );

  it("keeps a worker whose pull request is open", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    expect(await ticks(r, github("OPEN"), 0, 11, 30)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("asks GitHub at most once per gap", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    const gh = github("OPEN");
    await ticks(r, gh, 0, 1, 2, 3);
    expect(gh.asked).toHaveLength(1);
  });

  it("never stops a worker in the middle of a turn", async () => {
    const r = await rig();
    await started(r);
    turn(r, { busy: true });
    expect(await ticks(r, github("MERGED"), 0, 11, 30)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("never stops a reviewer whose transcript only links merged pull requests", async () => {
    const r = await rig();
    await started(r);
    turn(r, { pr: OTHER });
    const gh = github(null);
    expect(await ticks(r, gh, 0, 11, 30)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
    expect([...new Set(gh.asked)]).toEqual([BRANCH]);
  });

  it.each(["main", "next/queue"])(
    "never ends a worker sitting on %s",
    async (branch) => {
      const r = await rig();
      await started(r);
      onBranch(r, branch);
      turn(r);
      const gh = github("MERGED");
      expect(await ticks(r, gh, 0, 11)).toEqual([]);
      expect(gh.asked).toEqual([]);
    },
  );

  it("keeps a worker with one merged and one open pull request", async () => {
    const r = await rig();
    await started(r);
    turn(r, { ran: ["gh pr create --fill", `${OTHER}\n`] });
    const gh = github("MERGED", { [OTHER]: "OPEN" });
    expect(await ticks(r, gh, 0, 11, 30)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
    expect(rec(r).ownPrs?.sort()).toEqual([OTHER, PR].sort());
  });

  it("never ends either of two agents on a branch only because they share its folder", async () => {
    const r = await rig();
    await started(r);
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    await settle();
    const [one, two] = listRecords(r.stateDir);
    expect(two!.cwd).toBe(one!.cwd);
    turn(r);
    expect(await ticks(r, github("MERGED"), 0, 11, 30)).not.toContain("ended");
    for (const a of listRecords(r.stateDir)) {
      expect(a.stoppedAt).toBeUndefined();
      expect(a.ownPrs).toBeUndefined();
    }
  });

  it("ends the one of two sharing agents whose own gh pr create made the pull request", async () => {
    const r = await rig();
    await started(r);
    expect(
      await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
    ).toBe(0);
    await settle();
    turn(r, { ran: ["gh pr create --fill", `${OTHER}\n`] });
    expect(await ticks(r, github("MERGED"), 0, 11)).toEqual(["ended"]);
    expect(rec(r).endedFor).toEqual([OTHER]);
  });

  it("counts the pull request its own gh pr create made", async () => {
    const r = await rig();
    await started(r);
    onBranch(r, "main");
    turn(r, {
      ran: ["cd ../x && gh pr create --base next/queue", `ok\n${OTHER}\n`],
    });
    expect(await ticks(r, github("MERGED"), 0, 11)).toEqual(["ended"]);
    expect(rec(r).endedFor).toEqual([OTHER]);
  });

  it("does not count a pull request it only viewed or commented on", async () => {
    const r = await rig();
    await started(r);
    onBranch(r, "main");
    turn(r, {
      pr: OTHER,
      ran: ["gh pr comment 2 --body ok", `${OTHER}\n`],
    });
    expect(await ticks(r, github("MERGED"), 0, 11)).toEqual([]);
    expect(rec(r).ownPrs).toBeUndefined();
  });

  it("keeps a worker with uncommitted changes on its branch", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    fs.writeFileSync(path.join(rec(r).cwd, "new.txt"), "x");
    git(rec(r).cwd, "add", "-f", "new.txt");
    await stays(r);
  });

  it("keeps a worker with commits in no merged pull request", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    commit(rec(r).cwd);
    await stays(r);
  });

  it("ends a worker whose commits are all in its merged pull request", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    commit(rec(r).cwd);
    const gh = github("MERGED");
    gh.more.head = execFileSync("git", ["rev-parse", "HEAD"], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: rec(r).cwd,
    })
      .toString()
      .trim();
    expect(await ticks(r, gh, 0, 11)).toEqual(["ended"]);
  });

  it("keeps a worker with changes in a worktree it added itself", async () => {
    const r = await rig();
    await started(r);
    const cwd = rec(r).cwd;
    const tree = path.join(r.dir, "wt-next");
    commit(cwd);
    git(cwd, "worktree", "add", "-q", "-b", "w/8-next", tree);
    git(cwd, "symbolic-ref", "HEAD", "refs/heads/main");
    fs.writeFileSync(path.join(tree, "new.txt"), "x");
    git(tree, "add", "-f", "new.txt");
    turn(r, {
      ran: [`git worktree add -b w/8-next ${tree} && gh pr create`, `${PR}\n`],
    });
    await stays(r);
  });

  it("keeps a worker with a gate run of its own queued or running", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    const gh = github("MERGED");
    gh.more.gate = ["agent:planner"];
    await stays(r, gh);
  });

  it("leaves a standing agent", async () => {
    const r = await rig();
    await started(r, true);
    turn(r);
    expect(await ticks(r, github("MERGED"), 0, 11)).not.toContain("ended");
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("leaves a worker when on_pr_merged is off", async () => {
    const r = await rig();
    await started(r);
    setRotateValue(r.stateDir, "install", undefined, "on_pr_merged", false);
    turn(r);
    expect(await ticks(r, github("MERGED"), 0, 11)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("does not end again a worker the person brought back", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    const gh = github("MERGED");
    await ticks(r, gh, 0, 11);
    expect(await cmdAgents(["resume", "planner"], r.deps)).toBe(0);
    await settle();
    turn(r);
    expect(await ticks(r, gh, 20, 40)).toEqual([]);
    expect(rec(r).stoppedAt).toBeUndefined();
  });

  it("does not hand a merged worker over to a successor", async () => {
    const r = await rig();
    await started(r);
    turn(r, { pr: "" });
    writeRecord(r.stateDir, {
      ...rec(r),
      outcome: { prOpened: PR, prMerged: true },
    });
    const info = rotationInfo(r.stateDir, rec(r), {
      afterCompactions: 3,
      onDue: "auto",
      onPrMerged: true,
      standing: false,
    });
    expect(info?.due).toBeUndefined();
  });
});

describe("issue 2618: ending a worker is recorded and told", () => {
  async function end(r: Rig, tell: string[] = []) {
    await started(r);
    turn(r);
    setPoc(r.stateDir, "north", "lead");
    const gh = github("MERGED");
    for (const m of [0, 11])
      await rotationTick(resolveAgentsDeps(r.deps), at(m), {
        branchPr: gh.branchPr,
        prState: gh.prState,
        gateActors: () => [],
        issueState: gh.issueState,
        send: async () => true,
        tell: async (to: string) => {
          tell.push(to);
          return true;
        },
      });
  }
  const rows = () =>
    recentActions().filter(
      (a) => a.code === "worker_ended" && a.target === "planner",
    );
  const notices = (r: Rig) =>
    new NotificationStore(r.stateDir)
      .list()
      .filter((n) => n.msg?.key === "bell.m.workerEnded");

  it("writes one audit row by Den, with the reason and the pull requests", async () => {
    const r = await rig();
    const before = rows().length;
    await end(r);
    const made = rows().slice(before);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      principal: "den",
      reason: "pr_done",
      targetWorkspace: "north",
    });
    expect(made[0]!.detail).toContain(PR);
  });

  it("tells the person in Updates, with Resume, and the point of contact", async () => {
    const r = await rig();
    const told: string[] = [];
    await end(r, told);
    expect(notices(r)).toHaveLength(1);
    expect(notices(r)[0]).toMatchObject({
      kind: "service",
      resume: { workspace: "north", agent: "planner" },
    });
    expect(told).toEqual(["lead"]);
  });

  it("the agent's row carries why, until it is resumed", async () => {
    const r = await rig();
    await end(r);
    const row = async () =>
      (await listAgents(resolveAgentsDeps(r.deps), "north", {})).find(
        (a) => a.agent === "planner",
      )!;
    expect((await row()).ended).toEqual({ why: "pr_done", prs: [PR] });
    writeRecord(r.stateDir, {
      ...rec(r),
      stoppedAt: "2027-01-01T00:00:00.000Z",
    });
    expect((await row()).ended).toBeUndefined();
  });

  it("a message to it answers that it was ended", async () => {
    const r = await rig();
    await end(r);
    await expect(
      typeMessage(resolveAgentsDeps(r.deps), rec(r), "hi"),
    ).rejects.toMatchObject({ status: 409, code: "worker_ended" });
  });

  it("a stop that fails leaves no row and no notice", async () => {
    const r = await rig();
    await started(r);
    turn(r);
    for (const pty of r.made)
      pty.kill = () => {
        throw new Error("no");
      };
    const before = rows().length;
    const gh = github("MERGED");
    for (const m of [0, 11])
      await rotationTick(resolveAgentsDeps(r.deps), at(m), {
        branchPr: gh.branchPr,
        prState: gh.prState,
        gateActors: () => [],
        issueState: gh.issueState,
        send: async () => true,
      });
    expect(rec(r).stoppedAt).toBeUndefined();
    expect(rows().length).toBe(before);
    expect(notices(r)).toHaveLength(0);
  });
});

describe("issue 2619: saved work keeps a worker", () => {
  const write = (r: Rig, file: string, text: string) => {
    const to = path.join(r.stateDir, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, text);
  };
  const handoff = (next: string) =>
    `## Objective\no\n## State\ns\n## Open items\nnone\n## How to QA\nq\n## Next step\n${next}\n`;
  const sources: [string, string, string][] = [
    ["handoff", "agent-files/planner/handoff.md", handoff("Check the box")],
    [
      "message",
      "hub/deliveries-seen.json",
      JSON.stringify({ held: { queue: { planner: [{}] } } }),
    ],
    [
      "question",
      "notifications.json",
      JSON.stringify({
        items: [{ subject: "agent:planner", msg: { key: "bell.m.asked" } }],
      }),
    ],
    [
      "watch",
      "github/watches.json",
      JSON.stringify({ watches: [{ agent: "planner", phase: "running" }] }),
    ],
    ["unreadable", "github/follow-ups.json", "{"],
  ];

  async function ready(r: Rig) {
    await started(r);
    turn(r);
  }

  it.each(sources)(
    "keeps one with %s, and says so",
    async (code, file, text) => {
      const r = await rig();
      await ready(r);
      write(r, file, text);
      await stays(r);
      expect(savedWork(r.stateDir, rec(r))).toEqual([code]);
      const row = (
        await listAgents(resolveAgentsDeps(r.deps), "north", {})
      ).find((a) => a.agent === "planner")!;
      expect(row.keeps).toEqual([code]);
    },
  );

  it("ends one whose handoff has nothing left", async () => {
    const r = await rig();
    await ready(r);
    write(r, "agent-files/planner/handoff.md", handoff("Nothing."));
    expect(await ticks(r, github("MERGED"), 0, 11)).toEqual(["ended"]);
  });

  describe("an open issue named by the branch keeps a worker", () => {
    const keptWith = async (
      issue: "OPEN" | "CLOSED" | "unreadable",
      branch = BRANCH,
    ) => {
      const r = await rig();
      await ready(r);
      onBranch(r, branch);
      const gh = github("MERGED", {}, issue);
      const kinds = await ticks(r, gh, 0, 11, 30);
      const row = (
        await listAgents(resolveAgentsDeps(r.deps), "north", {})
      ).find((a) => a.agent === "planner")!;
      return { r, gh, kinds, row };
    };

    it("an open issue: it stays, and its row says so", async () => {
      const { r, kinds, row, gh } = await keptWith("OPEN");
      expect(kinds).toEqual([]);
      expect(rec(r).stoppedAt).toBeUndefined();
      expect(row.keeps).toEqual(["issue"]);
      expect(gh.issuesAsked).toEqual([7, 7]);
    });

    it("a closed issue: it ends as before", async () => {
      const { kinds, gh } = await keptWith("CLOSED");
      expect(kinds).toEqual(["ended"]);
      expect(gh.issuesAsked).toEqual([7]);
    });

    it("GitHub can't be read: it stays, and says Den can't check", async () => {
      const { r, kinds, row } = await keptWith("unreadable");
      expect(kinds).toEqual([]);
      expect(rec(r).stoppedAt).toBeUndefined();
      expect(row.keeps).toEqual(["unreadable"]);
    });

    it("an issue that closes after it was seen open: the next look after the gap ends the worker", async () => {
      const { r, gh } = await keptWith("OPEN");
      const closed = { ...gh, issueState: async () => "CLOSED" as const };
      expect(await ticks(r, closed, 32)).toEqual([]);
      expect(await ticks(r, closed, 40)).toEqual(["ended"]);
    });

    it("a branch with no number: the clause does not apply, GitHub is not asked", async () => {
      const { kinds, gh } = await keptWith("OPEN", "scratch-work");
      expect(kinds).toEqual(["ended"]);
      expect(gh.issuesAsked).toEqual([]);
    });
  });

  it("one a person marked stays, and its row says so", async () => {
    const r = await rig();
    await ready(r);
    setRotateValue(r.stateDir, "agent", "planner", "on_pr_merged", false);
    await stays(r);
    const row = (await listAgents(resolveAgentsDeps(r.deps), "north", {})).find(
      (a) => a.agent === "planner",
    )!;
    expect(row.keeps).toEqual(["marked"]);
  });
});
