import {
  type RuntimeConversation,
  openElsewhere,
  inScope,
  OPEN_ELSEWHERE_MESSAGE,
} from "../shared/agents/conversations.js";
import { earlyExitAnswer } from "./early-exit.js";
import {
  runtimeIds,
  getRuntime,
  DEFAULT_RUNTIME_ID,
} from "../shared/agents/runtimes.js";
import { type AgentsResolved, usage, refused, AgentError } from "./deps-cli.js";
import {
  listRemovedRecords,
  listRecords,
  readRecord,
  type AgentRecord,
  checkDisplayName,
  writeRecord,
} from "../shared/agents/records.js";
import * as path from "path";
import * as fs from "fs";
import { checkWorkspaceName, agentsConfig } from "./rows-cli.js";
import { syncCatalog, personas } from "./personas-cli.js";
import {
  runtimeFor,
  type Started,
  startAgent,
  healModel,
  followedPermissionOf,
  startFolder,
  namedIdChoice,
  defaultId,
} from "./start-cli.js";
import {
  SANDBOX_OFF_SINCE_ASK,
  newAgentSandboxOff,
} from "../shared/agents/sandbox-set.js";
import { openInMessage } from "../shared/agents/open-check.js";
import {
  type DetailKey,
  reviewLines as review,
  line as rl,
  type ReviewLine,
} from "../approvals/review-lines.js";
import {
  type PermissionIntent,
  DEFAULT_INTENT,
  checkIntent,
} from "../shared/agents/permissions.js";
import { isServerScope } from "../shared/agents/server-agent.js";

export interface ListedConversation extends RuntimeConversation {
  runtime: string;
  open: boolean;
  agent?: string;
  suggest?: string;
  lost?: string[];
}

export interface BringInRuntime {
  id: string;
  label: string;
  bringIn: boolean;
  why?: string;
}

function bringInRuntimes(): BringInRuntime[] {
  return runtimeIds().map((id) => {
    const rt = getRuntime(id)!;
    const label = rt.label ?? id;
    return rt.listSessions
      ? { id, label, bringIn: true }
      : {
          id,
          label,
          bringIn: false,
          why: `${label} can't bring in a conversation yet`,
        };
  });
}

export const DEN_STOP_WRITE_MS = 15_000;

function stoppedByDen(d: AgentsResolved): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of listRemovedRecords(d.stateDir())) {
    const at = r.stoppedAt ? Date.parse(r.stoppedAt) : NaN;
    if (r.resumeToken && Number.isFinite(at))
      m.set(`${r.runtime} ${r.resumeToken}`, at);
  }
  return m;
}

export function openOutsideDen(
  lastAt: string,
  stoppedAt: number | undefined,
  now = Date.now(),
): boolean {
  if (!openElsewhere(lastAt, now)) return false;
  if (stoppedAt === undefined) return true;
  const t = Date.parse(lastAt);
  return !(Number.isFinite(t) && Math.abs(t - stoppedAt) <= DEN_STOP_WRITE_MS);
}

function agentByToken(d: AgentsResolved): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of listRecords(d.stateDir()))
    if (r.resumeToken) m.set(`${r.runtime} ${r.resumeToken}`, r.id);
  return m;
}

function projectOf(d: AgentsResolved, cwd: string): string | null {
  for (const ws of d.workspaceNames()) {
    try {
      if (inScope(cwd, d.workspaceFolders(ws))) return ws;
    } catch {
      /* empty */
    }
  }
  return null;
}

const SYSTEM_FOLDERS = [
  "/System",
  "/usr",
  "/bin",
  "/sbin",
  "/etc",
  "/var",
  "/private",
  "/Library",
  "/Applications",
  "/opt",
  "/dev",
];

