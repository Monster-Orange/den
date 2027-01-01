import type * as http from "http";
import * as os from "os";
import { approverAllowed } from "../approvals/approvals.js";
import type { ApprovalQueue } from "../approvals/approvals.js";
import { resolveAgentsDeps } from "../agents/deps-cli.js";
import { personaDetail } from "../agents/personas-cli.js";
import { recordAction } from "../logs-audit/audit.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import { SERVER_AGENT_ID } from "../shared/agents/server-agent.js";
import { startTriage } from "./triage.js";
import { triageDeps } from "./triage-web.js";
import { readAgentsConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { patchCoachEnabled } from "./settings.js";
import { readUserConfig, writeUserConfig } from "../shared/den-config.js";
import {
  auditActorOf,
  notAPersonOf,
  principalOf,
  type GuardResult,
} from "../sign-in/request-guard.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import {
  applyLinkOf,
  type ApplyLink,
  applyStateOf,
  applyViewOf,
  linkApply,
  readApplyLinks,
  unlinkApply,
  type ApplyState,
  type ApplyView,
} from "./applies.js";
import type { CoachApplyDeps } from "./coach-apply-routes.js";
import type { CoachRouteDeps } from "./coach-routes.js";
import {
  coachApplyFor,
  coachCovered,
  dismissFinding,
  openFindings,
  readDismissals,
  undismissFinding,
} from "./findings.js";
import { improvedOf } from "./improved.js";
import { runCoach } from "./run.js";
import { githubWatcher } from "../github/github-watch-service.js";
import { coachReleases } from "./measures/release-repos.js";
import { IDLE_MINUTES, readMeasures } from "./measures/rollup.js";
import { coachPageOf } from "./coach-routes.js";
import {
  nextRunAt,
  startDailyCoach,
  DEFAULT_RUN_AT,
  type DailyDeps,
} from "./daily.js";
import { coachRunTracker } from "./run-state.js";
import { markSeen, readSeen, runThenForget } from "./seen.js";
import { COACH_DEFAULTS, type CoachSettings } from "./settings.js";
import { readCoachReport } from "./store.js";
import { personaUndo } from "./persona-undo.js";
import { markHidden, offerReads } from "./hidden-paths.js";
import { readGrants } from "../agents/read-grants.js";
import { readRecord } from "../shared/agents/records.js";
import {
  readsLeft,
  rememberAsked,
  setReadsLeft,
  takeBackReads,
} from "./undo-reads.js";
import { coachToldLog } from "./told.js";
import { holdLine, lineLanded } from "../hub-link/queued-line.js";
import type { RefusedAction } from "./findings.js";

export interface CoachWebHost {
  agents: () => ReturnType<typeof resolveAgentsDeps>;
  typingHeld: () => Parameters<
    typeof import("../agents/agent-ops.js").agentInputState
  >[2];
  approvals: () => { queue: ApprovalQueue; changed?: () => void };
  ask: CoachApplyDeps["ask"];
  ownerName: () => string | undefined;
  tell: (agent: string, text: string) => Promise<unknown>;
  log: (line: string) => void;
}

export function coachSettingsNow(): CoachSettings {
  try {
    return readAgentsConfig().coach ?? { ...COACH_DEFAULTS };
  } catch {
    return { ...COACH_DEFAULTS };
  }
}

