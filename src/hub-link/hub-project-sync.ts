import { SERVER_SCOPE } from "../shared/agents/server-agent.js";
import { WORKSPACE_NAME_RE } from "../sign-in/agent-actor.js";
import { isCatchAllProject } from "../projects/catch-all-project.js";
import { hubProjectOf } from "./hub-project-link.js";
import type { WorkspacesFile } from "../shared/types/index.js";
import { workspaceDisplayName } from "../projects/workspace-name.js";
import { isRepoName } from "../projects/repo-name.js";
import { hubUrlProblem } from "./hub-url.js";

export const SYNC_MAX_PROJECTS = 500;
export const SYNC_MAX_REPOS = 50;
const ORG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;

export function githubUrlOk(u: unknown): u is string {
  if (typeof u !== "string" || u.length > 2048) return false;
  try {
    const x = new URL(u);
    return (
      x.protocol === "https:" &&
      x.hostname === "github.com" &&
      x.port === "" &&
      !x.username &&
      !x.password
    );
  } catch {
    return false;
  }
}

export interface SyncAgent {
  agent: string;
  name: string;
  handle: string;
  stopped?: true;
}

export interface SyncProject {
  workspace: string;
  name: string;
  repos: string[];
  hub_project: string | null;
  agents: SyncAgent[];
  poc?: string | null;
  catch_all?: true;
}

export function syncAgents(
  records: {
    id: string;
    workspace: string;
    displayName?: string;
    persona?: string;
  }[],
  stopped: ReadonlySet<string> = new Set(),
): Map<string, SyncAgent[]> {
  const out = new Map<string, SyncAgent[]>();
  for (const r of [...records].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!r.workspace || r.workspace === SERVER_SCOPE) continue;
    const name = (r.displayName || r.persona || r.id).slice(0, 200);
    const list = out.get(r.workspace) ?? [];
    list.push({
      agent: r.id,
      name,
      handle: `${r.workspace}/${r.id}`,
      ...(stopped.has(r.id) ? { stopped: true as const } : {}),
    });
    out.set(r.workspace, list);
  }
  return out;
}

export function projectList(
  file: WorkspacesFile,
  reposOf: (ws: string) => string[],
  agentsOf: (ws: string) => SyncAgent[] = () => [],
  pocOf?: (ws: string) => string | undefined,
): SyncProject[] {
  return Object.keys(file.workspaces ?? {})
    .filter((ws) => ws !== SERVER_SCOPE)
    .sort()
    .slice(0, SYNC_MAX_PROJECTS)
    .map((ws) => {
      const cfg = file.workspaces[ws];
      const repos = [
        ...new Set(
          reposOf(ws)
            .map((r) => r.toLowerCase())
            .filter((r) => isRepoName(r)),
        ),
      ].slice(0, SYNC_MAX_REPOS);
      const agents = agentsOf(ws);
      const poc = pocOf?.(ws);
      return {
        workspace: ws,
        name: workspaceDisplayName(ws, cfg).slice(0, 200),
        repos,
        hub_project: hubProjectOf(ws, () => file)?.id ?? null,
        agents,
        ...(pocOf
          ? { poc: agents.some((a) => a.agent === poc) ? poc! : null }
          : {}),
        ...(isCatchAllProject(ws) ? { catch_all: true as const } : {}),
      };
    });
}

export interface Uncovered {
  workspace: string;
  repo: string;
  org: string;
  installUrl?: string;
}

const plain = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[^\x20-\x7e]/g, "").slice(0, max) : "";

export interface MovedTo {
  hub: string;
  hubName: string;
  company: string;
  project: string;
  at: string;
}

export interface MovedProject {
  workspace: string;
  hubProject: string;
  movedTo: MovedTo;
}

export function readMovedTo(v: unknown): MovedTo | null {
  const o = (v ?? {}) as Record<string, unknown>;
  const hub = plain(o.hub, 200).replace(/\/+$/, "");
  const project = plain(o.project, 200);
  if (!hub || hubUrlProblem(hub) || !project) return null;
  return {
    hub,
    hubName: plain(o.hubName, 200).trim(),
    company: plain(o.company, 200),
    project,
    at: plain(o.at, 40),
  };
}

