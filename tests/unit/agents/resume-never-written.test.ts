import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import type { AddressInfo } from "net";
import * as path from "path";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import {
  noteCompaction,
  readRotation,
  rotationInfo,
} from "../../../src/shared/agents/rotation.js";
import { setRotateValue } from "../../../src/shared/agents/rotate-settings.js";
import { setPoc } from "../../../src/shared/agents/standing.js";
import * as ops from "../../../src/agents/agent-ops.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";
import { checkHandoff } from "../../../src/shared/agents/handoff.js";

const mockZone: { value: string | null } = { value: null };
jest.mock("../../../src/shared/den-config.js", () => {
  const actual = jest.requireActual(
    "../../../src/shared/den-config.js",
  ) as Record<string, unknown>;
  const read = actual.readUserConfig as () => Record<string, unknown>;
  return {
    ...actual,
    readUserConfig: () => ({
      ...read(),
      ...(mockZone.value ? { time_zone: mockZone.value } : {}),
    }),
  };
});
const OTHER_ZONE =
  Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Tokyo"
    ? "Europe/Berlin"
    : "Asia/Tokyo";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

const servers: http.Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
  await cleanupRigs();
});

const ID = "be-dev";
const agents = (r: Rig, ...a: string[]) => cmdAgents(a, r.deps);
const rec = (r: Rig) => readRecord(r.stateDir, ID)!;
const files = (r: Rig) => path.join(r.stateDir, "agent-files", ID);
const handoffMd = (r: Rig) => path.join(files(r), "handoff.md");
const kept = (r: Rig) => path.join(files(r), "handoffs");
const last = (r: Rig) => r.made[r.made.length - 1];
const lastArg = (r: Rig) => last(r).args[last(r).args.length - 1];

const TRUST =
  "Do you trust the files in this folder?\r\n\r\n" +
  "  /work/north\r\n\r\n" +
  "❯ 1. Yes, proceed\r\n  2. No, exit\r\n\r\nEnter to confirm · Esc to cancel\r\n";

function transcript(r: Rig, token: string): void {
  const dir = path.join(r.dir, "claude-config", "projects", "-work-north");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${token}.jsonl`), "{}\n");
}

function endOnTerm(r: Rig): void {
  const push = r.made.push.bind(r.made);
  r.made.push = (...ps) => {
    for (const p of ps) {
      const kill = p.kill.bind(p);
      p.kill = (sig: string) => {
        kill(sig);
        setTimeout(() => p.exit(143), 5);
      };
    }
    return push(...ps);
  };
}

async function base(o: Parameters<typeof rig>[0] = {}): Promise<Rig> {
  const r = await rig(o);
  r.deps.env = {
    ...r.deps.env,
    CLAUDE_CONFIG_DIR: path.join(r.dir, "claude-config"),
  };
  r.deps.stopWaitMs = 3_000;
  endOnTerm(r);
  return r;
}

async function started(r: Rig): Promise<string> {
  expect(await agents(r, "start", "-w", "north", "--persona", ID)).toBe(0);
  await typeInto(r, "build the export\r");
  const t = rec(r).resumeToken!;
  transcript(r, t);
  return t;
}

async function typeInto(r: Rig, text: string): Promise<void> {
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(rec(r).session.id, Buffer.from(text));
  await settle();
  c.close();
}

async function stop(r: Rig): Promise<void> {
  expect(await agents(r, "stop", ID)).toBe(0);
  await settle(50);
}

function rotated(r: Rig): void {
  const token = rec(r).resumeToken!;
  const after = readRotation(files(r))!.after;
  for (let i = 0; i < 3; i++)
    noteCompaction(files(r), { session_id: token, trigger: "auto" }, after);
  fs.writeFileSync(handoffMd(r), GOOD_HANDOFF);
}

async function relaunchAnsweredNo(r: Rig, ...o: string[]): Promise<string> {
  expect(await agents(r, "relaunch", ID, ...o)).toBe(0);
  const p = last(r);
  p.emit(TRUST);
  await typeInto(r, "2");
  p.emit("\r\n");
  p.exit(1);
  await settle(50);
  return rec(r).resumeToken!;
}

function claudeAnswers(r: Rig, inUse: string[] = []): () => void {
  let seen = r.made.length;
  let on = true;
  void (async () => {
    while (on) {
      for (; seen < r.made.length; seen++) {
        const p = r.made[seen];
        const [flag, id] = p.args;
        const written = fs.existsSync(
          path.join(
            r.dir,
            "claude-config",
            "projects",
            "-work-north",
            `${id}.jsonl`,
          ),
        );
        if (flag === "--resume" && !written) {
          p.emit(`No conversation found with session ID: ${id}\r\n`);
          p.exit(1);
        } else if (flag === "--session-id" && inUse.includes(id)) {
          p.emit(`Error: Session ID ${id} is already in use.\r\n`);
          p.exit(1);
        }
      }
      await settle(10);
    }
  })();
  return () => {
    on = false;
  };
}

async function route(r: Rig) {
  const server = http.createServer((req, res) => {
    jsonApiErrors(res, newRequestId());
    const p = new URL(req.url ?? "/", "http://localhost").pathname;
    void handleAgentRoutes(req, res, p, { agents: r.deps });
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  return async (p: string, body?: unknown) => {
    const res = await fetch(`http://localhost:${port}${p}`, {
      method: "POST",
      ...(body === undefined
        ? {}
        : {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
          }),
    });
    return {
      status: res.status,
      json: (await res.json()) as Record<string, unknown>,
    };
  };
}

