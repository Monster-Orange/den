import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { writeFileAtomic } from "./atomic-write.js";
import { getStateDir } from "./paths.js";

export type SettingChange = { at: string; by: string };

const fileIn = (dir: string) => path.join(dir, "setting-changes.json");

export function readSettingChanges(dir: string): Record<string, SettingChange> {
  try {
    const v = JSON.parse(fs.readFileSync(fileIn(dir), "utf-8")) as unknown;
    return v && typeof v === "object"
      ? (v as Record<string, SettingChange>)
      : {};
  } catch {
    return {};
  }
}

export function noteSettingChange(
  dir: string,
  keys: string[],
  by: string,
  at = new Date().toISOString(),
): void {
  if (!keys.length) return;
  const all = readSettingChanges(dir);
  for (const k of keys) all[k] = { at, by };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileAtomic(fileIn(dir), JSON.stringify(all, null, 1) + "\n");
}

export const settingWriter = () =>
  /^agent:(.+)$/.exec(process.env.DEN_AGENT ?? "")?.[1] ??
  os.userInfo().username;

function leaves(
  value: unknown,
  at = "",
  out = new Map<string, string>(),
): Map<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value))
    for (const [k, v] of Object.entries(value))
      leaves(v, at ? `${at}.${k}` : k, out);
  else if (at && value !== undefined) out.set(at, JSON.stringify(value));
  return out;
}

function differing(a: Map<string, string>, b: Map<string, string>) {
  return [...new Set([...a.keys(), ...b.keys()])].filter(
    (k) => a.get(k) !== b.get(k),
  );
}

export const changedPaths = (before: unknown, after: unknown): string[] =>
  differing(leaves(before), leaves(after));

function record(dir: () => string, keys: () => string[], by?: string): void {
  try {
    const changed = keys();
    if (changed.length)
      noteSettingChange(dir(), changed, by ?? settingWriter());
  } catch (err) {
    process.stderr.write(`setting-changes: not recorded: ${String(err)}\n`);
  }
}

function parsed(read: () => string): unknown {
  try {
    return yaml.parse(read());
  } catch {
    return {};
  }
}

let wrote = { file: "", text: "", leaves: new Map<string, string>() };

function textOf(file: string): string {
  try {
    return fs.readFileSync(file, "utf-8");
  } catch {
    return "";
  }
}

export function writeUserFile(
  file: string,
  text: string,
  o: { by?: string; stateDir?: string; value?: unknown } = {},
): void {
  const now = textOf(file);
  const before =
    wrote.file === file && wrote.text === now
      ? wrote.leaves
      : leaves(parsed(() => now));
  writeFileAtomic(file, text);
  const after = leaves(o.value ?? parsed(() => text));
  wrote = { file, text, leaves: after };
  record(
    () => o.stateDir ?? getStateDir(),
    () => differing(before, after),
    o.by,
  );
}

const PROJECT = "project/";

export function saveProjectsFile(
  file: string,
  out: { workspaces?: object },
  before: { workspaces?: object },
): void {
  writeFileAtomic(file, yaml.stringify(out));
  const a = (before.workspaces ?? {}) as Record<string, unknown>;
  const b = (out.workspaces ?? {}) as Record<string, unknown>;
  record(getStateDir, () =>
    Object.keys(b).flatMap((name) =>
      changedPaths(a[name], b[name]).map((k) => `${PROJECT}${name}/${k}`),
    ),
  );
}

export function saveGateSettings(
  dir: string,
  settings: object,
  by?: string,
): void {
  const file = path.join(dir, "settings.json");
  let before: unknown = {};
  try {
    before = JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    before = {};
  }
  writeFileAtomic(file, JSON.stringify(settings, null, 2) + "\n");
  record(
    () => dir,
    () => changedPaths(before, settings).map((k) => `gate_slots.${k}`),
    by,
  );
}

export function projectSettingFields(
  project: string,
  ws: { agents?: { max_per_project?: unknown } } | undefined,
) {
  const cap = ws?.agents?.max_per_project;
  const prefix = `${PROJECT}${project}/`;
  return {
    agents_max_per_project: typeof cap === "number" ? cap : null,
    changed: Object.fromEntries(
      Object.entries(readSettingChanges(getStateDir()))
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => [k.slice(prefix.length), v]),
    ),
  };
}
