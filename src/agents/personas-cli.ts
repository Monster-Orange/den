import { type AgentsResolved, refused, usage, AgentError } from "./deps-cli.js";
import {
  isServerScope,
  SERVER_PERSONA_ID,
} from "../shared/agents/server-agent.js";
import { workspaceRepoFolders } from "./import-create-cli.js";
import * as path from "path";
import { runtimeRank, runtimeWarnings } from "./runtime-rows.js";
import { type AgentRow, agentsConfig, checkWorkspaceName } from "./rows-cli.js";
import { type AgentRecord, listRecords } from "../shared/agents/records.js";
import {
  type Persona,
  loadPersonas,
  resolvePackDirs,
  serverPersona,
} from "../shared/agents/personas.js";
import type { ResolvedAgentsConfig } from "../shared/den-config.js";
import {
  localPersonasDir,
  type PersonaInput,
  checkPersonaInput,
  heldUpdateArgs,
  PersonaInputError,
  newPersonaId,
  copyToLocalPersona,
  writeLocalPersona,
  localPersonaExists,
  projectPersonaFile,
  writeProjectPersona,
  PERSONA_KEYS,
  deleteLocalPersona,
} from "../shared/agents/persona-store.js";
import {
  type RotationPolicy,
  type RotationInfo,
  rotationInfo,
} from "../shared/agents/rotation.js";
import {
  resolveRotate,
  readRotateFile,
  sourceTexts,
} from "../shared/agents/rotate-settings.js";
import { isStanding } from "../shared/agents/standing.js";
import {
  type PermissionIntent,
  intentOf,
} from "../shared/agents/permissions.js";
import {
  type SubagentModelFrom,
  SUBAGENT_DEFAULTS,
  INHERIT,
  orgModelFrom,
} from "../shared/agents/subagents.js";
import {
  type RoleTemplate,
  type Category,
  roleRegistry,
  categoryRegistry,
} from "../shared/agents/roles.js";
import { loadHubPersonas } from "../shared/agents/hub-personas.js";
import {
  cameWithDenDir,
  settleCameWithDen,
} from "../shared/agents/came-with-den.js";
import { personaHashOf } from "./persona-pin.js";
import {
  runtimeIds,
  getRuntime,
  DEFAULT_RUNTIME_ID,
  type Runtime,
  syncConfiguredRuntimes,
} from "../shared/agents/runtimes.js";
import {
  type DetailKey,
  type ReviewLine,
  line as rl,
  reviewLines as review,
} from "../approvals/review-lines.js";
import { personalNoSandbox } from "../shared/agents/sandbox-set.js";
import {
  type BinSource,
  type RuntimeCopy,
  type BinSetting,
  interactivePathAsked,
  ensureInteractivePath,
  runtimeVersion,
  installVersion,
  binSettingKey,
} from "../shared/agents/runtime-search.js";
import type {
  RuntimeModel,
  RuntimePermissions,
  RuntimeDetect,
} from "../shared/agents/runtime.js";
import { workspaceBinKey } from "../projects/environment-manager/workspaces.js";
import {
  type CatalogEntry,
  BUILTIN_CATALOG,
} from "../shared/agents/catalog.js";
import { runtimeFor, quarantineOrRefuse } from "./start-cli.js";
import { checkRuntimeBin } from "../shared/agents/catalog-runtime.js";

export function projectPersonaDirs(
  d: AgentsResolved,
  ws: string | undefined,
): string[] {
  if (!ws || isServerScope(ws)) return [];
  try {
    if (!d.workspaceExists(ws)) return [];
  } catch {
    return [];
  }
  return [...workspaceRepoFolders(d, ws).values()].map((dir) =>
    path.join(dir, ".den", "personas"),
  );
}

export function addPersonaNewer(
  d: AgentsResolved,
  rows: AgentRow[],
  records: AgentRecord[],
  ws: string,
): void {
  let all: Map<string, Persona>;
  try {
    all = personas(d, d.agentsConfig(), ws);
  } catch {
    return;
  }
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const row of rows) {
    const rec = byId.get(row.agent);
    const p = rec?.personaHash ? all.get(rec.persona) : undefined;
    const now = p ? personaHashOf(p) : undefined;
    if (!p || !now || now === rec!.personaHash) continue;
    row.personaNewer = {
      version: p.personaVersion ?? now.slice(0, 7),
      hash: now,
    };
  }
}

