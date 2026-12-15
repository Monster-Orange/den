import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import {
  markDue,
  newestHandoff,
  noteCompaction,
  readRotation,
} from "../../../src/shared/agents/rotation.js";
import {
  resolveAgentsDeps,
  rotationTick,
} from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

const agents = (r: Rig, ...args: string[]) => cmdAgents(args, r.deps);
const rec = (r: Rig, id: string) => readRecord(r.stateDir, id)!;
const files = (r: Rig, id: string) => path.join(r.stateDir, "agent-files", id);

async function rows(r: Rig) {
  r.out.length = 0;
  expect(await agents(r, "list", "-w", "north", "--json")).toBe(0);
  return JSON.parse(r.out.join("\n")) as Array<Record<string, unknown>>;
}

async function rotatedAndStopped(r: Rig): Promise<string> {
  r.config.agents = { "be-dev": { grants: ["south"] } };
  expect(await agents(r, "start", "-w", "north", "--persona", "be-dev")).toBe(
    0,
  );
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r, "be-dev").session.id, Buffer.from("build the export\r"));
  await settle();
  c.close();
  const cc = path.join(r.dir, "claude-config");
  const dir = path.join(cc, "projects", "-work-north");
  fs.mkdirSync(dir, { recursive: true });
  const token = rec(r, "be-dev").resumeToken!;
  fs.writeFileSync(path.join(dir, `${token}.jsonl`), "{}\n");
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: cc };
  const after = readRotation(files(r, "be-dev"))!.after;
  for (let i = 0; i < 3; i++)
    noteCompaction(
      files(r, "be-dev"),
      { session_id: token, trigger: "auto" },
      after,
    );
  fs.writeFileSync(path.join(files(r, "be-dev"), "handoff.md"), GOOD_HANDOFF);
  expect(await agents(r, "stop", "be-dev")).toBe(0);
  r.made[r.made.length - 1].exit(0);
  await settle();
  return token;
}

async function post(r: Rig, p: string) {
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    void handleAgentRoutes(req, res, path, { agents: r.deps });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  const res = await fetch(`http://localhost:${port}${p}`, { method: "POST" });
  return {
    status: res.status,
    json: (await res.json()) as Record<string, unknown>,
  };
}

describe.each(["ask", "auto"])(
  "issue 2852: a rotation that is ready (on_due %s) never blocks Resume",
  (onDue) => {
    it("the row is resumable and still says a relaunch is ready", async () => {
      const r = await rig();
      await rotatedAndStopped(r);
      setRotateValue(r.stateDir, "install", undefined, "on_due", onDue);
      const [row] = await rows(r);
      expect(row).toMatchObject({
        resumable: true,
        rotation: { due: "compactions", ready: true },
      });
      expect(row.noResume).toBeUndefined();
    });

    it("resume on the CLI continues the same conversation", async () => {
      const r = await rig();
      const token = await rotatedAndStopped(r);
      setRotateValue(r.stateDir, "install", undefined, "on_due", onDue);
      expect(await agents(r, "resume", "be-dev")).toBe(0);
      expect(r.made[1].args.slice(0, 2)).toEqual(["--resume", token]);
      expect(rec(r, "be-dev").resumeToken).toBe(token);
    });

    it("the Resume route answers 200 and resumes", async () => {
      const r = await rig();
      const token = await rotatedAndStopped(r);
      setRotateValue(r.stateDir, "install", undefined, "on_due", onDue);
      const res = await post(r, "/api/workspaces/north/agents/be-dev/resume");
      expect(res.status).toBe(200);
      expect(r.made[1].args.slice(0, 2)).toEqual(["--resume", token]);
    });

    it("with no conversation to resume it still refuses", async () => {
      const r = await rig();
      await rotatedAndStopped(r);
      setRotateValue(r.stateDir, "install", undefined, "on_due", onDue);
      writeRecord(r.stateDir, { ...rec(r, "be-dev"), resumeToken: undefined });
      const [row] = await rows(r);
      expect(row.resumable).toBe(false);
      expect(await agents(r, "resume", "be-dev")).toBe(1);
      expect(r.made).toHaveLength(1);
    });
  },
);

