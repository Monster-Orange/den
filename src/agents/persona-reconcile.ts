import * as fs from "fs";
import * as path from "path";
import { readHubConfig } from "../hub-link/hub.js";
import { NotificationStore } from "../notifications/notifications.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import {
  followsToHub,
  hubPersonaId,
  isHubDraft,
  readHubStatus,
} from "../shared/agents/hub-personas.js";
import { listRecords, writeRecord } from "../shared/agents/records.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import type { Persona } from "../shared/agents/personas.js";
import type { AgentsResolved } from "./agent-ops.js";
import { rescueCameWithDen, type Rescue } from "./came-with-den-rescue.js";
import { personas } from "./personas-cli.js";

export interface PersonaMoved {
  agent: string;
  from: string;
  to: string;
}

export interface PersonaFlagged {
  agent: string;
  persona: string;
  code: "persona_gone_everywhere" | "persona_not_in_project";
}

export interface ReconcileOut {
  moved: PersonaMoved[];
  flagged: PersonaFlagged[];
}

const flaggedFile = (stateDir: string) =>
  path.join(stateDir, "persona-flagged.json");

function readFlagged(stateDir: string): string[] {
  try {
    const got = JSON.parse(fs.readFileSync(flaggedFile(stateDir), "utf-8"));
    return Array.isArray(got) ? got.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function hubAnswered(stateDir: string): boolean {
  if (readHubStatus(stateDir)?.state === "ok") return true;
  return !readHubConfig();
}

const pad = (n: number) => String(n).padStart(2, "0");

function setAside(file: string, now: Date): void {
  if (!fs.existsSync(file)) return;
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  let to = `${file}.bak-${day}`;
  for (let n = 2; fs.existsSync(to); n++) to = `${file}.bak-${day}-${n}`;
  fs.renameSync(file, to);
}

export function setCameWithDenAside(
  d: AgentsResolved,
  now = new Date(),
): Rescue {
  const stateDir = d.stateDir();
  const none: Rescue = { ok: true, held: new Set() };
  try {
    const dir = path.join(stateDir, "came-with-den");
    if (fs.existsSync(dir) || fs.existsSync(`${dir}.json`)) {
      const rescue = rescueCameWithDen(d);
      if (!rescue.ok) return rescue;
      process.stderr.write("came_with_den_set_aside\n");
      setAside(dir, now);
      setAside(`${dir}.json`, now);
    }
  } catch (e) {
    process.stderr.write(
      `came_with_den_not_set_aside: ${(e as Error).message}\n`,
    );
  }
  return none;
}

const packsSaid = new Set<string>();
const missedOnce = new Map<string, Set<string>>();

function sayPacksDeprecated(d: AgentsResolved): void {
  const key = d.stateDir();
  if (packsSaid.has(key)) return;
  try {
    if (!d.agentsConfig().personaPacks.length) return;
  } catch {
    return;
  }
  packsSaid.add(key);
  process.stderr.write("persona_packs_deprecated\n");
}

export function reconcileAgentPersonas(
  d: AgentsResolved,
  opts: { hubAnswered?: boolean } = {},
): ReconcileOut {
  const stateDir = d.stateDir();
  sayPacksDeprecated(d);
  const { held } = setCameWithDenAside(d);
  const out: ReconcileOut = { moved: [], flagged: [] };
  const answered = opts.hubAnswered ?? hubAnswered(stateDir);
  const byWs = new Map<string, Map<string, Persona>>();
  const known = new Set(readFlagged(stateDir));
  const stillGone = new Set<string>();
  const missedBefore = missedOnce.get(stateDir);
  const missed = new Set<string>();
  for (const rec of listRecords(stateDir)) {
    if (rec.stoppedAt || rec.endedAt || isServerScope(rec.workspace)) continue;
    if (rec.persona.startsWith("hub.")) continue;
    let all = byWs.get(rec.workspace);
    if (!all) {
      try {
        all = personas(d, rec.workspace);
      } catch {
        continue;
      }
      byWs.set(rec.workspace, all);
    }
    if (all.has(rec.persona)) continue;
    if (held.has(rec.persona) && followsToHub(rec.personaOrigin)) continue;
    const follows = followsToHub(rec.personaOrigin);
    const toHub = follows ? all.get(hubPersonaId(rec.persona)) : undefined;
    if (toHub?.origin === "hub") {
      if (isHubDraft(stateDir, toHub.id)) continue;
      writeRecord(stateDir, {
        ...rec,
        persona: toHub.id,
        personaOrigin: "hub",
      });
      out.moved.push({ agent: rec.id, from: rec.persona, to: toHub.id });
      continue;
    }
    if (!answered) continue;
    const key = `${rec.id}:${rec.persona}`;
    if (!known.has(key) && !missedBefore?.has(key)) {
      missed.add(key);
      continue;
    }
    stillGone.add(key);
    const flag: PersonaFlagged = {
      agent: rec.id,
      persona: rec.persona,
      code:
        rec.personaOrigin === "project"
          ? "persona_not_in_project"
          : "persona_gone_everywhere",
    };
    out.flagged.push(flag);
    if (known.has(key)) continue;
    process.stderr.write(
      `${flag.code} agent=${rec.id} persona=${rec.persona}\n`,
    );
    if (flag.code === "persona_not_in_project") continue;
    new NotificationStore(stateDir).post({
      kind: "service",
      subject: `persona:${rec.persona}`,
      scope: "den",
      dedupe: `persona-gone:${rec.persona}`,
      text: `${rec.persona} is not in Den Hub or on this machine any more. Agents using it keep running with the text they have.`,
      msg: { key: "bell.m.personaGone", vars: { name: rec.persona } },
    });
  }
  missedOnce.set(stateDir, missed);
  const next = [...stillGone].sort();
  if (answered && JSON.stringify(next) !== JSON.stringify([...known].sort()))
    writeFileAtomic(flaggedFile(stateDir), `${JSON.stringify(next)}\n`, {
      mode: 0o600,
    });
  return out;
}

export function startPersonaReconcile(
  d: AgentsResolved,
  log: (line: string) => void,
): void {
  const run = () => {
    try {
      reconcileAgentPersonas(d);
    } catch (e) {
      log(`  ⚠ personas: ${(e as Error).message}`);
    }
  };
  try {
    setCameWithDenAside(d);
  } catch (e) {
    log(`  ⚠ personas: ${(e as Error).message}`);
  }
  setTimeout(run, 2_000).unref();
  setInterval(run, 60_000).unref();
}