describe("issue 1318: a fresh start from a handoff says the time in the install's zone", () => {
  it("names user.yml's time_zone, not the process's zone", async () => {
    mockZone.value = OTHER_ZONE;
    try {
      const r = await base();
      r.deps.exitWatchMs = 300;
      await started(r);
      fs.writeFileSync(handoffMd(r), GOOD_HANDOFF);
      fs.rmSync(path.join(r.dir, "claude-config"), { recursive: true });
      await stop(r);
      const done = claudeAnswers(r);
      const code = await agents(r, "resume", ID);
      done();
      expect(code).toBe(0);
      expect(lastArg(r)).toContain("Den started you fresh");
      expect(lastArg(r)).toMatch(
        new RegExp(
          `It is now .+ \\(UTC[+-]\\d\\d:\\d\\d, ${OTHER_ZONE.replace("/", "\\/")}\\)\\.`,
        ),
      );
    } finally {
      mockZone.value = null;
    }
  }, 30_000);
});

describe("issue 658, clause 1: a relaunch that never began, then Resume", () => {
  it("Resume starts it with the handoff as its first prompt: never --resume of the unwritten conversation", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    await started(r);
    rotated(r);
    await stop(r);
    const t2 = await relaunchAnsweredNo(r);
    const n = r.made.length;
    r.out.length = 0;
    expect(await agents(r, "resume", ID)).toBe(0);
    expect(r.made.length).toBeGreaterThan(n);
    expect(last(r).args).not.toEqual(expect.arrayContaining(["--resume", t2]));
    expect(r.made.slice(n).some((p) => p.args[0] === "--resume")).toBe(false);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
    expect(r.out.join("\n")).toMatch(/handoff/);
  }, 30_000);

  it("through the resume route: 200 with the handoff, never 502 resume_failed (the runtime refuses both ways)", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    await started(r);
    rotated(r);
    await stop(r);
    const t2 = await relaunchAnsweredNo(r);
    const done = claudeAnswers(r, [t2]);
    const post = await route(r);
    const res = await post(`/api/workspaces/north/agents/${ID}/resume`);
    done();
    expect(res.json.code).not.toBe("resume_failed");
    expect(res.status).toBe(200);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
  }, 30_000);

  it("typing that was the answer to the folder-trust question (Den saw it) is no conversation: fresh at once", async () => {
    const r = await base();
    const t1 = await started(r);
    fs.rmSync(path.join(r.dir, "claude-config"), { recursive: true });
    await stop(r);
    writeRecord(r.stateDir, {
      ...rec(r),
      trustDeclined: new Date().toISOString(),
    });
    const n = r.made.length;
    expect(await agents(r, "resume", ID)).toBe(0);
    expect(r.made[n].args.slice(0, 2)).toEqual(["--session-id", t1]);
  }, 30_000);

  it("typed into, never written, and Den didn't see why: the runtime's own answer starts it fresh, exit 0", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    const t1 = await started(r);
    fs.rmSync(path.join(r.dir, "claude-config"), { recursive: true });
    await stop(r);
    const done = claudeAnswers(r);
    const code = await agents(r, "resume", ID);
    done();
    expect(code).toBe(0);
    expect(last(r).args.slice(0, 2)).toEqual(["--session-id", t1]);
  }, 30_000);
});

