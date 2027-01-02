import { line, reviewLines, type ReviewLine } from "./review-lines.js";
import { heldOpAction as op, type HeldOp } from "./held-op.js";
import type { HubAllowDeps } from "./held-op.js";
import * as host from "./host-held-actions.js";
import { stableNotOlder, UPDATE_SPEC_RE } from "../updates/den-update.js";
import {
  projectAsksForLatest,
  SELF_UPDATES_NOTE,
} from "../updates/self-update.js";
import { projectCapValueError } from "../shared/agents/project-cap.js";
import { isPersonal } from "../shared/agents/sandbox-rollout.js";
import {
  cloneTarget,
  runClone,
  type GitRunner,
} from "../projects/repo-clone.js";
import {
  isServerScope,
  SERVER_AGENT_ID,
} from "../shared/agents/server-agent.js";
import { readPolicySetting, type PolicySetting } from "./approval-policy.js";
import { workspaceSlug } from "../projects/workspace-name.js";
import { createHash } from "crypto";
import * as path from "path";
import { checkOnboardPath, type PathRules } from "../projects/onboard-reads.js";
import {
  repoAdd,
  type ManifestValidator,
  type RepoAddResult,
} from "../projects/repo-command.js";
import type {
  HeldAction,
  HeldActions,
  HeldAsker,
  HeldCheck,
} from "./approval-routes.js";
import type { AskedBy } from "./approvals.js";
import { pullOnRestart } from "../updates/team-settings.js";
import type {
  AgentCreateCheck,
  PersonaHeldCheck,
} from "../agents/agent-ops.js";
import { isRepoName } from "../projects/repo-name.js";

export interface TryResult {
  ok: boolean;
  exitCode: number | null;
  ready: boolean;
  lines: string[];
}

export interface HeldActionDeps extends host.HostHeldDeps, HubAllowDeps {
  rules: () => PathRules;
  validate: ManifestValidator;
  workspaceCreateRefusal: (name: string | undefined) => string | null;
  resolveWorkspace?: (input: string) => string;
  createWorkspace: (name: string) => string;
  activateWorkspace: (name: string) => void;
  workspaceActive: (name: string) => boolean;
  workspaceExists: (name: string) => boolean;
  defaultWorkspace: () => string;
  serviceTarget: (
    service: string,
    workspace?: string,
  ) =>
    | { ok: true; address: string; command?: string }
    | { ok: false; error: string };
  tryService: (address: string, workspace?: string) => Promise<TryResult>;
  restartDen?: (
    reason: string,
    asked?: AskedBy,
  ) => Promise<{ ok: boolean; restarting?: boolean; error?: string }>;
  updateDen?: (
    version: string,
    reason: string,
    asked?: AskedBy,
    o?: { stableNotOlder: true },
  ) => Promise<{
    ok: boolean;
    restarting?: boolean;
    error?: string;
    needsPerson?: true;
  }>;
  installPersonal?: () => boolean;
  denVersion?: () => string | null;
  selfUpdates?: () => boolean;
  holdForPerson?: (action: string, card: HeldCheck, agent?: string) => void;
  agentCreate?: {
    check: (args: Record<string, unknown>, who?: HeldAsker) => AgentCreateCheck;
    run: (args: Record<string, unknown>) => Promise<unknown>;
  };
  projectMode?: HeldOp;
  hubAddress?: HeldOp;
  hubCreate?: HeldOp;
  hubLink?: HeldAction;
  hubOrigin?: () => string | null;
  stateFolderOwn?: HeldAction;
  agentFolder?: HeldOp;
  projectMcp?: HeldOp;
  projectMcpRemove?: HeldOp;
  projectMcpUpdate?: HeldOp;
  eventFeedAdd?: HeldOp;
  eventFeedRemove?: HeldOp;
  agentMode?: HeldOp;
  personaCopyAll?: HeldOp;
  agentSandbox?: HeldOp;
  agentRead?: HeldOp;
  settingChange?: HeldOp;
  gateSettings?: HeldOp;
  appKeys?: { create: HeldOp; revoke: HeldOp };
  verifyRun?: HeldOp;
  gateRunnerToken?: HeldOp;
  gateBoxSet?: HeldOp;
  gateBoxRemove?: HeldOp;
  webUrlSet?: HeldAction;
  gateRunnerEntry?: HeldOp;
  agentImport?: (args: {
    project: string;
    session: string;
    persona: string;
    runtime?: string;
    sandboxOff?: boolean;
  }) => Promise<unknown>;
  agentImportSandbox?: (persona: string) => ReviewLine | null;
  projectCap?: {
    read: (project: string) => { own: number | null; install: number };
    write: (project: string, max: number | null) => void;
  };
  approvalPolicy?: {
    read: (project?: string) => Record<string, unknown> | undefined;
    write: (
      project: string | undefined,
      setting: Record<string, unknown> | undefined,
    ) => void;
  };
  prClose?: (args: {
    repo: string;
    pr: number;
    comment: string;
  }) => Promise<unknown>;
  report?: HeldAction;
  testPersonSetup?: HeldAction;
  pinCommit?: HeldOp;
  envHoldOn?: HeldOp;
  envAllowKeep?: HeldOp;
  sandboxOn?: HeldOp;
  reposRoot?: () => string;
  gitRun?: GitRunner;
  personas?: {
    checkCreate: (
      args: Record<string, unknown>,
      who?: HeldAsker,
    ) => PersonaHeldCheck;
    create: (args: Record<string, unknown>) => Promise<unknown>;
    checkUpdate: (
      args: Record<string, unknown>,
      who?: HeldAsker,
    ) => PersonaHeldCheck;
    update: (args: Record<string, unknown>) => Promise<unknown>;
  };
}

