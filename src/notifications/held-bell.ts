import type {
  Notification,
  NotificationStore,
} from "./notifications.js";
import { claimantIsPerson, type Approval } from "../approvals/approvals.js";
import { allowPath } from "../shared/agent-links.js";

export const HELD_SUBJECT_PREFIX = "record:held-";

export function isUpdateAskRequest(
  a: Pick<Approval, "actor" | "action">,
): boolean {
  return a.actor === "den:update-check" && a.action === "den_update";
}

export function heldLink(
  agent: string | undefined,
  project: string | undefined,
): string {
  return allowPath(agent, project);
}

const isHeld = (n: Notification) =>
  n.kind === "decision" && n.subject.startsWith(HELD_SUBJECT_PREFIX);

export function syncHeldBell(
  store: Pick<NotificationStore, "list" | "add" | "remove">,
  pending: readonly Approval[],
  o: { projectOf?: (a: Approval) => string | undefined } = {},
): { added: number; removed: number } {
  const want = new Map<string, Approval>();
  for (const a of pending)
    if (a.state === "pending" && !isUpdateAskRequest(a))
      want.set(`${HELD_SUBJECT_PREFIX}${a.id}`, a);
  const have = new Set(
    store
      .list()
      .filter(isHeld)
      .map((n) => n.subject),
  );
  const removed = store.remove((n) => isHeld(n) && !want.has(n.subject));
  let added = 0;
  for (const [subject, a] of want) {
    if (have.has(subject)) continue;
    let project: string | undefined;
    try {
      project = o.projectOf?.(a);
    } catch {
      project = undefined;
    }
    const what = a.summary;
    const claimed = claimantIsPerson(a.actor) ? a.claimedAs : undefined;
    const n = store.add({
      kind: "decision",
      subject,
      scope: `workspace/${project || "den-server"}`,
      text: a.agent
        ? `${a.agent} waits for your Allow: ${what}`
        : claimed
          ? `Waiting for your Allow: ${what}. You asked, as ${claimed} (not verified).`
          : `Waiting for your Allow: ${what}`,
      msg: a.agent
        ? { key: "bell.m.heldAllow", vars: { name: a.agent, what } }
        : claimed
          ? {
              key: "bell.m.heldAllowClaimed",
              vars: { name: claimed, what },
            }
          : { key: "bell.m.heldAllowAsk", vars: { what } },
      link: heldLink(a.agent, project),
    });
    if (n) added++;
  }
  return { added, removed };
}

export interface HeldWaiting {
  kind: "allow";
  id: string;
  action: string;
  what: string;
  agent?: string;
  claimedAs?: string;
  since: string;
  expiresAt: string;
  params?: Approval["params"];
  details?: readonly string[];
  detailKeys?: Approval["detailKeys"];
  coach?: Approval["coach"];
}

export function heldWaiting(pending: readonly Approval[]): HeldWaiting[] {
  return pending
    .filter((a) => a.state === "pending" && !isUpdateAskRequest(a))
    .sort((x, y) => x.requestedAt - y.requestedAt)
    .map((a) => ({
      kind: "allow" as const,
      id: a.id,
      action: a.action,
      what: a.summary,
      ...(a.agent ? { agent: a.agent } : {}),
      ...(a.claimedAs && !a.agent && claimantIsPerson(a.actor)
        ? { claimedAs: a.claimedAs }
        : {}),
      since: new Date(a.requestedAt).toISOString(),
      expiresAt: new Date(a.expiresAt).toISOString(),
      ...(a.params ? { params: a.params } : {}),
      ...(a.details?.length ? { details: a.details } : {}),
      ...(a.details?.length && a.detailKeys?.length
        ? { detailKeys: a.detailKeys }
        : {}),
      ...(a.coach ? { coach: a.coach } : {}),
    }));
}

export const LAPSED_SUBJECT_PREFIX = "record:held-lapsed-";

export function lapsedNotice(
  a: Pick<Approval, "id" | "action" | "summary">,
): string {
  return (
    `Den: your request ${a.id} (${a.action}: ${a.summary}) lapsed: ` +
    `the person did not answer before it expired. Nothing ran. ` +
    `If it is still needed, ask again (call ${a.action} again).`
  );
}

export interface LapsedDeps {
  store: Pick<NotificationStore, "add">;
  projectOf?: (a: Approval) => string | undefined;
  tell?: (agent: string, text: string) => Promise<string>;
}

export async function heldLapsed(a: Approval, d: LapsedDeps): Promise<string> {
  if (isUpdateAskRequest(a)) return "update ask";
  let project: string | undefined;
  try {
    project = d.projectOf?.(a);
  } catch {
    project = undefined;
  }
  const what = a.summary;
  try {
    d.store.add({
      kind: "service",
      subject: `${LAPSED_SUBJECT_PREFIX}${a.id}`,
      scope: `workspace/${project || "den-server"}`,
      text: a.agent
        ? `${a.agent}'s request lapsed unanswered: ${what}. Nothing ran; the agent was told to ask again.`
        : `A request lapsed unanswered: ${what}. Nothing ran.`,
      msg: {
        key: a.agent ? "bell.m.heldLapsed" : "bell.m.heldLapsedAsk",
        vars: {
          ...(a.agent ? { name: a.agent } : {}),
          what,
          action: a.action,
          ...(a.params ? { params: JSON.stringify(a.params) } : {}),
        },
      },
      link: heldLink(a.agent, project),
    });
  } catch {
    /* empty */
  }
  if (!a.actor.startsWith("agent:")) return "not an agent";
  if (!d.tell) return "nobody to tell";
  try {
    return await d.tell(a.actor.slice("agent:".length), lapsedNotice(a));
  } catch (e) {
    return `not told: ${(e as Error)?.message ?? String(e)}`;
  }
}