describe("issue 3644: a Resume that used the handoff leaves nothing queued", () => {
  it.each([
    ["a due rotation", "compactions"],
    ["a relaunch a person asked for", "asked"],
    ["a merged pull request", "merged"],
  ])(
    "after %s: not due, no relaunch wanted, and the next rotation still comes due",
    async (_name, cause) => {
      const r = await base();
      r.deps.exitWatchMs = 300;
      await started(r);
      if (cause === "compactions") rotated(r);
      else fs.writeFileSync(handoffMd(r), GOOD_HANDOFF);
      await stop(r);
      if (cause === "merged") {
        setRotateValue(r.stateDir, "install", undefined, "on_pr_merged", true);
        setPoc(r.stateDir, "north", ID);
        writeRecord(r.stateDir, { ...rec(r), outcome: { prMerged: true } });
        expect(rotationInfo(r.stateDir, rec(r))).toMatchObject({
          due: "pr-merged",
        });
      }
      if (cause === "asked") await relaunchAnsweredNo(r, "--from-handoff");
      else await relaunchAnsweredNo(r);
      expect(await agents(r, "resume", ID)).toBe(0);
      expect(lastArg(r)).toContain(GOOD_HANDOFF);
      const info = () => rotationInfo(r.stateDir, rec(r));
      expect(info()).toMatchObject({ compactions: 0, ready: false });
      expect(info()).not.toHaveProperty("due");
      expect(info()).not.toHaveProperty("relaunchWanted");
      expect(fs.existsSync(handoffMd(r))).toBe(false);
      rotated(r);
      expect(info()).toMatchObject({ due: "compactions", ready: true });
    },
    30_000,
  );
});

describe("issue 658, clause 3: nothing on file", () => {
  it("a relaunched conversation never written and no handoff kept: fresh under the same id, saying it had nothing to continue", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    await started(r);
    rotated(r);
    await stop(r);
    const t2 = await relaunchAnsweredNo(r);
    expect(
      (await ops.trustTick(ops.resolveAgentsDeps(r.deps))).map((e) => e.kind),
    ).toEqual(["declined"]);
    fs.rmSync(kept(r), { recursive: true, force: true });
    r.out.length = 0;
    expect(await agents(r, "resume", ID)).toBe(0);
    expect(last(r).args.slice(0, 2)).toEqual(["--session-id", t2]);
    expect(r.out.join("\n")).toMatch(/nothing to resume yet; started fresh/);
  }, 30_000);

  it("both ways refused and no conversation on disk: a new conversation, never exit 1", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    const t1 = await started(r);
    await stop(r);
    fs.rmSync(path.join(r.dir, "claude-config"), { recursive: true });
    const done = claudeAnswers(r, [t1]);
    r.err.length = 0;
    const code = await agents(r, "resume", ID);
    done();
    expect(r.err.join("\n")).not.toMatch(/could not be continued/);
    expect(code).toBe(0);
    expect(last(r).args[0]).toBe("--session-id");
    expect(last(r).args[1]).not.toBe(t1);
    expect(rec(r).resumeToken).toBe(last(r).args[1]);
  }, 30_000);
});

