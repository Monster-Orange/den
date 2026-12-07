import { afterEach, describe, expect, it } from "@jest/globals";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { envHoldScript } from "../../../src/shared/agents/env-hold.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { jobCommandOf, jobsUnder } from "../../../src/shared/process/jobs.js";
import {
  resolveAgentsDeps,
  restartMany,
  type RestartOutcome,
} from "../../../src/agents/agent-ops.js";
import { cleanupRigs } from "./helpers/rig.js";
import { agents, turn } from "./helpers/stop-rig.js";

afterEach(cleanupRigs);

const HEAD =
  "/bin/zsh -c source /home/x/.claude/shell-snapshots/snapshot-zsh-1-ab.sh 2>/dev/null || true && ";
const TAIL = " \\< /dev/null && pwd -P >| /tmp/claude-1-cwd";

const shell = (cmd: string | null, newline = "\n") =>
  `${HEAD}${envHoldScript(["*_TOKEN"])}\nexport A_SESSION_ID='x'\n${
    cmd === null ? "" : ` && eval '${cmd}'`
  }${TAIL}`.replace(/\n/g, newline);

describe("issue 2360: a job is named by the agent's own command", () => {
  it.each(["\n", "\\012", " "])(
    "after Den's env-hold script (newlines as %j)",
    (newline) => {
      expect(jobCommandOf(shell("tail -f run.log", newline))).toBe(
        "tail -f run.log",
      );
    },
  );

  it("keeps a quoted command whole", () => {
    expect(jobCommandOf(shell(`grep '"'"'^rc='"'"' run.log`))).toBe(
      "grep '^rc=' run.log",
    );
  });
});

describe("issue 2360: only a shell with nothing to run is dropped", () => {
  const jobs = (after: string) =>
    jobsUnder(1, /shell-snapshots/, [
      {
        pid: 2,
        ppid: 1,
        command: `${HEAD}${envHoldScript(["*_TOKEN"])}${after}`,
      },
    ]).length;

  it.each([
    " export A=x;make",
    " export A=x&&npm test",
    " export PATH=/usr/bin:$PATH;./build.sh",
    ' export A="x";make',
    " export A='x';make",
    " export A=$(make)",
    ' export A="$(make)"',
    " export A=`make`",
    " && pwd -P >| /tmp/claude-1-cwd;make",
    " export A=x >out; make",
  ])("keeps %j", (after) => {
    expect(jobs(after)).toBe(1);
  });

  it.each([
    "",
    "\nexport A_ID='x y'\nexport B=/a/b.json\nexport C=\"d e\"\n",
    TAIL,
  ])("drops %j", (after) => {
    expect(jobs(after)).toBe(0);
  });
});

async function idleAgentWith(command: string) {
  const { r, ids } = await agents(1);
  const id = ids[0];
  turn(r, readRecord(r.stateDir, id)!.resumeToken!, true);
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  const pid = (await c.list()).find((x) => !x.exited)!.pid;
  c.close();
  const job = { on: true };
  r.deps.processes = () =>
    job.on ? [{ pid: pid + 2, ppid: pid, secs: 6000, command }] : [];
  const done: RestartOutcome[] = [];
  const restart = () =>
    restartMany(resolveAgentsDeps(r.deps), [{ id, workspace: "north" }], {
      pollMs: 20,
      onDone: (o) => done.push(o),
    });
  const restarted = async () => {
    const end = Date.now() + 5_000;
    while (!done.length && Date.now() < end)
      await new Promise((x) => setTimeout(x, 20));
    return done.map((o) => o.outcome);
  };
  return { r, job, restart, restarted };
}

describe("issue 2360: restart after an update", () => {
  it.each(["\n", "\\012"])(
    "restarts an idle agent whose only shell runs the preamble (%j)",
    async (newline) => {
      const a = await idleAgentWith(shell(null, newline));
      expect((await a.restart()).map((p) => p.state)).toEqual(["now"]);
      expect(await a.restarted()).toEqual(["restarted"]);
    },
  );

  it("holds one with a real job, and restarts it once the job ends", async () => {
    const a = await idleAgentWith(shell("npm run dev"));
    expect(await a.restart()).toMatchObject([
      { state: "job", job: { command: "npm run dev", minutes: 100 } },
    ]);
    expect(a.r.made[0].signals).toEqual([]);
    a.job.on = false;
    expect((await a.restart()).map((p) => p.state)).toEqual(["now"]);
    expect(await a.restarted()).toEqual(["restarted"]);
  });
});