function lookups(host: CoachWebHost) {
  function coachProjectExists(ws: string): boolean {
    try {
      return Object.hasOwn(readWorkspacesFile().workspaces ?? {}, ws);
    } catch {
      return false;
    }
  }

  function coachProjectDir(ws: string): string | undefined {
    try {
      return readWorkspacesFile().workspaces?.[ws]?.directory;
    } catch {
      return undefined;
    }
  }

  function coachHeldState(approval: string): ApplyState {
    try {
      return applyStateOf(host.approvals().queue.get(approval));
    } catch {
      return "failed";
    }
  }

  function coachHeldView(approval: string): ApplyView {
    try {
      return applyViewOf(
        host.approvals().queue.get(approval),
        host.ownerName(),
      );
    } catch {
      return { state: "failed" };
    }
  }

  function coachApplyState(id: string): ApplyState | null {
    const link = applyLinkOf(getStateDir(), id);
    return link ? coachHeldState(link.approval) : null;
  }

  function coachPersonaOf(id: string, ws: string) {
    try {
      const p = personaDetail(
        host.agents(),
        id,
        coachProjectExists(ws) ? ws : undefined,
      );
      return {
        instructions: p.instructions,
        allowedCommands: [...p.allowedCommands],
        ...(p.subagentModel ? { subagentModel: p.subagentModel } : {}),
        shipped: p.origin !== "local" && p.origin !== "project",
      };
    } catch {
      return null;
    }
  }

  async function coachAgentRunning(agent: string): Promise<boolean> {
    const ops = await import("../agents/agent-ops.js");
    const { webDeps } = await import("../agents/agent-routes.js");
    const state =
      agent === SERVER_AGENT_ID
        ? await ops.serverAgentInputState(webDeps())
        : await ops.agentInputState(webDeps(), agent, host.typingHeld());
    return state !== "missing" && state !== "stopped";
  }

  const coachUndoNow = () => personaUndo(host.agents, coachProjectExists);

  async function coachDecide(
    req: http.IncomingMessage,
    approval: string,
    session: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const r = await host.approvals().queue.decide(approval, "allow", session);
    recordAction(
      auditActorOf(req),
      r.ok
        ? {
            verb: "approval-decide",
            detail: `allow ${r.approval.action}: ${r.approval.summary} [${approval}]`,
          }
        : {
            verb: "approval-decide",
            detail: `allow [${approval}]`,
            outcome: "refused",
            reason: r.code,
          },
      principalOf(req),
    );
    host.approvals().changed?.();
    if (!r.ok) return { ok: false, error: r.error };
    const view = applyViewOf(r.approval);
    return view.state === "applied"
      ? { ok: true }
      : { ok: false, error: view.reason ?? view.state };
  }

  return {
    coachProjectExists,
    coachProjectDir,
    coachHeldState,
    coachHeldView,
    coachApplyState,
    coachPersonaOf,
    coachAgentRunning,
    coachUndoNow,
    coachDecide,
  };
}

type Lookups = ReturnType<typeof lookups>;

function readsView(look: Lookups, link: ApplyLink) {
  if (!link.reads) return {};
  const reads = link.reads.map((r) => ({
    path: r.path,
    state: look.coachHeldState(r.approval),
  }));
  return {
    reads,
    lines: !link.reads.some((r) => r.approval === link.approval),
    ...(reads.some((r) => r.state === "waiting")
      ? { state: "waiting" as const }
      : {}),
  };
}

function takeBack(host: CoachWebHost, id: string, link: ApplyLink) {
  return takeBackReads(
    {
      stateDir: getStateDir(),
      home: os.homedir(),
      finding: (of) =>
        readCoachReport(getStateDir())?.findings?.find((f) => f.id === of),
      queue: () => {
        const q = host.approvals().queue;
        return {
          get: (a) => q.get(a),
          withdraw: (a, actor) => {
            const r = q.withdraw(a, actor);
            if (r.ok) host.approvals().changed?.();
            return r;
          },
          settled: (a) => q.settled(a),
        };
      },
      restart: (agent, project) => {
        if (readRecord(getStateDir(), agent)?.stoppedAt) return;
        void import("../agents/lifecycle-cli.js")
          .then((m) =>
            m.restartAgent(host.agents(), agent, project, "after-turn"),
          )
          .catch((e) =>
            host.log(
              `  ⚠ what ${agent} may read changed, but it didn't restart: ${(e as Error).message}. Restart it from the Agents page`,
            ),
          );
      },
    },
    id,
    link,
    Object.entries(readApplyLinks(getStateDir())),
  );
}

