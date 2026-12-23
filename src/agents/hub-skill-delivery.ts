import { createHash } from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { writeFileAtomic } from "../shared/atomic-write.js";
import {
  hubBlobFile,
  hubSkillId,
  hubSkillsOffIn,
  readHubSkills,
  type HubSkill,
  type HubSkills,
  type HubSkillFrom,
} from "../shared/agents/hub-skills-store.js";

const TEXT_FILE = /\.(md|txt|json|ya?ml|csv)$/i;
const RUNS_BY_ITSELF = /!`|(```|~~~)\s*!/;
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export type WithheldWhy = "code" | "own_plugin" | "unreadable";

export interface HubSkillsAsk {
  stateDir: string;
  on: boolean;
  key: string;
  workspace: string;
  persona: { id: string; origin: string };
  off?: readonly string[];
  ownPlugins: readonly string[];
}

export interface HubSkillsGiven {
  skills: { id: string; version: number }[];
  plugins: { name: string; dir: string }[];
  withheld: { id: string; why: WithheldWhy }[];
}

export function offeredTo(
  kept: HubSkills,
  workspace: string,
  persona: HubSkillsAsk["persona"],
): HubSkill[] {
  const slug =
    persona.origin === "hub" ? persona.id.replace(/^hub\./, "") : null;
  const forPersona = (from: HubSkillFrom[]) =>
    from.some((f) => f.kind === "persona" && f.slug === slug);
  const reaches = (from: HubSkillFrom[]) =>
    forPersona(from) ||
    from.some(
      (f) =>
        f.kind === "company" ||
        f.kind === "person" ||
        (f.kind === "project" && f.workspaces.includes(workspace)),
    );
  const limits = (s: HubSkill) => (s.also ? [s.from, s.also] : [s.from]);
  if (slug && kept.onlyPersonas.includes(slug))
    return kept.skills.filter((s) => limits(s).every(forPersona));
  return kept.skills.filter((s) => limits(s).every(reaches));
}

const carriesCode = (s: HubSkill) =>
  s.hasCode ||
  s.codeHash !== null ||
  s.files.some(
    (f) =>
      f.code ||
      !TEXT_FILE.test(f.path) ||
      (f.path !== "SKILL.md" &&
        path.posix.basename(f.path).toLowerCase() === "skill.md"),
  );

function frontMatter(text: string): Record<string, unknown> {
  try {
    const v: unknown = yaml.parse(FRONT_MATTER.exec(text)?.[1] ?? "");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function skillDoc(s: HubSkill, text: string): string {
  const said = frontMatter(text).description;
  const head = yaml.stringify({
    name: s.name,
    description: typeof said === "string" && said ? said : s.description,
  });
  return `---\n${head}---\n\n${text.replace(FRONT_MATTER, "").trim()}\n`;
}

function filesOf(
  stateDir: string,
  s: HubSkill,
): [string, string][] | "code" | "unreadable" {
  if (carriesCode(s)) return "code";
  const lower = s.files.map((f) => f.path.toLowerCase());
  if (new Set(lower).size !== lower.length) return "unreadable";
  const out: [string, string][] = [];
  for (const f of s.files) {
    let text: string;
    try {
      text = fs.readFileSync(hubBlobFile(stateDir, s.key, f.sha256), "utf-8");
    } catch {
      return "unreadable";
    }
    const doc = f.path === "SKILL.md";
    if (doc && RUNS_BY_ITSELF.test(text)) return "code";
    out.push([`skills/${s.name}/${f.path}`, doc ? skillDoc(s, text) : text]);
  }
  return out;
}

const holds = (dir: string, files: Map<string, string>) =>
  [...files].every(([rel, text]) => {
    try {
      return fs.readFileSync(path.join(dir, rel), "utf-8") === text;
    } catch {
      return false;
    }
  });

function removeTree(dir: string): void {
  if (!fs.existsSync(dir)) return;
  fs.chmodSync(dir, 0o700);
  for (const e of fs.readdirSync(dir, { withFileTypes: true }))
    if (e.isDirectory()) removeTree(path.join(dir, e.name));
  fs.rmSync(dir, { recursive: true, force: true });
}

function pluginDir(
  stateDir: string,
  name: string,
  files: Map<string, string>,
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify([...files].sort()))
    .digest("hex")
    .slice(0, 16);
  const base = path.join(stateDir, "hub-skills", "plugins");
  const dest = path.join(base, `${name}@${digest}`);
  if (holds(dest, files)) return dest;
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const tmp = fs.mkdtempSync(path.join(base, ".build-"));
  for (const [rel, text] of files) {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    writeFileAtomic(path.join(tmp, rel), text, { mode: 0o444 });
  }
  removeTree(dest);
  try {
    fs.renameSync(tmp, dest);
  } catch (e) {
    removeTree(tmp);
    if (!holds(dest, files)) throw e;
  }
  return dest;
}

export function hubSkillsFor(ask: HubSkillsAsk): HubSkillsGiven {
  const given: HubSkillsGiven = { skills: [], plugins: [], withheld: [] };
  if (!ask.on) return given;
  const kept = readHubSkills(ask.stateDir);
  const offNow = hubSkillsOffIn(ask.stateDir, kept.skills);
  const off = new Set(offNow(ask.off ?? []));
  const packs = new Map<string, Map<string, string>>();
  for (const s of offeredTo(kept, ask.workspace, ask.persona)) {
    const id = hubSkillId(s);
    if (s.key !== ask.key || off.has(id)) continue;
    if (ask.ownPlugins.includes(s.pack)) {
      given.withheld.push({ id, why: "own_plugin" });
      continue;
    }
    const files = filesOf(ask.stateDir, s);
    if (typeof files === "string") {
      given.withheld.push({ id, why: files });
      continue;
    }
    const pack = packs.get(s.pack) ?? new Map<string, string>();
    for (const [rel, text] of files) pack.set(rel, text);
    packs.set(s.pack, pack);
    given.skills.push({ id, version: s.version });
  }
  for (const [name, files] of packs) {
    files.set(
      ".claude-plugin/plugin.json",
      `${JSON.stringify({ name, version: "1.0.0", description: `${name} skills from Den Hub` })}\n`,
    );
    given.plugins.push({ name, dir: pluginDir(ask.stateDir, name, files) });
  }
  return given;
}

export interface HubSkillRow {
  id: string;
  name: string;
  description: string;
  version: number;
  from: { kind: "company" | "person" | "project" | "persona"; name?: string }[];
  held?: WithheldWhy;
}

export function hubSkillRows(ask: Omit<HubSkillsAsk, "off">): HubSkillRow[] {
  if (!ask.on) return [];
  const slug =
    ask.persona.origin === "hub" ? ask.persona.id.replace(/^hub\./, "") : "";
  return offeredTo(readHubSkills(ask.stateDir), ask.workspace, ask.persona)
    .filter((s) => s.key === ask.key)
    .map((s) => {
      const held = ask.ownPlugins.includes(s.pack)
        ? "own_plugin"
        : filesOf(ask.stateDir, s);
      return {
        id: hubSkillId(s),
        name: s.name,
        description: s.description,
        version: s.version,
        from: s.from.flatMap((f): HubSkillRow["from"] => {
          if (f.kind === "project")
            return f.workspaces.includes(ask.workspace)
              ? [{ kind: "project", name: f.name }]
              : [];
          if (f.kind === "persona")
            return f.slug === slug ? [{ kind: "persona", name: f.slug }] : [];
          return [{ kind: f.kind }];
        }),
        ...(typeof held === "string" ? { held } : {}),
      };
    });
}
