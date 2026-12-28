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
}

export interface HubSkills {
  skills: HubSkill[];
  onlyPersonas: string[];
  etag?: string;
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

export function writeHubSkills(stateDir: string, kept: HubSkills): void {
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
