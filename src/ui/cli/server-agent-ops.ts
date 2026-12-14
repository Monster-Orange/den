import {
  AgentError,
  listAgents,
  listRuntimes,
  relaunchAgent,
  removeAgent,
  resumeAgent,
  resumeRefusal,
  startAgent,
  stopAgent,
  type AgentRow,
  type AgentsResolved,
  type RuntimeChoice,
  type Started,
  rotationOf,
  serverAgentScreen,
} from "../../agents/agent-ops.js";
import { readRecord } from "../../shared/agents/records.js";
import {
  SERVER_AGENT_ID,
  SERVER_AGENT_STARTED,
  SERVER_PERSONA_ID,
  SERVER_SCOPE,
  isServerScope,
  serverAgentName,
} from "../../shared/agents/server-agent.js";
import type { ServerAgentProblem } from "../../shared/agents/server-agent-problem.js";
import { getRuntime } from "../../shared/agents/runtime.js";
import {
  mergeUserConfig,
  readUserConfig,
  type UserConfig,
} from "../../shared/den-config.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { problemOnScreen } from "../../shared/agents/server-agent-problem.js";
import { product } from "../../shared/product.js";
import { getDistRoot } from "../../shared/paths.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export interface ServerAgentDeps {
  readSetting?: () => string | undefined;
  saveSetting?: (id: string | null) => void;
  readModel?: () => string | undefined;
  saveModel?: (id: string | null) => void;
  fresh?: () => boolean | Promise<boolean>;
  title?: () => string;
  root?: () => string;
}

interface Resolved {
  readSetting: () => string | undefined;
  saveSetting: (id: string | null) => void;
  readModel: () => string | undefined;
  saveModel: (id: string | null) => void;
  fresh: () => boolean | Promise<boolean>;
  title: () => string;
  root: () => string;
}

function resolve(s: ServerAgentDeps): Resolved {
  return {
    readSetting: s.readSetting ?? readServerRuntimeSetting,
    saveSetting: s.saveSetting ?? saveServerRuntimeSetting,
    readModel: s.readModel ?? (() => readAgentsKey("server_model")),
    saveModel: s.saveModel ?? ((id) => saveAgentsKey("server_model", id)),
    fresh: s.fresh ?? freshDen,
    title: s.title ?? (() => product().title),
    root: s.root ?? getDistRoot,
  };
}

function readAgentsKey(
  key: "server_runtime" | "server_model",
): string | undefined {
  const v = (readUserConfig().agents as Record<string, unknown> | undefined)?.[
    key
  ];
  return typeof v === "string" && v ? v : undefined;
}

function saveAgentsKey(
  key: "server_runtime" | "server_model",
  id: string | null,
): void {
  const agents = { ...(readUserConfig().agents ?? {}) } as Record<
    string,
    unknown
  >;
  if (id === null) delete agents[key];
  else agents[key] = id;
  mergeUserConfig({
    agents: Object.keys(agents).length
      ? (agents as UserConfig["agents"])
      : undefined,
  });
}

export function readServerRuntimeSetting(): string | undefined {
  return readAgentsKey("server_runtime");
}

function saveServerRuntimeSetting(id: string | null): void {
  saveAgentsKey("server_runtime", id);
}

export const DEFAULT_SERVER_MODEL = "sonnet";

export function pickModel(
  models: readonly { id: string }[],
  saved: string | undefined,
): string | undefined {
  if (saved && models.some((m) => m.id === saved)) return saved;
  return models.some((m) => m.id === DEFAULT_SERVER_MODEL)
    ? DEFAULT_SERVER_MODEL
    : undefined;
}

export async function freshDen(): Promise<boolean> {
  const ws = await import("../../projects/environment-manager/workspaces.js");
  let file: ReturnType<typeof ws.readWorkspacesFile>;
  try {
    file = ws.readWorkspacesFile();
  } catch {
    return true;
  }
  return Object.values(file.workspaces ?? {}).every(
    (w) => Object.keys(w?.services ?? {}).length === 0,
  );
}

export function serverAgentNeverStarted(stateDir: string): boolean {
  return (
    !fs.existsSync(path.join(stateDir, SERVER_AGENT_STARTED)) &&
    !isServerScope(readRecord(stateDir, SERVER_AGENT_ID)?.workspace)
  );
}

