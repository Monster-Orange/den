import { listRecords, type AgentRecord } from "../../shared/agents/records.js";
import { getStateDir } from "../../shared/paths.js";
import { queueLine } from "../../hub-link/queued-line.js";

export const LEAD_ROLES: readonly string[] = ["lead", "orchestrator"];

export interface LeadCandidate {
  id: string;
  workspace: string;
  role?: string;
  running: boolean;
  startedAt: string;
}

export function pickLead(
  all: readonly LeadCandidate[],
  workspace: string,
  asker: string,
): string | null {
  const leads = all.filter(
    (a) =>
      a.workspace === workspace &&
      a.running &&
      LEAD_ROLES.includes(a.role ?? ""),
  );
  if (leads.some((a) => a.id === asker)) return null;
  leads.sort(
    (x, y) =>
      x.startedAt.localeCompare(y.startedAt) || x.id.localeCompare(y.id),
  );
  return leads[0]?.id ?? null;
}

export function leadAskText(
  name: string,
  agent: string,
  question: string,
): string {
  const q = question.replace(/\s+/g, " ").trim();
  return (
    `Den: ${name} (agent ${agent}) in your project asked: "${q}". ` +
    `You are this project's lead, so it came to you, not to your person. ` +
    `If it needs a person's decision, ask them with ask_human and name ${name}; ` +
    `otherwise decide it and tell ${name} through its work item or pull request.`
  );
}

export async function leadCandidates(): Promise<LeadCandidate[]> {
  const [{ webDeps }, { personaLookup }] = await Promise.all([
    import("../../agents/agent-routes.js"),
    import("../../agents/agent-ops.js"),
  ]);
  const d = webDeps();
  const records = listRecords(getStateDir()).filter(
    (r: AgentRecord) => !r.stoppedAt,
  );
  let live: Set<string> | null = null;
  const c = await d.connectExisting().catch(() => null);
  if (c)
    try {
      live = new Set(
        (await c.list()).filter((x) => !x.exited).map((x) => x.ref.id),
      );
    } finally {
      c.close();
    }
  if (!live) return [];
  const find = personaLookup(d);
  return records.map((r) => ({
    id: r.id,
    workspace: r.workspace,
    role: find(r)?.role,
    running: live.has(r.session.id),
    startedAt: r.startedAt,
  }));
}

export async function tellRepoLead(
  repo: string,
  text: string,
  agent?: string,
): Promise<boolean> {
  const workspace = repo.split("/")[1] ?? repo;
  const lead = agent || pickLead(await leadCandidates(), workspace, "");
  return lead ? tellLead(lead, text) : false;
}

export async function tellLead(
  lead: string,
  text: string,
  o: { stateDir?: string; relay?: Parameters<typeof queueLine>[3] } = {},
): Promise<boolean> {
  try {
    return await queueLine(o.stateDir ?? getStateDir(), lead, text, o.relay);
  } catch {
    return false;
  }
}

export function leadStuckText(
  agent: string,
  name: string,
  words: string,
): string {
  return `Den: ${name} (agent ${agent}) is stopped on a dialog and takes no work until someone answers it in its terminal. It reads: ${words}. Ask your person to answer it.`;
}
