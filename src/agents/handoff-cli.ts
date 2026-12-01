import { AgentError, type AgentsResolved } from "./deps-cli.js";
import { askForHandoff } from "./ticks-cli.js";
import { cancelQueuedHandoff } from "./handoff-queue.js";
import { agentRecord } from "./import-create-cli.js";

const FLAGS = ["--now", "--cancel"];

export const handoffTarget = (args: string[]) =>
  args.filter((a) => !FLAGS.includes(a));

export const queuedLine = (id: string, already?: boolean) =>
  already
    ? `${id}'s handoff is already queued: it hands off when its current turn ends`
    : `Queued: ${id} hands off when its current turn ends`;

export async function handoff(
  t: { id: string; ws?: string },
  d: AgentsResolved,
  args: string[] = [],
): Promise<number> {
  if (args.includes("--cancel")) {
    const had = cancelQueuedHandoff(d, agentRecord(d, t.id, t.ws));
    d.out(
      had
        ? `${t.id}'s queued handoff is cancelled`
        : `${t.id} has no queued handoff`,
    );
    return 0;
  }
  const rec = await askForHandoff(d, t.id, t.ws, undefined, {
    now: args.includes("--now"),
  });
  d.out(
    rec.queued
      ? queuedLine(rec.id, rec.already)
      : `asked ${rec.id} to write its handoff; Den relaunches it from it`,
  );
  return 0;
}

export async function handoffRoute(
  d: AgentsResolved,
  id: string,
  ws: string,
  body: Record<string, unknown>,
): Promise<{ what: string; json: Record<string, unknown> }> {
  for (const k of Object.keys(body))
    if (!["relaunch", "now", "cancel"].includes(k))
      throw new AgentError(
        `${k}: unknown field (handoff takes relaunch, now and cancel)`,
        { usage: true },
      );
  if (body.cancel === true) {
    const cancelled = cancelQueuedHandoff(d, agentRecord(d, id, ws));
    return {
      what: `cancel ${id}'s queued handoff in ${ws}`,
      json: { ok: true, agent: id, cancelled },
    };
  }
  const relaunch = body.relaunch === true;
  const rec = await askForHandoff(d, id, ws, undefined, {
    relaunch,
    now: body.now === true,
  });
  const queued = rec.queued
    ? {
        queued: true,
        ...(rec.already ? { already: true } : {}),
        ...(rec.relaunchAdded ? { relaunchAdded: true } : {}),
      }
    : {};
  return {
    what: `${rec.queued ? "queue" : "ask"} ${rec.id}'s handoff in ${ws}${relaunch ? ", then relaunch" : ""}${rec.resumed ? " (resumed to write it)" : ""}${rec.already ? (rec.relaunchAdded ? " (already queued; now set to relaunch)" : " (already queued)") : ""}`,
    json: {
      ok: true,
      agent: rec.id,
      relaunch,
      ...(rec.resumed ? { resumed: true } : {}),
      ...queued,
    },
  };
}
