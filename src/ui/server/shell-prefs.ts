import * as fs from "fs";
import * as path from "path";
import { WORKSPACE_NAME_RE } from "../../sign-in/agent-actor.js";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { readStateJson } from "../../shared/state-backup.js";
import {
  checkPins,
  isObject,
  MAX_PINS,
  type Pin,
  type PinProjects,
} from "../../shared/shell-pins.js";

export {
  MAX_PINS,
  pinNotes,
  pinnedItems,
  pinProjectsOf,
  type Pin,
  type PinProjects,
} from "../../shared/shell-pins.js";

export interface ShellPrefs {
  pins: Pin[];
  collapsed: boolean;
  hidden: string[];
  order: string[];
  folded: string[];
  dock: boolean;
  dockHeight: number;
  projectOrder: string[];
  projectColours: Record<string, ProjectColour>;
}

export const PROJECT_COLOURS = [
  "blue",
  "teal",
  "green",
  "purple",
  "pink",
  "gold",
  "brown",
  "slate",
] as const;
export type ProjectColour = (typeof PROJECT_COLOURS)[number];

export const SHELL_DEFAULTS: ShellPrefs = {
  pins: [],
  collapsed: false,
  hidden: [],
  order: [],
  folded: [],
  dock: false,
  dockHeight: 0,
  projectOrder: [],
  projectColours: {},
};

export const DOCK_MIN = 60;
export const DOCK_MAX = 2000;

function checkDockHeight(
  v: unknown,
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof v !== "number" || !Number.isFinite(v))
    return { ok: false, error: dockHeightError() };
  const h = Math.round(v);
  if (h !== 0 && (h < DOCK_MIN || h > DOCK_MAX))
    return { ok: false, error: dockHeightError() };
  return { ok: true, value: h };
}
function dockHeightError(): string {
  return `shell.dockHeight must be 0 (the default) or a number from ${DOCK_MIN} to ${DOCK_MAX}`;
}

export const MAX_NAV_IDS = 64;
const NAV_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const MAX_PROJECT_IDS = 1000;

function checkProjectOrder(
  v: unknown,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(v))
    return { ok: false, error: "shell.projectOrder must be a list" };
  const out: string[] = [];
  for (const id of v) {
    if (typeof id !== "string" || !WORKSPACE_NAME_RE.test(id))
      return {
        ok: false,
        error: `shell.projectOrder: "${String(id)}" is not a project`,
      };
    if (!out.includes(id)) out.push(id);
  }
  if (out.length > MAX_PROJECT_IDS)
    return {
      ok: false,
      error: `shell.projectOrder: at most ${MAX_PROJECT_IDS}`,
    };
  return { ok: true, value: out };
}

function checkProjectColours(
  v: unknown,
  current: Record<string, ProjectColour> = {},
):
  | { ok: true; value: Record<string, ProjectColour> }
  | { ok: false; error: string } {
  if (!isObject(v))
    return {
      ok: false,
      error: "shell.projectColours must be an object of project to colour",
    };
  const out: Record<string, ProjectColour> = { ...current };
  for (const [slug, c] of Object.entries(v)) {
    if (!WORKSPACE_NAME_RE.test(slug))
      return {
        ok: false,
        error: `shell.projectColours: "${slug}" is not a project`,
      };
    if (c === null) {
      delete out[slug];
      continue;
    }
    if (!(PROJECT_COLOURS as readonly unknown[]).includes(c))
      return {
        ok: false,
        error: `shell.projectColours: "${String(c)}" is not one of ${PROJECT_COLOURS.join(", ")}`,
      };
    out[slug] = c as ProjectColour;
  }
  if (Object.keys(out).length > MAX_PROJECT_IDS)
    return {
      ok: false,
      error: `shell.projectColours: at most ${MAX_PROJECT_IDS}`,
    };
  return { ok: true, value: out };
}

function checkNavIds(
  key: "hidden" | "order" | "folded",
  v: unknown,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(v))
    return { ok: false, error: `shell.${key} must be a list` };
  const out: string[] = [];
  for (const id of v) {
    if (typeof id !== "string" || !NAV_ID.test(id))
      return {
        ok: false,
        error: `shell.${key}: "${String(id)}" is not a ${key === "folded" ? "rail section" : "page"} id`,
      };
    if (!out.includes(id)) out.push(id);
  }
  if (out.length > MAX_NAV_IDS)
    return { ok: false, error: `shell.${key}: at most ${MAX_NAV_IDS}` };
  return { ok: true, value: out };
}

export function shellPrefs(
  stored: unknown,
  projectsOf?: PinProjects,
): ShellPrefs {
  const out: ShellPrefs = {
    pins: [],
    collapsed: false,
    hidden: [],
    order: [],
    folded: [],
    dock: false,
    dockHeight: 0,
    projectOrder: [],
    projectColours: {},
  };
  if (!isObject(stored)) return out;
  if (isObject(stored.projectColours))
    for (const [slug, c] of Object.entries(stored.projectColours)) {
      const one = checkProjectColours({ [slug]: c });
      if (one.ok) Object.assign(out.projectColours, one.value);
    }
  if (stored.projectOrder !== undefined) {
    const o = checkProjectOrder(stored.projectOrder);
    if (o.ok) out.projectOrder = o.value;
  }
  if (typeof stored.dock === "boolean") out.dock = stored.dock;
  if (stored.dockHeight !== undefined) {
    const h = checkDockHeight(stored.dockHeight);
    if (h.ok) out.dockHeight = h.value;
  }
  const pins = checkPins(stored.pins, projectsOf, true);
  if (pins.ok) out.pins = pins.value;
  if (typeof stored.collapsed === "boolean") out.collapsed = stored.collapsed;
  for (const key of ["hidden", "order", "folded"] as const) {
    const ids = checkNavIds(key, stored[key]);
    if (ids.ok) out[key] = ids.value;
  }
  return out;
}

