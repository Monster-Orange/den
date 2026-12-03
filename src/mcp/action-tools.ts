import {
  type LifecycleCmd,
  assertLifecycleCmd,
  assertLocalEnv,
  assertRunsLocally,
  Refusal,
  type ServiceEntryLike,
  assertSyncableRepo,
  assertRunTestsAllowed,
  type SecurityPlanLike,
  assertSecurityPlanOk,
} from "../ui/mcp/guards.js";
import {
  type DenTool,
  workspaceArg,
  envOf,
  str,
  findService,
  actionResult,
  PILLARS,
  envArg,
  crossIfGranted,
} from "./tool-context.js";
import { z } from "zod";
import { ScopeRefusal, assertScopeFocused } from "../ui/mcp/scope.js";
import { askArg, askPerson, HELD, needArg, noteArg } from "./approval-ask.js";
import { type McpAction, MCP_ACTIONS } from "../shared/den-config.js";

function lifecycleTool(cmd: LifecycleCmd): DenTool {
  const verb = { up: "Start", down: "Stop", restart: "Restart" }[cmd];
  return {
    name: `service_${cmd}`,
    title: `${verb} a service`,
    description: `${verb} one locally run service (its manifest's local "${cmd}"; env local only).`,
    action: true,
    shape: {
      repo: z.string(),
      service: z
        .string()
        .optional()
        .describe("Service in a multi-service repo"),
      workspace: workspaceArg,
      env: z.string().optional().describe("Must be local (the default)"),
    },
    async run(a, { api }) {
      assertLifecycleCmd(cmd);
      const env = envOf(a);
      assertLocalEnv(env);
      const workspace = str(a.workspace);
      const entry = await findService(
        api,
        String(a.repo),
        str(a.service),
        workspace,
      );
      assertRunsLocally(entry, cmd);
      const r = await api.stream(
        "/api/service/exec",
        {
          repo: entry.repo,
          service: entry.service,
          cmd,
          env: "local",
          ...(workspace ? { workspace } : {}),
        },
        {
          method: "GET",
          maxLines: 2000,
          timeoutMs: 180_000,
          stopOn: (e) => e.type === "ready" || e.type === "service-exited",
        },
      );
      const ready = r.events.find((e) => e.type === "ready");
      return actionResult(r, 200, {
        service: `${entry.repo}/${entry.service}`,
        cmd,
        ...(ready
          ? { ready: true, healthChecked: ready.checked === true }
          : {}),
      });
    },
  };
}

export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const agentResumeTool: DenTool = {
  name: "agent_resume",
  title: "Resume an agent",
  description:
    "Resume a stopped or interrupted agent in the same conversation, persona, project and folder. Never starts a new conversation: an agent whose runtime can't resume is refused. Never the caller itself. Answers with agent: its id, persona, runtime, project, cwd, session (the session handle, <dist>-<ws>:<id>), sessionId, displayName (a person's name for it) and sessionTitle (the name its session shows: Den's rename or the runtime's, the later), when set.",
  action: true,
  shape: {
    agent: z.string().describe("The agent's id"),
    workspace: workspaceArg,
  },
  async run(a, { api, scope }) {
    const agent = str(a.agent);
    if (!agent || !NAME_RE.test(agent))
      throw new Refusal("agent_resume: agent must be an agent id");
    let ws = str(a.workspace) ?? scope?.workspace;
    if (!ws) {
      const focused = (await api.get("/api/workspaces")) as {
        focus?: unknown;
      };
      ws = typeof focused?.focus === "string" ? focused.focus : undefined;
    }
    if (!ws || !NAME_RE.test(ws))
      throw new Refusal("agent_resume: name the agent's project");
    if (scope && ws !== scope.workspace && !(scope.grants ?? []).includes(ws))
      throw new ScopeRefusal(
        `agent_resume: project "${ws}" is outside this agent's scope ("${scope.workspace}")`,
      );
    if (scope && `agent:${agent}` === scope.actor)
      throw new Refusal("agent_resume: an agent can't resume itself");
    return api.get(
      `/api/workspaces/${encodeURIComponent(ws)}/agents/${encodeURIComponent(agent)}/resume`,
      {},
      "POST",
      {},
    );
  },
};

const SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const agentImportTool: DenTool = {
  name: "agent_import",
  title: "Bring in a conversation",
  description:
    "Bring in a conversation started outside Den (in the project's folder) as a Den agent: its runtime's own resume, in the folder it ran in, under Den's token, hooks and guards. Without `session`: lists the conversations there are (id, title, lastAt, cwd, runtime, open, agent); the list needs mcp.actions to name agent_import. With `session` and `persona`: asks the person to bring that one in (a held write: it waits for their Allow unless the approval policy says otherwise) and answers with the agent. Refused while it is still open in another terminal (written in the last minute), or when an agent already continues it.",
  action: true,
  shape: {
    session: z
      .string()
      .optional()
      .describe("The runtime's conversation id (omit to list them)"),
    persona: z.string().optional().describe("The persona to run it as"),
    runtime: z.string().optional().describe("The runtime (default den-claude)"),
    workspace: workspaceArg,
  },
  async run(a, ctx) {
    const { api, scope } = ctx;
    let ws = str(a.workspace) ?? scope?.workspace;
    if (!ws) {
      const focused = (await api.get("/api/workspaces")) as {
        focus?: unknown;
      };
      ws = typeof focused?.focus === "string" ? focused.focus : undefined;
    }
    if (!ws || !NAME_RE.test(ws))
      throw new Refusal("agent_import: name the project");
    if (scope && ws !== scope.workspace && !(scope.grants ?? []).includes(ws))
      throw new ScopeRefusal(
        `agent_import: project "${ws}" is outside this agent's scope ("${scope.workspace}")`,
      );
    const runtime = str(a.runtime);
    if (runtime && !NAME_RE.test(runtime))
      throw new Refusal("agent_import: runtime must be a runtime id");
    const session = str(a.session);
    const base = `/api/workspaces/${encodeURIComponent(ws)}/conversations`;
    if (!session) return api.get(base, runtime ? { runtime } : {}, "GET");
    if (!SESSION_RE.test(session))
      throw new Refusal("agent_import: session must be a conversation id");
    const persona = str(a.persona);
    if (!persona || !NAME_RE.test(persona))
      throw new Refusal("agent_import: name the persona to run it as");
    return askPerson(
      "agent_import",
      "agent_import",
      { project: ws, session, persona, runtime },
      a,
      ctx,
    );
  },
};