export function personas(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  ws?: string,
): Map<string, Persona> {
  try {
    settleCameWithDen(d.stateDir());
    const all = loadPersonas(
      resolvePackDirs(cfg.personaPacks, d.distRoot()),
      cameWithDenDir(d.stateDir()),
      { defaultPack: cfg.defaultPackGuardrails, packs: cfg.packGuardrails },
      localPersonasDir(d.stateDir()),
      projectPersonaDirs(d, ws),
      loadHubPersonas(d.stateDir()),
    );
    if (isServerScope(ws)) all.set(SERVER_PERSONA_ID, serverPersona());
    return all;
  } catch (e) {
    throw refused((e as Error).message, [], 422);
  }
}

function serviceAt(
  d: AgentsResolved,
  ws: string,
  cwd: string | undefined,
): string | undefined {
  if (!cwd) return undefined;
  try {
    let best: { address: string; path: string } | undefined;
    for (const svc of d.workspaceServices(ws)) {
      const rel = path.relative(svc.path, cwd);
      if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
      if (!best || svc.path.length > best.path.length) best = svc;
    }
    return best?.address;
  } catch {
    return undefined;
  }
}

export function policyResolver(
  d: AgentsResolved,
): (rec: AgentRecord) => RotationPolicy | undefined {
  let cfg: ResolvedAgentsConfig | null | undefined;
  const byWs = new Map<string, Map<string, Persona> | null>();
  return (rec) => {
    if (cfg === undefined) {
      try {
        cfg = d.agentsConfig();
      } catch {
        cfg = null;
      }
    }
    if (!cfg) return undefined;
    const key = rec.workspace;
    if (!byWs.has(key)) {
      try {
        byWs.set(key, personas(d, cfg, rec.workspace));
      } catch {
        byWs.set(key, null);
      }
    }
    const all = byWs.get(key);
    if (!all) return undefined;
    return effectiveRotation(d, cfg, rec, all.get(rec.persona));
  };
}

export function rotationOf(
  d: AgentsResolved,
  rec: AgentRecord,
): RotationInfo | null {
  return rotationInfo(d.stateDir(), rec, policyResolver(d)(rec));
}

export function effectiveRotation(
  d: AgentsResolved,
  cfg: ResolvedAgentsConfig,
  who: { id: string; persona: string; workspace: string; cwd?: string },
  persona: Persona | undefined,
): RotationPolicy {
  const standing = isStanding(d.stateDir(), who, persona);
  const r = resolveRotate(
    {
      agent: who.id,
      persona: who.persona,
      workspace: who.workspace,
      ...(serviceAt(d, who.workspace, who.cwd)
        ? { service: serviceAt(d, who.workspace, who.cwd) }
        : {}),
      standing,
    },
    readRotateFile(d.stateDir()),
    cfg.rotateOrg ??
      (cfg.rotate
        ? {
            after_compactions: cfg.rotate.afterCompactions || "never",
            ...(cfg.rotate.standing === false ? { standing: false } : {}),
          }
        : undefined),
  );
  const hooked = !persona || Boolean(persona.guardrails?.hooks);
  return {
    afterCompactions: hooked ? r.afterCompactions : 0,
    onDue: r.onDue,
    onPrMerged: r.onPrMerged,
    standing,
    afterContextTokens: hooked ? r.afterContextTokens : 0,
    dailyHour: hooked ? r.dailyHour : -1,
    relaunchGapMinutes: r.relaunchGapMinutes,
    from: sourceTexts(r.source),
  };
}

export type ListedPersona = Omit<Persona, "prompt" | "guardrailsSet"> & {
  permission?: PermissionIntent;
};

function listed(p: Persona): ListedPersona {
  const { prompt: _p, guardrailsSet: _g, ...rest } = p;
  const permission = intentOf(p.permissionMode);
  return { ...rest, ...(permission ? { permission } : {}) };
}

export function listPersonas(d: AgentsResolved, ws?: string): ListedPersona[] {
  return [
    ...personas(
      d,
      agentsConfig(d),
      isServerScope(ws) ? undefined : ws,
    ).values(),
  ]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(listed);
}

export interface SubagentsReport {
  model: string;
  from: "org" | "default";
  claudeAiConnectors: boolean;
  personas: Array<{ id: string; model: string }>;
  agents: Array<{ id: string; model: string; from: SubagentModelFrom }>;
  personasError?: string;
}

