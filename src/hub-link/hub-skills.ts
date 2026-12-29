import { createHash } from "crypto";
import * as fs from "fs";
import { heldForCode } from "../agents/hub-skill-delivery.js";
import { hubCall, HubCallError } from "./hub.js";
import {
  clearHubSkills,
  hubBlobFile,
  hubSkillGrant,
  hubSkillId,
  hubSkillsKey,
  keepHubBlob,
  readHubSkills,
  writeHubSkills,
  type HubSkill,
  type HubSkillFile,
  type HubSkillFrom,
} from "../shared/agents/hub-skills-store.js";

export const SKILLS_PATH = "/api/skills";
const MAX_SKILLS = 1000;
const MAX_FILES = 200;
const MAX_FILE = 1024 * 1024;
const MAX_SKILL = 5 * MAX_FILE;
const SKILL_ID = /^([a-z0-9][a-z0-9-]{0,63}):([a-z0-9][a-z0-9-]{0,63})$/;
const SHA = /^[0-9a-f]{64}$/;
const SEGMENT = /^[^./\\\p{Cc}][^/\\\p{Cc}]{0,127}$/u;

export type SkippedWhy =
  | "bad_row"
  | "file_missing"
  | "file_mismatch"
  | "file_failed";

export type HubSkillsSync =
  | {
      state: "ok";
      count: number;
      skipped: { skill: string; why: SkippedWhy }[];
    }
  | {
      state: "unlinked" | "none" | "rejected" | "forbidden" | "unreachable";
    };

type Hub = { url: string; token: string; company?: string };
type Opts = {
  fetch?: typeof fetch;
  timeoutMs?: number;
  askFirst?: boolean;
};

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function parseFile(v: unknown): HubSkillFile | null {
  const f = record(v);
  if (typeof f.path !== "string" || typeof f.sha256 !== "string") return null;
  if (!f.path.split("/").every((s) => SEGMENT.test(s))) return null;
  const bytes = f.bytes as number;
  if (!SHA.test(f.sha256) || !Number.isSafeInteger(bytes)) return null;
  if (bytes < 0 || bytes > MAX_FILE) return null;
  return { path: f.path, sha256: f.sha256, bytes, code: f.code === true };
}

function parseFrom(v: unknown): HubSkillFrom[] {
  return list(v).flatMap((x): HubSkillFrom[] => {
    const f = record(x);
    if (f.kind === "company" || f.kind === "person") return [{ kind: f.kind }];
    if (f.kind === "persona" && typeof f.slug === "string")
      return [{ kind: "persona", slug: f.slug }];
    if (f.kind !== "project" || typeof f.name !== "string") return [];
    const workspaces = list(f.workspaces).filter((w) => typeof w === "string");
    return [{ kind: "project", name: f.name, workspaces }];
  });
}

const sha = (v: unknown) => (typeof v === "string" && SHA.test(v) ? v : null);

function pageOn(origin: string, v: unknown): { url?: string } {
  try {
    const url = new URL(typeof v === "string" ? v : "");
    return url.origin === origin ? { url: url.href } : {};
  } catch {
    return {};
  }
}

function parseRow(v: unknown, key: string, base: string): HubSkill | null {
  const r = record(v);
  const id = SKILL_ID.exec(typeof r.skill === "string" ? r.skill : "");
  if (!id || !Number.isSafeInteger(r.version)) return null;
  const rows = list(r.files);
  if (rows.length > MAX_FILES) return null;
  const files = rows.map(parseFile).filter((f) => f !== null);
  const total = files.reduce((n, f) => n + f.bytes, 0);
  if (files.length !== rows.length || total > MAX_SKILL) return null;
  if (!files.some((f) => f.path === "SKILL.md")) return null;
  return {
    pack: id[1],
    ...(typeof r.packId === "string" && r.packId && r.packId.length <= 200
      ? { packId: r.packId }
      : {}),
    name: id[2],
    version: r.version as number,
    draft: r.draft === true,
    description: typeof r.description === "string" ? r.description : "",
    hasCode: r.hasCode === true,
    codeHash: sha(r.codeHash),
    codeApproved: sha(r.codeApproved),
    ...pageOn(new URL(base).origin, r.url),
    from: parseFrom(r.from),
    files,
    key,
  };
}

