import {
  hubMcpProven,
  hubToolsListed,
  mcpLoadFailures,
  readHubMcpInit,
} from "../../shared/agents/hub-mcp-connect.js";
import { HUB_SERVER } from "../../hub-link/hub.js";
import { listRecords, readRecord } from "../../shared/agents/records.js";
import {
  AgentError,
  agentDialogKind,
  agentScreenShowsDialog,
  agentInputState,
  heldNotAtPrompt,
  hubNow,
  restartAgent,
  typeIntoAgent,
  type AgentsResolved,
} from "../../agents/agent-ops.js";

export const RECONNECTED_LINE =
  "Den restarted you to load Hub's tools (hub_*): Hub didn't answer when you started. This is the same conversation; carry on.";

export const LISTING_LINE =
  "Den restarted you to load Hub's tools (hub_*): listing them failed when you started. This is the same conversation; carry on.";

export interface HubToolsMissing {
  id: string;
  workspace: string;
  listing?: true;
}

const BACKOFF_MS = 60_000;
const BACKOFF_MAX_MS = 30 * 60_000;

export async function hubToolsMissing(
  d: AgentsResolved,
  now = Date.now(),
): Promise<HubToolsMissing[]> {
  if ((await hubNow(d, true)) === null) return [];
  const c = await d.connectExisting();
  let live: { ref: { id: string }; exited?: unknown }[] = [];
  try {
    live = c ? (await c.list()).filter((s) => !s.exited) : [];
  } finally {
    c?.close();
  }
  const out: HubToolsMissing[] = [];
  for (const rec of listRecords(d.stateDir())) {
    if (!live.some((s) => s.ref.id === rec.session.id)) continue;
    if (
      mcpLoadFailures(d.stateDir(), rec, now).some(
        (f) => f.server === HUB_SERVER,
      )
    )
      out.push({
        id: rec.id,
        workspace: rec.workspace,
        ...(readHubMcpInit(d.stateDir(), rec.id)?.tools === false
          ? { listing: true as const }
          : {}),
      });
  }
  return out;
}

export interface McpReconnect {
  tick(): Promise<string[]>;
  pending(): Promise<void>;
  waiting(): string[];
}

const idleNoDialog = async (
  d: AgentsResolved,
  id: string,
  quietMs: number,
): Promise<boolean> =>
  !(await agentDialogKind(d, id)) &&
  (await agentInputState(d, id, new Set(), quietMs)) === "idle";

function logTold(
  log: ((line: string) => void) | undefined,
  id: string,
  t: { told: true } | { told: false; why: string },
): void {
  log?.(
    t.told
      ? `agent ${id}: restarted to load Hub's tools`
      : `agent ${id}: restarted to load Hub's tools; its note wasn't typed (${t.why})`,
  );
}

function restartPacing(baseMs: number, now: () => number) {
  const tries = new Map<string, number>();
  const restarted = new Map<string, { n: number; at: number }>();
  return {
    tries: (id: string) => tries.get(id) ?? 0,
    count: (id: string, n: number) => tries.set(id, n),
    restarted: (id: string) =>
      restarted.set(id, { n: (restarted.get(id)?.n ?? 0) + 1, at: now() }),
    tooSoon(id: string) {
      const r = restarted.get(id);
      if (!r) return false;
      const wait = baseMs * 2 ** (r.n - 1);
      return now() - r.at < Math.min(wait, BACKOFF_MAX_MS);
    },
    forget(done: (id: string) => boolean) {
      for (const id of new Set([...tries.keys(), ...restarted.keys()]))
        if (done(id)) {
          tries.delete(id);
          restarted.delete(id);
        }
    },
  };
}

