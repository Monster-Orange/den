import { WORKSPACE_NAME_RE } from "../sign-in/agent-actor.js";

export interface Pin {
  item: string;
  project: string | null;
}

export type PinProjects = (item: string) => readonly string[];

export const MAX_PINS = 96;
const PIN =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,99})?$/;

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function migratePin(item: string, projectsOf?: PinProjects): Pin[] {
  const owners = projectsOf ? [...new Set(projectsOf(item))] : [];
  return owners.length
    ? owners.map((project) => ({ item, project }))
    : [{ item, project: null }];
}

export function pinProjectsOf(
  all: Record<string, { services?: object; repos?: object } | undefined>,
): PinProjects {
  return (item) => {
    const repo = item.split("/")[0];
    return Object.entries(all)
      .filter(([, ws]) => {
        const repos = new Set(
          Object.keys(ws?.services ?? {}).map((k) => k.split("/")[0]),
        );
        for (const r of Object.keys(ws?.repos ?? {})) repos.add(r);
        return repos.has(repo);
      })
      .map(([name]) => name);
  };
}

function entryPins(
  p: unknown,
  projectsOf?: PinProjects,
): { ok: true; value: Pin[] } | { ok: false; error: string } {
  if (typeof p === "string") {
    if (!PIN.test(p))
      return {
        ok: false,
        error: `shell.pins: "${p}" is not a repo or repo/service name`,
      };
    return { ok: true, value: migratePin(p, projectsOf) };
  }
  if (isObject(p)) {
    if (typeof p.item !== "string" || !PIN.test(p.item))
      return {
        ok: false,
        error: `shell.pins: "${String(p.item)}" is not a repo or repo/service name`,
      };
    const project = p.project ?? null;
    if (
      project !== null &&
      (typeof project !== "string" || !WORKSPACE_NAME_RE.test(project))
    )
      return {
        ok: false,
        error: `shell.pins: "${String(project)}" is not a project`,
      };
    return { ok: true, value: [{ item: p.item, project }] };
  }
  return { ok: false, error: `shell.pins: "${String(p)}" is not a pin` };
}

export function checkPins(
  v: unknown,
  projectsOf?: PinProjects,
  loading = false,
  cap = MAX_PINS,
): { ok: true; value: Pin[] } | { ok: false; error: string } {
  if (!Array.isArray(v))
    return { ok: false, error: "shell.pins must be a list" };
  const out: Pin[] = [];
  for (const p of v) {
    const e = entryPins(p, projectsOf);
    if (!e.ok) {
      if (loading) continue;
      return e;
    }
    for (const pin of e.value)
      if (!out.some((q) => q.item === pin.item && q.project === pin.project))
        out.push(pin);
  }
  if (!loading && out.length > cap)
    return { ok: false, error: `shell.pins: at most ${cap}` };
  return { ok: true, value: out };
}

export function pinNotes(
  stored: unknown,
  projectsOf?: PinProjects,
): { kept: string[]; skipped: string[] } {
  const out = { kept: [] as string[], skipped: [] as string[] };
  const pins = isObject(stored) ? stored.pins : undefined;
  if (!Array.isArray(pins)) return out;
  for (const p of pins) {
    const e = entryPins(p, projectsOf);
    if (!e.ok) {
      let j: string;
      try {
        j = JSON.stringify(p) ?? String(p);
      } catch {
        j = String(p);
      }
      out.skipped.push(j.length > 80 ? `${j.slice(0, 79)}…` : j);
    } else if (
      typeof p === "string" &&
      e.value.every((x) => x.project === null) &&
      !out.kept.includes(p)
    )
      out.kept.push(p);
  }
  return out;
}

export function pinnedItems(pins: readonly Pin[]): string[] {
  return [...new Set(pins.map((p) => p.item))];
}