describe("issue 658, clause 2: a relaunch that ends before its conversation exists stays relaunchable", () => {
  it("at once: handoff.md is back and the rotation is due", async () => {
    const r = await base();
    r.deps.exitWatchMs = 400;
    await started(r);
    rotated(r);
    await stop(r);
    const n = r.made.length;
    const said = (async () => {
      for (let i = 0; i < 200 && r.made.length <= n; i++) await settle(10);
      r.made[n].emit(TRUST);
      r.made[n].exit(1);
    })();
    await agents(r, "relaunch", ID);
    await said;
    expect(fs.existsSync(handoffMd(r))).toBe(true);
    expect(readRotation(files(r))?.due).toBe("compactions");
  }, 30_000);

  it("later (the trust question answered No): relaunch works again, from the same handoff", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    await started(r);
    rotated(r);
    await stop(r);
    await relaunchAnsweredNo(r);
    r.err.length = 0;
    expect(await agents(r, "relaunch", ID)).toBe(0);
    expect(r.err.join("\n")).not.toMatch(/has not rotated/);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
  }, 30_000);

  it("later: Den's own look puts handoff.md back and the row says ready to relaunch", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    await started(r);
    rotated(r);
    await stop(r);
    await relaunchAnsweredNo(r);
    const d = ops.resolveAgentsDeps(r.deps);
    expect(await ops.undoUnbegunRelaunches(d)).toEqual([ID]);
    expect(fs.existsSync(handoffMd(r))).toBe(true);
    r.out.length = 0;
    expect(await agents(r, "list", "-w", "north", "--json")).toBe(0);
    const [row] = JSON.parse(r.out.join("\n")) as Array<
      Record<string, { ready?: boolean }>
    >;
    expect(row.rotation?.ready).toBe(true);
    expect(await ops.undoUnbegunRelaunches(d)).toEqual([]);
  }, 30_000);
});

describe("issue 658, clause 2 through the relaunch route (the bed's path)", () => {
  function exitsAtOnce(r: Rig): Promise<void> {
    const n = r.made.length;
    return (async () => {
      for (let i = 0; i < 200 && r.made.length <= n; i++) await settle(10);
      r.made[n].emit(TRUST);
      r.made[n].exit(1);
    })();
  }
  const sansConversation = (s: object | null) => {
    const { conversation: _c, ...rest } = (s ?? {}) as Record<string, unknown>;
    return rest;
  };

  it("a rotated agent: 502 exited_at_once, handoff.md back, the rotation due as it was", async () => {
    const r = await base();
    r.deps.exitWatchMs = 400;
    await started(r);
    rotated(r);
    await stop(r);
    const before = readRotation(files(r));
    const post = await route(r);
    const said = exitsAtOnce(r);
    const res = await post(`/api/workspaces/north/agents/${ID}/relaunch`, {});
    await said;
    expect(res.status).toBe(502);
    expect(res.json.code).toBe("exited_at_once");
    expect(fs.readFileSync(handoffMd(r), "utf-8")).toBe(GOOD_HANDOFF);
    const after = readRotation(files(r));
    expect(after?.conversation).toBe(rec(r).resumeToken);
    expect(after?.due).toBe("compactions");
    expect(sansConversation(after)).toMatchObject(sansConversation(before));
  }, 30_000);

  it("from its handoff with none due ({ fromHandoff: true }): handoff.md back, rotation.json as it was before", async () => {
    const r = await base();
    r.deps.exitWatchMs = 400;
    await started(r);
    fs.writeFileSync(handoffMd(r), GOOD_HANDOFF);
    await stop(r);
    const before = readRotation(files(r));
    const post = await route(r);
    const said = exitsAtOnce(r);
    const res = await post(`/api/workspaces/north/agents/${ID}/relaunch`, {
      fromHandoff: true,
    });
    await said;
    expect(res.status).toBe(502);
    expect(fs.readFileSync(handoffMd(r), "utf-8")).toBe(GOOD_HANDOFF);
    const after = readRotation(files(r));
    expect(after?.conversation).toBe(rec(r).resumeToken);
    expect(sansConversation(after)).toEqual(sansConversation(before));
  }, 30_000);
});