function offersOf(
  look: Lookups,
  f: {
    agent?: string;
    workspace?: string;
    refused?: RefusedAction[];
  },
) {
  const { agent, workspace, refused } = f;
  if (!agent || !workspace || !refused) return [];
  return offerReads(
    refused,
    getStateDir(),
    look.coachProjectDir(workspace),
    readGrants(getStateDir(), { workspace, agent }),
  );
}

function withApplyState<
  T extends {
    id: string;
    kind: string;
    apply?: unknown;
    workspace?: string;
    persona?: string;
    refused?: RefusedAction[];
  },
>(look: Lookups, open: T[]) {
  const links = readApplyLinks(getStateDir());
  return open.map((raw) => {
    const { apply: _stored, ...rest } = raw;
    const personaOf = Object.hasOwn(links, raw.id)
      ? (id: string, ws: string) => {
          const p = look.coachPersonaOf(id, ws);
          return p && { ...p, subagentModel: undefined };
        }
      : look.coachPersonaOf;
    const apply = coachApplyFor(raw, look.coachProjectExists, personaOf);
    const covered =
      !apply && coachCovered(raw, look.coachProjectExists, personaOf);
    const reads = offersOf(look, raw);
    const left = Object.hasOwn(links, raw.id)
      ? []
      : readsLeft(getStateDir(), raw.id);
    const f = {
      ...rest,
      ...(left.length ? { readsLeft: left } : {}),
      ...(reads.length ? { reads } : {}),
      ...(apply ? { apply } : {}),
      ...(covered ? { covered: raw.persona } : {}),
      ...(raw.refused
        ? {
            refused: markHidden(
              raw.refused,
              getStateDir(),
              raw.workspace ? look.coachProjectDir(raw.workspace) : undefined,
            ),
          }
        : {}),
    };
    return Object.hasOwn(links, f.id)
      ? {
          ...f,
          applied: {
            ...look.coachHeldView(links[f.id].approval),
            ...readsView(look, links[f.id]),
            approval: links[f.id].approval,
            at: links[f.id].at,
            ...(links[f.id].undo || links[f.id].reads?.length
              ? { undo: true }
              : {}),
          },
        }
      : f;
  });
}

function coachImproved(look: Lookups) {
  const report = readCoachReport(getStateDir());
  return improvedOf(
    readApplyLinks(getStateDir()),
    look.coachHeldView,
    report?.ranAt,
    report?.findings ?? [],
    report?.judged_kinds,
  );
}

function routeDeps(look: Lookups): CoachRouteDeps {
  return {
    sendJson,
    notAPerson: notAPersonOf,
    settings: coachSettingsNow,
    latest: () => readCoachReport(getStateDir()),
    run: (progress) =>
      runThenForget(
        getStateDir(),
        () =>
          runCoach({
            stateDir: getStateDir(),
            settings: coachSettingsNow(),
            ...(progress ? { progress } : {}),
            releases: coachReleases(() => !githubWatcher().paused()),
          }),
        (report) => {
          const open = openFindings(getStateDir(), report.findings ?? []).map(
            (f) => f.id,
          );
          coachToldLog(getStateDir).keep(new Set(open));
          return open;
        },
      ),
    audit: (req, e) =>
      void recordAction(auditActorOf(req), e, principalOf(req)),
    findings: (report) => ({
      open: withApplyState(
        look,
        openFindings(getStateDir(), report?.findings ?? []),
      ),
      dismissed: readDismissals(getStateDir()),
      improved: coachImproved(look),
    }),
    dismiss: (id, reason) =>
      look.coachApplyState(id) === "waiting"
        ? {
            ok: false,
            code: "apply_waiting",
            error:
              "This finding's change is waiting for a person's Allow: Deny it in the bell first.",
          }
        : dismissFinding(getStateDir(), id, reason, "person"),
    undismiss: (id) => undismissFinding(getStateDir(), id),
    readBody,
    tracker: coachRunTracker,
    seen: {
      read: () => readSeen(getStateDir()),
      mark: (ids) => markSeen(getStateDir(), ids),
    },
    running: look.coachAgentRunning,
    told: coachToldLog(getStateDir),
    landed: lineLanded,
    measures: () => readMeasures(getStateDir()),
    nextAt: () =>
      nextRunAt(Date.now(), coachSettingsNow().run_at ?? DEFAULT_RUN_AT),
    turnOn: () => {
      const user = readUserConfig();
      patchCoachEnabled(user as Record<string, unknown>, true);
      writeUserConfig(user);
    },
  };
}