export const CRITICAL_HELD_ACTIONS: ReadonlySet<string> = new Set([
  "verify_run",
  "embed_key_create",
  "embed_key_revoke",
  "gate_runner_token_create",
  "gate_box_set",
  "gate_box_remove",
  ...host.HOST_HELD_ACTIONS,
  "den_env_hold_on",
  "den_env_allow_keep",
  "test_person_setup",
  "web_url_set",
  "gate_runner_entry_set",
  "state_folder_own",
]);

export type { HeldOp };

export const RESTART_REASON_MAX = 300;

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function shown(p: string, home: string): string {
  const rel = path.relative(home, p);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel)
    ? `~/${rel}`
    : rel === ""
      ? "~"
      : p;
}

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SESSION_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function commit(v: unknown): boolean {
  return typeof v === "string" && /^[0-9a-f]{40}$/.test(v);
}

function pullLines(pull: boolean) {
  return pull
    ? [
        line(
          "Den first takes the distribution's newest settings (fast-forward only).",
          "ap.det.den_restart.pull",
        ),
      ]
    : [];
}

function draftError(r: RepoAddResult): string {
  return [
    r.error ?? "repo add can't add it",
    r.ask ? `Ask the person: ${r.ask}` : "",
    r.choices?.length ? `Choices: ${r.choices.join(" | ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

const CARRY_ON =
  "Agents and terminals carry on where they were; open pages reconnect.";

function originOf(url: string | null): string {
  if (!url) return "";
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

export function heldActions(d: HeldActionDeps): HeldActions {
  const wsArg = (v: unknown): string | undefined => {
    const given = str(v);
    if (given === undefined) return undefined;
    const k = d.resolveWorkspace?.(given) ?? given;
    return NAME_RE.test(k) ? k : (workspaceSlug(k) ?? k);
  };
  const workspaceCreate: HeldAction = {
    check(a): HeldCheck {
      const name = str(a.name);
      const refusal = d.workspaceCreateRefusal(name);
      if (refusal || !name)
        return { ok: false, error: refusal ?? "name required" };
      return {
        ok: true,
        args: { name },
        summary: `create the project "${name}"`,
        params: { name },
        ...reviewLines([
          line(
            `A new, empty project named "${name}", made active so its services can start.`,
            "ap.det.workspace_create.new",
            { name },
          ),
        ]),
      };
    },
    async run(a) {
      const name = String(a.name);
      const slug = d.createWorkspace(name);
      d.activateWorkspace(slug);
      return { ok: true, name, slug, active: true };
    },
  };

  const repoAddHeld: HeldAction = {
    check(a): HeldCheck {
      const rules = d.rules();
      const where = checkOnboardPath(str(a.path), rules);
      if (!where.ok) return { ok: false, error: where.error };
      const workspace = str(a.workspace);
      const opts = {
        name: str(a.name),
        run: str(a.run),
        down: str(a.down),
        health: str(a.health),
      };
      const noRun = a.no_run === true;
      const draft = repoAdd(
        {
          spec: where.dir,
          sidecar: false,
          json: true,
          dryRun: true,
          workspace,
          ...opts,
          ...(noRun ? { noRun } : {}),
        },
        d.validate,
        where.dir,
      );
      if (!draft.ok) return { ok: false, error: draftError(draft) };
      const ws =
        workspace !== undefined
          ? (wsArg(workspace) ?? workspace)
          : (draft.workspace ?? d.defaultWorkspace());
      const isNew = !d.workspaceExists(ws);
      const folder = shown(where.dir, rules.home);
      const details = [
        `Folder: ${folder} (your checkout; Den never changes the repo).`,
        `Project: ${ws}${isNew ? " (new)" : ""}.`,
        draft.manifest?.source === "repo"
          ? `Manifest: the repo's own (${path.basename(draft.manifest.file)}).`
          : `Manifest: a side-car Den writes in this distribution's manifests/ folder${draft.manifest?.file ? ` (${path.basename(draft.manifest.file)})` : ""}:`,
        ...(draft.draft
          ? draft.draft
              .replace(/\n$/, "")
              .split("\n")
              .map((l) => `  ${l}`)
          : []),
        draft.services?.length
          ? `Services: ${draft.services.join(", ")}.`
          : "Services: none. It runs nothing: nothing starts or is checked; agents can work in it.",
      ];
      return {
        ok: true,
        args: {
          path: where.dir,
          ...(workspace ? { workspace } : {}),
          ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v)),
          ...(noRun ? { no_run: true } : {}),
        },
        summary: `add the repo at ${folder} to project "${ws}"${isNew ? " (new)" : ""}`,
        params: {
          path: folder,
          workspace: ws,
          ...(isNew ? { isNew: "1" } : {}),
        },
        details,
      };
    },
    async run(a) {
      const dir = String(a.path);
      return repoAdd(
        {
          spec: dir,
          sidecar: false,
          json: true,
          workspace: str(a.workspace),
          name: str(a.name),
          run: str(a.run),
          ...(a.no_run === true ? { noRun: true } : {}),
          down: str(a.down),
          health: str(a.health),
        },
        d.validate,
        dir,
      );
    },
  };

  const serviceTry: HeldAction = {
    check(a, _who, o): HeldCheck {
      const service = str(a.service);
      if (!service)
        return { ok: false, error: "give service: <repo> or <repo>/<service>" };
      const workspace = wsArg(a.workspace);
      if (workspace !== undefined && !NAME_RE.test(workspace))
        return {
          ok: false,
          error: `project "${str(a.workspace)}" needs at least one letter or digit`,
        };
      if (workspace !== undefined && !d.workspaceExists(workspace))
        return { ok: false, error: `there is no project "${workspace}"` };
      const t = d.serviceTarget(service, workspace);
      if (!t.ok) return { ok: false, error: t.error };
      const up = createHash("sha256")
        .update(`${t.address}\n${t.command ?? ""}`)
        .digest("hex")
        .slice(0, 32);
      if (o?.again && a.up === undefined)
        return {
          ok: false,
          error: `this request for ${t.address} doesn't say which "up" command it was asked for, so the Allow is not for one: ask again`,
        };
      if (a.up !== undefined && a.up !== up)
        return {
          ok: false,
          error: `the "up" command of ${t.address} changed after this was asked, so the Allow is not for it: ask again`,
        };
      const activates =
        workspace !== undefined && !d.workspaceActive(workspace);
      return {
        ok: true,
        args: {
          service: t.address,
          ...(workspace ? { workspace } : {}),
          up,
        },
        summary: `start ${t.address}${workspace ? ` in project "${workspace}"` : ""}${activates ? ` (this activates ${workspace})` : ""}`,
        params: {
          service: t.address,
          ...(workspace ? { workspace } : {}),
          ...(activates ? { activates: "1" } : {}),
        },
        ...reviewLines([
          ...(activates
            ? [
                line(
                  `Activates the project "${workspace}" first, so it can run.`,
                  "ap.det.service_try.activates",
                  { project: workspace! },
                ),
              ]
            : []),
          line(
            `Runs the service's local "up", as the Services page's Start does.`,
            "ap.det.service_try.up",
          ),
          ...(t.command
            ? [
                line(`Command: ${t.command}`, "ap.det.service_try.command", {
                  command: t.command,
                }),
              ]
            : []),
          line(
            `Den reports the exit code and the last lines of its output.`,
            "ap.det.service_try.reports",
          ),
        ]),
      };
    },
    async run(a) {
      const workspace = wsArg(a.workspace);
      if (workspace && !d.workspaceActive(workspace))
        d.activateWorkspace(workspace);
      return d.tryService(String(a.service), workspace);
    },
  };

  const denRestart: HeldAction = {
    check(a): HeldCheck {
      const reason = str(a.reason)?.replace(/\s+/g, " ");
      if (!reason) return { ok: false, error: "give reason (one line: why)" };
      if (reason.length > RESTART_REASON_MAX)
        return {
          ok: false,
          error: `reason is at most ${RESTART_REASON_MAX} characters`,
        };
      if (!d.restartDen)
        return { ok: false, error: "this Den can't restart itself" };
      return {
        ok: true,
        args: { reason, ...(commit(a.pull) ? { pull: a.pull } : {}) },
        summary: `restart Den (${reason})`,
        params: { reason },
        ...reviewLines([
          ...pullLines(commit(a.pull)),
          line(
            "Den stops and starts again at the same address, on the version installed now.",
            "ap.det.den_restart.restart",
          ),
          line(CARRY_ON, "ap.det.den.carryOn"),
          line(
            "The agent that asked is told when Den is back.",
            "ap.det.den_restart.told",
          ),
        ]),
      };
    },
    async run(a, asked) {
      const why = commit(a.pull) ? await pullOnRestart(String(a.pull)) : null;
      if (why) return { ok: false, error: why };
      return d.restartDen!(String(a.reason), asked);
    },
  };

  const denUpdate: HeldAction = {
    check(a, who): HeldCheck {
      const reason = str(a.reason)?.replace(/\s+/g, " ");
      if (!reason) return { ok: false, error: "give reason (one line: why)" };
      if (reason.length > RESTART_REASON_MAX)
        return {
          ok: false,
          error: `reason is at most ${RESTART_REASON_MAX} characters`,
        };
      const version = str(a.version) ?? "latest";
      if (!UPDATE_SPEC_RE.test(version))
        return { ok: false, error: "version: latest, or one like 0.4.44" };
      if (!d.updateDen)
        return { ok: false, error: "this Den can't update itself" };
      const personOnly =
        isPersonal(d.installPersonal) &&
        !(
          who?.agent === SERVER_AGENT_ID &&
          isServerScope(who.project) &&
          (version === "latest" ||
            stableNotOlder(version, d.denVersion?.() ?? null))
        );
      return {
        ok: true,
        ...(personOnly ? { personOnly: true as const } : {}),
        ...(projectAsksForLatest(version, who) && d.selfUpdates?.()
          ? {
              answered: {
                ok: true,
                selfUpdates: true,
                note: SELF_UPDATES_NOTE,
              },
            }
          : {}),
        args: { version, reason },
        summary: `update Den to ${version} (${reason})`,
        params: { version, reason },
        ...reviewLines([
          version === "latest"
            ? line(
                "Den gets the latest version from npm for this distribution, checks it with doctor, and restarts on it.",
                "ap.det.den_update.latest",
              )
            : line(
                `Den gets version ${version} from npm for this distribution, checks it with doctor, and restarts on it.`,
                "ap.det.den_update.version",
                { version },
              ),
          line(
            "If the new version isn't up in time, Den rolls back by itself to the version it runs now, and says why.",
            "ap.det.den_update.rollback",
          ),
          line(CARRY_ON, "ap.det.den.carryOn"),
        ]),
      };
    },
    async run(a, asked) {
      const routine =
        !!asked?.decidedBy?.startsWith("auto:") &&
        isPersonal(d.installPersonal);
      const r = routine
        ? await d.updateDen!(String(a.version), String(a.reason), asked, {
            stableNotOlder: true,
          })
        : await d.updateDen!(String(a.version), String(a.reason), asked);
      if (!r.needsPerson) return r;
      const c = await denUpdate.check(a, {});
      if (c.ok && d.holdForPerson) {
        d.holdForPerson("den_update", { ...c, personOnly: true }, asked?.agent);
        return { ok: true, held: true, note: r.error };
      }
      return r;
    },
  };

  const agentCreate: HeldAction = {
    check(a, who): HeldCheck {
      if (!d.agentCreate)
        return { ok: false, error: "this Den can't start agents here" };
      const c = d.agentCreate.check(a, who);
      return c.ok ? { ...c, args: { ...c.args } } : c;
    },
    async run(a) {
      return d.agentCreate!.run(a);
    },
  };

  const noPersonas = {
    ok: false as const,
    error: "this Den can't change personas here",
  };
  const personaCreate: HeldAction = {
    check: (a, who): HeldCheck =>
      d.personas ? d.personas.checkCreate(a, who) : noPersonas,
    run: (a) => d.personas!.create(a),
  };
  const personaUpdate: HeldAction = {
    check: (a, who): HeldCheck =>
      d.personas ? d.personas.checkUpdate(a, who) : noPersonas,
    run: (a) => d.personas!.update(a),
  };

  const projectMode = op(
    d.projectMode,
    "this Den can't set a project's mode here",
  );
  const projectMcp = op(
    d.projectMcp,
    "this Den can't add a project's MCP servers here",
  );
  const projectMcpRemove = op(
    d.projectMcpRemove,
    "this Den can't remove a project's MCP servers here",
  );
  const projectMcpUpdate = op(
    d.projectMcpUpdate,
    "this Den can't change a project's MCP servers here",
  );
  const hubConnect = op(d.hubAddress, "this Den can't set Hub's address here");
  const hubCreate = op(d.hubCreate, "this Den can't ask Hub for projects here");
  const hubAllow = op(d.hubPersonaAllow, "this Den can't allow this here");
  const copyAll = op(d.personaCopyAll, "this Den can't copy personas here");
  const hubLink: HeldAction = {
    check: (a, who) =>
      d.hubLink
        ? d.hubLink.check(a, who)
        : { ok: false, error: "this Den can't link projects to Hub here" },
    run: (a, asked) => d.hubLink!.run(a, asked),
  };
  const hubBound = (h: HeldAction): HeldAction => {
    const current = d.hubOrigin;
    if (!current) return h;
    const without = (a: Record<string, unknown>) => {
      const rest = { ...a };
      delete rest.hubOrigin;
      return rest;
    };
    return {
      async check(a, who, o) {
        const at = originOf(current());
        if (o?.again && typeof a.hubOrigin === "string" && a.hubOrigin !== at)
          return {
            ok: false,
            error: `asked while this install was on another Hub (${a.hubOrigin || "none"}); it is on ${at || "no Hub"} now, so nothing was done: ask again`,
          };
        const c = await h.check(without(a), who, o);
        return c.ok ? { ...c, args: { ...c.args, hubOrigin: at } } : c;
      },
      run: (a, asked) => h.run(without(a), asked),
    };
  };
  const agentFolder = op(d.agentFolder, "this Den can't move agents here");
  const agentMode = op(
    d.agentMode,
    "this Den can't change an agent's mode here",
  );
  const agentSandbox = op(
    d.agentSandbox,
    "this Den can't change an agent's sandbox here",
  );
  const agentRead = op(d.agentRead, "this Den can't widen agent reads");
  const settingChange = op(
    d.settingChange,
    "this Den can't change its settings here",
  );
  const eventFeedAdd = op(
    d.eventFeedAdd,
    "this Den can't add a project's event feeds here",
  );
  const eventFeedRemove = op(
    d.eventFeedRemove,
    "this Den can't remove a project's event feeds here",
  );
  const gateSettings = op(
    d.gateSettings,
    "this Den can't change its gate settings here",
  );
  const verifyRun = op(d.verifyRun, "this Den can't run Verify here");
  const appKeyCreate = op(
    d.appKeys?.create,
    "this Den can't make app keys here",
  );
  const appKeyRevoke = op(
    d.appKeys?.revoke,
    "this Den can't revoke app keys here",
  );
  const pinCommit = op(d.pinCommit, "this Den can't commit its pin here");
  const envHoldOn = op(
    d.envHoldOn,
    "this Den can't hold variables back from agents here",
  );
  const envAllowKeep = op(
    d.envAllowKeep,
    "this Den can't change which variables agents keep here",
  );
  const sandboxOn = op(
    d.sandboxOn,
    "this Den can't turn the agent sandbox on here",
  );
  const gateRunnerToken = op(
    d.gateRunnerToken,
    "this Den can't make gate runner tokens here",
  );
  const gateBoxSet = op(d.gateBoxSet, "this Den can't set test boxes here");
  const gateBoxRemove = op(
    d.gateBoxRemove,
    "this Den can't remove test boxes here",
  );
  const gateRunnerEntry = op(
    d.gateRunnerEntry,
    "this Den can't set CI runner entries here",
  );
  const repoClone: HeldAction = {
    check(a, who): HeldCheck {
      if (!d.reposRoot)
        return { ok: false, error: "this Den can't clone repos here" };
      if (who?.project && !isServerScope(who.project))
        return {
          ok: false,
          error: `the repos folder is shared by every project: Den's own agent or a person asks to clone into it, not ${who.agent ?? "a project's agent"}`,
        };
      const t = cloneTarget(
        {
          source: str(a.source) ?? "",
          name: str(a.name),
          branch: str(a.branch),
        },
        d.reposRoot(),
      );
      if (!t.ok) return t;
      return {
        ok: true,
        args: {
          source: str(a.source)!,
          ...(str(a.name) ? { name: str(a.name) } : {}),
          ...(t.branch ? { branch: t.branch } : {}),
        },
        summary: `clone ${t.shown} into ${t.dest}`,
        params: { source: t.shown, path: t.dest },
        ...reviewLines([
          t.branch
            ? line(
                `From: ${t.shown}, branch ${t.branch}.`,
                "ap.det.repo_clone.fromBranch",
                { source: t.shown, branch: t.branch },
              )
            : line(
                `From: ${t.shown}, its default branch.`,
                "ap.det.repo_clone.from",
                { source: t.shown },
              ),
          t.gh
            ? line(
                "With your gh login (a GitHub repo).",
                "ap.det.repo_clone.gh",
              )
            : line(
                "With git and your own credentials (not gh: it isn't GitHub).",
                "ap.det.repo_clone.git",
              ),
          line(
            `Into: ${t.dest} (a new folder; nothing there changes).`,
            "ap.det.repo_clone.into",
            { path: t.dest },
          ),
          line(
            "Then the agent drafts its manifest (manifest_draft) and asks to add it (repo_add): each asks you again.",
            "ap.det.repo_clone.then",
          ),
        ]),
      };
    },
    async run(a) {
      const t = cloneTarget(
        {
          source: String(a.source),
          name: str(a.name),
          branch: str(a.branch),
        },
        d.reposRoot!(),
      );
      if (!t.ok) return t;
      const out = await runClone(t, d.gitRun);
      return out.ok
        ? {
            ...out,
            next: `Cloned. Draft its manifest with manifest_draft { path: "${out.path}" }, then ask to add it with repo_add.`,
          }
        : out;
    },
  };

  const agentImport: HeldAction = {
    check(a, who): HeldCheck {
      if (!d.agentImport)
        return {
          ok: false,
          error: "this Den can't bring in conversations here",
        };
      const project = wsArg(a.project ?? a.workspace) ?? who?.project;
      if (!project || !NAME_RE.test(project))
        return { ok: false, error: "name the project" };
      if (
        who?.project &&
        !isServerScope(who.project) &&
        project !== who.project
      )
        return {
          ok: false,
          error: `a project's agent brings conversations into its own project (${who.project}), not ${project}`,
        };
      if (!d.workspaceExists(project))
        return { ok: false, error: `there is no project "${project}"` };
      const session = str(a.session);
      if (!session || !SESSION_RE.test(session))
        return { ok: false, error: "`session` must be a conversation id" };
      const persona = str(a.persona);
      if (!persona || !NAME_RE.test(persona))
        return { ok: false, error: "name the persona to run it as" };
      const runtime = str(a.runtime);
      if (runtime !== undefined && !NAME_RE.test(runtime))
        return { ok: false, error: "runtime must be a runtime id" };
      const off = d.agentImportSandbox?.(persona) ?? null;
      return {
        ok: true,
        ...(off ? { personOnly: true } : {}),
        args: {
          project,
          session,
          persona,
          ...(runtime ? { runtime } : {}),
          ...(off ? { sandboxOff: true } : {}),
        },
        summary: `bring in conversation ${session} as a ${persona} agent of project "${project}"`,
        params: { session, persona, project },
        ...reviewLines([
          runtime
            ? line(
                `Project: ${project}. Persona: ${persona}. Runtime: ${runtime}.`,
                "ap.det.agent_import.whatRuntime",
                { project, persona, runtime },
              )
            : line(
                `Project: ${project}. Persona: ${persona}.`,
                "ap.det.agent_import.what",
                { project, persona },
              ),
          line(
            "The conversation goes on as a Den agent, in the folder it ran in, under Den's token, hooks and guards.",
            "ap.det.agent_import.goesOn",
          ),
          line(
            "Refused if it is still open in another terminal, or an agent already continues it.",
            "ap.det.agent_import.refused",
          ),
          ...(off ? [off] : []),
        ]),
      };
    },
    async run(a) {
      return d.agentImport!({
        project: String(a.project),
        session: String(a.session),
        persona: String(a.persona),
        ...(str(a.runtime) ? { runtime: str(a.runtime) } : {}),
        ...(a.sandboxOff === true ? { sandboxOff: true } : {}),
      });
    },
  };

  const projectAgentCap: HeldAction = {
    check(a, who): HeldCheck {
      if (!d.projectCap)
        return {
          ok: false,
          error: "this Den can't set a project's agent cap here",
        };
      const project = wsArg(a.project);
      if (!project || !NAME_RE.test(project) || !d.workspaceExists(project))
        return { ok: false, error: `there is no project "${project ?? ""}"` };
      if (
        who?.project &&
        !isServerScope(who.project) &&
        project !== who.project
      )
        return {
          ok: false,
          error: `a project's agent asks about its own project (${who.project}), not ${project}`,
        };
      const max = a.max === 0 ? null : a.max;
      const { own, install } = d.projectCap.read(project);
      const bad = projectCapValueError(project, max, install);
      if (bad) return { ok: false, error: bad };
      if ((max ?? null) === own)
        return {
          ok: false,
          error: `project ${project}'s agent cap is already ${own ?? "the install's"}`,
        };
      const shown = (v: number | null) =>
        v !== null
          ? String(v)
          : install > 0
            ? `${install} (the install's)`
            : "no limit";
      const from = shown(own);
      const to = shown((max as number | null) ?? null);
      const room = (v: number | null) =>
        v ?? (install > 0 ? install : Infinity);
      const raises = room((max as number | null) ?? null) > room(own);
      return {
        ok: true,
        args: { project, max: max ?? null },
        summary: `set project ${project}'s agent cap: ${from} → ${to}`,
        params: { project, from, to },
        ...reviewLines([
          line(`Project: ${project}`, "ap.pm.project", { project }),
          line(`Now: ${from}`, "ap.det.project_agent_cap.now", { v: from }),
          line(`Then: ${to}`, "ap.det.project_agent_cap.then", { v: to }),
        ]),
        ...(raises ? { personOnly: true } : {}),
      };
    },
    async run(a) {
      const project = str(a.project)!;
      const max = typeof a.max === "number" ? a.max : null;
      d.projectCap!.write(project, max);
      return { ok: true, project, max };
    },
  };

  const approvalPolicy: HeldAction = {
    check(a, who): HeldCheck {
      if (!d.approvalPolicy)
        return {
          ok: false,
          error: "this Den can't change the approval policy here",
        };
      const project = wsArg(a.project);
      if (project !== undefined) {
        if (!NAME_RE.test(project) || !d.workspaceExists(project))
          return { ok: false, error: `there is no project "${project}"` };
        if (
          who?.project &&
          !isServerScope(who.project) &&
          project !== who.project
        )
          return {
            ok: false,
            error: `a project's agent asks about its own project (${who.project}), not ${project}`,
          };
      } else if (who?.project && !isServerScope(who.project))
        return {
          ok: false,
          error:
            "the install's policy is every project's: Den's own agent or a person asks to change it; name your project to change its own",
        };
      const raw = a.approvals;
      if (raw !== null && (typeof raw !== "object" || Array.isArray(raw)))
        return {
          ok: false,
          error:
            "approvals: { policy, writes, watch, critical }, or null to clear it",
        };
      let next: PolicySetting | undefined;
      try {
        next =
          raw === null
            ? undefined
            : readPolicySetting(
                raw,
                project ? `${project}.approvals` : "approvals",
              );
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      const where = project ? `project ${project}'s` : "the install's";
      const shown = next ? JSON.stringify(next) : "none";
      let now = "none";
      try {
        const cur = d.approvalPolicy.read(project);
        if (cur) now = JSON.stringify(cur);
      } catch {
        /* empty */
      }
      return {
        ok: true,
        args: {
          ...(project ? { project } : {}),
          approvals: next ? { ...next } : null,
        },
        summary: `change ${where} approval policy to ${shown}`,
        params: project
          ? { inProject: "1", where: project, to: shown }
          : { to: shown },
        ...reviewLines([
          now === "none"
            ? line("Now: none.", "ap.det.approval_policy.nowNone")
            : line(`Now: ${now}.`, "ap.det.approval_policy.now", { v: now }),
          next
            ? line(`Then: ${shown}.`, "ap.det.approval_policy.then", {
                v: shown,
              })
            : line("Then: none.", "ap.det.approval_policy.thenNone"),
          line(
            "Only a person changes the approval policy without an Allow: an agent always asks.",
            "ap.det.approval_policy.person",
          ),
        ]),
        personOnly: true,
      };
    },
    async run(a) {
      const project = str(a.project);
      const next =
        a.approvals && typeof a.approvals === "object"
          ? (a.approvals as Record<string, unknown>)
          : undefined;
      d.approvalPolicy!.write(project, next);
      return {
        ok: true,
        ...(project ? { project } : {}),
        approvals: next ?? null,
      };
    },
  };

  const prClose: HeldAction = {
    check(a, who): HeldCheck {
      if (!d.prClose)
        return { ok: false, error: "this Den can't close pull requests here" };
      const project = wsArg(a.project) ?? who?.project;
      if (project !== undefined) {
        if (!NAME_RE.test(project) || !d.workspaceExists(project))
          return { ok: false, error: `there is no project "${project}"` };
        if (
          who?.project &&
          !isServerScope(who.project) &&
          project !== who.project
        )
          return {
            ok: false,
            error: `a project's agent closes pull requests for its own project (${who.project}), not ${project}`,
          };
      }
      const repo = str(a.repo);
      if (!isRepoName(repo))
        return { ok: false, error: "repo: a GitHub repo, owner/name" };
      const pr =
        typeof a.pr === "number"
          ? a.pr
          : typeof a.pr === "string" && /^\d+$/.test(a.pr.trim())
            ? Number(a.pr.trim())
            : NaN;
      if (!Number.isSafeInteger(pr) || pr < 1)
        return { ok: false, error: "pr: the pull request number" };
      const comment = str(a.comment);
      if (!comment)
        return {
          ok: false,
          error:
            "comment: why it closes, posted on the pull request (the Hub note: stale, or superseded by which)",
        };
      const prNo = String(pr);
      return {
        ok: true,
        args: { ...(project ? { project } : {}), repo, pr, comment },
        summary: `close pull request ${pr} on ${repo}: ${comment}`,
        params: { repo, pr: String(pr), comment },
        ...reviewLines([
          line(
            `Repo: ${repo}. Pull request: ${prNo}.`,
            "ap.det.pr_close.what",
            {
              repo,
              pr: prNo,
            },
          ),
          line(
            `Den closes it with this comment: ${comment}`,
            "ap.det.pr_close.comment",
            { comment },
          ),
          line(
            "Nothing is merged and no branch is deleted.",
            "ap.det.pr_close.nothing",
          ),
        ]),
      };
    },
    async run(a) {
      return d.prClose!({
        repo: String(a.repo),
        pr: Number(a.pr),
        comment: String(a.comment),
      });
    },
  };

  return {
    workspace_create: workspaceCreate,
    repo_add: repoAddHeld,
    service_try: serviceTry,
    den_restart: denRestart,
    den_update: denUpdate,
    agent_create: agentCreate,
    persona_create: personaCreate,
    persona_update: personaUpdate,
    repo_clone: repoClone,
    project_mode: projectMode,
    project_mcp_add: projectMcp,
    project_mcp_remove: projectMcpRemove,
    project_mcp_update: projectMcpUpdate,
    project_event_feed_add: eventFeedAdd,
    project_event_feed_remove: eventFeedRemove,
    hub_connect: hubConnect,
    hub_project_create: hubBound(hubCreate),
    hub_link: hubBound(hubLink),
    agent_folder: agentFolder,
    agent_mode: agentMode,
    persona_hub_allow: hubAllow,
    hub_skill_allow: op(d.hubSkillAllow, "this Den can't allow this here"),
    persona_copy_all: hubBound(copyAll),
    agent_sandbox_set: agentSandbox,
    agent_read_allow: agentRead,
    setting_change: settingChange,
    verify_run: verifyRun,
    agent_import: agentImport,
    approval_policy: approvalPolicy,
    project_agent_cap: projectAgentCap,
    pr_close: prClose,
    report: d.report ?? {
      check: () => ({ ok: false, error: "this Den can't file reports here" }),
      run: async () => ({
        ok: false,
        error: "this Den can't file reports here",
      }),
    },
    den_pin_commit: pinCommit,
    den_env_hold_on: envHoldOn,
    den_env_allow_keep: envAllowKeep,
    den_sandbox_on: sandboxOn,
    embed_key_create: appKeyCreate,
    embed_key_revoke: appKeyRevoke,
    gate_runner_token_create: gateRunnerToken,
    gate_box_set: gateBoxSet,
    gate_settings_set: gateSettings,
    gate_box_remove: gateBoxRemove,
    ...host.hostHeldActions(d),
    test_person_setup: d.testPersonSetup ?? {
      check: () => ({
        ok: false,
        error: "this Den can't set up test installs here",
      }),
      run: async () => ({
        ok: false,
        error: "this Den can't set up test installs here",
      }),
    },
    state_folder_own: d.stateFolderOwn ?? {
      check: () => ({
        ok: false,
        error: "this Den can't give itself its own state folder here",
      }),
      run: async () => ({ ok: false }),
    },
    web_url_set: d.webUrlSet ?? {
      check: () => ({
        ok: false,
        error: "this Den can't set its address here",
      }),
      run: () =>
        Promise.resolve({
          ok: false,
          error: "this Den can't set its address here",
        }),
    },
    gate_runner_entry_set: gateRunnerEntry,
  };
}