export const LOST_SUBJECT_PREFIX = "record:held-lost-";

export function lostNotice(
  a: Pick<Approval, "id" | "action" | "summary" | "interrupted">,
  why: string,
): string {
  const head = `Den: your request ${a.id} (${a.action}: ${a.summary}) was lost at a restart: ${why}`;
  if (a.interrupted) return head;
  return (
    `${head} ` +
    `Nothing ran from it. If it is still needed, ask again (call ${a.action} again).`
  );
}

function interruptedWords(a: Pick<Approval, "agent" | "summary">) {
  const what = a.summary;
  return a.agent
    ? {
        text: `Den restarted while ${a.agent}'s request ran: ${what}. The result is unknown and it may still be running.`,
        msg: {
          key: "bell.m.heldLostRunning",
          vars: { name: a.agent, what },
        },
      }
    : {
        text: `Den restarted while a request ran: ${what}. The result is unknown and it may still be running.`,
        msg: { key: "bell.m.heldLostRunningAsk", vars: { what } },
      };
}

export function noteHeldFailed(
  store: Pick<NotificationStore, "add">,
  a: Pick<Approval, "id" | "agent" | "actor" | "summary" | "result">,
  project: string | undefined,
): void {
  const r = a.result as { ok?: unknown; error?: unknown } | undefined;
  if (r?.ok !== false) return;
  const vars = {
    name: a.agent ?? a.actor,
    what: a.summary,
    error: typeof r.error === "string" ? r.error : "?",
  };
  store.add({
    kind: "service",
    subject: `record:held-failed-${a.id}`,
    scope: `workspace/${project || "den-server"}`,
    text: `${vars.name}'s request ran and failed: ${vars.what} (${vars.error})`,
    msg: { key: "bell.m.heldRanFailed", vars },
    link: heldLink(a.agent, project),
  });
}

export async function heldLost(
  a: Approval | null,
  why: string,
  d: LapsedDeps & { now?: () => number },
): Promise<string> {
  if (!a) {
    try {
      d.store.add({
        kind: "service",
        subject: `${LOST_SUBJECT_PREFIX}all-${(d.now ?? Date.now)()}`,
        scope: "workspace/den-server",
        text: `Requests waiting for your Allow could not be read back after a restart (${why}). They are lost; agents that ask again are shown here.`,
        msg: { key: "bell.m.heldLostAll", vars: {} },
        link: heldLink(undefined, undefined),
      });
    } catch {
      /* empty */
    }
    return "nobody to tell (unreadable queue)";
  }
  if (isUpdateAskRequest(a)) return "update ask";
  let project: string | undefined;
  try {
    project = d.projectOf?.(a);
  } catch {
    project = undefined;
  }
  const what = a.summary;
  try {
    d.store.add({
      kind: "service",
      subject: `${LOST_SUBJECT_PREFIX}${a.id}`,
      scope: `workspace/${project || "den-server"}`,
      ...(a.interrupted
        ? interruptedWords(a)
        : {
      text: a.agent
        ? `${a.agent}'s request was lost at a restart: ${what}. Nothing ran from it; the agent was told to ask again.`
        : `A request was lost at a restart: ${what}. Nothing ran from it.`,
      msg: a.agent
        ? { key: "bell.m.heldLost", vars: { name: a.agent, what } }
        : { key: "bell.m.heldLostAsk", vars: { what } },
          }),
      link: heldLink(a.agent, project),
    });
  } catch {
    /* empty */
  }
  if (!a.actor.startsWith("agent:")) return "not an agent";
  if (!d.tell) return "nobody to tell";
  try {
    return await d.tell(a.actor.slice("agent:".length), lostNotice(a, why));
  } catch (e) {
    return `not told: ${(e as Error)?.message ?? String(e)}`;
  }
}

export function noteHeldWithdrawn(
  store: Pick<NotificationStore, "add" | "markReadMany">,
  a: Pick<Approval, "id" | "agent" | "actor" | "summary">,
  reason: string,
  project: string | undefined,
): Notification | null {
  const name = a.agent ?? a.actor;
  const n = store.add({
    kind: "service",
    subject: `record:held-withdrawn-${a.id}`,
    scope: `workspace/${project || "den-server"}`,
    text: `${name} withdrew its request: ${a.summary}. Withdrawn: ${reason}`,
    msg: {
      key: "bell.m.heldWithdrawn",
      vars: { name, what: a.summary, reason },
    },
    link: "/agents",
  });
  if (n) store.markReadMany([n.id]);
  return n;
}
