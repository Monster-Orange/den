import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  listPersonas,
  resolveAgentsDeps,
  startAgent,
  stopAgent,
} from "../../../src/agents/agent-ops.js";
import {
  pickRuntime,
  serverAgentStatus,
  startServerAgent,
  type ServerAgentDeps,
} from "../../../src/ui/cli/server-agent-ops.js";
import {
  SERVER_AGENT_STARTED,
  SERVER_SCOPE,
  serverAgentDir,
} from "../../../src/shared/agents/server-agent.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import { readServerAgentConfig } from "../../../src/shared/den-config.js";
import { workspaceCreateRefusal } from "../../../src/projects/workspace-routes.js";
import { listedSessions } from "../../../src/sessions/session-routes.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const server = (
  fresh: boolean,
  saved: { id?: string | null; model?: string | null } = {},
) =>
  ({
    title: () => "Acme",
    fresh: () => fresh,
    readSetting: () => saved.id ?? undefined,
    saveSetting: (id) => {
      saved.id = id;
    },
    readModel: () => saved.model ?? undefined,
    saveModel: (id) => {
      saved.model = id;
    },
    root: () => "/home/x/acme",
  }) satisfies ServerAgentDeps;

function settingsOf(
  r: Rig,
  i = r.made.length - 1,
): {
  permissions?: { allow?: string[]; ask?: string[]; deny?: string[] };
} {
  const p = r.made[i];
  return JSON.parse(
    fs.readFileSync(p.args[p.args.indexOf("--settings") + 1], "utf-8"),
  ) as { permissions?: { allow?: string[]; ask?: string[] } };
}

const d = (r: Rig) => resolveAgentsDeps(r.deps);