const insideOf = (p: string, dir: string) => {
  const rel = path.relative(dir, p);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

export const realOr = (p: string) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

export function folderRefusal(d: AgentsResolved, cwd: string): string | null {
  const forms = [...new Set([path.resolve(cwd), realOr(cwd)])];
  const state = realOr(d.stateDir());
  if (forms.some((f) => insideOf(f, state) || insideOf(f, d.stateDir())))
    return `${cwd} can't be an agent's folder: it is Den's own state`;
  if (forms.some((f) => f === path.parse(f).root))
    return `${cwd} can't be an agent's folder: it is the root folder`;
  const home = d.env.HOME ? realOr(d.env.HOME) : null;
  if (home && forms.some((f) => insideOf(f, home))) return null;
  if (
    forms.some((f) =>
      SYSTEM_FOLDERS.some((s) => insideOf(f, s) || insideOf(f, realOr(s))),
    )
  )
    return `${cwd} can't be an agent's folder: it is a system folder`;
  return null;
}

function outsideTest(d: AgentsResolved): (cwd: string) => boolean {
  return (cwd) => projectOf(d, cwd) === null && folderRefusal(d, cwd) === null;
}

export function listConversations(
  d: AgentsResolved,
  ws: string,
  runtime?: string,
): {
  runtimes: BringInRuntime[];
  conversations: ListedConversation[];
  outside: ListedConversation[];
} {
  const where = "agents import";
  checkWorkspaceName(where, ws);
  if (!d.workspaceExists(ws))
    throw usage(`${where}: project "${ws}" does not exist`, 404);
  syncCatalog(d);
  if (runtime !== undefined) runtimeFor(runtime);
  const scope = d.workspaceFolders(ws);
  const taken = agentByToken(d);
  const denStops = stoppedByDen(d);
  const suggestFor = personaSuggester(d, ws);
  const now = Date.now();
  const holders = new Map<string, Map<string, number>>();
  const heldBy = (id: string): Map<string, number> => {
    let m = holders.get(id);
    if (!m) {
      m = getRuntime(id)?.openPids?.(d.env) ?? new Map<string, number>();
      holders.set(id, m);
    }
    return m;
  };
  const conversations: ListedConversation[] = [];
  const outside: ListedConversation[] = [];
  const seen = new Set<string>();
  const listed = (id: string, c: RuntimeConversation): ListedConversation => {
    const agent = taken.get(`${id} ${c.id}`);
    const lost = (c.mcp ?? []).filter((m) => m !== d.cli);
    const suggest = suggestFor(c.cwd);
    return {
      ...c,
      runtime: id,
      open:
        heldBy(id).has(c.id) ||
        openOutsideDen(c.lastAt, denStops.get(`${id} ${c.id}`), now),
      ...(agent ? { agent } : {}),
      ...(suggest ? { suggest } : {}),
      ...(lost.length ? { lost } : {}),
    };
  };
  const away = outsideTest(d);
  for (const id of runtimeIds()) {
    if (runtime !== undefined && id !== runtime) continue;
    const rt = getRuntime(id);
    if (!rt?.listSessions) continue;
    for (const c of rt.listSessions(scope, d.env)) {
      if (seen.has(`${id} ${c.id}`)) continue;
      seen.add(`${id} ${c.id}`);
      conversations.push(listed(id, c));
    }
    for (const c of rt.listSessionsWhere?.(away, d.env) ?? []) {
      if (seen.has(`${id} ${c.id}`)) continue;
      seen.add(`${id} ${c.id}`);
      outside.push(listed(id, c));
    }
  }
  conversations.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  outside.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { runtimes: bringInRuntimes(), conversations, outside };
}

function personaSuggester(
  d: AgentsResolved,
  ws: string,
): (cwd: string) => string | undefined {
  let known: Set<string>;
  try {
    known = new Set(personas(d, agentsConfig(d), ws).keys());
  } catch {
    return () => undefined;
  }
  const recs = listRecords(d.stateDir())
    .filter((r) => r.workspace === ws && known.has(r.persona))
    .sort((a, b) =>
      (b.resumedAt ?? b.startedAt).localeCompare(a.resumedAt ?? a.startedAt),
    );
  const inside = (p: string, dir: string) => {
    const rel = path.relative(dir, p);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  };
  return (cwd) =>
    (recs.find((r) => inside(r.cwd, cwd) || inside(cwd, r.cwd)) ?? recs[0])
      ?.persona;
}

export interface ImportRequest {
  workspace: string;
  session: string;
  persona: string;
  runtime?: string;
  id?: string;
  model?: string;
  version?: string;
  repo?: string | null;
  outside?: string;
  skillsOff?: string[];
}

function freeId(d: AgentsResolved, persona: string): string {
  if (!readRecord(d.stateDir(), persona)) return persona;
  for (let n = 2; n < 1000; n++) {
    const id = `${persona.slice(0, 58)}-${n}`;
    if (!readRecord(d.stateDir(), id)) return id;
  }
  throw refused(`no free agent id for ${persona}: give one with --id`);
}

export async function runAgentImport(
  d: AgentsResolved,
  a: {
    project: string;
    session: string;
    persona: string;
    runtime?: string;
    sandboxOff?: boolean;
  },
): Promise<
  | { ok: true; id: string; project: string; persona: string }
  | { ok: false; error: string }
> {
  try {
    if (importSandboxOff(d, a.persona) && a.sandboxOff !== true)
      return { ok: false, error: SANDBOX_OFF_SINCE_ASK };
    const s = await importAgent(d, {
      workspace: a.project,
      session: a.session,
      persona: a.persona,
      ...(a.runtime ? { runtime: a.runtime } : {}),
    });
    if (s.early)
      return { ok: false, error: `agent ${s.rec.id} exited at once` };
    return {
      ok: true,
      id: s.rec.id,
      project: a.project,
      persona: s.rec.persona,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function importAgent(
  d: AgentsResolved,
  req: ImportRequest,
): Promise<Started> {
  const where = "agents import";
  const runtime = req.runtime ?? DEFAULT_RUNTIME_ID;
  const { runtimes, conversations, outside } = listConversations(
    d,
    req.workspace,
    runtime,
  );
  const rt = runtimes.find((r) => r.id === runtime);
  if (!rt?.bringIn)
    throw refused(
      rt?.why ?? `${runtime} can't bring in a conversation`,
      [],
      422,
    );
  let c = conversations.find((x) => x.id === req.session);
  const elsewhere = c
    ? null
    : (getRuntime(runtime)?.conversationCwd?.(req.session, d.env) ?? null);
  let away = false;
  if (
    !c &&
    elsewhere &&
    !inScope(elsewhere, d.workspaceFolders(req.workspace))
  ) {
    if (projectOf(d, elsewhere) !== null)
      throw refused(
        `This conversation belongs to ${elsewhere}, not to project ${req.workspace}`,
        [`List this project's: ${d.cli} agents import -w ${req.workspace}`],
        409,
      );
    const no = folderRefusal(d, elsewhere);
    if (no) throw refused(`${where}: ${no}`, [], 403);
    if (req.outside === undefined)
      throw refused(
        `${where}: this conversation started outside project ${req.workspace}, in ${elsewhere}`,
        [
          `Bring it in from there: ${d.cli} agents import -w ${req.workspace} --session ${req.session} --persona ${req.persona} --outside ${elsewhere}`,
        ],
        409,
      );
    if (realOr(req.outside) !== realOr(elsewhere))
      throw refused(
        `${where}: --outside ${req.outside} isn't the folder this conversation started in (${elsewhere})`,
        [],
        409,
      );
    c = outside.find((x) => x.id === req.session);
    away = true;
  }
  if (!c)
    throw refused(
      `${where}: no ${rt.label} conversation "${req.session}" in project ${req.workspace}'s folder`,
      [`List them: ${d.cli} agents import -w ${req.workspace}`],
      404,
    );
  if (c.agent)
    throw new AgentError(
      `${where}: agent ${c.agent} already continues this conversation`,
      {
        code: "already_agent",
        hints: [
          `Resume it: ${d.cli} agents resume ${c.agent} -w ${req.workspace}`,
        ],
      },
    );
  const holder = getRuntime(runtime)?.openPid?.(c.id, d.env) ?? null;
  if (holder !== null)
    throw new AgentError(openInMessage(holder), {
      code: "open_elsewhere",
      status: 409,
    });
  if (c.open)
    throw new AgentError(OPEN_ELSEWHERE_MESSAGE, { code: "open_elsewhere" });
  if (!fs.statSync(c.cwd, { throwIfNoEntry: false })?.isDirectory())
    throw refused(`${where}: the folder it ran in, ${c.cwd}, is gone`);
  const id = req.id ?? freeId(d, req.persona);
  if (readRecord(d.stateDir(), id))
    throw refused(`${where}: agent ${id} exists; give this one another --id`);
  const model = req.model ?? c.model;
  const was = listRemovedRecords(d.stateDir()).find(
    (r) => r.resumeToken === c.id && r.workspace === req.workspace,
  );
  return startAgent(
    d,
    {
      workspace: req.workspace,
      persona: req.persona,
      runtime,
      id,
      ...(model ? { model } : {}),
      ...(req.model !== undefined && req.version !== undefined
        ? { version: req.version }
        : {}),
      ...(req.model !== undefined ? { strict: true } : {}),
      ...(req.skillsOff?.length ? { skillsOff: req.skillsOff } : {}),
      ...(req.repo !== undefined
        ? { repo: req.repo }
        : was?.project !== undefined
          ? { repo: was.repo ?? null }
          : {}),
    },
    {
      bringIn: { token: c.id, cwd: c.cwd, ...(away ? { outside: true } : {}) },
    },
  );
}

export const NOT_IN_WORKSPACE = "not_in_workspace";

export function agentRecord(
  d: AgentsResolved,
  id: string,
  ws?: string,
): AgentRecord {
  const found = readRecord(d.stateDir(), id);
  if (!found) throw refused(`no agent "${id}"`, [], 404);
  const rec = healModel(d, found);
  if (ws && ws !== rec.workspace)
    throw new AgentError(
      `agent ${id} is in project ${rec.workspace}, not ${ws}`,
      { status: 404, code: NOT_IN_WORKSPACE },
    );
  return rec;
}

export function renameAgent(
  d: AgentsResolved,
  id: string,
  ws: string,
  name: unknown,
): AgentRecord {
  const rec = agentRecord(d, id, ws);
  let checked: string | null;
  try {
    checked = checkDisplayName(name);
  } catch (e) {
    throw usage((e as Error).message);
  }
  const next: AgentRecord = { ...rec };
  if (checked) {
    next.displayName = checked;
    next.displayNameAt = new Date().toISOString();
  } else {
    delete next.displayName;
    delete next.displayNameAt;
  }
  writeRecord(d.stateDir(), next);
  return next;
}

const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export function checkRepoName(v: unknown): string {
  if (typeof v !== "string" || !REPO_RE.test(v.trim()))
    throw usage("repo must be a repo's name (as the Services page shows it)");
  return v.trim();
}

export function defaultAgentFolder(
  d: AgentsResolved,
  ws: string,
  repo: string | null | undefined,
  prev: AgentRecord | null | undefined,
): string | undefined {
  const repos = workspaceRepoFolders(d, ws);
  const isDir = (p: string | undefined): p is string =>
    !!p && !!fs.statSync(p, { throwIfNoEntry: false })?.isDirectory();
  if (typeof repo === "string") {
    const dir = repos.get(repo);
    if (!dir)
      throw usage(
        `agents start: project ${ws} has no repo "${repo}" (its repos: ${[...repos.keys()].sort().join(", ") || "none"})`,
        404,
      );
    return dir;
  }
  if (repo === null) return undefined;
  const top = path.resolve(d.workspaceDir(ws));
  if (
    prev?.workspace === ws &&
    isDir(prev.cwd) &&
    !(repos.size && path.resolve(prev.cwd) === top) &&
    recordedInProject(d, ws, prev.cwd)
  )
    return prev.cwd;
  const accepted = (p: string | undefined): p is string => {
    if (!isDir(p)) return false;
    try {
      startFolder(d, ws, p);
      return true;
    } catch {
      return false;
    }
  };
  const linked = prev?.repo ? repos.get(prev.repo) : undefined;
  if (accepted(linked)) return linked;
  for (const dir of repos.values()) if (accepted(dir)) return dir;
  return undefined;
}

export type AgentCreateCheck =
  | {
      ok: true;
      summary: string;
      params: Record<string, string>;
      details: string[];
      detailKeys: DetailKey[];
      personOnly?: boolean;
      args: AgentCreateArgs;
    }
  | { ok: false; error: string };

export interface AgentCreateArgs {
  project: string;
  persona: string;
  name?: string;
  runtime?: string;
  mode: PermissionIntent;
  repo?: string;
  folder?: string;
  sandboxOff?: boolean;
}

export const INTENT_RANK: Record<PermissionIntent, number> = {
  ask: 0,
  edits: 1,
  auto: 2,
  all: 3,
};

export function checkAgentCreate(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: { agent?: string; project?: string } = {},
): AgentCreateCheck {
  const no = (error: string): AgentCreateCheck => ({ ok: false, error });
  const str = (k: string): string | undefined => {
    const v = raw[k];
    if (v === undefined || v === null || v === "") return undefined;
    if (typeof v !== "string") throw usage(`${k} must be text`);
    return v.trim();
  };
  try {
    const ws = checkWorkspaceName("agent_create", str("project"));
    if (!d.workspaceExists(ws)) return no(`no project "${ws}"`);
    if (who.project && !isServerScope(who.project) && who.project !== ws)
      return no(
        `${who.agent ?? "this agent"} works in project ${who.project}: it can add agents there only, not to project ${ws}`,
      );
    const want = str("persona");
    if (!want) return no("persona is required (a persona's id)");
    const persona = personas(d, agentsConfig(d), ws).get(want);
    if (!persona) return no(`no persona "${want}"`);
    const name = str("name");
    if (name !== undefined) checkDisplayName(name);
    const runtime = str("runtime");
    if (runtime !== undefined) runtimeFor(runtime);
    const repo = str("repo");
    const folder = str("folder");
    if (repo !== undefined && folder !== undefined)
      return no("give a repo or folder, not both");
    const cap = followedPermissionOf(d, ws) ?? DEFAULT_INTENT;
    const m = str("mode");
    const mode = m === undefined ? cap : checkIntent(m, "mode");
    if (INTENT_RANK[mode] > INTENT_RANK[cap])
      return no(
        `mode ${mode} is wider than project ${ws}'s (${cap}); ask for ${cap} or stricter`,
      );
    const dir =
      folder !== undefined
        ? startFolder(d, ws, folder)
        : defaultAgentFolder(d, ws, repo, null);
    const repoName =
      repo ??
      (dir
        ? [...workspaceRepoFolders(d, ws)].find(
            ([, f]) => path.resolve(f) === path.resolve(dir),
          )?.[0]
        : undefined);
    const where = repoName
      ? `${ws} › ${repoName}`
      : dir
        ? `${ws} › ${path.relative(d.workspaceDir(ws), dir) || "."}`
        : ws;
    const shown = name ?? persona.displayName ?? persona.id;
    const rt = runtime ?? persona.runtime ?? DEFAULT_RUNTIME_ID;
    const off = createSandboxOff(d, ws, persona.id, name);
    return {
      ok: true,
      ...(off ? { personOnly: true } : {}),
      summary: `start agent ${shown} (${persona.id}) in ${where}, mode ${mode}${runtime ? `, runtime ${runtime}` : ""}`,
      params: { name: shown, persona: persona.id, where, mode },
      ...review([
        rl(`Persona: ${persona.id}`, "ap.det.agent_create.persona", {
          v: persona.id,
        }),
        rl(`Project: ${ws}`, "ap.det.agent_create.project", { v: ws }),
        rl(
          `Folder: ${dir ?? d.workspaceDir(ws)}`,
          "ap.det.agent_create.folder",
          { v: dir ?? d.workspaceDir(ws) },
        ),
        rl(`Runtime: ${rt}`, "ap.det.agent_create.runtime", { v: rt }),
        rl(
          `Mode: ${mode} (the project's: ${cap})`,
          "ap.det.agent_create.mode",
          { mode, cap: String(cap) },
        ),
        ...(off ? [off] : []),
      ]),
      args: {
        project: ws,
        persona: persona.id,
        ...(name !== undefined ? { name } : {}),
        ...(runtime !== undefined ? { runtime } : {}),
        mode,
        ...(repo !== undefined ? { repo } : {}),
        ...(folder !== undefined ? { folder: dir ?? folder } : {}),
        ...(off ? { sandboxOff: true } : {}),
      },
    };
  } catch (e) {
    return no((e as Error).message);
  }
}

function createSandboxOff(
  d: AgentsResolved,
  ws: string,
  persona: string,
  name: string | undefined,
): ReviewLine | null {
  const given = name !== undefined ? checkDisplayName(name) : null;
  const id =
    (given ? namedIdChoice(d.stateDir(), given) : null) ??
    defaultId(d.stateDir(), persona, ws);
  return newAgentSandboxOff(d.agentsConfig(), [id]);
}

export function importSandboxOff(
  d: AgentsResolved,
  persona: string,
): ReviewLine | null {
  return newAgentSandboxOff(d.agentsConfig(), [freeId(d, persona)]);
}

export async function createAgent(
  d: AgentsResolved,
  raw: Record<string, unknown>,
): Promise<
  | { ok: true; id: string; project: string; repo?: string; cwd?: string }
  | { ok: false; error: string; id?: string }
> {
  const c = checkAgentCreate(d, raw);
  if (!c.ok) return c;
  if (c.personOnly && raw.sandboxOff !== true)
    return { ok: false, error: SANDBOX_OFF_SINCE_ASK };
  const a = c.args;
  const s = await startAgent(d, {
    workspace: a.project,
    persona: a.persona,
    permission: a.mode,
    ...(a.name !== undefined ? { name: a.name } : {}),
    ...(a.runtime !== undefined ? { runtime: a.runtime } : {}),
    ...(a.repo !== undefined ? { repo: a.repo } : {}),
    ...(a.folder !== undefined ? { folder: a.folder } : {}),
  });
  if (s.early) {
    const answer = earlyExitAnswer(s.rec.id, s.early, s.warnings);
    return { ...answer, ok: false, error: String(answer.error), id: s.rec.id };
  }
  return {
    ok: true,
    id: s.rec.id,
    project: a.project,
    ...(s.rec.repo ? { repo: s.rec.repo } : {}),
    ...(s.rec.cwd ? { cwd: s.rec.cwd } : {}),
  };
}

export function recordedInProject(
  d: AgentsResolved,
  ws: string,
  dir: string,
): boolean {
  try {
    startFolder(d, ws, dir, dir);
    return true;
  } catch {
    return false;
  }
}

export function workspaceRepoFolders(
  d: AgentsResolved,
  ws: string,
): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (const s of d.workspaceServices(ws)) {
      const repo = s.address.split("/")[0];
      if (!out.has(repo)) out.set(repo, s.path);
    }
  } catch {
    /* empty */
  }
  return out;
}

export function proposeRepo(
  d: AgentsResolved,
  ws: string,
  cwd: string | undefined,
): string | undefined {
  if (!cwd) return undefined;
  const repos = workspaceRepoFolders(d, ws);
  let best: { repo: string; len: number } | undefined;
  for (const [repo, dir] of repos) {
    const rel = path.relative(dir, cwd);
    if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
    if (!best || dir.length > best.len) best = { repo, len: dir.length };
  }
  if (best) return best.repo;
  const parts = new Set(cwd.split(path.sep));
  return [...repos.keys()].find((r) => parts.has(r));
}

export function linkFields(
  d: AgentsResolved,
  ws: string,
  cwd: string,
  asked: string | null | undefined,
  prev: AgentRecord | null | undefined,
): Pick<AgentRecord, "project" | "repo" | "subpath"> {
  const repo =
    asked === null
      ? undefined
      : asked !== undefined
        ? asked
        : prev?.project !== undefined
          ? prev.repo
          : proposeRepo(d, ws, cwd);
  return {
    project: ws,
    ...(repo ? { repo } : {}),
    ...(repo && asked === undefined && prev?.repo === repo && prev.subpath
      ? { subpath: prev.subpath }
      : {}),
  };
}

export function setAgentFolder(
  d: AgentsResolved,
  id: string,
  ws: string | undefined,
  to: { repo?: string; folder?: string },
): AgentRecord {
  const rec = agentRecord(
    d,
    id,
    ws ?? readRecord(d.stateDir(), id)?.workspace ?? "",
  );
  if (!rec.stoppedAt)
    throw refused(
      `agent ${id} is running: stop it first (\`${d.cli} agents stop ${id}\`), then change its folder`,
    );
  const { dir, repo } = folderTarget(d, rec.workspace, to);
  const next: AgentRecord = { ...rec, cwd: dir, project: rec.workspace };
  if (repo) next.repo = repo;
  else delete next.repo;
  delete next.subpath;
  delete next.resumeToken;
  writeRecord(d.stateDir(), next);
  return next;
}

export function folderTarget(
  d: AgentsResolved,
  ws: string,
  to: { repo?: string; folder?: string },
): { dir: string; repo?: string } {
  let dir: string;
  if (to.repo !== undefined) {
    const repos = workspaceRepoFolders(d, ws);
    const r = repos.get(to.repo);
    if (!r)
      throw usage(
        `agents folder: project ${ws} has no repo "${to.repo}" (its repos: ${[...repos.keys()].sort().join(", ") || "none"})`,
        404,
      );
    dir = startFolder(d, ws, r);
  } else dir = startFolder(d, ws, to.folder ?? "");
  const repo = to.repo ?? proposeRepo(d, ws, dir);
  return { dir, ...(repo ? { repo } : {}) };
}

export function agentLine(
  shown: string,
  id: string,
  project: string,
): ReviewLine {
  return shown !== id
    ? rl(`Agent: ${shown} (${id}), project ${project}`, "ap.det.agent.whoId", {
        agent: shown,
        id,
        project,
      })
    : rl(`Agent: ${shown}, project ${project}`, "ap.det.agent.who", {
        agent: shown,
        project,
      });
}