export async function homePage(
  d: AgentsResolved,
  s: ServerAgentDeps = {},
): Promise<"server-agent.html" | "local-dev.html"> {
  const agent =
    (await (s.fresh ?? freshDen)()) ||
    (serverAgentNeverStarted(d.stateDir()) &&
      pickRuntime(await listRuntimes(d), undefined) !== null);
  return agent ? "server-agent.html" : "local-dev.html";
}

function noteStarted(stateDir: string): void {
  writeFileAtomic(path.join(stateDir, SERVER_AGENT_STARTED), "1\n");
}

function usable(r: RuntimeChoice): boolean {
  return r.available && r.denTools === true;
}

function installHint(id: string): string | undefined {
  const pkg = getRuntime(id)?.catalog?.version?.identity?.package;
  return pkg ? `npm i -g ${pkg}` : undefined;
}

export interface ServerAgentStatus {
  name: string;
  id: string;
  scope: string;
  persona: string;
  fresh: boolean;
  neverStarted: boolean;
  problem?: ServerAgentProblem;
  setting?: string;
  runtime: { id: string; label?: string } | null;
  runningRuntime?: string;
  model?: string;
  models: { id: string; label?: string }[];
  runtimes: {
    id: string;
    label?: string;
    available: boolean;
    denTools: boolean;
    usable: boolean;
    install?: string;
  }[];
  state: string;
  sessionId?: string;
  manual: string[];
}

function shownDir(dir: string, home?: string): string {
  const rel = home ? path.relative(home, dir) : "";
  if (home && rel === "") return "~";
  return home && rel && !rel.startsWith("..") && !path.isAbsolute(rel)
    ? `~/${rel}`
    : dir;
}

