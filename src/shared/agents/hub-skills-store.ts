import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";
import { hubKey } from "./hub-personas.js";

export const hubSkillsKey = (url: string, company?: string) =>
  hubKey(`${url.replace(/\/+$/, "")} ${company ?? ""}`);

export interface HubSkillFile {
  path: string;
  sha256: string;
  bytes: number;
  code: boolean;
}

export type HubSkillFrom =
  | { kind: "company" | "person" }
  | { kind: "project"; name: string; workspaces: string[] }
  | { kind: "persona"; slug: string };

export interface HubSkill {
  pack: string;
  packId?: string;
  name: string;
  version: number;
  draft: boolean;
  description: string;
  hasCode: boolean;
  codeHash: string | null;
  codeApproved?: string | null;
  url?: string;
  from: HubSkillFrom[];
  also?: HubSkillFrom[];
  files: HubSkillFile[];
  key: string;
  blocked?: true;
}

export interface HubSkills {
  skills: HubSkill[];
  onlyPersonas: string[];
  etag?: string;
  packIds?: true;
  waiting?: HubSkill[];
  known?: string[];
}

export const hubSkillId = (s: Pick<HubSkill, "pack" | "name">) =>
  `${s.pack}:${s.name}`;

const dirOf = (stateDir: string) => path.join(stateDir, "hub-skills");
const offersFile = (stateDir: string) =>
  path.join(dirOf(stateDir), "offered.json");

export const hubBlobFile = (stateDir: string, key: string, sha256: string) =>
  path.join(dirOf(stateDir), key, "blobs", sha256);

export function keepHubBlob(
  stateDir: string,
  key: string,
  sha256: string,
  bytes: Uint8Array,
): void {
  writeFileAtomic(hubBlobFile(stateDir, key, sha256), bytes, { mode: 0o444 });
}

const noSkills = (): HubSkills => ({ skills: [], onlyPersonas: [] });

export function readHubSkills(stateDir: string): HubSkills {
  try {
    const v = JSON.parse(
      fs.readFileSync(offersFile(stateDir), "utf-8"),
    ) as HubSkills;
    return Array.isArray(v?.skills) && Array.isArray(v.onlyPersonas)
      ? v
      : noSkills();
  } catch {
    return noSkills();
  }
}

export const offeredHubSkills = (stateDir: string): HubSkill[] =>
  readHubSkills(stateDir).skills;

const packsFile = (stateDir: string) =>
  path.join(dirOf(stateDir), "packs.json");

function readPackNames(stateDir: string): Map<string, string[]> {
  try {
    const v = JSON.parse(
      fs.readFileSync(packsFile(stateDir), "utf-8"),
    ) as object;
    return new Map(Object.entries(v).filter(([, ids]) => Array.isArray(ids)));
  } catch {
    return new Map();
  }
}

function keepPackNames(stateDir: string, skills: HubSkill[]): void {
  const names = readPackNames(stateDir);
  let added = false;
  for (const { pack, packId } of skills) {
    const ids = names.get(pack) ?? [];
    if (!packId || ids.includes(packId)) continue;
    names.set(pack, [...ids, packId]);
    added = true;
  }
  if (added)
    writeFileAtomic(
      packsFile(stateDir),
      `${JSON.stringify(Object.fromEntries(names))}\n`,
    );
}

export function hubSkillsOffIn(
  stateDir: string,
  offered?: HubSkill[],
): (off: readonly string[]) => string[] {
  let read: { names: Map<string, string[]>; skills: HubSkill[] } | undefined;
  return (off) => {
    const { names, skills } = (read ??= {
      names: readPackNames(stateDir),
      skills: offered ?? offeredHubSkills(stateDir),
    });
    const now = off.flatMap((id) => {
      const [pack, name] = id.split(":");
      const ids = names.get(pack);
      if (!ids && skills.some((s) => hubSkillId(s) === id)) return [id];
      const same = skills.filter(
        (s) => s.name === name && (!ids || !s.packId || ids.includes(s.packId)),
      );
      return same.length ? same.map(hubSkillId) : [id];
    });
    return [...new Set(now)];
  };
}

export const hubSkillGrant = (s: HubSkill) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        hubSkillId(s),
        s.version,
        s.codeHash,
        s.files.map((f) => [f.path, f.sha256]).sort(),
      ]),
    )
    .digest("hex");

export function allowHubSkill(
  stateDir: string,
  id: string,
  grant: string,
): boolean {
  const kept = readHubSkills(stateDir);
  const next = kept.waiting?.find(
    (s) => hubSkillId(s) === id && hubSkillGrant(s) === grant,
  );
  if (!next || next.blocked) return false;
  writeHubSkills(stateDir, {
    ...kept,
    skills: [...kept.skills.filter((s) => hubSkillId(s) !== id), next],
    waiting: kept.waiting!.filter((s) => s !== next),
  });
  return true;
}

export function writeHubSkills(stateDir: string, kept: HubSkills): void {
  keepPackNames(stateDir, kept.skills);
  writeFileAtomic(offersFile(stateDir), `${JSON.stringify(kept)}\n`);
}

export function clearHubSkills(stateDir: string): void {
  if (fs.existsSync(offersFile(stateDir)))
    writeHubSkills(stateDir, { skills: [], onlyPersonas: [] });
}

export function hubSkillFile(
  stateDir: string,
  skill: HubSkill,
  file: string,
): string {
  const f = skill.files.find((x) => x.path === file);
  if (!f) throw new Error(`${hubSkillId(skill)} has no file ${file}`);
  return hubBlobFile(stateDir, skill.key, f.sha256);
}
