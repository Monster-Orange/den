import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { writePrivate } from "./records.js";
import { PERSONA_ID_RE } from "./personas.js";
import {
  checkCommands,
  checkIntent,
  type PermissionIntent,
} from "./permissions.js";
import type { RuntimeModel } from "./runtime.js";
import { checkSubagentModel } from "./subagents.js";
import { writeFileAtomic } from "../atomic-write.js";

export function localPersonasDir(stateDir: string): string {
  return path.join(stateDir, "personas");
}

export interface PersonaInput {
  displayName?: string;
  role: string;
  category: string;
  description: string;
  instructions: string;
  runtime: string;
  model?: string;
  version: string;
  permission: PermissionIntent;
  allowedCommands: string[];
  subagentModel?: string | null;
  skillPacks?: "off" | null;
}

export interface PersonaChoices {
  roles: readonly string[];
  categories: readonly string[];
  runtimes: readonly { id: string; models: readonly RuntimeModel[] }[];
}

export const MAX_INSTRUCTIONS = 20_000;
export const MAX_DESCRIPTION = 200;
export const MAX_PERSONA_NAME = 40;

export const PERSONA_KEYS = [
  "displayName",
  "role",
  "category",
  "description",
  "instructions",
  "runtime",
  "model",
  "version",
  "permission",
  "allowedCommands",
  "subagentModel",
  "skillPacks",
] as const;
const KEYS = PERSONA_KEYS;

export class PersonaInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersonaInputError";
  }
}

const shown = (v: unknown) =>
  (JSON.stringify(v) ?? "undefined").replace(/[^\x20-\x7e]/g, "?").slice(0, 60);

function oneLine(
  key: string,
  v: unknown,
  max: number,
  required: boolean,
): string | undefined {
  if (v === undefined || v === null || v === "") {
    if (required) throw new PersonaInputError(`${key} is required`);
    return undefined;
  }
  if (typeof v !== "string")
    throw new PersonaInputError(`${key} must be a string`);
  const s = v.trim();
  if (!s) {
    if (required) throw new PersonaInputError(`${key} is required`);
    return undefined;
  }
  if ([...s].length > max)
    throw new PersonaInputError(`${key} must be at most ${max} characters`);
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s))
    throw new PersonaInputError(`${key} can't have control characters`);
  return s;
}

function oneOf(key: string, v: unknown, list: readonly string[]): string {
  if (typeof v !== "string" || !list.includes(v))
    throw new PersonaInputError(
      `${key}: ${shown(v)} is not one of ${list.join(", ") || "(none)"}`,
    );
  return v;
}

export function checkModelChoice(
  rt: { id: string; models: readonly RuntimeModel[]; fullModel?: RegExp },
  model: unknown,
  version: unknown,
): { model?: string; version: string } {
  const ver =
    version === undefined || version === null || version === ""
      ? "latest"
      : version;
  if (model === undefined || model === null || model === "") {
    if (ver !== "latest") throw new PersonaInputError("version needs a model");
    return { version: "latest" };
  }
  if (!rt.models.length)
    throw new PersonaInputError(`${rt.id} takes no model choice from Den`);
  if (
    typeof model === "string" &&
    !rt.models.some((x) => x.id === model) &&
    rt.fullModel?.test(model)
  ) {
    const of = rt.models.find((x) => x.versions.includes(model));
    if (ver !== "latest" && ver !== model)
      throw new PersonaInputError(
        `version: ${shown(ver)} doesn't go with the full model name ${shown(model)}`,
      );
    return of ? { model: of.id, version: model } : { model, version: "latest" };
  }
  const m = rt.models.find((x) => x.id === model);
  if (!m)
    throw new PersonaInputError(
      `model: ${shown(model)} is not one of ${rt.id}'s (${rt.models.map((x) => x.id).join(", ")})`,
    );
  if (
    ver !== "latest" &&
    !(typeof ver === "string" && m.versions.includes(ver))
  )
    throw new PersonaInputError(
      `version: ${shown(ver)} is not "latest" or one of ${m.id}'s (${m.versions.join(", ")})`,
    );
  return { model: m.id, version: ver as string };
}

