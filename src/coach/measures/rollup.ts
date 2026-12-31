import * as fs from "fs";
import * as path from "path";
import {
  readConversations,
  writePrivate,
  type AgentRecord,
} from "../../shared/agents/records.js";
import { sourceFor, type UsageSource } from "../../shared/usage/sources.js";
import type { AskStats } from "../asks.js";
import { coachDir } from "../store.js";
import { readTurns, type Turns } from "./turns.js";
import type {
  AgentWeek,
  MeasuredWeek,
  Measures,
  ReleaseWeek,
  RepoReleases,
  Waits,
} from "./types.js";
import { heldWaits, outside, queueWaits, type Wait } from "./waits.js";
import { addWeeks, weekKey, weekOf, weekStart } from "./week.js";

export const IDLE_MINUTES = 10;
const WEEKS_BACK = 3;
const WEEKS_AGAIN = 1;
const APPROVALS_KEPT_MS = 7 * 86_400_000;

export interface CollectOptions {
  stateDir: string;
  gateDir: string;
  now: number;
  idleMinutes?: number;
  records: readonly AgentRecord[];
  source?: (runtime: string) => UsageSource | undefined;
  files?: (rec: AgentRecord) => string[];
  asks?: (file: string, opts: { since: number }) => Promise<AskStats>;
  releases?: (since: number) => Promise<RepoReleases>;
}

const measuresFile = (stateDir: string) =>
  path.join(coachDir(stateDir), "measures.json");

export function readMeasures(stateDir: string): Measures | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(measuresFile(stateDir), "utf-8"),
    ) as Measures;
    return v?.version === 1 ? v : null;
  } catch {
    return null;
  }
}

const touched = (file: string, since: number): boolean => {
  try {
    return fs.statSync(file).mtimeMs >= since;
  } catch {
    return false;
  }
};

function sourced(o: CollectOptions, rec: AgentRecord) {
  const src = (o.source ?? sourceFor)(rec.runtime);
  const ids = readConversations(o.stateDir, rec).map((c) => c.id);
  return {
    files: o.files
      ? o.files(rec)
      : [...new Set(ids.flatMap((id) => src?.agentFiles(id) ?? []))],
    asks: o.asks ?? src?.asks,
  };
}

async function personWaits(
  asks: CollectOptions["asks"],
  agent: string,
  files: string[],
  since: number,
): Promise<Wait[]> {
  const asked: Wait[] = [];
  for (const file of asks ? files : []) {
    for (const a of (await asks!(file, { since })).asks)
      if (a.answeredAt !== undefined)
        asked.push({
          id: `ask:${a.at}`,
          agent,
          span: [a.at, a.answeredAt],
        });
  }
  return asked;
}

const inWeek = (waits: Wait[], key: string): Waits =>
  Object.fromEntries(
    waits
      .filter((w) => weekOf(w.span[0]) === key)
      .map((w) => [w.id, w.span[1] - w.span[0]]),
  );

function merged(
  kept: AgentWeek | undefined,
  now: AgentWeek,
  covered: { person: boolean; queue: boolean },
  found: { person: Waits; queue: Waits },
): AgentWeek {
  const out: AgentWeek = { ...now };
  if ((kept?.tokens?.calls ?? 0) > (now.tokens?.calls ?? 0)) {
    out.tokens = kept!.tokens;
    out.idle = kept!.idle;
  }
  for (const k of ["person", "queue"] as const) {
    const any = !!Object.keys(found[k]).length;
    if (kept?.[k] || (covered[k] && (out.tokens || any)))
      out[k] = { ...kept?.[k], ...found[k] };
  }
  return out;
}

function idleIn(
  turns: Turns,
  key: string,
  threshold: number,
  waits: Wait[],
): number {
  return turns.gaps
    .filter((g) => weekOf(g[0]) === key && g[1] - g[0] > threshold)
    .reduce(
      (n, g) =>
        n +
        outside(
          g,
          waits.map((w) => w.span),
        ),
      0,
    );
}

function releaseWeeks(
  read: RepoReleases,
  key: string,
  kept: Record<string, ReleaseWeek> | undefined,
): Record<string, ReleaseWeek> {
  const out = { ...kept };
  for (const [repo, { projects, releases, failed }] of Object.entries(read)) {
    if (!releases) {
      if (out[repo]?.count === undefined) out[repo] = { projects, failed };
      continue;
    }
    const these = releases.filter((r) => weekOf(r.at) === key);
    const leads = these.flatMap((r) => r.lead ?? []);
    out[repo] = {
      projects,
      count: these.length,
      ...(leads.length ? { leads } : {}),
    };
  }
  return out;
}

export async function collectMeasures(o: CollectOptions): Promise<Measures> {
  const idleMinutes = o.idleMinutes ?? IDLE_MINUTES;
  const kept = readMeasures(o.stateDir);
  const current = weekStart(o.now);
  const back = kept ? WEEKS_AGAIN : WEEKS_BACK;
  const starts = Array.from({ length: back + 1 }, (_, i) =>
    addWeeks(current, -i),
  );
  const since = starts[starts.length - 1]!;
  const held = heldWaits(o.stateDir);
  const queue = queueWaits(o.gateDir, o.stateDir);
  const weeks: Record<string, MeasuredWeek> = { ...kept?.weeks };
  const found: Record<string, Record<string, AgentWeek>> = {};
  for (const rec of o.records) {
    const from = sourced(o, rec);
    const files = from.files.filter((f) => touched(f, since));
    const turns = await readTurns(files);
    const person = [
      ...(held ?? []).filter((w) => w.agent === rec.id),
      ...(await personWaits(from.asks, rec.id, files, since)),
    ];
    const queued = queue.waits.filter((w) => w.agent === rec.id);
    for (const start of starts) {
      const key = weekKey(start);
      const tokens = turns.tokens.get(key);
      const minutes = kept?.weeks[key]?.idleMinutes ?? idleMinutes;
      const idle = tokens
        ? idleIn(turns, key, minutes * 60_000, [...person, ...queued])
        : undefined;
      (found[key] ??= {})[rec.id] = merged(
        kept?.weeks[key]?.agents[rec.id],
        {
          project: rec.workspace,
          ...(tokens ? { tokens, idle } : {}),
        },
        {
          person: !!held && start >= o.now - APPROVALS_KEPT_MS,
          queue: queue.since <= start,
        },
        {
          person: held ? inWeek(person, key) : {},
          queue: inWeek(queued, key),
        },
      );
    }
  }
  const read = o.releases
    ? await o.releases(since).catch(() => undefined)
    : undefined;
  if (read && Object.keys(read).length)
    for (const start of starts) found[weekKey(start)] ??= {};
  for (const [key, agents] of Object.entries(found)) {
    const releases = read
      ? releaseWeeks(read, key, weeks[key]?.releases)
      : weeks[key]?.releases;
    weeks[key] = {
      at: new Date(o.now).toISOString(),
      idleMinutes: kept?.weeks[key]?.idleMinutes ?? idleMinutes,
      agents: { ...weeks[key]?.agents, ...agents },
      ...(releases ? { releases } : {}),
    };
  }
  const out: Measures = { version: 1, weeks };
  writePrivate(measuresFile(o.stateDir), JSON.stringify(out) + "\n");
  return out;
}
