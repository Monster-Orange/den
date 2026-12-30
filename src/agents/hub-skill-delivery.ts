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
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
const RUNS_BY_ITSELF = /!`|(```|~~~)\s*!/;
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export type WithheldWhy = "code" | "uncovered" | "own_plugin" | "unreadable";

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
  withheld: { id: string; why: WithheldWhy; file?: string; url?: string }[];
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

const codeApproved = (s: HubSkill) =>
  !s.draft && s.codeHash !== null && s.codeApproved === s.codeHash;

const hidesSkill = (file: string) =>
  file !== "SKILL.md" && path.posix.basename(file).toLowerCase() === "skill.md";

export const uncoveredFiles = (s: HubSkill) =>
  s.files
    .filter(
      (f) =>
        hidesSkill(f.path) ||
        (!f.code && !TEXT_FILE.test(f.path) && !PICTURE.test(f.path)),
    )
    .map((f) => f.path);

export const carriesCode = (s: HubSkill) =>
  s.hasCode ||
  s.codeHash !== null ||
  s.files.some((f) => f.code || !TEXT_FILE.test(f.path) || hidesSkill(f.path));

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
):
  | [string, Buffer][]
  | { why: "code" | "uncovered" | "unreadable"; file?: string } {
  const approved = codeApproved(s);
  if (carriesCode(s) && !approved) return { why: "code" };
  const file = approved ? uncoveredFiles(s)[0] : undefined;
  if (file) return { why: "uncovered", file };
  if (s.files.some((f) => hidesSkill(f.path))) return { why: "code" };
  const lower = s.files.map((f) => f.path.toLowerCase());
  if (new Set(lower).size !== lower.length) return { why: "unreadable" };
  const out: [string, Buffer][] = [];
  for (const f of s.files) {
    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(hubBlobFile(stateDir, s.key, f.sha256));
    } catch {
      return { why: "unreadable" };
    }
    const doc = f.path === "SKILL.md";
    const text = doc ? bytes.toString("utf-8") : "";
    if (!approved && RUNS_BY_ITSELF.test(text)) return { why: "code" };
    out.push([
      `skills/${s.name}/${f.path}`,
      doc ? Buffer.from(skillDoc(s, text)) : bytes,
    ]);
  }
  return out;
}

export function withheld(stateDir: string, s: HubSkill) {
  const files = filesOf(stateDir, s);
  return Array.isArray(files) ? undefined : files;
}

const holds = (dir: string, files: Map<string, Buffer>) =>
  [...files].every(([rel, bytes]) => {
    try {
      return fs.readFileSync(path.join(dir, rel)).equals(bytes);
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
  files: Map<string, Buffer>,
): string {
  const digest = createHash("sha256")
    .update(
      JSON.stringify(
        [...files]
          .map(([rel, bytes]) => [
            rel,
            createHash("sha256").update(bytes).digest("hex"),
          ])
          .sort(),
      ),
    )
    .digest("hex")
    .slice(0, 16);
  const base = path.join(stateDir, "hub-skills", "plugins");
  const dest = path.join(base, `${name}@${digest}`);
  if (holds(dest, files)) return dest;
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const tmp = fs.mkdtempSync(path.join(base, ".build-"));
  for (const [rel, bytes] of files) {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    const script = bytes.subarray(0, 2).toString() === "#!";
    writeFileAtomic(path.join(tmp, rel), bytes, {
      mode: script ? 0o555 : 0o444,
    });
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
  const packs = new Map<string, Map<string, Buffer>>();
  for (const s of offeredTo(kept, ask.workspace, ask.persona)) {
    const id = hubSkillId(s);
    if (s.key !== ask.key || off.has(id)) continue;
    if (ask.ownPlugins.includes(s.pack)) {
      given.withheld.push({ id, why: "own_plugin" });
      continue;
    }
    const files = filesOf(ask.stateDir, s);
    if (!Array.isArray(files)) {
      given.withheld.push({ id, ...files, ...(s.url ? { url: s.url } : {}) });
      continue;
    }
    const pack = packs.get(s.pack) ?? new Map<string, Buffer>();
    for (const [rel, bytes] of files) pack.set(rel, bytes);
    packs.set(s.pack, pack);
    given.skills.push({ id, version: s.version });
  }
  for (const [name, files] of packs) {
    files.set(
      ".claude-plugin/plugin.json",
      Buffer.from(
        `${JSON.stringify({ name, version: "1.0.0", description: `${name} skills from Den Hub` })}\n`,
      ),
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
  file?: string;
  url?: string;
}

export function hubSkillRows(ask: Omit<HubSkillsAsk, "off">): HubSkillRow[] {
  if (!ask.on) return [];
  const slug =
    ask.persona.origin === "hub" ? ask.persona.id.replace(/^hub\./, "") : "";
  return offeredTo(readHubSkills(ask.stateDir), ask.workspace, ask.persona)
    .filter((s) => s.key === ask.key)
    .map((s) => {
      const files = ask.ownPlugins.includes(s.pack)
        ? { why: "own_plugin" as const }
        : filesOf(ask.stateDir, s);
      const held = Array.isArray(files) ? null : files;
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
        ...(held
          ? {
              held: held.why,
              ...("file" in held && held.file ? { file: held.file } : {}),
              ...(s.url ? { url: s.url } : {}),
            }
          : {}),
      };
    });
}