export function subagentsReport(d: AgentsResolved): SubagentsReport {
  const s = agentsConfig(d).subagents ?? SUBAGENT_DEFAULTS;
  let personas: SubagentsReport["personas"] = [];
  let personasError: string | undefined;
  try {
    personas = listPersonas(d).flatMap((p) =>
      p.subagentModel ? [{ id: p.id, model: p.subagentModel }] : [],
    );
  } catch (e) {
    personasError = (e as Error).message;
  }
  const agents = listRecords(d.stateDir())
    .flatMap((r) =>
      r.subagents
        ? [
            {
              id: r.id,
              model: r.subagents.model ?? INHERIT,
              from: r.subagents.from,
            },
          ]
        : [],
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    model: s.model,
    from: orgModelFrom(s),
    claudeAiConnectors: s.claudeAiConnectors,
    personas,
    agents,
    ...(personasError ? { personasError } : {}),
  };
}

export function personaDetail(
  d: AgentsResolved,
  id: string,
  ws?: string,
): ListedPersona & { instructions: string } {
  const p = personas(
    d,
    agentsConfig(d),
    isServerScope(ws) ? undefined : ws,
  ).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  return { ...listed(p), instructions: p.prompt };
}

export function registries(d: AgentsResolved): {
  roles: RoleTemplate[];
  categories: Category[];
} {
  const cfg = agentsConfig(d);
  return {
    roles: roleRegistry(cfg.roles),
    categories: categoryRegistry(cfg.categories),
  };
}

function personaChoices(d: AgentsResolved) {
  syncCatalog(d);
  const reg = registries(d);
  return {
    roles: reg.roles.map((r) => r.id),
    categories: reg.categories.map((c) => c.id),
    runtimes: runtimeIds()
      .filter((id) => getRuntime(id)?.catalog || id === DEFAULT_RUNTIME_ID)
      .map((id) => ({ id, models: getRuntime(id)?.models?.() ?? [] })),
  };
}

function checkedInput(d: AgentsResolved, body: unknown): PersonaInput {
  try {
    return checkPersonaInput(body, personaChoices(d));
  } catch (e) {
    if (e instanceof PersonaInputError) throw usage(e.message);
    throw e;
  }
}

export function createPersona(d: AgentsResolved, body: unknown): ListedPersona {
  const input = checkedInput(d, body);
  const all = personas(d, agentsConfig(d));
  const id = newPersonaId(input, new Set(all.keys()));
  writeLocalPersona(d.stateDir(), id, input);
  return personaDetail(d, id);
}

export function updatePersona(
  d: AgentsResolved,
  id: string,
  body: unknown,
): ListedPersona {
  const p = personas(d, agentsConfig(d)).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  if (p.origin !== "local" || !localPersonaExists(d.stateDir(), id))
    throw new AgentError(
      `${id} is ${p.origin === "builtin" ? "built in" : `the ${p.origin}'s`}: duplicate it to edit a copy of your own`,
      { status: 409, code: "read_only" },
    );
  writeLocalPersona(d.stateDir(), id, checkedInput(d, body));
  return personaDetail(d, id);
}

export type PersonaHeldCheck =
  | {
      ok: true;
      summary: string;
      params: Record<string, string>;
      details: string[];
      detailKeys: DetailKey[];
      args: Record<string, unknown>;
      personOnly?: true;
    }
  | { ok: false; error: string };

function personaPersonOnly(
  d: AgentsResolved,
  c: PersonaHeldCheck,
): PersonaHeldCheck {
  if (!c.ok) return c;
  let routine = false;
  try {
    routine = personalNoSandbox(d.agentsConfig());
  } catch {
    routine = false;
  }
  return routine ? c : { ...c, personOnly: true };
}

export interface PersonaAsker {
  agent?: string;
  project?: string;
}

