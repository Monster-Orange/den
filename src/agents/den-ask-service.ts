import { listRecords } from "../shared/agents/records.js";
import { readUserConfig } from "../shared/den-config.js";
import { getStateDir } from "../shared/paths.js";
import { fullLink, peopleWebUrl } from "../shared/agent-links.js";
import { JOURNAL_LEAD_ROLES } from "../hub-link/journal-reach.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import {
  ACCEPT_DEN_ASKS_LINK,
  acceptDenAsks,
} from "../shared/den-ask/accept.js";
import {
  appendLog,
  askDir,
  type ProjectFact,
} from "../shared/den-ask/store.js";
import { DenAskWatch } from "../shared/den-ask/watch.js";
import type { AgentsResolved } from "./deps-cli.js";

const BEAT_MS = 15_000;

let timer: NodeJS.Timeout | null = null;

async function factsOf(d: AgentsResolved): Promise<ProjectFact[]> {
  const { listAgents, personaLookup } = await import("./rows-cli.js");
  const find = personaLookup(d);
  const records = listRecords(getStateDir());
  const out: ProjectFact[] = [];
  for (const project of Object.keys(readWorkspacesFile().workspaces ?? {})) {
    const rows = await listAgents(d, project, { startHost: false });
    const leads = records.filter(
      (r) =>
        r.workspace === project &&
        JOURNAL_LEAD_ROLES.includes(find(r)?.role ?? ""),
    );
    const live = (id: string) =>
      rows.some((r) => r.agent === id && r.state === "running");
    const lead = leads.find((r) => live(r.id)) ?? leads[0];
    out.push({
      project,
      ...(lead ? { lead: lead.id } : {}),
      running: lead ? live(lead.id) : false,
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
        w = new DenAskWatch({
          dir,
          den: o.cli,
          now: Date.now,
          facts: () => factsOf(d),
          accepts: () => acceptDenAsks(readUserConfig()),
          settingLink: (() => {
            const at = peopleWebUrl();
            return at
              ? fullLink(at, ACCEPT_DEN_ASKS_LINK)
              : ACCEPT_DEN_ASKS_LINK;
          })(),
          type: async (agent, text) =>
            typeIntoAgent(d, agent, text, { sender: { kind: "den" } }),
          log: (l) => {
            appendLog(dir, o.cli, { at: Date.now(), ...l });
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
