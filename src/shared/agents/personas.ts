import { checkSubagentModel } from "./subagents.js";
import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { WORKSPACE_NAME_RE } from "../../sign-in/agent-actor.js";
import { checkCommands   type PermissionIntent,
} from "./permissions.js";
import { DEN_ROLES, REGISTRY_ID_RE } from "./roles.js";
import { addressBriefLine } from "../agent-links.js";
import {
  SERVER_PACK_DIR,
  SERVER_PERSONA_ID,
  isServerScope,
} from "./server-agent.js";
import {
  DEFAULT_PACK_GUARDRAILS,
  PACK_GUARDRAILS,
  sharedInstructions,
  type Guardrails,
} from "./guardrails.js";

export type PersonaOrigin =
  | "builtin"
  | "distribution"
  | "project"
  | "local"
  | "hub";
export const PERSONA_ORIGINS: readonly PersonaOrigin[] = [
  "builtin",
  "distribution",
  "project",
  "local",
  "hub",
];

export interface HubLock {
  mode?: PermissionIntent;
  commands: boolean;
  allowed: boolean;
}

export interface Persona {
  id: string;
  displayName?: string;
  role?: string;
  description: string;
  category: string;
  version?: string;
  legacyVersionKey?: true;
  versionKeysDiffer?: true;
  hash?: string;
  personaVersion?: string;
  allowedCommands: string[];
  origin: PersonaOrigin;
  prompt: string;
  runtime?: string;
  model?: string;
  subagentModel?: string;
  skillPacks?: "off" | string[];
  standing: boolean;
  resumeOnRestart?: boolean;
  tools: string[];
  context: string[];
  argv?: string[];
  permissionMode?: string;
  permissionFrom?: "hub_default" | "hub_strict" | "override";
  commandsFrom?: "hub_default" | "hub_strict" | "override";
  permissionLocked?: boolean;
  hubLock?: HubLock;
  guardrailsSet?: Partial<Guardrails>;
  guardrails?: Guardrails;
  source: string;
}

export const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._@:-]{0,63}$/;
export const PERSONA_VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

export const PERSONA_ID_RE = WORKSPACE_NAME_RE;