export function manualPath(cli: string, dir: string, home?: string): string[] {
  const shown = shownDir(dir, home);
  const cd = /^[A-Za-z0-9_./~+-]+$/.test(shown)
    ? shown
    : `'${shown.replace(/'/g, `'\\''`)}'`;
  return [`cd ${cd}`, `./bin/${cli} repo add <path>`, `./bin/${cli} up`];
}

export function pickRuntime(
  rows: RuntimeChoice[],
  setting: string | undefined,
): RuntimeChoice | null {
  const chosen = setting ? rows.find((r) => r.id === setting) : undefined;
  if (chosen && usable(chosen)) return chosen;
  return rows.find(usable) ?? null;
}

export async function serverAgentStatus(
  d: AgentsResolved,
  s: ServerAgentDeps = {},
): Promise<ServerAgentStatus> {
  const r = resolve(s);
  const rows = (await listRuntimes(d)).filter((x) => x.denTools !== undefined);
  const setting = r.readSetting();
  const rt = pickRuntime(rows, setting);
  const models = (rt?.models ?? []).map((m) => ({
    id: m.id,
    ...(m.label ? { label: m.label } : {}),
  }));
  const model = pickModel(models, r.readModel());
  let row: AgentRow | undefined;
  try {
    row = (await listAgents(d, SERVER_SCOPE, { startHost: false })).find(
      (x) => x.agent === SERVER_AGENT_ID,
    );
  } catch {
    row = undefined;
  }
  const state = row?.state ?? "none";
  const problem = row
    ? problemOnScreen(
        state,
        await serverAgentScreen(d).catch(() => null),
        row.runtime,
      )
    : undefined;
  return {
    neverStarted: serverAgentNeverStarted(d.stateDir()),
    ...(problem ? { problem } : {}),
    name: serverAgentName(r.title()),
    id: SERVER_AGENT_ID,
    scope: SERVER_SCOPE,
    persona: SERVER_PERSONA_ID,
    fresh: await r.fresh(),
    ...(setting ? { setting } : {}),
    runtime: rt
      ? { id: rt.id, ...(rt.label ? { label: rt.label } : {}) }
      : null,
    ...(row &&
    (row.state === "running" || row.state === "stopping") &&
    row.runtime
      ? { runningRuntime: row.runtime }
      : {}),
    ...(model ? { model } : {}),
    models,
    runtimes: rows.map((x) => {
      const install = x.available ? undefined : installHint(x.id);
      return {
        id: x.id,
        ...(x.label ? { label: x.label } : {}),
        available: x.available,
        denTools: x.denTools === true,
        usable: usable(x),
        ...(install ? { install } : {}),
      };
    }),
    state,
    ...(row?.session ? { sessionId: row.session.ref.id } : {}),
    manual: manualPath(d.cli, r.root(), d.env.HOME ?? os.homedir()),
  };
}

export function onboardingPrompt(title: string, reposDefault?: string): string {
  const ask = reposDefault
    ? `"Let's set up ${title}. Where are your repos? I'll look in ${reposDefault} unless you name another folder."`
    : `"Let's set up ${title}. Where are your repos?"`;
  return (
    `Set up ${title} with me. Start with onboard_status, then say ` +
    `${ask} and wait for my answer.`
  );
}

export interface ServerAgentStarted {
  how: "started" | "resumed" | "relaunched" | "running";
  sessionId: string;
  runtime: string;
  warnings: string[];
}

export async function startServerAgent(
  d: AgentsResolved,
  req: { runtime?: string } = {},
  s: ServerAgentDeps = {},
): Promise<ServerAgentStarted> {
  const r = resolve(s);
  const status = await serverAgentStatus(d, s);
  if (
    (status.state === "running" || status.state === "stopping") &&
    status.sessionId
  )
    return {
      how: "running",
      sessionId: status.sessionId,
      runtime: readRecord(d.stateDir(), SERVER_AGENT_ID)?.runtime ?? "",
      warnings: [],
    };
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  const runtime = req.runtime ?? status.runtime?.id;
  const model =
    runtime === status.runtime?.id
      ? status.model
      : pickModel(getRuntime(runtime ?? "")?.models?.() ?? [], r.readModel());
  if (!runtime)
    throw new AgentError(
      "no runtime can run the server agent: install one from the runtime catalog",
      { status: 503, code: "no_runtime", hints: status.manual },
    );
  const done = (how: ServerAgentStarted["how"], st: Started) => {
    noteStarted(d.stateDir());
    return {
      how,
      sessionId: st.info.ref.id,
      runtime: st.rec.runtime,
      warnings: st.warnings,
    };
  };
  if (
    rec &&
    rec.workspace === SERVER_SCOPE &&
    rec.runtime === runtime &&
    rec.model === model
  ) {
    if (rotationOf(d, rec)?.ready)
      return done("relaunched", await relaunchAgent(d, rec.id));
    if (resumeRefusal(rec) === null)
      return done("resumed", await resumeAgent(d, rec.id, SERVER_SCOPE));
  }
  const title = r.title();
  const st = await startAgent(
    d,
    {
      workspace: SERVER_SCOPE,
      persona: SERVER_PERSONA_ID,
      id: SERVER_AGENT_ID,
      runtime,
      ...(model ? { model } : {}),
      name: serverAgentName(title),
    },
    status.fresh
      ? {
          firstPrompt: onboardingPrompt(
            title,
            shownDir(path.dirname(r.root()), d.env.HOME ?? os.homedir()),
          ),
        }
      : {},
  );
  return done("started", st);
}

export async function freshServerAgent(
  d: AgentsResolved,
  s: ServerAgentDeps = {},
): Promise<ServerAgentStarted> {
  const rec = readRecord(d.stateDir(), SERVER_AGENT_ID);
  if (rec && rec.workspace === SERVER_SCOPE) {
    const status = await serverAgentStatus(d, s);
    if (status.state === "running" || status.state === "stopping") {
      const st = await stopAgent(d, SERVER_AGENT_ID, SERVER_SCOPE, {
        wait: true,
      });
      if (st.stillStopping)
        throw new AgentError(
          `${serverAgentName(resolve(s).title())} is still stopping; try Start fresh again in a moment`,
          { status: 409 },
        );
    }
    await removeAgent(d, SERVER_AGENT_ID, SERVER_SCOPE);
  }
  return startServerAgent(d, {}, s);
}

export async function setServerModel(
  d: AgentsResolved,
  id: string | null,
  s: ServerAgentDeps = {},
): Promise<void> {
  if (id !== null) {
    const st = await serverAgentStatus(d, s);
    if (!st.models.some((m) => m.id === id))
      throw new AgentError(
        `${st.runtime?.label ?? st.runtime?.id ?? "this runtime"} has no model "${id}"`,
        { usage: true },
      );
  }
  resolve(s).saveModel(id);
}

export function setServerRuntime(
  id: string | null,
  s: ServerAgentDeps = {},
): void {
  if (id !== null && !getRuntime(id))
    throw new AgentError(`no runtime "${id}"`, { usage: true });
  resolve(s).saveSetting(id);
}
