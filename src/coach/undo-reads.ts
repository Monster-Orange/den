import * as fs from "fs";
import * as path from "path";
import {
  readGrants,
  realPath,
  removeReadGrant,
  type ReadGrant,
} from "../agents/read-grants.js";
import { writePrivate } from "../shared/agents/records.js";
import type { ApplyLink, ReadAsk } from "./applies.js";

interface Asked {
  state: string;
  actor: string;
  coach?: unknown;
  args: Readonly<Record<string, unknown>>;
}

export interface UndoReadsDeps {
  stateDir: string;
  home: string;
  finding: (id: string) => { agent?: string; workspace?: string } | undefined;
  restart: (agent: string, project: string) => void;
  queue: () => {
    get: (id: string) => Asked | null | undefined;
    withdraw: (id: string, actor: string) => { ok: boolean };
    settled: (id: string) => Promise<unknown>;
  };
}

export interface ReadsUndone {
  cut: string[];
  back: string[];
  still: string[];
}

export interface AskedFolder {
  full: string;
  agent: string;
  workspace: string;
}

type LeftRead = AskedFolder & { path: string };

const GONE = new Set(["denied", "expired", "withdrawn", "lost"]);

function targetOf(
  d: UndoReadsDeps,
  id: string,
  r: ReadAsk,
  a: Asked | null | undefined,
): LeftRead | null {
  const kept = readStore<AskedFolder>(askedFile(d.stateDir))[r.approval];
  const f = kept || a ? undefined : d.finding(id);
  const shown = f ? r.path.replace(/^~(?=\/)/, () => d.home) : undefined;
  const full = kept?.full ?? a?.args.path ?? (shown && realPath(shown));
  const agent = kept?.agent ?? a?.args.agent ?? f?.agent;
  const workspace = kept?.workspace ?? a?.args.project ?? f?.workspace;
  return typeof full === "string" &&
    typeof agent === "string" &&
    typeof workspace === "string"
    ? { path: r.path, full, agent, workspace }
    : null;
}

const sameFolder = (a: LeftRead, b: LeftRead | null) =>
  !!b &&
  a.full === b.full &&
  a.agent === b.agent &&
  a.workspace === b.workspace;

const covers = (grants: readonly ReadGrant[], full: string) =>
  grants.some(
    (g) => g.path === full || (!g.file && full.startsWith(g.path + path.sep)),
  );

export async function takeBackReads(
  d: UndoReadsDeps,
  id: string,
  link: ApplyLink,
  others: readonly (readonly [string, ApplyLink])[],
): Promise<ReadsUndone> {
  const out: ReadsUndone = { cut: [], back: [], still: [] };
  const left: LeftRead[] = [];
  const restart = new Map<string, LeftRead>();
  const queue = d.queue();
  for (const r of link.reads ?? []) {
    let asked = queue.get(r.approval);
    const t = targetOf(d, id, r, asked);
    if (!t) continue;
    const needed = () =>
      others.some(([other, o]) =>
        o.reads?.some((x) => {
          const q = queue.get(x.approval);
          return (
            (x.approval === r.approval ||
              sameFolder(t, targetOf(d, other, x, q))) &&
            !GONE.has(q?.state ?? "")
          );
        }),
      );
    if (asked?.state === "pending") {
      if (needed() || !asked.coach) continue;
      if (queue.withdraw(r.approval, asked.actor).ok) {
        out.back.push(r.path);
        continue;
      }
      asked = queue.get(r.approval);
    }
    if (asked?.state === "running" || asked?.state === "pending") {
      await queue.settled(r.approval);
      asked = queue.get(r.approval);
    }
    const grant = readGrants(d.stateDir, t).find((g) => g.path === t.full);
    const brought =
      grant?.by === "coach" && (!asked || asked.state === "done") && !needed();
    if (brought) {
      removeReadGrant(d.stateDir, t, t.full);
      restart.set(`${t.workspace}/${t.agent}`, t);
    }
    if (covers(readGrants(d.stateDir, t), t.full)) {
      out.still.push(r.path);
      left.push(t);
    } else if (brought) out.cut.push(r.path);
  }
  setReadsLeft(d.stateDir, id, left);
  for (const t of restart.values()) d.restart(t.agent, t.workspace);
  return out;
}

const leftFile = (stateDir: string) =>
  path.join(stateDir, "coach", "undone-reads.json");

const askedFile = (stateDir: string) =>
  path.join(stateDir, "coach", "asked-reads.json");

function readStore<T>(file: string): Record<string, T> {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, "utf-8"));
    return raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

function writeStore(file: string, value: object): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writePrivate(file, JSON.stringify(value, null, 2) + "\n");
}

export function rememberAsked(
  stateDir: string,
  approval: string,
  folder: AskedFolder,
): void {
  const file = askedFile(stateDir);
  writeStore(file, { ...readStore<AskedFolder>(file), [approval]: folder });
}

export function setReadsLeft(
  stateDir: string,
  id: string,
  left: readonly LeftRead[],
): void {
  const all = readStore<LeftRead[]>(leftFile(stateDir));
  if (!left.length && !Object.hasOwn(all, id)) return;
  const next = Object.fromEntries(
    Object.entries(all).filter(([k]) => k !== id),
  );
  if (left.length) next[id] = [...left];
  writeStore(leftFile(stateDir), next);
}

export function readsLeft(stateDir: string, id: string): string[] {
  const all = readStore<LeftRead[]>(leftFile(stateDir));
  if (!Object.hasOwn(all, id) || !Array.isArray(all[id])) return [];
  return all[id]!.filter((l) => covers(readGrants(stateDir, l), l.full)).map(
    (l) => l.path,
  );
}
