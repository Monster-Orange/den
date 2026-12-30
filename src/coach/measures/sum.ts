import type {
  AgentWeek,
  Measures,
  ReleaseFail,
  ReleaseWeek,
  Tokens,
  Waits,
} from "./types.js";

export interface MeasureFilter {
  project?: string;
  agent?: string;
}

export interface Waited {
  ms: number;
  count: number;
}

export interface Summary {
  tokens?: Tokens;
  hit?: number;
  person?: Waited;
  queue?: Waited;
  idle?: number;
  releases?: { count: number; lead?: number };
  releasesFailed?: ReleaseFail;
}

export interface MeasureRow extends Summary {
  agent: string;
  project: string;
}

const FIELDS = ["input", "output", "cacheRead", "cacheWrite", "calls"] as const;

function addTokens(all: Tokens[]): Tokens | undefined {
  if (!all.length) return undefined;
  const out = { ...all[0]! };
  for (const t of all.slice(1)) for (const k of FIELDS) out[k] += t[k];
  return out;
}

function hitRate(t: Tokens | undefined): number | undefined {
  const read = t ? t.input + t.cacheRead + t.cacheWrite : 0;
  return t && read ? t.cacheRead / read : undefined;
}

function waited(all: (Waits | undefined)[]): Waited | undefined {
  const known = all.filter((w): w is Waits => !!w);
  if (!known.length) return undefined;
  const each = known.flatMap((w) => Object.values(w));
  return { ms: each.reduce((a, b) => a + b, 0), count: each.length };
}

function total(agents: AgentWeek[]): Summary {
  const tokens = addTokens(agents.flatMap((a) => a.tokens ?? []));
  const idle = agents.flatMap((a) => a.idle ?? []);
  return {
    tokens,
    hit: hitRate(tokens),
    person: waited(agents.map((a) => a.person)),
    queue: waited(agents.map((a) => a.queue)),
    idle: idle.length ? idle.reduce((a, b) => a + b, 0) : undefined,
  };
}

function middle(all: number[]): number | undefined {
  const s = [...all].sort((a, b) => a - b);
  const half = s.length >> 1;
  if (!s.length) return undefined;
  return s.length % 2 ? s[half] : (s[half - 1]! + s[half]!) / 2;
}

function released(
  repos: ReleaseWeek[],
): Pick<Summary, "releases" | "releasesFailed"> {
  if (!repos.length) return {};
  const unread = repos.find((r) => r.count === undefined);
  if (unread) return { releasesFailed: unread.failed ?? "unknown" };
  const lead = middle(repos.flatMap((r) => r.leads ?? []));
  return {
    releases: {
      count: repos.reduce((n, r) => n + r.count!, 0),
      ...(lead === undefined ? {} : { lead }),
    },
  };
}

export function summarize(
  weeks: Measures["weeks"],
  week: string,
  filter: MeasureFilter,
): Summary & { rows: MeasureRow[] } {
  const chosen = Object.entries(weeks[week]?.agents ?? {}).filter(
    ([id, a]) =>
      (!filter.agent || id === filter.agent) &&
      (!filter.project || a.project === filter.project),
  );
  return {
    ...total(chosen.map(([, a]) => a)),
    ...(filter.agent
      ? {}
      : released(
          Object.values(weeks[week]?.releases ?? {}).filter(
            (r) => !filter.project || r.projects.includes(filter.project),
          ),
        )),
    rows: chosen.map(([agent, a]) => ({
      agent,
      project: a.project,
      ...total([a]),
    })),
  };
}

export const firstWeek = (weeks: Measures["weeks"]): string | undefined =>
  Object.keys(weeks).sort()[0];

export function stepWeek(week: string, by: number): string {
  const d = new Date(`${week}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7 * by);
  return d.toISOString().slice(0, 10);
}

export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min >= 1_440) {
    const h = Math.round((min % 1_440) / 60);
    return `${Math.floor(min / 1_440)} d${h ? ` ${h} h` : ""}`;
  }
  if (min < 60) return `${min} min`;
  const rest = min % 60;
  return `${Math.floor(min / 60)} h${rest ? ` ${rest} min` : ""}`;
}

export function tokenCount(n: number): string {
  if (n < 1_000) return String(n);
  if (n < 100_000) return `${Math.round(n / 1_000)} k`;
  const m = n / 1_000_000;
  return `${m.toFixed(m < 10 ? 2 : 1)} M`;
}