export const ACTION_TOOLS: Record<McpAction, DenTool> = {
  service_up: lifecycleTool("up"),
  service_down: lifecycleTool("down"),
  service_restart: lifecycleTool("restart"),
  workspace_sync: {
    name: "workspace_sync",
    title: "Sync managed repos",
    description:
      "Bring managed clones up to date (down, pull, setup; never starts them). Never touches a dev-managed checkout.",
    action: true,
    shape: {
      repo: z.string().optional().describe("One managed repo (default: all)"),
    },
    async run(a, { api, scope }) {
      const repo = str(a.repo);
      const ws = scope ? { workspace: scope.workspace } : {};
      if (repo) {
        const services = (await api.get("/api/services", {
          env: "local",
          ...ws,
        })) as ServiceEntryLike[];
        assertSyncableRepo(repo, services);
      }
      const r = await api.stream(
        "/api/workspace/sync",
        repo ? { repo, ...ws } : { ...ws },
        {
          method: "POST",
          maxLines: 5000,
          timeoutMs: 15 * 60_000,
        },
      );
      return actionResult(r, 300);
    },
  },
  run_tests: {
    name: "run_tests",
    title: "Run tests",
    description:
      "Run a test pillar (optionally some modules) in an allowed env (mcp.run_tests.envs, default local; never production). Security runs must pass the owned-host plan; mode full is local only.",
    action: true,
    shape: {
      pillar: z.enum(PILLARS),
      modules: z.array(z.string()).optional(),
      env: envArg,
      mode: z
        .enum(["baseline", "api", "full"])
        .optional()
        .describe("Security scan mode (default baseline)"),
    },
    async run(a, { api, cfg, scope }) {
      const pillar = String(a.pillar);
      const env = envOf(a);
      const modules = (a.modules as string[] | undefined) ?? [];
      const mode =
        pillar === "security" ? (str(a.mode) ?? "baseline") : undefined;
      assertRunTestsAllowed({ pillar, env, mode }, cfg);
      if (scope)
        await crossIfGranted(
          { api, scope },
          "run_tests",
          await assertScopeFocused("run_tests", api, scope),
        );
      if (pillar === "security") {
        for (const service of modules.length ? modules : [undefined]) {
          const plan = (await api.get("/api/security/plan", {
            env,
            mode,
            ...(service ? { service } : {}),
          })) as SecurityPlanLike;
          assertSecurityPlanOk(plan);
        }
      }
      const r = await api.stream(
        "/api/run",
        {
          pillar,
          ...(modules.length ? { module: modules } : {}),
          env,
          ...(mode ? { mode } : {}),
        },
        { method: "GET", maxLines: 20_000, timeoutMs: 60 * 60_000 },
      );
      const done = r.events.find((e) => e.type === "done");
      const none = !!done?.nothingRan;
      const cancelled = !!done?.cancelled;
      const outcome =
        typeof done?.verdict === "string"
          ? done.verdict
          : none
            ? "nothing ran"
            : cancelled
              ? "cancelled"
              : undefined;
      return actionResult(r, 300, {
        pillar,
        env,
        ...(outcome ? { outcome } : {}),
        ...(none ? { nothingRan: true } : {}),
        ...(cancelled ? { cancelled: true } : {}),
      });
    },
  },
  agent_resume: agentResumeTool,
  agent_import: agentImportTool,
};
export const ACTION_TOOL_NAMES: readonly McpAction[] = MCP_ACTIONS;

const repoModeTool: DenTool = {
  name: "repo_mode",
  title: "Switch a repo's mode",
  description:
    "Run one of your project's repos from Den's managed clone of a branch (managed), or from the person's own checkout in the repos folder (dev-managed). Managed clones the branch, or pulls it if it is there. up: true then restarts the repo from the new source: the old containers stop and its edge routes are written again. A typical use: run a pull request's branch for a proof, then main once it merges." +
    HELD,
  action: true,
  shape: {
    repo: z.string().describe("The repo's name, as the services tool shows it"),
    mode: z
      .enum(["managed", "dev-managed"])
      .describe(
        "managed: Den's clone of a branch; dev-managed: the person's checkout",
      ),
    branch: z
      .string()
      .optional()
      .describe("For managed: the branch to run (default main)"),
    up: z
      .boolean()
      .optional()
      .describe("Restart the repo from the new source once switched"),
    workspace: workspaceArg,
    note: noteArg,
    ask: askArg,
  },
  async run(a, ctx) {
    const repo = needArg("repo_mode", a, "repo", "the repo's name");
    const mode = needArg("repo_mode", a, "mode", "managed or dev-managed");
    return askPerson(
      "repo_mode",
      "repo_mode",
      {
        repo,
        mode,
        branch: str(a.branch),
        workspace: ctx.scope ? ctx.scope.workspace : str(a.workspace),
        ...(a.up === true ? { up: true } : {}),
      },
      a,
      ctx,
    );
  },
};

export function heldActionTools(): DenTool[] {
  return [
    {
      ...agentImportTool,
      description: agentImportTool.description + HELD,
      shape: { ...agentImportTool.shape, note: noteArg, ask: askArg },
    },
    repoModeTool,
  ];
}
