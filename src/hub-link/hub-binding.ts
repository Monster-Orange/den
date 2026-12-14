import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { EMBED_PREFIX } from "./hub-delivery.js";
import type { WorkspacesFile } from "../shared/types/index.js";
import { WORKSPACE_NAME_MAX } from "../projects/workspace-name.js";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const HUB_STATE_FILES = [
  "deliveries-seen.json",
  "inbox-watch.json",
  "tools-seen.json",
  "links-seen.json",
  "deliveries-health.json",
] as const;

export interface HubBinding {
  url: string;
  origin: string;
  company?: string;
  at: string;
}

export interface HubNow {
  url: string | null;
  company?: string;
}

export interface ArchivedHub {
  stamp: string;
  dir: string;
  from: HubBinding | null;
  to: HubNow;
  at: string;
  projects: string[];
}

export interface BindHubDeps {
  stateDir: string;
  now?: () => Date;
  readWorkspaces: () => WorkspacesFile;
  writeWorkspaces: (f: WorkspacesFile, by: string) => void;
}

const hubDir = (stateDir: string) => path.join(stateDir, "hub");
const boundFile = (stateDir: string) =>
  path.join(hubDir(stateDir), "bound.json");
const previousDir = (stateDir: string) =>
  path.join(hubDir(stateDir), "previous");
const unrevokedDir = (stateDir: string) =>
  path.join(hubDir(stateDir), "unrevoked");

export function hubOrigin(url: string): string {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.origin : "";
  } catch {
    return "";
  }
}

function writeJson(file: string, v: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomic(file, JSON.stringify(v, null, 1) + "\n", { mode: 0o600 });
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function parseBinding(v: unknown): HubBinding | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.url !== "string" || typeof o.origin !== "string") return null;
  return {
    url: o.url,
    origin: o.origin,
    ...(typeof o.company === "string" && o.company
      ? { company: o.company }
      : {}),
    at: typeof o.at === "string" ? o.at : "",
  };
}

export function readHubBinding(stateDir: string): HubBinding | null {
  return parseBinding(readJson(boundFile(stateDir)));
}

export function decideHubBinding(
  bound: HubBinding | null,
  now: HubNow,
): "same" | "bind" | "change" {
  const origin = now.url ? hubOrigin(now.url) : "";
  if (!origin) return "same";
  if (!bound) return "bind";
  if (bound.origin !== origin) return "change";
  if (now.company && bound.company && now.company !== bound.company)
    return "change";
  if (now.company && !bound.company) return "bind";
  return "same";
}

function newStamp(stateDir: string, at: Date): string {
  const base = at.toISOString().replace(/[:.]/g, "-");
  let s = base;
  for (let i = 2; fs.existsSync(path.join(previousDir(stateDir), s)); i++)
    s = `${base}-${i}`;
  return s;
}

function ownHeld(held: unknown): unknown {
  if (!held || typeof held !== "object") return null;
  const h = held as {
    queue?: Record<string, unknown[]>;
    active?: Record<string, { ids?: unknown[] }>;
  };
  const isOwn = (id: unknown) =>
    typeof id === "string" && id.startsWith(EMBED_PREFIX);
  const queue: Record<string, unknown[]> = {};
  for (const [a, list] of Object.entries(h.queue ?? {})) {
    const keep = Array.isArray(list)
      ? list.filter((r) => isOwn((r as { id?: unknown })?.id))
      : [];
    if (keep.length) queue[a] = keep;
  }
  const active: Record<string, unknown> = {};
  for (const [a, v] of Object.entries(h.active ?? {}))
    if (Array.isArray(v?.ids) && v.ids.length && v.ids.every(isOwn))
      active[a] = v;
  return Object.keys(queue).length || Object.keys(active).length
    ? { queue, active }
    : null;
}

function archiveFiles(stateDir: string, dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const f of HUB_STATE_FILES) {
    const from = path.join(hubDir(stateDir), f);
    if (!fs.existsSync(from)) continue;
    fs.renameSync(from, path.join(dir, f));
  }
  const seen = readJson(path.join(dir, "deliveries-seen.json")) as {
    held?: unknown;
  } | null;
  const held = ownHeld(seen?.held);
  if (held)
    writeJson(path.join(hubDir(stateDir), "deliveries-seen.json"), {
      ids: [],
      last: null,
      held,
    });
}

function unlinkAll(d: BindHubDeps): Record<string, unknown> {
  const file = d.readWorkspaces();
  const links: Record<string, unknown> = {};
  for (const [ws, cfg] of Object.entries(file.workspaces ?? {})) {
    if (!cfg) continue;
    const c = cfg as unknown as Record<string, unknown>;
    if (!("hub_project" in c || "hub_rename" in c || "hub_create" in c))
      continue;
    if (c.hub_project) links[ws] = c.hub_project;
    const next = { ...c };
    const name = (c.hub_project as { name?: unknown } | undefined)?.name;
    if (c.hub_project && typeof name === "string" && name.trim())
      next.name = name.trim().slice(0, WORKSPACE_NAME_MAX);
    delete next.hub_project;
    delete next.hub_rename;
    delete next.hub_create;
    (file.workspaces as Record<string, unknown>)[ws] = next;
  }
  if (Object.keys(file.workspaces ?? {}).length)
    d.writeWorkspaces(file, "Hub changed (issue 726)");
  return links;
}