export function readSyncReply(body: unknown): {
  setups: number;
  errors: { workspace: string; error: string }[];
  uncovered: Uncovered[];
  moved: MovedProject[];
} {
  const b = (body ?? {}) as Record<string, unknown>;
  const errors = (Array.isArray(b.errors) ? b.errors : []).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const workspace = plain(o.workspace, 64);
    const error = plain(o.error, 300);
    return workspace && error ? [{ workspace, error }] : [];
  });
  const uncovered = (Array.isArray(b.uncovered) ? b.uncovered : []).flatMap(
    (x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const workspace = plain(o.workspace, 64);
      const repo = plain(o.repo, 201).toLowerCase();
      const org = plain(o.org, 39);
      if (!workspace || !isRepoName(repo) || !ORG_RE.test(org)) return [];
      return [
        {
          workspace,
          repo,
          org,
          ...(githubUrlOk(o.install_url) ? { installUrl: o.install_url } : {}),
        },
      ];
    },
  );
  const setups =
    typeof b.setups === "number" && Number.isInteger(b.setups) && b.setups >= 0
      ? b.setups
      : 0;
  const moved = (Array.isArray(b.moved) ? b.moved : []).flatMap((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const workspace =
      typeof o.workspace === "string" && WORKSPACE_NAME_RE.test(o.workspace)
        ? o.workspace
        : "";
    const hubProject = plain(o.hub_project, 200);
    const movedTo = readMovedTo(o.movedTo);
    return workspace && hubProject && movedTo
      ? [{ workspace, hubProject, movedTo }]
      : [];
  });
  return { setups, errors, uncovered, moved };
}

export type OrgAccess = "all" | "some" | "none" | "error";
export interface OrgCoverage {
  org: string;
  access: OrgAccess;
  covered: number;
  total: number;
  installUrl?: string;
  manageUrl?: string;
  error?: string;
}

const ERROR_MAX = 200;

export function hubErrorReason(v: unknown): string {
  if (typeof v !== "string") return "";
  const line = v
    .split(/[\r\n]/)[0]
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
  if (/[a-z][a-z0-9+.-]*:\/\/|www\./i.test(line)) return "";
  const m = /^Hub couldn't ask GitHub \((.+)\)\.?$/.exec(line);
  return (m ? m[1] : line).trim().slice(0, ERROR_MAX);
}

const count = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0
    ? Math.min(v, 100_000)
    : 0;

export function readCoverage(body: unknown): OrgCoverage[] {
  const b = (body ?? {}) as Record<string, unknown>;
  return (Array.isArray(b.orgs) ? b.orgs : []).flatMap((x): OrgCoverage[] => {
    const o = (x ?? {}) as Record<string, unknown>;
    const org = plain(o.org, 39);
    const access = o.access;
    if (!ORG_RE.test(org)) return [];
    if (access === "error") {
      const error = hubErrorReason(o.error);
      return [
        {
          org,
          access,
          covered: count(o.covered),
          total: count(o.total),
          ...(error ? { error } : {}),
        },
      ];
    }
    if (access !== "all" && access !== "some" && access !== "none") return [];
    return [
      {
        org,
        access,
        covered: count(o.covered),
        total: count(o.total),
        ...(githubUrlOk(o.install_url) ? { installUrl: o.install_url } : {}),
        ...(githubUrlOk(o.manage_url) ? { manageUrl: o.manage_url } : {}),
      },
    ];
  });
}

export function withDenSpelling(
  uncovered: Uncovered[],
  own: string[],
): Uncovered[] {
  const byKey = new Map<string, string>();
  for (const r of own) if (typeof r === "string") byKey.set(r.toLowerCase(), r);
  return uncovered.map((u) => {
    const r = byKey.get(u.repo.toLowerCase());
    if (!r) return u;
    const owner = r.split("/")[0];
    return {
      ...u,
      repo: r,
      org: owner.toLowerCase() === u.org.toLowerCase() ? owner : u.org,
    };
  });
}

