import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import {
  checkStackNamespace,
  readBlueprintStackNamespaces,
  readDenConfig,
} from "../../shared/den-config.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { getDistRoot, getStateDir } from "../../shared/paths.js";
import { stackWorkspace } from "./render.js";

export type Seen = "together" | "apart" | "unknown";

type SeenWith = Record<string, string[]>;

const file = () => path.join(getStateDir(), "stack-projects-seen.json");

function read(): SeenWith {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf-8")) as SeenWith;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
}

export function noteListed(projects: string[][]): void {
  const record = read();
  const before = JSON.stringify(record);
  for (const own of projects) {
    const others = projects.flatMap((p) => (p === own ? [] : p));
    for (const name of own)
      record[name] = [...new Set([...(record[name] ?? []), ...others])]
        .filter((n) => !own.includes(n))
        .sort();
  }
  if (JSON.stringify(record) === before) return;
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  writeFileAtomic(file(), JSON.stringify(record, null, 2) + "\n");
}

export function seenTogether(old: string[], now: string): Seen {
  const record = read();
  if (old.some((o) => record[o]?.includes(now))) return "together";
  return old.every((o) => record[o]) ? "apart" : "unknown";
}

type Entries = Record<string, { stack_namespace?: unknown }>;

export function readEntries(root: string): Entries | null {
  const file = yaml.parse(
    fs.readFileSync(
      path.join(root, "config", "local", "workspaces.yml"),
      "utf-8",
    ),
  ) as { workspaces?: Entries } | null;
  const entries = file?.workspaces;
  return entries && typeof entries === "object" && !Array.isArray(entries)
    ? entries
    : null;
}

export function ownNames(entries: Entries) {
  const config = readDenConfig();
  const blueprint = config ? readBlueprintStackNamespaces(config) : {};
  return Object.entries(entries).map(([slug, entry]) => ({
    slug,
    own: [
      slug,
      stackWorkspace(slug),
      checkStackNamespace(slug, entry?.stack_namespace),
      blueprint[slug],
    ].filter((n): n is string => !!n),
  }));
}

export function noteProjects(root: string = getDistRoot()): void {
  try {
    const entries = readEntries(root);
    if (entries) noteListed(ownNames(entries).map((p) => p.own));
  } catch {
    return;
  }
}