function applyDeps(
  host: CoachWebHost,
  look: Lookups,
  guard: Extract<GuardResult, { ok: true }>,
): CoachApplyDeps {
  return {
    approve: (req) => approverAllowed(req, guard),
    decide: look.coachDecide,
    undo: look.coachUndoNow(),
    unlink: (id) => unlinkApply(getStateDir(), id),
    takeBackReads: (id, link) => takeBack(host, id, link),
    askedFor: (approval, folder) =>
      rememberAsked(getStateDir(), approval, folder),
    sendJson,
    notAPerson: notAPersonOf,
    readBody,
    audit: (req, e) =>
      void recordAction(auditActorOf(req), e, principalOf(req)),
    openFindings: () =>
      openFindings(
        getStateDir(),
        readCoachReport(getStateDir())?.findings ?? [],
      ),
    linkOf: (id) => applyLinkOf(getStateDir(), id),
    stateOf: look.coachHeldState,
    ask: (req, body, o) => host.ask(req, body, o),
    link: (id, approval, at, was, undo, reads) => {
      setReadsLeft(getStateDir(), id, []);
      linkApply(getStateDir(), id, approval, at, was, undo, reads);
    },
    readOffers: (f) => offersOf(look, f),
    personaOf: look.coachPersonaOf,
    told: coachToldLog(getStateDir),
    running: look.coachAgentRunning,
    hold: (agent, text) => holdLine(getStateDir(), agent, text),
    tell: (agent, text) =>
      host.tell(agent, text).catch((e) => {
        host.log(`  ⚠ Coach couldn't tell ${agent}: ${(e as Error).message}`);
      }),
    projectExists: look.coachProjectExists,
    lineOf: (kind) => {
      const t = coachSettingsNow().findings;
      return {
        subagent_opus: t.subagent_opus_pct,
        polling: t.polls_per_day,
        denials: t.denials_per_day,
        ask_r12: t.ask_r12_pass_pct,
        ask_wait: t.ask_wait_min,
        msg_repeat: t.sends_repeated,
      }[kind as "polling"];
    },
  };
}

export function createCoachWeb(host: CoachWebHost) {
  const look = lookups(host);
  return {
    routeDeps: () => routeDeps(look),
    row: (user: ReturnType<typeof readUserConfig>) => {
      try {
        const c = readAgentsConfig(undefined, user).coach;
        return {
          enabled: c?.enabled !== false,
          run_at: c?.run_at ?? DEFAULT_RUN_AT,
          idle_minutes: c?.idle_minutes ?? IDLE_MINUTES,
        };
      } catch {
        return null;
      }
    },
    startDaily(bell: DailyDeps["bell"]) {
      startDailyCoach(this.dailyDeps(bell));
      startTriage(
        triageDeps(
          coachSettingsNow,
          () => look.coachAgentRunning(SERVER_AGENT_ID),
          (text) => host.tell(SERVER_AGENT_ID, text),
        ),
      );
    },
    dailyDeps: (bell: DailyDeps["bell"]): DailyDeps => {
      const deps = routeDeps(look);
      return {
        stateDir: getStateDir(),
        settings: coachSettingsNow,
        now: Date.now,
        tracker: coachRunTracker,
        run: deps.run,
        page: () => coachPageOf(deps),
        bell,
      };
    },
    applyDeps: (guard: Extract<GuardResult, { ok: true }>) =>
      applyDeps(host, look, guard),
  };
}