export interface SyncResult {
  at: string;
  ok: boolean;
  setups: number;
  errors: { workspace: string; error: string }[];
  uncovered: Uncovered[];
  moved?: MovedProject[];
  problem?: string;
}

export interface ProjectSyncDeps {
  list: () => SyncProject[];
  prepare?: () => Promise<void>;
  send: (projects: SyncProject[]) => Promise<Record<string, unknown> | null>;
  spelling?: (ws: string) => string[];
  moved?: (m: MovedProject[]) => void;
  now?: () => Date;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  debounceMs?: number;
  firstRetryMs?: number;
  maxRetryMs?: number;
}

export class ProjectSync {
  private timer: unknown = null;
  private sending = false;
  private again = false;
  private failures = 0;
  private backoff = false;
  private sentKey: string | null = null;
  private refusedKey: string | null = null;
  private result: SyncResult | null = null;

  constructor(private readonly deps: ProjectSyncDeps) {}

  last(): SyncResult | null {
    return this.result;
  }

  uncoveredFor(ws: string): Uncovered[] {
    const mine = (this.result?.uncovered ?? []).filter(
      (u) => u.workspace === ws,
    );
    if (!mine.length || !this.deps.spelling) return mine;
    let own: string[];
    try {
      own = this.deps.spelling(ws);
    } catch {
      return mine;
    }
    return withDenSpelling(mine, own);
  }

  request(): void {
    this.sentKey = null;
    this.refusedKey = null;
    this.schedule(this.deps.debounceMs ?? 1500);
  }

  async now(): Promise<SyncResult | null> {
    this.stop();
    this.sentKey = null;
    this.refusedKey = null;
    await this.run();
    return this.result;
  }

  async tick(): Promise<void> {
    await this.deps.prepare?.().catch(() => undefined);
    this.check();
  }

  check(): void {
    if (this.backoff) return;
    const key = JSON.stringify(this.safeList());
    if (key === this.sentKey || key === this.refusedKey) return;
    this.schedule(this.deps.debounceMs ?? 1500);
  }

  stop(): void {
    this.backoff = false;
    if (this.timer !== null)
      (this.deps.clearTimer ?? clearTimeout)(this.timer as never);
    this.timer = null;
  }

  private safeList(): SyncProject[] {
    try {
      return this.deps.list();
    } catch {
      return [];
    }
  }

  private schedule(ms: number, backoff = false): void {
    this.stop();
    this.backoff = backoff;
    this.timer = (this.deps.setTimer ?? ((f, m) => setTimeout(f, m).unref()))(
      () => {
        this.timer = null;
        this.backoff = false;
        void this.run();
      },
      ms,
    );
  }

  async run(): Promise<void> {
    if (this.sending) {
      this.again = true;
      return;
    }
    this.sending = true;
    const now = () => (this.deps.now ?? (() => new Date()))().toISOString();
    if (this.deps.prepare) await this.deps.prepare().catch(() => undefined);
    const list = this.safeList();
    const key = JSON.stringify(list);
    try {
      const body = await this.deps.send(list);
      this.failures = 0;
      if (body) {
        this.sentKey = key;
        this.result = { at: now(), ok: true, ...readSyncReply(body) };
        const sent = new Set(list.map((p) => p.workspace));
        const moved = (this.result.moved ?? []).filter((m) =>
          sent.has(m.workspace),
        );
        if (moved.length && this.deps.moved)
          try {
            this.deps.moved(moved);
          } catch {
            return;
          }
      }
    } catch (e) {
      const refused = (e as { kind?: string })?.kind === "refused";
      const problem = String((e as Error)?.message ?? e).slice(0, 300);
      this.result = {
        at: now(),
        ok: false,
        setups: 0,
        errors: [],
        uncovered: this.result?.uncovered ?? [],
        problem,
      };
      if (refused) this.refusedKey = key;
      else {
        this.failures++;
        const first = this.deps.firstRetryMs ?? 5000;
        const max = this.deps.maxRetryMs ?? 5 * 60_000;
        this.schedule(Math.min(max, first * 2 ** (this.failures - 1)), true);
      }
    } finally {
      this.sending = false;
      if (this.again) {
        this.again = false;
        this.check();
      }
    }
  }
}