export function mcpReconnect(
  d: AgentsResolved,
  opts: {
    hubUp: () => Promise<boolean>;
    attempts: () => number;
    pollMs?: number;
    missing?: (d: AgentsResolved) => Promise<HubToolsMissing[]>;
    log?: (line: string) => void;
    held?: (id: string, workspace: string) => void;
    gaveUp?: (id: string, workspace: string, error: string) => void;
    listed?: (id: string) => void;
    cleared?: (id: string) => void;
    heldPollMs?: number;
    later?: (look: () => Promise<void>, ms: number) => void;
    quietMs?: number;
    backoffMs?: number;
    now?: () => number;
  },
): McpReconnect {
  const look = async (
    id: string,
    line: string,
    hold: (why: string) => void,
    recordId?: string,
  ): Promise<{ told: true } | { told: false; why: string } | null> => {
    const dialog = await agentDialogKind(d, id);
    if (dialog) return (hold(`its person's ${dialog} dialog is open`), null);
    const st = await agentInputState(d, id, new Set(), opts.quietMs ?? 1500);
    if (st === "missing") return { told: false, why: "it is gone" };
    if (st === "stopped") return { told: false, why: "it stopped" };
    if (st === "idle") {
      const r = await typeIntoAgent(d, id, line, {
        recordId,
        ready: () => idleNoDialog(d, id, opts.quietMs ?? 1500),
      });
      if (r === true) return { told: true };
      if (r === false) hold("its screen didn't take it; Den tries again");
    } else if (heldNotAtPrompt(id) || (await agentScreenShowsDialog(d, id)))
      hold("it isn't at its input prompt (a list or a question shows)");
    return null;
  };
  const notes = new Map<string, { held: boolean }>();
  const tell = async (
    id: string,
    workspace: string,
    line: string,
  ): Promise<void> => {
    const n = { held: false };
    const recordId = readRecord(d.stateDir(), id)?.recordId;
    notes.set(id, n);
    const hold = (why: string) => {
      if (n.held) return;
      n.held = true;
      opts.held?.(id, workspace);
      opts.log?.(`agent ${id}: Den's note about Hub's tools waits: ${why}`);
    };
    const step = async (): Promise<void> => {
      if (notes.get(id) !== n) return;
      let t: Awaited<ReturnType<typeof look>> = null;
      try {
        t = await look(id, line, hold, recordId);
      } catch (err) {
        opts.log?.(
          `agent ${id}: Den's note about Hub's tools: ${(err as Error)?.message ?? err}; Den tries again`,
        );
      }
      if (notes.get(id) !== n) return;
      if (t) {
        notes.delete(id);
        if (n.held) opts.cleared?.(id);
        logTold(opts.log, id, t);
        return;
      }
      (opts.later ?? ((f, ms) => void setTimeout(() => void f(), ms).unref()))(
        step,
        opts.heldPollMs ?? 2000,
      );
    };
    await step();
  };
  const now = opts.now ?? (() => Date.now());
  const pace = restartPacing(opts.backoffMs ?? BACKOFF_MS, now);
  const running = new Map<string, Promise<void>>();
  const listingTried = new Set<string>();
  const belled = new Set<string>();
  return {
    async tick() {
      for (const id of listingTried) {
        if (!hubToolsListed(d.stateDir(), id)) continue;
        listingTried.delete(id);
        if (belled.delete(id)) opts.listed?.(id);
      }
      const missing = await (opts.missing ?? hubToolsMissing)(d, now());
      const ids = new Set(missing.map((m) => m.id));
      pace.forget((id) => !ids.has(id) && hubMcpProven(d.stateDir(), id));
      if (!missing.length || !(await opts.hubUp().catch(() => false)))
        return [];
      const max = opts.attempts();
      const began: string[] = [];
      for (const m of missing) {
        if (running.has(m.id) || notes.has(m.id)) continue;
        if (m.listing && listingTried.has(m.id)) {
          if (!belled.has(m.id)) {
            belled.add(m.id);
            const error =
              readHubMcpInit(d.stateDir(), m.id)?.error ??
              "listing Hub's tools failed";
            opts.gaveUp?.(m.id, m.workspace, error);
            opts.log?.(
              `agent ${m.id}: ${error} again after Den's restart; not restarted again until a listing works`,
            );
          }
          continue;
        }
        const n = pace.tries(m.id);
        if ((max > 0 && n >= max) || pace.tooSoon(m.id)) continue;
        pace.count(m.id, n + 1);
        if (m.listing) listingTried.add(m.id);
        began.push(m.id);
        const p = restartAgent(d, m.id, m.workspace, "after-turn", {
          pollMs: opts.pollMs,
        })
          .then(() => pace.restarted(m.id))
          .then(() =>
            tell(
              m.id,
              m.workspace,
              m.listing ? LISTING_LINE : RECONNECTED_LINE,
            ),
          )
          .catch((err: unknown) => {
            if (err instanceof AgentError && err.code === "still_busy") {
              pace.count(m.id, n);
              if (m.listing) listingTried.delete(m.id);
              opts.log?.(
                `agent ${m.id}: still running a job or its turn; Hub's tools restart tried again later`,
              );
              return;
            }
            opts.log?.(
              `agent ${m.id}: not restarted for Hub's tools: ${(err as Error)?.message ?? err}`,
            );
          })
          .finally(() => running.delete(m.id));
        running.set(m.id, p);
      }
      return began;
    },
    async pending() {
      await Promise.all([...running.values()]);
    },
    waiting() {
      return [...notes.keys()];
    },
  };
}