function personaReview(input: PersonaInput): ReviewLine[] {
  const cmds = input.allowedCommands.join(", ");
  return [
    ...(input.displayName
      ? [
          rl(`Name: ${input.displayName}`, "ap.det.persona.name", {
            v: input.displayName,
          }),
        ]
      : []),
    rl(`Role: ${input.role}`, "ap.det.persona.role", { v: input.role }),
    rl(`Category: ${input.category}`, "ap.det.persona.category", {
      v: input.category,
    }),
    rl(`Description: ${input.description}`, "ap.det.persona.description", {
      v: input.description,
    }),
    input.model
      ? rl(
          `Runtime: ${input.runtime}, model ${input.model} (${input.version})`,
          "ap.det.persona.runtimeModel",
          {
            v: input.runtime,
            model: input.model,
            version: String(input.version ?? ""),
          },
        )
      : rl(`Runtime: ${input.runtime}`, "ap.det.persona.runtime", {
          v: input.runtime,
        }),
    rl(`Mode: ${input.permission}`, "ap.det.persona.mode", {
      v: input.permission,
    }),
    cmds
      ? rl(`Allowed commands: ${cmds}`, "ap.det.persona.commands", { v: cmds })
      : rl("Allowed commands: none", "ap.det.persona.commandsNone"),
    rl("Instructions:", "ap.det.persona.instructions"),
    rl(input.instructions, "ap.det.asWritten", { v: input.instructions }),
  ];
}

const heldError = (e: unknown): { ok: false; error: string } => ({
  ok: false,
  error: (e as Error).message,
});

const LOCAL_FILE_LINE: ReviewLine = rl(
  "File: this machine's own personas (not shared with the project)",
  "ap.det.persona.local",
);

const projectOfAsker = (who: PersonaAsker): string | undefined =>
  who.project && !isServerScope(who.project) ? who.project : undefined;

function personaHome(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: PersonaAsker,
  verb: "add" | "change",
):
  | { ok: true; ws?: string; repo?: string; dir?: string }
  | { ok: false; error: string } {
  const mine = projectOfAsker(who);
  const asked =
    typeof raw.project === "string" && raw.project.trim()
      ? raw.project.trim()
      : undefined;
  if (mine && asked && asked !== mine)
    return {
      ok: false,
      error: `${who.agent ?? "this agent"} works in project ${mine}: it can ${verb} personas there only, not to project ${asked}`,
    };
  const ws = mine ?? asked;
  if (!ws) return { ok: true };
  checkWorkspaceName("persona", ws);
  if (!d.workspaceExists(ws)) return { ok: false, error: `no project "${ws}"` };
  const repos = workspaceRepoFolders(d, ws);
  const want =
    typeof raw.repo === "string" && raw.repo.trim()
      ? raw.repo.trim()
      : undefined;
  const repo = want ?? [...repos.keys()][0];
  if (!repo)
    return {
      ok: false,
      error: `project ${ws} has no repo to keep personas in: add one first`,
    };
  const folder = repos.get(repo);
  if (!folder)
    return {
      ok: false,
      error: `project ${ws} has no repo "${repo}" (its repos: ${[...repos.keys()].sort().join(", ")})`,
    };
  return { ok: true, ws, repo, dir: path.join(folder, ".den", "personas") };
}

function personaFields(raw: unknown): Record<string, unknown> {
  const {
    project: _p,
    repo: _r,
    ...rest
  } = (raw ?? {}) as Record<string, unknown>;
  return rest;
}

export function checkPersonaCreate(
  d: AgentsResolved,
  raw: unknown,
  who: PersonaAsker = {},
): PersonaHeldCheck {
  return personaPersonOnly(d, personaCreateCheck(d, raw, who));
}

function personaCreateCheck(
  d: AgentsResolved,
  raw: unknown,
  who: PersonaAsker,
): PersonaHeldCheck {
  try {
    const r = (raw ?? {}) as Record<string, unknown>;
    const home = personaHome(d, r, who, "add");
    if (!home.ok) return home;
    const input = checkedInput(d, personaFields(r));
    const id = newPersonaId(
      input,
      new Set(personas(d, agentsConfig(d), home.ws).keys()),
    );
    const name = input.displayName ?? id;
    if (!home.ws)
      return {
        ok: true,
        summary: `add persona ${name} (${id})`,
        params: { name, id },
        details: [LOCAL_FILE_LINE, ...personaReview(input)].map((l) => l[0]),
        detailKeys: [LOCAL_FILE_LINE, ...personaReview(input)].map((l) => l[1]),
        args: { ...input },
      };
    const where = `${home.ws} › ${home.repo}`;
    const file = projectPersonaFile(home.dir!, id);
    return {
      ok: true,
      summary: `add persona ${name} (${id}) to project ${where}`,
      params: { name, id, where, inProject: "1" },
      ...review([
        rl(
          `File: ${file} (new; commit it so the project's other Dens get it)`,
          "ap.det.persona.newFile",
          { file },
        ),
        ...personaReview(input),
      ]),
      args: { ...input, project: home.ws, repo: home.repo! },
    };
  } catch (e) {
    return heldError(e);
  }
}