const FRONT_MATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function optString(
  fm: Record<string, unknown>,
  key: string,
  where: string,
): string | undefined {
  const v = fm[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string" && typeof v !== "number")
    throw new Error(`${where}: ${key} must be a string`);
  const s = String(v).trim();
  return s || undefined;
}

function stringList(
  fm: Record<string, unknown>,
  key: string,
  where: string,
): string[] {
  const v = fm[key];
  if (v === undefined || v === null) return [];
  if (typeof v === "string")
    return v
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  if (Array.isArray(v) && v.every((x) => typeof x === "string"))
    return (v as string[]).map((s) => s.trim()).filter(Boolean);
  throw new Error(`${where}: ${key} must be a list of strings`);
}

export function parsePersona(
  text: string,
  file: string,
  origin: PersonaOrigin = "builtin",
): Persona | null {
  const m = FRONT_MATTER.exec(text);
  if (!m) return null;
  let fm: unknown;
  try {
    fm = yaml.parse(m[1]);
  } catch (e) {
    throw new Error(
      `${file}: front matter is not YAML (${(e as Error).message.split("\n")[0]})`,
    );
  }
  if (fm === null || fm === undefined) fm = {};
  if (typeof fm !== "object" || Array.isArray(fm))
    throw new Error(`${file}: front matter must be a mapping`);
  const f = fm as Record<string, unknown>;
  const id =
    optString(f, "id", file) ??
    optString(f, "name", file) ??
    path.basename(file, path.extname(file));
  if (!PERSONA_ID_RE.test(id))
    throw new Error(
      `${file}: id "${id}" must be letters, digits, ".", "_" or "-", 1-64 long, starting with a letter or digit`,
    );
  const standing = f.standing ?? false;
  if (typeof standing !== "boolean")
    throw new Error(`${file}: standing must be true or false`);
  const resumeOnRestart = f.resume_on_restart ?? false;
  if (typeof resumeOnRestart !== "boolean")
    throw new Error(`${file}: resume_on_restart must be true or false`);
  let argv: string[] | undefined;
  if (f.argv !== undefined && f.argv !== null) {
    if (
      !Array.isArray(f.argv) ||
      !f.argv.length ||
      !f.argv.every((a) => typeof a === "string")
    )
      throw new Error(`${file}: argv must be a list of strings`);
    argv = f.argv as string[];
  }
  const model = optString(f, "model", file);
  const subagentRaw = f.subagent_model;
  const subagentModel =
    subagentRaw === undefined || subagentRaw === null
      ? undefined
      : checkSubagentModel(subagentRaw, `${file}: subagent_model`);
  const packsRaw = f.skill_packs;
  let skillPacks: "off" | string[] | undefined;
  if (packsRaw === "off" || packsRaw === false) skillPacks = "off";
  else if (Array.isArray(packsRaw)) {
    if (
      packsRaw.length > 20 ||
      !packsRaw.every((x) => typeof x === "string" && REGISTRY_ID_RE.test(x))
    )
      throw new Error(
        `${file}: skill_packs must be off or a list of pack names`,
      );
    skillPacks = [...new Set(packsRaw as string[])];
  } else if (packsRaw !== undefined && packsRaw !== null)
    throw new Error(`${file}: skill_packs must be off or a list of pack names`);
  const displayName = optString(f, "display_name", file);
  if (
    displayName &&
    ([...displayName].length > 40 ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(displayName))
  )
    throw new Error(
      `${file}: display_name must be at most 40 characters, with no control characters`,
    );
  const roleRaw = optString(f, "role", file);
  const role = roleRaw && REGISTRY_ID_RE.test(roleRaw) ? roleRaw : undefined;
  const category = optString(f, "category", file);
  if (category && !REGISTRY_ID_RE.test(category))
    throw new Error(
      `${file}: category "${category.slice(0, 40)}" must be lowercase letters, digits and "-"`,
    );
  const modelVersion = optString(f, "model_version", file);
  const oldVersion = optString(f, "version", file);
  for (const [key, v] of [
    ["model_version", modelVersion],
    ["version", oldVersion],
  ] as const)
    if (v && !VERSION_RE.test(v))
      throw new Error(
        `${file}: ${key} must be "latest" or a version id (letters, digits, . _ @ : -)`,
      );
  const version = modelVersion ?? oldVersion;
  const legacyVersionKey = !modelVersion && !!oldVersion;
  const versionKeysDiffer =
    !!modelVersion && !!oldVersion && modelVersion !== oldVersion;
  const pv = f.persona_version;
  const personaVersion =
    pv === undefined || pv === null
      ? undefined
      : typeof pv === "string" || typeof pv === "number"
        ? String(pv).trim()
        : "";
  if (personaVersion !== undefined && !PERSONA_VERSION_RE.test(personaVersion))
    throw new Error(
      `${file}: persona_version must be a short name (letters, digits, . _ -, at most 40)`,
    );
  let allowedCommands: string[];
  try {
    allowedCommands = checkCommands(f.allowed_commands, "allowed_commands");
  } catch (e) {
    throw new Error(`${file}: ${(e as Error).message}`);
  }
  const runtime = optString(f, "runtime", file);
  const permissionMode = optString(f, "permission_mode", file);
  const guardrailsSet: Partial<Guardrails> = {};
  for (const [key, k] of [
    ["den_hooks", "hooks"],
    ["den_instructions", "instructions"],
  ] as const) {
    const v = f[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "boolean")
      throw new Error(`${file}: ${key} must be true or false`);
    guardrailsSet[k] = v;
  }
  return {
    id,
    ...(displayName ? { displayName } : {}),
    ...(role ? { role } : {}),
    description:
      (roleRaw && !role ? roleRaw : undefined) ??
      optString(f, "description", file) ??
      "",
    category:
      category ??
      DEN_ROLES.find((r) => r.id === role)?.category ??
      "engineering",
    ...(version && version !== "latest" ? { version } : {}),
    ...(legacyVersionKey ? { legacyVersionKey: true as const } : {}),
    ...(versionKeysDiffer ? { versionKeysDiffer: true as const } : {}),
    hash: createHash("sha256").update(text).digest("hex"),
    ...(personaVersion ? { personaVersion } : {}),
    allowedCommands,
    origin,
    prompt: text.slice(m[0].length).trim(),
    ...(runtime ? { runtime } : {}),
    ...(model && model !== "inherit" ? { model } : {}),
    ...(subagentModel ? { subagentModel } : {}),
    ...(skillPacks ? { skillPacks } : {}),
    standing,
    ...(resumeOnRestart ? { resumeOnRestart } : {}),
    tools: stringList(f, "tools", file),
    context: stringList(f, "context", file),
    ...(argv ? { argv } : {}),
    ...(permissionMode ? { permissionMode } : {}),
    ...(Object.keys(guardrailsSet).length ? { guardrailsSet } : {}),
    source: file,
  };
}

export function readPack(
  dir: string,
  origin: PersonaOrigin = "builtin",
): Persona[] {
  const agents = path.join(dir, "agents");
  const from = fs.statSync(agents, { throwIfNoEntry: false })?.isDirectory()
    ? agents
    : dir;
  const out: Persona[] = [];
  const seen = new Map<string, string>();
  for (const name of fs.readdirSync(from).sort()) {
    if (!name.endsWith(".md")) continue;
    const file = path.join(from, name);
    if (!fs.statSync(file).isFile()) continue;
    const p = parsePersona(fs.readFileSync(file, "utf-8"), file, origin);
    if (!p) continue;
    const prev = seen.get(p.id);
    if (prev) throw new Error(`${prev} and ${file} both define "${p.id}"`);
    seen.set(p.id, file);
    out.push(p);
  }
  return out;
}

export function resolvePackDirs(packs: string[], distRoot: string): string[] {
  return packs.map((p, i) => {
    const abs = path.resolve(distRoot, p);
    if (!fs.statSync(abs, { throwIfNoEntry: false })?.isDirectory())
      throw new Error(`agents.persona_packs[${i}]: ${abs} is not a directory`);
    return abs;
  });
}

export interface PackGuardrails {
  defaultPack?: Partial<Guardrails>;
  packs?: (Partial<Guardrails> | undefined)[];
}

export function loadPersonas(
  packDirs: string[],
  defaultPack?: string,
  guardrails: PackGuardrails = {},
  localDir?: string,
  projectDirs: readonly string[] = [],
  fromHub: readonly Persona[] = [],
): Map<string, Persona> {
  const all = new Map<string, Persona>();
  for (const p of fromHub)
    all.set(p.id, { ...p, guardrails: { ...DEFAULT_PACK_GUARDRAILS } });
  const packs: [string, Guardrails, PersonaOrigin][] = [
    ...(defaultPack && fs.existsSync(defaultPack) ? [defaultPack] : []).map(
      (dir): [string, Guardrails, PersonaOrigin] => [
        dir,
        { ...DEFAULT_PACK_GUARDRAILS, ...guardrails.defaultPack },
        "builtin",
      ],
    ),
    ...packDirs.map((dir, i): [string, Guardrails, PersonaOrigin] => [
      dir,
      { ...PACK_GUARDRAILS, ...guardrails.packs?.[i] },
      "distribution",
    ]),
  ];
  for (const dir of [...projectDirs].reverse())
    if (fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory())
      packs.push([dir, { ...DEFAULT_PACK_GUARDRAILS }, "project"]);
  if (
    localDir &&
    fs.statSync(localDir, { throwIfNoEntry: false })?.isDirectory()
  )
    packs.push([localDir, { ...DEFAULT_PACK_GUARDRAILS }, "local"]);
  for (const [dir, g, origin] of packs)
    for (const p of readPack(dir, origin))
      all.set(p.id, { ...p, guardrails: { ...g, ...p.guardrailsSet } });
  markHubNameClashes(all);
  return all;
}

function markHubNameClashes(all: Map<string, Persona>): void {
  const named = (s: string) => s.toLowerCase();
  const taken = new Set(
    [...all.values()]
      .filter((p) => p.origin !== "hub")
      .flatMap((p) => [named(p.id), named(p.displayName ?? p.id)]),
  );
  for (const [id, p] of all)
    if (p.origin === "hub" && taken.has(named(p.displayName ?? id)))
      all.set(id, {
        ...p,
        displayName: `${[...(p.displayName ?? id)].slice(0, 34).join("")} (Hub)`,
      });
}

export function serverPersona(): Persona {
  const p = readPack(SERVER_PACK_DIR, "builtin").find(
    (x) => x.id === SERVER_PERSONA_ID,
  );
  if (!p)
    throw new Error(`${SERVER_PACK_DIR}: no "${SERVER_PERSONA_ID}" persona`);
  return {
    ...p,
    guardrails: { ...DEFAULT_PACK_GUARDRAILS, ...p.guardrailsSet },
  };
}

export const WORK_GOES_TO_HUB =
  "Docs, mocks, designs, prototypes, plans and reports go into Den Hub as records, through Den's Hub tools. Never publish a Claude Artifact.";

export const RUN_AND_QA_LOCALLY =
  "To run and QA a stack, use Den's tools: `stacks` and `services` to see it, `service_try` to start one the person should Allow first, `service_up`, `service_down` and `service_restart` to start, stop and restart a service, a stack or one service of a stack (do it yourself: never hand your person a command or a page to click), `edge_status` for its routes, `logs_search` and `logs_tail` for its logs. QA URLs are always https://<route>.<stack>.<edge domain>, never a loopback address or a raw port. Never run docker, compose or traefik by hand. If a Den tool is missing or broken, file it with `report` and tell your person: don't work around it.";

export function rolePrompt(
  persona: Persona,
  agentId: string,
  workspace: string,
  mcpName: string,
  webUrl: string | null = null,
): string {
  const lines = isServerScope(workspace)
    ? [
        `You are agent ${agentId}, this Den's own server agent, with the ${persona.id} persona. You belong to no project.`,
        `Act only through the ${mcpName} MCP server; it serves the whole Den, and each write waits for the person's Allow.`,
      ]
    : [
        `You are agent ${agentId} in project ${workspace}, with the ${persona.id} persona.`,
        `Act on services, logs and tests only through the ${mcpName} MCP server; it serves this project.`,
      ];
  lines.push(
    "When you need your person's decision, call ask_human with the question, then end your turn: their answer comes as your next input.",
  );
  lines.push(
    "When one of Den's settings needs changing, ask for it with setting_change (the MCP tool) and say why: the person allows it in Den. Never hand your person a YAML edit.",
  );
  lines.push(addressBriefLine(webUrl));
  lines.push(WORK_GOES_TO_HUB);
  if (!persona.guardrails?.instructions) lines.push(RUN_AND_QA_LOCALLY);
  if (persona.context.length)
    lines.push(`Read first: ${persona.context.join("; ")}.`);
  const shared = persona.guardrails?.instructions
    ? `\n\n${sharedInstructions(undefined, { handback: !isServerScope(workspace) })}`
    : "";
  return `${lines.join("\n")}\n\n${persona.prompt}${shared}`;
}
