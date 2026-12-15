import type { AgentPlace } from "./empty-project.js";
import { isEmptyProject } from "./empty-project.js";
import { readOrg } from "./org.js";
import { LEGACY_DEFAULT, workspaceSlug } from "./workspace-name.js";
import {
  readWorkspacesFile,
  renameWorkspace,
  writeWorkspacesFile,
} from "./environment-manager/workspaces.js";

export type LegacyDefaultState = "removed" | "ask" | null;

export type LegacyDefaultAnswer = "keep" | "rename" | "undo" | "seen";

const SEEDED_KEYS = ["services", "repos", "seeded_repos"];

export function suggestedProjectName(): string {
  const slug = workspaceSlug(readOrg()?.title ?? "");
  return slug && slug !== LEGACY_DEFAULT ? slug : "main";
}

export function migrateLegacyDefault(
  agents: () => readonly AgentPlace[],
): void {
  const file = readWorkspacesFile();
  const cfg = file.workspaces[LEGACY_DEFAULT];
  if (!cfg || file.legacy_default) return;
  const settings = Object.keys(cfg).filter((k) => !SEEDED_KEYS.includes(k));
  if (settings.length || !isEmptyProject(LEGACY_DEFAULT, cfg, agents())) return;
  if (cfg.seeded_repos) file.seed_declined = true;
  delete file.workspaces[LEGACY_DEFAULT];
  file.active = file.active.filter((n) => n !== LEGACY_DEFAULT);
  if (!file.active.length)
    file.active = Object.keys(file.workspaces).slice(0, 1);
  if (file.focus === LEGACY_DEFAULT) file.focus = file.active[0];
  file.legacy_default = "removed";
  writeWorkspacesFile(file);
}

export function legacyDefaultState(): LegacyDefaultState {
  const file = readWorkspacesFile();
  if (file.legacy_default === "removed") return "removed";
  const cfg = file.workspaces[LEGACY_DEFAULT];
  return cfg && !cfg.name && file.legacy_default !== "answered" ? "ask" : null;
}

export function answerLegacyDefault(
  answer: LegacyDefaultAnswer,
  name?: string,
): void {
  if (answer === "rename") renameWorkspace(LEGACY_DEFAULT, String(name ?? ""));
  const file = readWorkspacesFile();
  if (answer === "undo" && !file.workspaces[LEGACY_DEFAULT]) {
    file.workspaces[LEGACY_DEFAULT] = { services: {} };
    file.active.push(LEGACY_DEFAULT);
    file.focus ??= LEGACY_DEFAULT;
  }
  file.legacy_default = "answered";
  writeWorkspacesFile(file);
}

export const legacyDefaultFields = () => ({
  legacyDefault: legacyDefaultState(),
  suggestedName: suggestedProjectName(),
});