export function checkPersonaInput(
  raw: unknown,
  choices: PersonaChoices,
): PersonaInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new PersonaInputError("a persona must be a JSON object");
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r))
    if (!(KEYS as readonly string[]).includes(k))
      throw new PersonaInputError(
        `${k}: unknown field (a persona takes ${KEYS.join(", ")})`,
      );
  const role = oneOf("role", r.role, choices.roles);
  const category = oneOf("category", r.category, choices.categories);
  const runtime = oneOf(
    "runtime",
    r.runtime,
    choices.runtimes.map((x) => x.id),
  );
  const rt = choices.runtimes.find((x) => x.id === runtime)!;
  const { model, version } = checkModelChoice(rt, r.model, r.version);
  let permission: PermissionIntent;
  let allowedCommands: string[];
  try {
    permission = checkIntent(r.permission ?? "ask", "permission");
    allowedCommands = checkCommands(r.allowedCommands, "allowedCommands");
  } catch (e) {
    throw new PersonaInputError((e as Error).message);
  }
  const instructions = r.instructions ?? "";
  if (typeof instructions !== "string")
    throw new PersonaInputError("instructions must be a string");
  const text = instructions.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new PersonaInputError("instructions are required");
  if (text.length > MAX_INSTRUCTIONS)
    throw new PersonaInputError(
      `instructions must be at most ${MAX_INSTRUCTIONS} characters`,
    );
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text))
    throw new PersonaInputError("instructions can't have control characters");
  const displayName = oneLine(
    "displayName",
    r.displayName,
    MAX_PERSONA_NAME,
    false,
  );
  let subagentModel: string | undefined;
  if (r.subagentModel !== undefined && r.subagentModel !== null)
    try {
      subagentModel = checkSubagentModel(r.subagentModel, "subagentModel");
    } catch (e) {
      throw new PersonaInputError((e as Error).message);
    }
  const packs = r.skillPacks;
  if (packs !== undefined && packs !== null && packs !== "" && packs !== "off")
    throw new PersonaInputError("skillPacks: off, or null for the install's");
  return {
    ...(packs === undefined
      ? {}
      : { skillPacks: packs === "off" ? "off" : null }),
    ...(displayName ? { displayName } : {}),
    role,
    category,
    description: oneLine("description", r.description, MAX_DESCRIPTION, true)!,
    instructions: text,
    runtime,
    ...(model ? { model } : {}),
    version,
    permission,
    allowedCommands,
    ...(subagentModel
      ? { subagentModel }
      : r.subagentModel === null
        ? { subagentModel: null }
        : {}),
  };
}

export function heldUpdateArgs(
  id: string,
  changed: readonly string[],
  input: PersonaInput,
  project?: string,
): Record<string, unknown> {
  const cleared = Object.fromEntries(changed.map((k) => [k, null]));
  return { id, ...cleared, ...input, ...(project ? { project } : {}) };
}

export function personaMarkdown(
  id: string,
  input: PersonaInput,
  kept: Record<string, unknown> = {},
): string {
  const fm: Record<string, unknown> = {
    name: id,
    ...(input.displayName ? { display_name: input.displayName } : {}),
    role: input.role,
    category: input.category,
    description: input.description,
    runtime: input.runtime,
    ...(input.model ? { model: input.model } : {}),
    model_version: input.version,
    version: input.version,
    permission_mode: input.permission,
    ...(input.allowedCommands.length
      ? { allowed_commands: input.allowedCommands }
      : {}),
    ...(input.subagentModel ? { subagent_model: input.subagentModel } : {}),
    ...(input.skillPacks === "off" ? { skill_packs: "off" } : {}),
  };
  for (const [k, v] of Object.entries(kept))
    if (
      !(k in fm) &&
      !MANAGED_KEYS.has(k) &&
      !(k === "skill_packs" && input.skillPacks === null) &&
      !(k === "subagent_model" && input.subagentModel === null)
    )
      fm[k] = v;
  return `---\n${yaml.stringify(fm).trimEnd()}\n---\n\n${input.instructions}\n`;
}

const MANAGED_KEYS: ReadonlySet<string> = new Set([
  "name",
  "id",
  "display_name",
  "role",
  "category",
  "description",
  "runtime",
  "model",
  "model_version",
  "version",
  "permission_mode",
  "allowed_commands",
]);

function keptFrontMatter(file: string): Record<string, unknown> {
  try {
    const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(
      fs.readFileSync(file, "utf-8"),
    );
    const v = m ? (yaml.parse(m[1]) as unknown) : null;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function fileOf(stateDir: string, id: string): string {
  if (!PERSONA_ID_RE.test(id))
    throw new PersonaInputError(`"${shown(id)}" is not a persona id`);
  return path.join(localPersonasDir(stateDir), `${id}.md`);
}

export function localPersonaExists(stateDir: string, id: string): boolean {
  return PERSONA_ID_RE.test(id) && fs.existsSync(fileOf(stateDir, id));
}

export function writeLocalPersona(
  stateDir: string,
  id: string,
  input: PersonaInput,
): string {
  const file = fileOf(stateDir, id);
  writePrivate(file, personaMarkdown(id, input, keptFrontMatter(file)));
  return file;
}

export function projectPersonaFile(dir: string, id: string): string {
  if (!PERSONA_ID_RE.test(id))
    throw new PersonaInputError(`"${shown(id)}" is not a persona id`);
  return path.join(dir, `${id}.md`);
}

export function copyToLocalPersona(
  stateDir: string,
  id: string,
  source: string,
): void {
  if (!fs.existsSync(source)) return;
  const dir = localPersonasDir(stateDir);
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, `${id}.md`);
  if (!fs.existsSync(to)) fs.copyFileSync(source, to);
}

export function writeProjectPersona(
  dir: string,
  id: string,
  input: PersonaInput,
): string {
  const file = projectPersonaFile(dir, id);
  fs.mkdirSync(dir, { recursive: true });
  writeFileAtomic(file, personaMarkdown(id, input, keptFrontMatter(file)), {
    mode: 0o644,
  });
  return file;
}

export function deleteLocalPersona(stateDir: string, id: string): boolean {
  const file = fileOf(stateDir, id);
  try {
    fs.unlinkSync(file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}

export function newPersonaId(
  input: Pick<PersonaInput, "displayName" | "role">,
  taken: ReadonlySet<string>,
): string {
  const base =
    (input.displayName ?? input.role)
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[^a-z0-9]+|-+$/g, "")
      .slice(0, 56) || "persona";
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const id = `${base}-${i}`;
    if (!taken.has(id)) return id;
  }
}
