import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "./atomic-write.js";
import { readUserConfig, writeUserConfig } from "./den-config.js";
import { getStateDir } from "./paths.js";

export type SettingChange = { at: string; by: string };

const fileIn = (stateDir: string) =>
  path.join(stateDir, "setting-changes.json");

export function readSettingChanges(
  stateDir: string,
): Record<string, SettingChange> {
  try {
    const v = JSON.parse(fs.readFileSync(fileIn(stateDir), "utf-8")) as unknown;
    return v && typeof v === "object"
      ? (v as Record<string, SettingChange>)
      : {};
  } catch {
    return {};
  }
}

export function noteSettingChange(
  stateDir: string,
  keys: string[],
  by: string,
  at = new Date().toISOString(),
): void {
  if (!keys.length) return;
  const all = readSettingChanges(stateDir);
  for (const k of keys) all[k] = { at, by };
  fs.mkdirSync(stateDir, { recursive: true });
  writeFileAtomic(fileIn(stateDir), JSON.stringify(all, null, 1) + "\n");
}

function leafKeys(value: unknown, at = ""): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return at ? [at] : [];
  return Object.entries(value).flatMap(([k, v]) =>
    leafKeys(v, at ? `${at}.${k}` : k),
  );
}

const person = () => os.userInfo().username;

export function writeUserSettings(
  user: Parameters<typeof writeUserConfig>[0],
  body: object,
  actor: string | null,
): void {
  const before = JSON.stringify(readUserConfig());
  writeUserConfig(user);
  if (JSON.stringify(user) !== before || "gate_slots" in body)
    noteSettingChange(getStateDir(), leafKeys(body), actor ?? person());
}

export function webRowsAndChanges(user: { web?: unknown }) {
  const w = (user.web ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : 10);
  return {
    web_bridge: {
      listen: w.bridge_listen === "off" ? "off" : "auto",
      probeSeconds: num(w.bridge_probe_seconds),
    },
    web_github: {
      ownerNameTimeoutSeconds: num(w.owner_name_timeout_seconds),
    },
    changed: readSettingChanges(getStateDir()),
  };
}

const PROJECT = "project/";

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

export function saveProjectSettings<
  F extends { workspaces: Record<string, unknown> },
>(
  file: F,
  project: string,
  body: object,
  read: () => F,
  write: (file: F) => void,
): void {
  const before = JSON.stringify(read().workspaces[project]);
  write(file);
  if (before === JSON.stringify(file.workspaces[project])) return;
  const keys = Object.keys(body).filter((k) => k !== "workspace");
  noteSettingChange(
    getStateDir(),
    keys.map((k) => `${PROJECT}${project}/${k}`),
    person(),
  );
}

const settingsKey = (key: string) =>
  key === "agents.default_mode"
    ? "agents_default_mode"
    : key.replace(/^agents\./, "agents_limits.");

export function writeSettingChangeFile(
  d: { userFile: string; backupDir: string },
  text: string,
  key: string,
  agent: string | undefined,
): void {
  writeFileAtomic(d.userFile, text);
  noteSettingChange(
    path.dirname(d.backupDir),
    [settingsKey(key)],
    agent ?? person(),
  );
}