describe("issue 658, point 4: relaunch from the newest handoff when no rotation is due", () => {
  it("agents relaunch <id> --from-handoff: the newest kept handoff, recorded as manual", async () => {
    const r = await base();
    await started(r);
    rotated(r);
    await stop(r);
    expect(await agents(r, "relaunch", ID)).toBe(0);
    transcript(r, rec(r).resumeToken!);
    await stop(r);
    expect(fs.existsSync(handoffMd(r))).toBe(false);
    r.err.length = 0;
    expect(await agents(r, "relaunch", ID)).toBe(1);
    expect(await agents(r, "relaunch", ID, "--from-handoff")).toBe(0);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
    const rots = rec(r).rotations!;
    expect(rots[rots.length - 1].reason).toBe("manual");
  }, 30_000);

  it("--from-handoff <file>: that file, when it passes the check", async () => {
    const r = await base();
    await started(r);
    await stop(r);
    const f = path.join(r.dir, "mine.md");
    fs.writeFileSync(f, GOOD_HANDOFF.replace("Next step", "Next step"));
    expect(await agents(r, "relaunch", ID, "--from-handoff", f)).toBe(0);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
    fs.writeFileSync(f, "not a handoff");
    await stop(r);
    r.err.length = 0;
    expect(await agents(r, "relaunch", ID, "--from-handoff", f)).toBe(1);
  }, 30_000);

  it("the relaunch route takes { fromHandoff: true }", async () => {
    const r = await base();
    await started(r);
    rotated(r);
    await stop(r);
    expect(await agents(r, "relaunch", ID)).toBe(0);
    transcript(r, rec(r).resumeToken!);
    await stop(r);
    const post = await route(r);
    const res = await post(`/api/workspaces/north/agents/${ID}/relaunch`, {
      fromHandoff: true,
    });
    expect(res.status).toBe(200);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
  }, 30_000);

  it("the row offers it: handoffOnFile while no rotation is ready", async () => {
    const r = await base();
    await started(r);
    rotated(r);
    await stop(r);
    expect(await agents(r, "relaunch", ID)).toBe(0);
    await stop(r);
    r.out.length = 0;
    expect(await agents(r, "list", "-w", "north", "--json")).toBe(0);
    const [row] = JSON.parse(r.out.join("\n")) as Array<
      Record<string, unknown>
    >;
    expect(row.handoffOnFile).toBe(true);
  }, 30_000);
});

describe("issue 658, point 5: a relaunch keeps the folder the agent ran in", () => {
  it("an agent in its project's top folder (from before 0.4.48) relaunches there, not in a repo", async () => {
    let wsDir: (ws: string) => string = () => "";
    const r = await base({
      workspaceServices: (ws) =>
        ws === "north"
          ? [{ address: "notes", path: path.join(wsDir("north"), "notes") }]
          : [],
    });
    wsDir = r.wsDir;
    fs.mkdirSync(path.join(r.wsDir("north"), "notes"), { recursive: true });
    await started(r);
    writeRecord(r.stateDir, { ...rec(r), cwd: r.wsDir("north") });
    rotated(r);
    await stop(r);
    expect(await agents(r, "relaunch", ID)).toBe(0);
    expect(rec(r).cwd).toBe(r.wsDir("north"));
    expect(last(r).opts.cwd).toBe(r.wsDir("north"));
  }, 30_000);

  it("on_due ask: a Resume of a relaunch that never began relaunches (it was asked for), never 409", async () => {
    const r = await base();
    r.deps.exitWatchMs = 300;
    await started(r);
    rotated(r);
    await stop(r);
    setRotateValue(r.stateDir, "install", undefined, "on_due", "ask");
    await relaunchAnsweredNo(r);
    expect(await agents(r, "resume", ID)).toBe(0);
    expect(lastArg(r)).toContain(GOOD_HANDOFF);
  }, 30_000);
});

describe("issue 2929: a wording-only handoff relaunches, and the warnings reach the first prompt", () => {
  const WORDING = GOOD_HANDOFF.replace(
    "Translate the CSV header.",
    "Fix AG-9 next.",
  );

  it("--from-handoff <file>: accepted, the warning is in the first prompt", async () => {
    const r = await base();
    await started(r);
    await stop(r);
    const f = path.join(r.dir, "wording.md");
    fs.writeFileSync(f, WORDING);
    expect(await agents(r, "relaunch", ID, "--from-handoff", f)).toBe(0);
    const first = lastArg(r);
    expect(first).toContain(checkHandoff(WORDING).warnings[0]);
    expect(first).toContain(WORDING);
  }, 30_000);

  it("a due rotation: accepted, the warning is in the first prompt", async () => {
    const r = await base();
    await started(r);
    rotated(r);
    fs.writeFileSync(handoffMd(r), WORDING);
    await stop(r);
    expect(await agents(r, "relaunch", ID)).toBe(0);
    const first = lastArg(r);
    expect(first).toContain(checkHandoff(WORDING).warnings[0]);
    expect(first).toContain(WORDING);
  }, 30_000);
});
