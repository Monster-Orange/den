import * as fs from "fs";
import * as path from "path";
import { writePrivate } from "./records.js";

const HUB_FILE = "hub-standing.json";
const POC_FILE = "project-poc.json";

type Member = { agentId?: unknown; here?: unknown };

export interface GroupsAnswer {
  state?: unknown;
  groups?: unknown;
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

export function readHubStanding(stateDir: string): string[] | null {
  const v = readJson(path.join(stateDir, HUB_FILE));
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string")
    : null;
}

export function keepHubStanding(stateDir: string, answer: GroupsAnswer): void {
  const file = path.join(stateDir, HUB_FILE);
  if (answer.state === "off" || answer.state === "none") {
    fs.rmSync(file, { force: true });
    return;
  }
  if (answer.state !== "ok" || !Array.isArray(answer.groups)) return;
  const ids = new Set<string>();
  for (const g of answer.groups as { lead: Member | null; members: Member[] }[])
    for (const m of [g.lead, ...g.members])
      if (m?.here === true && typeof m.agentId === "string") ids.add(m.agentId);
  writePrivate(file, JSON.stringify([...ids].sort()) + "\n");
}

async function hubGroupsNow(): Promise<GroupsAnswer> {
  const m = await import("../../hub-link/hub-groups-view.js");
  return m.groupsView(await m.defaultHubGroupsDeps());
}

export async function refreshHubStanding(
  stateDir: string,
  connected: () => Promise<unknown>,
  groups?: () => Promise<GroupsAnswer>,
): Promise<void> {
  const read =
    groups ??
    (async () => ((await connected()) ? hubGroupsNow() : { state: "none" }));
  await read()
    .then((answer) => keepHubStanding(stateDir, answer))
    .catch(() => undefined);
}

export function readPocs(stateDir: string): Record<string, string> {
  const v = readJson(path.join(stateDir, POC_FILE));
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(
    Object.entries(v).filter(
      (e): e is [string, string] => typeof e[1] === "string",
    ),
  );
}

export function setPoc(
  stateDir: string,
  workspace: string,
  agent: string | null,
): void {
  const all = readPocs(stateDir);
  if (agent === null) delete all[workspace];
  else all[workspace] = agent;
  writePrivate(
    path.join(stateDir, POC_FILE),
    JSON.stringify(all, null, 2) + "\n",
  );
}

export function isStanding(
  stateDir: string,
  who: { id: string; workspace: string },
  persona?: { standing?: boolean },
): boolean {
  if (readPocs(stateDir)[who.workspace] === who.id) return true;
  const hub = readHubStanding(stateDir);
  return persona?.standing === true || (hub?.includes(who.id) ?? false);
}