export async function runPersonaCreate(
  d: AgentsResolved,
  args: Record<string, unknown>,
): Promise<ListedPersona> {
  if (typeof args.project !== "string") return createPersona(d, args);
  const home = personaHome(d, args, {}, "add");
  if (!home.ok || !home.dir) throw usage(home.ok ? "no project" : home.error);
  const input = checkedInput(d, personaFields(args));
  const id = newPersonaId(
    input,
    new Set(personas(d, agentsConfig(d), home.ws).keys()),
  );
  writeProjectPersona(home.dir, id, input);
  return personaDetail(d, id, home.ws);
}

function personaInputOf(p: Persona): Record<string, unknown> {
  return {
    ...(p.displayName ? { displayName: p.displayName } : {}),
    role: p.role,
    category: p.category,
    description: p.description,
    instructions: p.prompt,
    runtime: p.runtime ?? DEFAULT_RUNTIME_ID,
    ...(p.model ? { model: p.model } : {}),
    version: p.version ?? "latest",
    permission: intentOf(p.permissionMode) ?? "ask",
    allowedCommands: [...p.allowedCommands],
    ...(p.subagentModel ? { subagentModel: p.subagentModel } : {}),
    ...(p.skillPacks === "off" ? { skillPacks: "off" } : {}),
  };
}

export function checkPersonaUpdate(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: PersonaAsker = {},
): PersonaHeldCheck {
  return personaPersonOnly(d, personaUpdateCheck(d, raw, who));
}

function personaUpdateCheck(
  d: AgentsResolved,
  raw: Record<string, unknown>,
  who: PersonaAsker,
): PersonaHeldCheck {
  try {
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) return { ok: false, error: "id is required (a persona's id)" };
    const mine = projectOfAsker(who);
    const asked =
      typeof raw.project === "string" && raw.project.trim()
        ? raw.project.trim()
        : undefined;
    if (mine && asked && asked !== mine)
      return {
        ok: false,
        error: `${who.agent ?? "this agent"} works in project ${mine}: it can change personas there only, not in project ${asked}`,
      };
    const ws = mine ?? asked;
    if (ws && !d.workspaceExists(ws))
      return { ok: false, error: `no project "${ws}"` };
    const p = personas(d, agentsConfig(d), ws).get(id);
    if (!p) return { ok: false, error: `no persona "${id}"` };
    if (mine && p.origin !== "project")
      return {
        ok: false,
        error: `${id} is ${p.origin === "local" ? "this machine's own persona" : p.origin === "builtin" ? "built in" : `the ${p.origin}'s`}: a project's agent changes only its project's personas (its repos' .den/personas)`,
      };
    if (p.origin === "local" && !localPersonaExists(d.stateDir(), id))
      return { ok: false, error: `no persona "${id}"` };
    const copy = raw.copy === true && !mine;
    if (p.origin !== "local" && p.origin !== "project" && !copy)
      return {
        ok: false,
        error: `${id} is ${p.origin === "builtin" ? "built in" : `the ${p.origin}'s`}: duplicate it (persona_create) to change a copy of your own`,
      };
    const was = personaInputOf(p);
    const given = Object.fromEntries(
      Object.entries(personaFields(raw)).filter(
        ([k, v]) => k !== "id" && k !== "copy" && v !== undefined,
      ),
    );
    for (const k of Object.keys(given))
      if (!(PERSONA_KEYS as readonly string[]).includes(k))
        return {
          ok: false,
          error: `${k}: unknown field (a persona takes ${PERSONA_KEYS.join(", ")})`,
        };
    const input = checkedInput(d, { ...was, ...given });
    const now = input as unknown as Record<string, unknown>;
    const changed = PERSONA_KEYS.filter(
      (k) => JSON.stringify(now[k] ?? undefined) !== JSON.stringify(was[k]),
    );
    if (!changed.length)
      return { ok: false, error: `nothing to change in persona ${id}` };
    const fields = changed.join(", ");
    const inProject = p.origin === "project" && ws;
    const copied = p.origin !== "local" && p.origin !== "project";
    const repo = inProject
      ? [...workspaceRepoFolders(d, ws).entries()].find(
          ([, dir]) =>
            path.resolve(path.join(dir, ".den", "personas", `${id}.md`)) ===
            path.resolve(p.source),
        )?.[0]
      : undefined;
    const where = inProject ? `${ws} › ${repo ?? "?"}` : undefined;
    return {
      ok: true,
      summary: `change persona ${id}: ${fields}${where ? ` in project ${where}` : ""}`,
      params: { id, fields, ...(where ? { where, inProject: "1" } : {}) },
      ...review([
        inProject
          ? rl(
              `File: ${p.source} (changed; commit it so the project's other Dens get it)`,
              "ap.det.persona.changedFile",
              { file: String(p.source) },
            )
          : copied
            ? rl(
                "File: your own copy of this persona. Den updates won't change it",
                "ap.det.persona.copy",
              )
            : LOCAL_FILE_LINE,
        ...changed.map((k): ReviewLine => {
          const v = now[k];
          const said = Array.isArray(v) ? v.join(", ") : String(v ?? "");
          return said || !Array.isArray(v)
            ? rl(`${k}: ${said}`, "ap.det.persona.field", { field: k, v: said })
            : rl(`${k}: none`, "ap.det.persona.fieldNone", { field: k });
        }),
        rl("As it will read:", "ap.det.persona.asItWillRead"),
        ...personaReview(input),
      ]),
      args: copied
        ? { id, ...input, copy: true }
        : heldUpdateArgs(id, changed, input, inProject ? ws : undefined),
    };
  } catch (e) {
    return heldError(e);
  }
}