function stalledAfter(ms: number) {
  const t0 = Date.now();
  return async <T>(label: string, work: Promise<T>): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, no) => {
      timer = setTimeout(
        () => no(new Error(`stalled: ${label} (${Date.now() - t0} ms in)`)),
        ms,
      );
    });
    try {
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

function mcpOf(r: Rig): { command: string; args: string[] } {
  const p = r.made[r.made.length - 1];
  const file = p.args[p.args.indexOf("--mcp-config") + 1];
  const cfg = JSON.parse(fs.readFileSync(file, "utf-8")) as {
    mcpServers: Record<string, { command: string; args: string[] }>;
  };
  return Object.values(cfg.mcpServers)[0];
}

describe("the server agent", () => {
  it("starts as agent server, persona server, in no workspace: in the distribution's own repo (SRV-1b), Den's MCP for the whole Den", async () => {
    const r = await rig();
    const s = await startServerAgent(d(r), {}, server(false));
    expect(s.how).toBe("started");
    const rec = readRecord(r.stateDir, "server")!;
    expect(rec).toMatchObject({
      id: "server",
      persona: "server",
      workspace: SERVER_SCOPE,
      runtime: "den-claude",
      displayName: "Acme agent",
      sessionName: `acme-${SERVER_SCOPE}:server`,
    });
    const p = r.made[0];
    expect(p.opts.cwd).toBe(d(r).distRoot());
    expect(rec.cwd).toBe(d(r).distRoot());
    const mcp = mcpOf(r);
    expect(mcp.args).toEqual(
      expect.arrayContaining([
        "mcp",
        "--workspace",
        SERVER_SCOPE,
        "--actor",
        "agent:server",
      ]),
    );
    const prompt = p.args[p.args.indexOf("--append-system-prompt") + 1];
    expect(prompt).toMatch(/this Den's own server agent/);
    expect(prompt).toMatch(/You belong to no project: your scope is/);
    expect(prompt).toMatch(/Write plainly\. Use short sentences\./);
    expect(prompt).toMatch(/repos_detect/);
    expect(prompt).toMatch(/Your folder is the distribution's own repo/);
    expect(prompt).toMatch(
      /package\.json, package-lock\.json\), config\/, manifests\/ and\s+plugins\.lock\.json/,
    );
    expect(prompt).toMatch(/never the person's service\s+repos/);
    expect(prompt).toMatch(/den_update installs another Den version/);
    expect(prompt).toMatch(
      /Rolled back: the line says why, and what the new Den's doctor found if\s+it ran\. Commit nothing/,
    );
    expect(prompt).toMatch(/an update restarts\s+Den, not you/);
    expect(prompt).toMatch(/server_agent\.git/);
    expect(prompt).not.toMatch(/You have no checkout/);
    expect(p.args[p.args.indexOf("--permission-mode") + 1]).toBe("default");
    expect(p.args.some((a) => /Where are your repos\?/.test(a))).toBe(false);
    expect(fs.existsSync(r.ran)).toBe(false);
  });

  it("a start writes the started marker (issue 2753)", async () => {
    const r = await rig();
    const marker = path.join(r.stateDir, SERVER_AGENT_STARTED);
    expect(fs.existsSync(marker)).toBe(false);
    await startServerAgent(d(r), {}, server(false));
    expect(fs.existsSync(marker)).toBe(true);
  });

  it("on a fresh Den, its first prompt is the onboarding one", async () => {
    const r = await rig();
    await startServerAgent(d(r), {}, server(true));
    const last = r.made[0].args[r.made[0].args.length - 1];
    expect(last).toMatch(/^Set up Acme with me\. Start with onboard_status/);
    expect(last).toMatch(/Let's set up Acme\. Where are your repos\?/);
    expect(last).toMatch(
      /Where are your repos\? I'll look in \/home\/x unless you name another folder\./,
    );
    expect(r.made[0].args.filter((a) => a === last)).toHaveLength(1);
  });

  it("is never a workspace's persona, and no workspace may take its scope's name", async () => {
    const r = await rig();
    expect(listPersonas(d(r)).map((p) => p.id)).not.toContain("server");
    expect(workspaceCreateRefusal(SERVER_SCOPE)).toMatch(
      /reserved for the server agent/,
    );
  });

  it("running, a second start leaves it as it is; stopped, it resumes its conversation (AG-14)", async () => {
    const r = await rig();
    const first = await startServerAgent(d(r), {}, server(false));
    const again = await startServerAgent(d(r), {}, server(false));
    expect(again).toMatchObject({ how: "running", sessionId: first.sessionId });
    expect(r.made).toHaveLength(1);
    await stopAgent(d(r), "server", SERVER_SCOPE);
    r.made[0].exit(0);
    await settle();
    const back = await startServerAgent(d(r), {}, server(false));
    expect(back.how).toBe("resumed");
    const conv = (a: string[]) => a[a.indexOf("--session-id") + 1];
    expect(conv(r.made[1].args)).toBe(conv(r.made[0].args));
  });

  it("is listed with the sessions under no workspace (server: true)", async () => {
    const r = await rig();
    await startServerAgent(d(r), {}, server(false));
    const c = await connectHost(sessionPaths(r.stateDir).socket);
    const sessions = await c.list();
    c.close();
    const rows = listedSessions(sessions, {
      stateDir: () => r.stateDir,
      dist: () => "acme",
      activeWorkspaces: () => ["north"],
    });
    expect(rows).toEqual([
      expect.objectContaining({
        agent: "server",
        workspace: SERVER_SCOPE,
        server: true,
        displayName: "Acme agent",
      }),
    ]);
  });

  it("with no runtime that can run it: no runtime, and the manual path", async () => {
    const r = await rig();
    fs.rmSync(r.claude);
    const st = await serverAgentStatus(d(r), server(true));
    expect(st).toMatchObject({
      name: "Acme agent",
      fresh: true,
      runtime: null,
      state: "none",
      manual: [
        "cd /home/x/acme",
        "./bin/acme repo add <path>",
        "./bin/acme up",
      ],
    });
    expect(st.runtimes.find((x) => x.id === "den-claude")).toMatchObject({
      available: false,
      usable: false,
      install: "npm i -g @anthropic-ai/claude-code",
    });
    await expect(startServerAgent(d(r), {}, server(true))).rejects.toThrow(
      /no runtime can run the server agent/,
    );
    expect(r.made).toHaveLength(0);
  });

  it("runs on the person's choice when it can, else the first that can", () => {
    const row = (id: string, available: boolean, denTools = true) => ({
      id,
      available,
      denTools,
      resume: true,
      default: false,
      models: [],
    });
    const rows = [row("a", true), row("b", true), row("c", true, false)];
    expect(pickRuntime(rows, "b")?.id).toBe("b");
    expect(pickRuntime(rows, "c")?.id).toBe("a");
    expect(pickRuntime(rows, undefined)?.id).toBe("a");
    expect(pickRuntime([row("x", false)], undefined)).toBeNull();
  });
});

describe("starting it fast (ON-6 gate, 0.4.19)", () => {
  it("Den's own MCP tools are pre-allowed for it alone; the org's immediate actions still ask", async () => {
    const step = stalledAfter(5_000);
    const r = await step("rig", rig());
    r.deps.agentSigning = () => undefined;
    await step("server agent start", startServerAgent(d(r), {}, server(true)));
    const perms = settingsOf(r).permissions!;
    expect(perms.allow).toEqual([
      "mcp__acme",
      "mcp__acme__*",
      "mcp__acme__service_up",
      "mcp__acme__service_down",
      "mcp__acme__service_restart",
    ]);
    expect(perms.ask).toEqual(
      expect.arrayContaining([
        "mcp__acme__workspace_sync",
        "mcp__acme__run_tests",
      ]),
    );
    expect(perms.ask!.every((x) => x.startsWith("mcp__acme__"))).toBe(true);
    await step(
      "workspace agent start",
      startAgent(d(r), {
        workspace: "north",
        persona: "planner",
        id: "planner-1",
      }),
    );
    const ws = settingsOf(r).permissions ?? {};
    expect((ws.allow ?? []).filter((x) => x.startsWith("mcp__"))).toEqual([
      "mcp__acme__service_up",
      "mcp__acme__service_down",
      "mcp__acme__service_restart",
    ]);
    expect(ws.ask).toBeUndefined();
  });

  it("runs on Sonnet by default, or the model the person saved when the runtime offers it", async () => {
    const r = await rig();
    await startServerAgent(d(r), {}, server(true));
    const model = (i: number) =>
      r.made[i].args[r.made[i].args.indexOf("--model") + 1];
    expect(model(0)).toBe("sonnet");
    const st = await serverAgentStatus(d(r), server(true));
    expect(st.model).toBe("sonnet");
    expect(st.models.map((m) => m.id)).toEqual(["opus", "sonnet", "haiku"]);
    await stopAgent(d(r), "server", SERVER_SCOPE);
    r.made[0].exit(0);
    await settle();
    const saved = { model: "opus" };
    const again = await startServerAgent(d(r), {}, server(true, saved));
    expect(again.how).toBe("started");
    expect(model(1)).toBe("opus");
    expect(
      (await serverAgentStatus(d(r), server(true, { model: "gpt-x" }))).model,
    ).toBe("sonnet");
  });

  it("says which runtime it runs on while it runs (its record's)", async () => {
    const r = await rig();
    expect(
      (await serverAgentStatus(d(r), server(true))).runningRuntime,
    ).toBeUndefined();
    await startServerAgent(d(r), {}, server(true));
    expect((await serverAgentStatus(d(r), server(true))).runningRuntime).toBe(
      "den-claude",
    );
  });
});

describe("its folder (SRV-1b)", () => {
  it("Den's own files stay under the state dir, the person's alone", async () => {
    const r = await rig();
    const dir = serverAgentDir(r.stateDir);
    expect(dir).toBe(path.join(r.stateDir, "server-agent"));
    expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
  });

  it("server_agent.folder: relative to the distribution root, the root by default; a bad one names the key", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-saf-"));
    try {
      fs.mkdirSync(path.join(root, "ops"));
      expect(readServerAgentConfig({}, root, {}, null)).toEqual({
        selfUpdate: "ask",
        selfUpdateFrom: "default",
        teamSelfUpdateIgnored: false,
        folder: root,
        git: "pr",
        updateWaitMs: 180_000,
        promptCheckMs: 2_000,
        updateCheckMs: 30 * 60_000,
        updateWaitChecks: 2,
        role: "follower",
        roleWhy: "none",
        maintainer: null,
        teamVersion: "ask",
        pinCommit: "push",
        securityUpdateSkipsQuestions: true,
        securityUpdateSkipsBusy: true,
        updateRestartWaitMs: 900_000,
      });
      expect(
        readServerAgentConfig(
          {
            server_agent: {
              folder: "ops",
              git: "push",
              self_update: "auto",
              update_wait_seconds: 600,
              prompt_check_seconds: 0.5,
            },
          },
          root,
          { server_agent: { self_update: "auto" } },
          null,
        ),
      ).toEqual({
        selfUpdate: "auto",
        selfUpdateFrom: "user",
        teamSelfUpdateIgnored: true,
        folder: path.join(root, "ops"),
        git: "push",
        updateWaitMs: 600_000,
        promptCheckMs: 500,
        updateCheckMs: 30 * 60_000,
        updateWaitChecks: 2,
        role: "follower",
        roleWhy: "none",
        maintainer: null,
        teamVersion: "ask",
        pinCommit: "push",
        securityUpdateSkipsQuestions: true,
        securityUpdateSkipsBusy: true,
        updateRestartWaitMs: 900_000,
      });
      for (const bad of [0, 0.4, 61, "2", Number.NaN])
        expect(() =>
          readServerAgentConfig(
            { server_agent: { prompt_check_seconds: bad as never } },
            root,
            {},
          ),
        ).toThrow(/server_agent\.prompt_check_seconds: seconds, 0\.5 to 60/);
      for (const bad of [0, 5, "60", Number.NaN])
        expect(() =>
          readServerAgentConfig(
            { server_agent: { update_wait_seconds: bad as never } },
            root,
          ),
        ).toThrow(/server_agent\.update_wait_seconds: seconds, 10 or more/);
      expect(() =>
        readServerAgentConfig({ server_agent: { folder: "nope" } }, root),
      ).toThrow(/server_agent\.folder: .*nope is not a folder/);
      expect(() =>
        readServerAgentConfig({ server_agent: { folder: "" } }, root),
      ).toThrow(/server_agent\.folder/);
      expect(() =>
        readServerAgentConfig(
          { server_agent: { git: "merge" as never } },
          root,
        ),
      ).toThrow(/server_agent\.git: pr or push/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("it starts in that folder; one started before keeps its own (its conversation lives there)", async () => {
    const r = await rig();
    const ops = path.join(d(r).distRoot(), "ops");
    fs.mkdirSync(ops, { recursive: true });
    const deps = { ...r.deps, serverAgentFolder: () => ops };
    await startServerAgent(resolveAgentsDeps(deps), {}, server(false));
    expect(r.made[0].opts.cwd).toBe(ops);
    expect(readRecord(r.stateDir, "server")!.cwd).toBe(ops);
    const moved = { ...r.deps, serverAgentFolder: () => d(r).distRoot() };
    await stopAgent(resolveAgentsDeps(moved), "server");
    await settle();
    await startServerAgent(resolveAgentsDeps(moved), {}, server(false));
    expect(r.made.at(-1)!.opts.cwd).toBe(ops);
  });
});

describe("server_agent.update_wait_checks (#251)", () => {
  it("a whole number, 1 or more; a bad one names the key", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-uwc-"));
    try {
      expect(
        readServerAgentConfig(
          { server_agent: { update_wait_checks: 4 } },
          root,
          {},
        ).updateWaitChecks,
      ).toBe(4);
      for (const bad of [0, 1.5, "2"])
        expect(() =>
          readServerAgentConfig(
            { server_agent: { update_wait_checks: bad as number } },
            root,
            {},
          ),
        ).toThrow(/server_agent\.update_wait_checks/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("server_agent.pin_commit (#176)", () => {
  it("push by default, or pr, or off; a bad one names the key", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "den-pcm-"));
    try {
      expect(readServerAgentConfig({}, root, {}).pinCommit).toBe("push");
      expect(
        readServerAgentConfig({ server_agent: { pin_commit: "off" } }, root, {})
          .pinCommit,
      ).toBe("off");
      expect(
        readServerAgentConfig({ server_agent: { pin_commit: "pr" } }, root, {})
          .pinCommit,
      ).toBe("pr");
      expect(() =>
        readServerAgentConfig(
          { server_agent: { pin_commit: "branch" as "off" } },
          root,
          {},
        ),
      ).toThrow(/server_agent\.pin_commit/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
