import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readRecord } from "../shared/agents/records.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

export interface ReadGrant {
  path: string;
  file?: true;
  by: "coach" | "person";
  at: string;
}

export interface GrantOwner {
  workspace: string;
  agent: string;
}

export interface GrantPlaces {
  stateDir: string;
  home?: string;
}

export const SECRET_NAME =
  /^(\.env(\..*)?|\.netrc|\.npmrc|id_(rsa|ed25519|ecdsa)|.*\.(pem|key|p12|keychain-db))$/i;

const PERSONAL = ["Downloads", "Documents", "Desktop"];

export const realPath = (p: string): string => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    const up = path.dirname(p);
    return up === p ? p : path.join(realPath(up), path.basename(p));
  }
};

const under = (p: string, dir: string) =>
  p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

export function readGrantRefused(target: string, at: GrantPlaces): boolean {
  const home = realPath(at.home ?? os.homedir());
  const p = realPath(path.resolve(target));
  if (under(home, p) || under(realPath(at.stateDir), p)) return true;
  if (under(p, realPath(at.stateDir))) return true;
  if (p.split(path.sep).some((part) => SECRET_NAME.test(part))) return true;
  if (!under(p, home)) return false;
  const [top, second] = path.relative(home, p).split(path.sep);
  if (top!.startsWith(".")) return true;
  return top!.toLowerCase() === "library" && second?.toLowerCase() !== "logs";
}

export function grantFor(
  refusedPath: string,
  at: GrantPlaces,
): Pick<ReadGrant, "path" | "file"> | null {
  if (readGrantRefused(refusedPath, at)) return null;
  const home = realPath(at.home ?? os.homedir());
  const file = realPath(path.resolve(refusedPath));
  const dir = path.dirname(file);
  const personal =
    dir === home || PERSONAL.some((n) => under(file, path.join(home, n)));
  if (personal) return { path: file, file: true };
  return readGrantRefused(dir, at) ? null : { path: dir };
}

const storeFile = (stateDir: string) => path.join(stateDir, "agent-reads.json");

const keyOf = (who: GrantOwner) => `${who.workspace}/${who.agent}`;

type Stored = ReadGrant & { record?: string };

const recordOf = (stateDir: string, who: GrantOwner) =>
  readRecord(stateDir, who.agent)?.recordId;

function load(stateDir: string): Record<string, Stored[]> {
  try {
    return JSON.parse(fs.readFileSync(storeFile(stateDir), "utf8")) as Record<
      string,
      Stored[]
    >;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}

export function readGrants(stateDir: string, who: GrantOwner): ReadGrant[] {
  const record = recordOf(stateDir, who);
  return (load(stateDir)[keyOf(who)] ?? [])
    .filter((g) => g.record === record)
    .map(({ record: _, ...grant }) => grant);
}

function save(stateDir: string, who: GrantOwner, grants: ReadGrant[]): void {
  const all = load(stateDir);
  const record = recordOf(stateDir, who);
  if (grants.length)
    all[keyOf(who)] = grants.map((g) => ({
      ...g,
      ...(record ? { record } : {}),
    }));
  else delete all[keyOf(who)];
  writeFileAtomic(storeFile(stateDir), `${JSON.stringify(all, null, 2)}\n`);
}

export function addReadGrant(
  stateDir: string,
  who: GrantOwner,
  grant: ReadGrant,
): void {
  const have = readGrants(stateDir, who);
  if (have.some((g) => g.path === grant.path)) return;
  save(stateDir, who, [...have, grant]);
}

export function removeReadGrant(
  stateDir: string,
  who: GrantOwner,
  target: string,
): void {
  save(
    stateDir,
    who,
    readGrants(stateDir, who).filter((g) => g.path !== target),
  );
}
