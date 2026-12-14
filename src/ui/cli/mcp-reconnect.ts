import {
  hubMcpProven,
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

export async function hubToolsMissing(
  d: AgentsResolved,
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
    if (mcpLoadFailures(d.stateDir(), rec).some((f) => f.server === HUB_SERVER))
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

function restartGuard(
  d: AgentsResolved,
  opts: {
    log?: (line: string) => void;
    gaveUp?: (id: string, workspace: string, error: string) => void;
    listed?: (id: string) => void;
  },
) {
  const listingTried = new Set<string>();
  const belled = new Set<string>();
  const restarted = new Set<string>();
  const bellOnce = (m: HubToolsMissing) => {
    if (belled.has(m.id)) return;
    belled.add(m.id);
    const error =
      readHubMcpInit(d.stateDir(), m.id)?.error ??
      (m.listing ? "listing Hub's tools failed" : "Hub's tools didn't load");
    opts.gaveUp?.(m.id, m.workspace, error);
    opts.log?.(
      `agent ${m.id}: ${error} again after Den's restart; not restarted again until it has Hub's tools`,
    );
  };
  return {
    restarted: (id: string) => void restarted.add(id),
    listing: (id: string, tried: boolean) =>
      void (tried ? listingTried.add(id) : listingTried.delete(id)),
    blocks(m: HubToolsMissing): boolean {
      const tried =
        restarted.has(m.id) || (m.listing && listingTried.has(m.id));
      if (tried) bellOnce(m);
      return !!tried;
    },
    forgetProven() {
      for (const id of new Set([...restarted, ...listingTried])) {
        const rec = readRecord(d.stateDir(), id);
        if (!rec || !hubMcpProven(d.stateDir(), rec)) continue;
        restarted.delete(id);
        listingTried.delete(id);
        if (belled.delete(id)) opts.listed?.(id);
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
  const told = (id: string, t: { told: true } | { told: false; why: string }) =>
    opts.log?.(
      t.told
        ? `agent ${id}: restarted to load Hub's tools`
        : `agent ${id}: restarted to load Hub's tools; its note wasn't typed (${t.why})`,
    );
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
        told(id, t);
        return;
      }
      (opts.later ?? ((f, ms) => void setTimeout(() => void f(), ms).unref()))(
        step,
        opts.heldPollMs ?? 2000,
      );
    };
    await step();
  };
  const tries = new Map<string, number>();
  const running = new Map<string, Promise<void>>();
  const guard = restartGuard(d, opts);
  return {
    async tick() {
      guard.forgetProven();
      const missing = await (opts.missing ?? hubToolsMissing)(d);
      const ids = new Set(missing.map((m) => m.id));
      for (const id of tries.keys()) if (!ids.has(id)) tries.delete(id);
      if (!missing.length || !(await opts.hubUp().catch(() => false)))
        return [];
      const max = opts.attempts();
      const began: string[] = [];
      for (const m of missing) {
        if (running.has(m.id) || notes.has(m.id)) continue;
        if (guard.blocks(m)) continue;
        const n = tries.get(m.id) ?? 0;
        if (max > 0 && n >= max) continue;
        tries.set(m.id, n + 1);
        if (m.listing) guard.listing(m.id, true);
        began.push(m.id);
        const p = restartAgent(d, m.id, m.workspace, "after-turn", {
          pollMs: opts.pollMs,
        })
          .then(() => guard.restarted(m.id))
          .then(() =>
            tell(
              m.id,
              m.workspace,
              m.listing ? LISTING_LINE : RECONNECTED_LINE,
            ),
          )
          .catch((err: unknown) => {
            if (err instanceof AgentError && err.code === "still_busy") {
              tries.set(m.id, n);
              if (m.listing) guard.listing(m.id, false);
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