describe("issue 2852: after a person's Resume the rotation does not take the agent again", () => {
  const send = async () => true;
  const planner = (r: Rig) => readRecord(r.stateDir, "planner")!;
  const pfiles = (r: Rig) => path.join(r.stateDir, "agent-files", "planner");

  function exitOnKill(r: Rig): void {
    for (const pty of r.made) {
      const kill = pty.kill.bind(pty);
      pty.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => pty.exit(0), 10);
      };
    }
  }

  function transcript(r: Rig, ...tokens: number[]): void {
    const dir = path.join(r.dir, "cc", "projects", "p");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, `${planner(r).resumeToken}.jsonl`),
      tokens
        .map((n) =>
          JSON.stringify({
            type: "assistant",
            message: {
              stop_reason: "end_turn",
              content: [{ type: "text", text: "ok" }],
              usage: { input_tokens: 10, cache_read_input_tokens: n - 10 },
            },
          }),
        )
        .join("\n") + "\n",
    );
  }

  async function tick(r: Rig, now = new Date()) {
    const events = await rotationTick(resolveAgentsDeps(r.deps), now, { send });
    exitOnKill(r);
    return events.map((e) => e.kind);
  }

  async function rotatedByThenResumed(
    how: "compactions" | "context" | "pr-merged" | "daily",
  ): Promise<{ r: Rig; token: string }> {
    const r = await rig();
    const packs = path.join(r.dir, "personas");
    fs.mkdirSync(packs, { recursive: true });
    fs.writeFileSync(
      path.join(packs, "planner.md"),
      `---\nname: planner\nstanding: true\nden_hooks: true\n---\nYou plan.\n`,
    );
    r.config.personaPacks = ["personas"];
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: path.join(r.dir, "cc") };
    r.deps.stopWaitMs = 2000;
    expect(
      await agents(r, "start", "-w", "north", "--persona", "planner"),
    ).toBe(0);
    exitOnKill(r);
    const c = await connectHost(sessionPaths(r.stateDir).socket);
    c.write(planner(r).session.id, Buffer.from("plan\r"));
    await settle();
    c.close();
    const token = planner(r).resumeToken!;
    transcript(r, 40_000, how === "context" ? 200_000 : 41_000);
    if (how === "daily") {
      setRotateValue(
        r.stateDir,
        "install",
        undefined,
        "daily_hour",
        new Date(Date.now() - 3_600_000).getHours(),
      );
      markDue(pfiles(r), "daily", token);
    }
    if (how === "compactions")
      for (let i = 0; i < 3; i++)
        noteCompaction(
          pfiles(r),
          { session_id: token, trigger: "auto" },
          readRotation(pfiles(r))!.after,
        );
    if (how === "pr-merged") {
      setRotateValue(r.stateDir, "install", undefined, "on_pr_merged", true);
      writeRecord(r.stateDir, {
        ...planner(r),
        outcome: { prOpened: "https://example.test/pr/1", prMerged: true },
      } as never);
    }
    await tick(r);
    expect(await agents(r, "stop", "planner")).toBe(0);
    await settle();
    fs.writeFileSync(path.join(pfiles(r), "handoff.md"), GOOD_HANDOFF);
    const [row] = await rows(r);
    expect(row.rotation).toMatchObject({ due: how, ready: true });
    expect(await agents(r, "resume", "planner")).toBe(0);
    exitOnKill(r);
    return { r, token };
  }

  it.each(["compactions", "context", "pr-merged", "daily"] as const)(
    "%s: a tick right after Resume leaves it running on the same conversation",
    async (how) => {
      const { r, token } = await rotatedByThenResumed(how);
      const made = r.made.length;
      expect(await tick(r)).toEqual([]);
      expect(await tick(r, new Date(Date.now() + 120 * 60_000))).toEqual([]);
      expect(r.made).toHaveLength(made);
      expect(planner(r).resumeToken).toBe(token);
    },
    60_000,
  );

  it("daily: the same day it holds; the next day it is due again", async () => {
    const { r } = await rotatedByThenResumed("daily");
    const made = r.made.length;
    expect(await tick(r)).toEqual([]);
    expect(r.made).toHaveLength(made);
    expect(await tick(r, new Date(Date.now() + 25 * 3_600_000))).toEqual([
      "asked",
    ]);
  }, 60_000);

  it("the handoff written before the Resume is kept aside, and a new trigger asks for a new one first", async () => {
    const { r, token } = await rotatedByThenResumed("compactions");
    expect(fs.existsSync(path.join(pfiles(r), "handoff.md"))).toBe(false);
    expect(newestHandoff(pfiles(r))).toMatchObject({ kept: true });
    for (let i = 0; i < 3; i++)
      noteCompaction(
        pfiles(r),
        { session_id: token, trigger: "auto" },
        readRotation(pfiles(r))!.after,
      );
    expect(await tick(r)).toEqual(["asked"]);
    fs.writeFileSync(path.join(pfiles(r), "handoff.md"), GOOD_HANDOFF);
    expect(await tick(r)).toEqual(["relaunched"]);
  }, 60_000);

  it("a pull request that merged before the Resume cannot mark it again, even through the mark den usage sets", async () => {
    const { r, token } = await rotatedByThenResumed("pr-merged");
    expect(markDue(pfiles(r), "pr-merged", token)).toBe(false);
    const made = r.made.length;
    expect(await tick(r)).toEqual([]);
    expect(r.made).toHaveLength(made);
  }, 60_000);

  it("context size: resumed large, then compacted, it is due again once it grows past the limit", async () => {
    const { r } = await rotatedByThenResumed("context");
    expect(await tick(r)).toEqual([]);
    transcript(r, 40_000, 200_000, 40_000);
    expect(await tick(r)).toEqual([]);
    transcript(r, 40_000, 200_000, 40_000, 199_000);
    expect(await tick(r)).toEqual(["asked"]);
  }, 60_000);

  it("two Resumes each keep their own handoff, and the later one is the newest", async () => {
    const { r, token } = await rotatedByThenResumed("compactions");
    const dir = path.join(pfiles(r), "handoffs");
    const first = fs.readdirSync(dir);
    expect(first).toHaveLength(1);
    expect(await agents(r, "stop", "planner")).toBe(0);
    await settle();
    const later = GOOD_HANDOFF.replace("## State", "## State\nSecond.");
    fs.writeFileSync(path.join(pfiles(r), "handoff.md"), later);
    expect(await agents(r, "resume", "planner")).toBe(0);
    expect(fs.readdirSync(dir)).toHaveLength(2);
    expect(fs.readdirSync(dir).every((n) => n.endsWith(`-${token}.md`))).toBe(
      true,
    );
    expect(newestHandoff(pfiles(r))?.text).toBe(later);
  }, 60_000);
});