export function bindHub(
  d: BindHubDeps,
  now: HubNow,
): { kind: "same" | "bind" | "change"; archived?: ArchivedHub } {
  const bound = readHubBinding(d.stateDir);
  const kind = decideHubBinding(bound, now);
  if (kind === "same") return { kind };
  const at = (d.now ?? (() => new Date()))();
  const next: HubBinding = {
    url: now.url!.replace(/\/+$/, ""),
    origin: hubOrigin(now.url!),
    ...(now.company
      ? { company: now.company }
      : kind === "bind" && bound?.company
        ? { company: bound.company }
        : {}),
    at: at.toISOString(),
  };
  if (kind === "bind") {
    writeJson(boundFile(d.stateDir), next);
    return { kind };
  }
  const stamp = newStamp(d.stateDir, at);
  const dir = path.join(previousDir(d.stateDir), stamp);
  archiveFiles(d.stateDir, dir);
  const links = unlinkAll(d);
  const archived: ArchivedHub = {
    stamp,
    dir,
    from: bound,
    to: { url: next.url, ...(now.company ? { company: now.company } : {}) },
    at: at.toISOString(),
    projects: Object.keys(links),
  };
  writeJson(path.join(dir, "from.json"), {
    from: bound,
    to: archived.to,
    at: archived.at,
    links,
  });
  writeJson(boundFile(d.stateDir), next);
  return { kind, archived };
}

export function moveHubBinding(
  d: Omit<BindHubDeps, "now">,
  from: string,
  to: string,
): void {
  const bound = readHubBinding(d.stateDir);
  if (bound?.origin === from)
    writeJson(boundFile(d.stateDir), { ...bound, url: to, origin: to });
  const file = d.readWorkspaces();
  let moved = false;
  for (const cfg of Object.values(file.workspaces ?? {})) {
    const c = (cfg ?? {}) as unknown as Record<string, unknown>;
    const link = c.hub_project as { hub?: { origin?: string } } | undefined;
    if (link?.hub?.origin !== from) continue;
    link.hub.origin = to;
    moved = true;
  }
  if (moved) d.writeWorkspaces(file, "Hub moved (issue 2461)");
}

export function listPreviousHubs(stateDir: string): ArchivedHub[] {
  let names: string[];
  try {
    names = fs.readdirSync(previousDir(stateDir)).sort();
  } catch {
    return [];
  }
  const out: ArchivedHub[] = [];
  for (const stamp of names) {
    const dir = path.join(previousDir(stateDir), stamp);
    const v = readJson(path.join(dir, "from.json")) as Record<
      string,
      unknown
    > | null;
    if (!v) continue;
    const to = (v.to ?? {}) as HubNow;
    out.push({
      stamp,
      dir,
      from: parseBinding(v.from),
      to: { url: typeof to.url === "string" ? to.url : null },
      at: typeof v.at === "string" ? v.at : "",
      projects: Object.keys((v.links as Record<string, unknown>) ?? {}),
    });
  }
  return out;
}

export function previousLinkOf(
  stateDir: string,
  ws: string,
): { name: string; origin: string; company?: string } | null {
  for (const a of listPreviousHubs(stateDir).reverse()) {
    if (!a.projects.includes(ws) || !a.from) continue;
    const v = readJson(path.join(a.dir, "from.json")) as {
      links?: Record<string, { name?: unknown; slug?: unknown }>;
    } | null;
    const l = v?.links?.[ws];
    const name =
      typeof l?.name === "string" && l.name
        ? l.name
        : typeof l?.slug === "string"
          ? l.slug
          : "";
    if (!name) continue;
    return {
      name: name.slice(0, 200),
      origin: a.from.origin,
      ...(a.from.company ? { company: a.from.company } : {}),
    };
  }
  return null;
}

export interface UnrevokedToken {
  id: string;
  url: string;
  at: string;
  why: string;
}

export function recordUnrevoked(
  stateDir: string,
  u: { url: string; why: string; token?: string },
  at: Date = new Date(),
): UnrevokedToken {
  const id = crypto.randomBytes(6).toString("hex");
  const rec: UnrevokedToken = {
    id,
    url: u.url,
    at: at.toISOString(),
    why: u.why.replace(/\s+/g, " ").slice(0, 300),
  };
  const dir = unrevokedDir(stateDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  if (u.token) {
    const f = path.join(dir, `${id}.token`);
    writeFileAtomic(f, `${u.token}\n`, { mode: 0o600 });
  }
  writeJson(path.join(dir, `${id}.json`), rec);
  return rec;
}

export function readUnrevoked(stateDir: string): UnrevokedToken[] {
  let names: string[];
  try {
    names = fs.readdirSync(unrevokedDir(stateDir));
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith(".json"))
    .map((n) => readJson(path.join(unrevokedDir(stateDir), n)))
    .filter(
      (v): v is UnrevokedToken =>
        !!v &&
        typeof (v as UnrevokedToken).id === "string" &&
        typeof (v as UnrevokedToken).url === "string",
    )
    .sort((a, b) => a.at.localeCompare(b.at));
}

const ID_RE = /^[0-9a-f]{12}$/;

export function unrevokedToken(stateDir: string, id: string): string | null {
  if (!ID_RE.test(id)) return null;
  try {
    const t = fs
      .readFileSync(path.join(unrevokedDir(stateDir), `${id}.token`), "utf8")
      .trim();
    return t || null;
  } catch {
    return null;
  }
}

export function dropUnrevoked(stateDir: string, id: string): void {
  if (!ID_RE.test(id)) return;
  for (const ext of [".token", ".json"])
    fs.rmSync(path.join(unrevokedDir(stateDir), `${id}${ext}`), {
      force: true,
    });
}