async function fileBytes(
  base: string,
  hub: Hub,
  sha256: string,
  opts: Opts,
): Promise<Uint8Array | null> {
  const res = await (opts.fetch ?? fetch)(
    `${base}${SKILLS_PATH}/files/${sha256}`,
    {
      headers: { Authorization: `Bearer ${hub.token}` },
      redirect: "error",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
    },
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    const kind =
      res.status === 401
        ? "rejected"
        : res.status === 403
          ? "forbidden"
          : "unreachable";
    throw new HubCallError(kind, `Hub answered ${res.status}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function fetchFiles(
  stateDir: string,
  base: string,
  hub: Hub,
  skill: HubSkill,
  opts: Opts,
  stopped: boolean,
): Promise<SkippedWhy | null> {
  for (const f of skill.files) {
    if (fs.existsSync(hubBlobFile(stateDir, skill.key, f.sha256))) continue;
    if (stopped) return "file_failed";
    const bytes = await fileBytes(base, hub, f.sha256, opts);
    if (!bytes) return "file_missing";
    const got = createHash("sha256").update(bytes).digest("hex");
    if (bytes.length !== f.bytes || got !== f.sha256) return "file_mismatch";
    keepHubBlob(stateDir, skill.key, f.sha256, bytes);
  }
  return null;
}

const noAnswer = (e: unknown) => !(e instanceof HubCallError);

type Round = { slow: string; unreached: string[] };
const lastRound = new Map<string, Round>();

function downloadOrder(rows: unknown[], round: Round | undefined) {
  const rank = (row: unknown) => {
    const id = String(record(row).skill ?? "");
    if (round?.unreached.includes(id)) return 0;
    return id === round?.slow ? 2 : 1;
  };
  return rows
    .map((row, at) => ({ row, at, rank: rank(row) }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at);
}

async function keepRows(
  stateDir: string,
  base: string,
  hub: Hub,
  body: Record<string, unknown>,
  opts: Opts,
) {
  const key = hubSkillsKey(base, hub.company);
  const recalled = new Set(
    list(body.recalled).map((x) => `${record(x).skill}@${record(x).version}`),
  );
  const rows = list(body.skills).slice(0, MAX_SKILLS);
  const roundKey = `${stateDir}|${key}`;
  const results = new Map<
    number,
    { skill: HubSkill | null; why: SkippedWhy | null }
  >();
  const unreached: string[] = [];
  let failure: unknown = null;
  let slow = "";
  let stopped = false;
  for (const { row, at } of downloadOrder(rows, lastRound.get(roundKey))) {
    const skill = parseRow(row, key, base);
    const id = String(record(row).skill ?? "");
    let why: SkippedWhy | null = "bad_row";
    if (skill)
      try {
        why = await fetchFiles(stateDir, base, hub, skill, opts, stopped);
        if (stopped && why === "file_failed") unreached.push(id);
      } catch (e) {
        failure ??= e;
        if (noAnswer(e)) {
          stopped = true;
          slow = id;
        }
        why = "file_failed";
      }
    results.set(at, { skill, why });
  }
  if (stopped) lastRound.set(roundKey, { slow, unreached });
  else lastRound.delete(roundKey);
  const before = readHubSkills(stateDir);
  const byId = (skills: HubSkill[]) =>
    new Map(skills.filter((s) => s.key === key).map((s) => [hubSkillId(s), s]));
  const gone = (s: HubSkill) => recalled.has(`${hubSkillId(s)}@${s.version}`);
  const held = byId(before.skills.filter((s) => !gone(s)));
  const had = byId(before.skills);
  const waited = byId(before.waiting ?? []);
  const known = new Set(before.known);
  const skills: HubSkill[] = [];
  const skipped: { skill: string; why: SkippedWhy }[] = [];
  const waiting: HubSkill[] = [];
  const stay = (last: HubSkill, now: HubSkill) => ({
    ...last,
    ...(now.packId ? { packId: now.packId } : {}),
    ...(now.url ? { url: now.url } : {}),
    from: now.from,
    also: last.also ?? last.from,
  });
  rows.forEach((row, at) => {
    const { skill, why } = results.get(at)!;
    const id = String(record(row).skill ?? "");
    const last = held.get(id);
    if (!why) {
      const same = last && hubSkillGrant(last) === hubSkillGrant(skill!);
      const forCode = !same && heldForCode(stateDir, skill!);
      const keeps = forCode && last && !heldForCode(stateDir, last);
      const used = had.has(id) || waited.has(id) || known.has(id);
      if (same || (!keeps && !(opts.askFirst && used)))
        return void skills.push(skill!);
      waiting.push(forCode ? { ...skill!, forCode: true } : skill!);
      if (last) skills.push(stay(last, skill!));
      return;
    }
    skipped.push({ skill: id, why });
    const asked = waited.get(id);
    if (asked && !gone(asked) && (opts.askFirst || asked.forCode))
      waiting.push(asked);
    if (last) skills.push(skill ? stay(last, skill) : last);
  });
  const onlyPersonas = list(body.personas)
    .map(record)
    .filter((p) => p.only === true && typeof p.slug === "string")
    .map((p) => p.slug as string);
  const listed = new Set([...skills, ...waiting].map(hubSkillId));
  const forgotten = rows
    .map((row) => String(record(row).skill ?? ""))
    .filter((id) => !listed.has(id))
    .filter((id) => had.has(id) || waited.has(id) || known.has(id));
  return { skills, onlyPersonas, waiting, forgotten, skipped, failure };
}

export async function syncHubSkills(
  stateDir: string,
  hub: Hub | null,
  opts: Opts = {},
): Promise<HubSkillsSync> {
  if (!hub) {
    clearHubSkills(stateDir);
    return { state: "unlinked" };
  }
  const base = hub.url.replace(/\/+$/, "");
  const before = readHubSkills(stateDir);
  let etag: string | null = null;
  const send = opts.fetch ?? fetch;
  const noteTag: typeof fetch = async (url, init) => {
    const res = await send(url, init);
    etag = res.headers.get("etag");
    return res;
  };
  try {
    const body = await hubCall(
      `${base}${SKILLS_PATH}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${hub.token}`,
          Accept: "application/json",
          ...(before.etag &&
          before.packIds &&
          (opts.askFirst || !before.waiting?.some((s) => !s.forCode)) &&
          before.skills.every((s) => s.codeApproved !== undefined)
            ? { "If-None-Match": before.etag }
            : {}),
        },
      },
      { ...opts, fetch: noteTag },
    );
    if (!Array.isArray(body.skills)) return { state: "unreachable" };
    const kept = await keepRows(stateDir, base, hub, body, opts);
    const { skills, onlyPersonas, waiting, forgotten, skipped, failure } = kept;
    writeHubSkills(stateDir, {
      skills,
      onlyPersonas,
      packIds: true,
      ...(waiting.length ? { waiting } : {}),
      ...(forgotten.length ? { known: forgotten } : {}),
      ...(etag && !skipped.length ? { etag } : {}),
    });
    if (failure) throw failure;
    return { state: "ok", count: skills.length, skipped };
  } catch (e) {
    if (!(e instanceof HubCallError)) return { state: "unreachable" };
    if (e.status === 304)
      return { state: "ok", count: before.skills.length, skipped: [] };
    if (e.kind === "rejected" || e.kind === "forbidden")
      return { state: e.kind };
    if (e.status === 404 || e.status === 405) {
      clearHubSkills(stateDir);
      return { state: "none" };
    }
    return { state: "unreachable" };
  }
}