export async function runPersonaUpdate(
  d: AgentsResolved,
  args: Record<string, unknown>,
): Promise<ListedPersona> {
  const { id, project, repo: _r, copy, ...input } = args;
  if (copy === true) return copyPersona(d, String(id), input);
  if (typeof project !== "string") return updatePersona(d, String(id), input);
  const p = personas(d, agentsConfig(d), project).get(String(id));
  if (!p || p.origin !== "project")
    throw refused(`no persona "${String(id)}" in project ${project}`, [], 404);
  writeProjectPersona(
    path.dirname(p.source),
    String(id),
    checkedInput(d, input),
  );
  return personaDetail(d, String(id), project);
}

function copyPersona(
  d: AgentsResolved,
  id: string,
  body: unknown,
): ListedPersona {
  const p = personas(d, agentsConfig(d)).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  const input = checkedInput(d, body);
  if (p.origin !== "local") copyToLocalPersona(d.stateDir(), id, p.source);
  writeLocalPersona(d.stateDir(), id, input);
  return personaDetail(d, id);
}

export function deletePersona(d: AgentsResolved, id: string): void {
  const p = personas(d, agentsConfig(d)).get(id);
  if (!p) throw refused(`no persona "${id}"`, [], 404);
  if (p.origin !== "local" || !deleteLocalPersona(d.stateDir(), id))
    throw new AgentError(
      `${id} isn't yours to delete: only local personas are`,
      {
        status: 409,
        code: "read_only",
      },
    );
}

export interface RuntimeChoice {
  id: string;
  label?: string;
  vendor?: string;
  denTools?: boolean;
  available: boolean;
  why?: string;
  version?: string;
  path?: string;
  source?: BinSource;
  searched?: string[];
  quarantined?: true;
  others?: RuntimeCopy[];
  setting?: string;
  workspaceSetting?: string;
  resume: boolean;
  default: boolean;
  models: RuntimeModel[];
  permissions?: RuntimePermissions;
  softNewline?: string;
  warnings?: string[];
}

export function runtimeSetting(
  d: AgentsResolved,
  id: string,
  ws?: string,
): BinSetting | null {
  if (ws) {
    const v = d.workspaceRuntimeBin(ws, id);
    if (v !== undefined && v !== null)
      return { value: v, source: "workspace", key: workspaceBinKey(ws, id) };
  }
  const g = d.runtimeBin(id);
  return g === undefined || g === null ? null : { value: g, source: "setting" };
}

export function detectRuntime(
  d: AgentsResolved,
  rt: Runtime,
  ws?: string,
): RuntimeDetect {
  return rt.detect(d.env, { bin: runtimeSetting(d, rt.id, ws) });
}

export function syncCatalog(d: AgentsResolved): void {
  const cfg = agentsConfig(d);
  let extra: CatalogEntry[];
  try {
    extra = [
      ...cfg.runtimeCatalog,
      ...d.userCatalog([
        ...BUILTIN_CATALOG.map((e) => e.id),
        ...cfg.runtimeCatalog.map((e) => e.id),
      ]),
    ];
  } catch (e) {
    throw refused((e as Error).message, [], 422);
  }
  syncConfiguredRuntimes(extra);
}