export function mergeShellPrefs(
  current: ShellPrefs,
  patch: unknown,
  projectsOf?: PinProjects,
): { ok: true; value: ShellPrefs } | { ok: false; error: string } {
  if (!isObject(patch)) return { ok: false, error: "shell must be an object" };
  const out: ShellPrefs = {
    ...current,
    pins: current.pins.map((p) => ({ ...p })),
    hidden: [...current.hidden],
    order: [...current.order],
    folded: [...(current.folded ?? [])],
    projectOrder: [...(current.projectOrder ?? [])],
    projectColours: { ...(current.projectColours ?? {}) },
  };
  for (const key of Object.keys(patch)) {
    if (patch[key] === null && key in SHELL_DEFAULTS) {
      const d = SHELL_DEFAULTS[key as keyof ShellPrefs];
      (out as unknown as Record<string, unknown>)[key] = Array.isArray(d)
        ? []
        : isObject(d)
          ? {}
          : d;
      continue;
    }
    if (key === "pins") {
      const p = checkPins(
        patch.pins,
        projectsOf,
        false,
        Math.max(MAX_PINS, current.pins.length),
      );
      if (!p.ok) return p;
      out.pins = p.value;
    } else if (key === "collapsed") {
      if (typeof patch.collapsed !== "boolean")
        return { ok: false, error: "shell.collapsed must be true or false" };
      out.collapsed = patch.collapsed;
    } else if (key === "dock") {
      if (typeof patch.dock !== "boolean")
        return { ok: false, error: "shell.dock must be true or false" };
      out.dock = patch.dock;
    } else if (key === "dockHeight") {
      const h = checkDockHeight(patch.dockHeight);
      if (!h.ok) return h;
      out.dockHeight = h.value;
    } else if (key === "projectOrder") {
      const o = checkProjectOrder(patch.projectOrder);
      if (!o.ok) return o;
      out.projectOrder = o.value;
    } else if (key === "projectColours") {
      const c = checkProjectColours(patch.projectColours, out.projectColours);
      if (!c.ok) return c;
      out.projectColours = c.value;
    } else if (key === "hidden" || key === "order" || key === "folded") {
      const ids = checkNavIds(key, patch[key]);
      if (!ids.ok) return ids;
      out[key] = ids.value;
    } else return { ok: false, error: `shell.${key} is not a setting` };
  }
  return { ok: true, value: out };
}

export type StoredPin = { item: string; project?: string };
export type StoredShell = Omit<Partial<ShellPrefs>, "pins"> & {
  pins?: StoredPin[];
};

export function storedShell(p: ShellPrefs): StoredShell | undefined {
  const out: StoredShell = {};
  if (p.pins.length)
    out.pins = p.pins.map((x) =>
      x.project === null
        ? { item: x.item }
        : { item: x.item, project: x.project },
    );
  if (p.collapsed) out.collapsed = true;
  if (p.hidden.length) out.hidden = p.hidden;
  if (p.folded?.length) out.folded = p.folded;
  if (p.order.length) out.order = p.order;
  if (p.dock) out.dock = true;
  if (p.dockHeight) out.dockHeight = p.dockHeight;
  if (p.projectOrder?.length) out.projectOrder = p.projectOrder;
  if (p.projectColours && Object.keys(p.projectColours).length)
    out.projectColours = p.projectColours;
  return Object.keys(out).length ? out : undefined;
}

const pinKey = (p: Pin) => `${p.item}\u0000${p.project ?? ""}`;

export function fixtureSave(
  before: readonly Pin[],
  asked: readonly Pin[],
  added: readonly Pin[],
): { pins: Pin[]; added: Pin[] } {
  const own = new Set(added.map(pinKey));
  const persons = before.filter((p) => !own.has(pinKey(p)));
  const theirs = new Set(persons.map(pinKey));
  const seen = new Set<string>();
  const mine: Pin[] = [];
  for (const p of asked) {
    const k = pinKey(p);
    if (theirs.has(k) || seen.has(k)) continue;
    seen.add(k);
    mine.push({ item: p.item, project: p.project ?? null });
  }
  return { pins: [...persons, ...mine], added: mine };
}

export function fixturePinsFile(stateDir: string): string {
  return path.join(stateDir, "fixture-pins.json");
}

export function readFixturePins(stateDir: string): Pin[] {
  try {
    const r = readStateJson(stateDir, fixturePinsFile(stateDir));
    const v: unknown = r.ok ? r.value : null;
    if (!Array.isArray(v)) return [];
    return v.flatMap((x) =>
      x && typeof x === "object" && typeof (x as Pin).item === "string"
        ? [
            {
              item: (x as Pin).item,
              project:
                typeof (x as Pin).project === "string"
                  ? (x as Pin).project
                  : null,
            },
          ]
        : [],
    );
  } catch {
    return [];
  }
}

export function writeFixturePins(
  stateDir: string,
  added: readonly Pin[],
  stored: readonly Pin[],
): void {
  const now = new Set(stored.map(pinKey));
  const keep = added.filter((p) => now.has(pinKey(p)));
  const file = fixturePinsFile(stateDir);
  if (!keep.length) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  writeFileAtomic(file, JSON.stringify(keep), { mode: 0o600 });
}

export function prunedFixturePins(
  stateDir: string,
  stored: readonly Pin[],
): Pin[] {
  const had = readFixturePins(stateDir);
  const now = new Set(stored.map(pinKey));
  const keep = had.filter((p) => now.has(pinKey(p)));
  if (keep.length !== had.length) writeFixturePins(stateDir, keep, stored);
  return keep;
}
