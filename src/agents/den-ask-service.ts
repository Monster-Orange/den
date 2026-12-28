import { listRecords } from "../shared/agents/records.js";
import { readUserConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { JOURNAL_LEAD_ROLES } from "../hub-link/journal-reach.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import { DEN_ASK_DOCS_LINK, acceptDenAsks } from "../shared/den-ask/accept.js";
import {
  appendLog,
  askDir,
  denIdOf,
  type ProjectFact,
} from "../shared/den-ask/store.js";
import { DenAskWatch } from "../shared/den-ask/watch.js";
import type { AgentsResolved } from "./deps-cli.js";

const BEAT_MS = 15_000;

let timer: NodeJS.Timeout | null = null;

export async function factsOf(d: AgentsResolved): Promise<ProjectFact[]> {
  const { personaLookup } = await import("./rows-cli.js");
  const { runningAgentIds } = await import("./running-ids.js");
  const find = personaLookup(d);
  const records = listRecords(getStateDir());
  const out: ProjectFact[] = [];
  for (const project of Object.keys(readWorkspacesFile().workspaces ?? {})) {
    const running = await runningAgentIds(d, project);
    const mine = records.filter((r) => r.workspace === project);
    const leads = mine.filter((r) =>
      JOURNAL_LEAD_ROLES.includes(find(r)?.role ?? ""),
    );
    const live = (id: string) => running.has(id);
    const agents = mine.map((r) => r.id).filter(live);
    const sole = agents.length === 1 ? { id: agents[0]! } : undefined;
    const lead = leads.find((r) => live(r.id)) ?? leads[0] ?? sole;
    out.push({
      project,
      ...(lead ? { lead: lead.id } : {}),
      running: lead ? live(lead.id) : false,
      agents,
    });
  }
  return out;
}

export function startDenAsk(o: {
  cli: string;
  log: (line: string) => void;
  deps: () => AgentsResolved;
}): void {
  if (timer) return;
  let w: DenAskWatch | null = null;
  let busy = false;
  const beat = async () => {
    if (busy) return;
    busy = true;
    try {
      if (!w) {
        const { typeIntoAgent } = await import("../outbox/send.js");
        const d = o.deps();
        const dir = askDir();
        const den = denIdOf(o.cli, getStateDir());
        w = new DenAskWatch({
          dir,
          den,
          now: Date.now,
          facts: () => factsOf(d),
          accepts: () => acceptDenAsks(readUserConfig()),
          docsLink: DEN_ASK_DOCS_LINK,
          type: async (agent, text, once) =>
            typeIntoAgent(d, agent, text, {
              sender: { kind: "den" },
              ...once,
            }),
          log: (l) => {
            appendLog(dir, den, { at: Date.now(), ...l });
            o.log(`den-ask ${l.code} ${l.id} ${l.agent}`);
          },
        });
      }
      await w.tick();
    } catch (e) {
      o.log(`den-ask: ${(e as Error).message}`);
    } finally {
      busy = false;
    }
  };
  timer = setInterval(() => void beat(), BEAT_MS);
  timer.unref();
  void beat();
}

export function stopDenAsk(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