export async function interactiveSearch(
  d: AgentsResolved,
  rts: Runtime[],
  ws?: string,
): Promise<void> {
  if (interactivePathAsked()) return;
  const searched = rts.some(
    (rt) => rt.catalog && !runtimeSetting(d, rt.id, ws),
  );
  if (searched)
    await ensureInteractivePath({
      env: d.env,
      timeoutMs: d.shellPathTimeoutSeconds() * 1000,
    });
}

export async function listRuntimes(
  d: AgentsResolved,
  ws?: string,
): Promise<RuntimeChoice[]> {
  syncCatalog(d);
  const ids = runtimeIds();
  await interactiveSearch(
    d,
    ids.map((id) => getRuntime(id)!),
    ws,
  );
  const rows = await Promise.all(
    ids.map(async (id) => {
      const rt = getRuntime(id)!;
      const det = detectRuntime(d, rt, ws);
      const asked =
        det.available && det.path && rt.find?.versionArgs && !det.quarantined
          ? await runtimeVersion(det.path, rt.find.versionArgs, d.env)
          : undefined;
      const version =
        asked ??
        det.version ??
        (det.quarantined && det.path ? installVersion(det.path) : undefined);
      return {
        id,
        ...(rt.label ? { label: rt.label } : {}),
        ...(rt.vendor ? { vendor: rt.vendor } : {}),
        ...(rt.catalog ? { denTools: rt.denTools === true } : {}),
        available: det.available,
        ...(det.available ? {} : { why: det.why ?? "unavailable" }),
        ...(version ? { version } : {}),
        ...(det.path ? { path: det.path } : {}),
        ...(det.source ? { source: det.source } : {}),
        ...(det.quarantined ? { quarantined: true as const } : {}),
        ...(det.others?.length ? { others: det.others } : {}),
        ...(rt.find
          ? {
              searched: det.searched ?? [],
              setting: binSettingKey(id),
              ...(ws ? { workspaceSetting: workspaceBinKey(ws, id) } : {}),
            }
          : {}),
        resume: Boolean(rt.resume),
        default: id === DEFAULT_RUNTIME_ID,
        models: rt.models?.() ?? [],
        ...(rt.permissions ? { permissions: rt.permissions } : {}),
      };
    }),
  );
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => runtimeRank(a.r) - runtimeRank(b.r) || a.i - b.i)
    .map((x) => ({ ...x.r, warnings: runtimeWarnings(x.r) }));
}

export async function setRuntimePath(
  d: AgentsResolved,
  req: {
    id: string;
    scope: "global" | "workspace";
    workspace?: string;
    bin: string | null;
  },
): Promise<RuntimeChoice> {
  syncCatalog(d);
  const rt = runtimeFor(req.id);
  if (!rt.catalog)
    throw usage(`${req.id} has no CLI to find: its path can't be set`);
  let ws: string | undefined;
  if (req.scope === "workspace") {
    ws = checkWorkspaceName("runtime path", req.workspace);
    if (!d.workspaceExists(ws))
      throw usage(`project "${ws}" does not exist`, 404);
  }
  if (req.bin !== null) {
    const c = await checkRuntimeBin(rt.catalog, req.bin, d.env);
    if (!c.ok) throw refused(c.why, [], 422);
    d.saveRuntimeBin(req.scope, ws, rt.id, c.path);
  } else d.saveRuntimeBin(req.scope, ws, rt.id, null);
  const rows = await listRuntimes(d, ws);
  return rows.find((r) => r.id === rt.id)!;
}

export async function availableOrRefuse(
  d: AgentsResolved,
  rt: Runtime,
  ws?: string,
): Promise<RuntimeDetect> {
  await interactiveSearch(d, [rt], ws);
  const det = detectRuntime(d, rt, ws);
  if (!det.available)
    throw refused(
      `${rt.id} is unavailable: ${det.why ?? "unknown"}`,
      rt.find
        ? [
            `Install it, or set ${binSettingKey(rt.id)} to its absolute path in ${d.userConfigFile()}.`,
            `\`${d.cli} agents doctor\` shows where it looked.`,
          ]
        : [],
      503,
    );
  quarantineOrRefuse(d, rt, det);
  return det;
}
