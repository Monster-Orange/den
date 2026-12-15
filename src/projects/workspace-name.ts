import { WORKSPACE_NAME_RE } from "../sign-in/agent-actor.js";

export const WORKSPACE_NAME_MAX = 64;

export function workspaceSlug(name: string): string | null {
  const s = String(name ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s/\\]+/g, "-")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/[-.]+$/, "")
    .slice(0, 64);
  return WORKSPACE_NAME_RE.test(s) ? s : null;
}

interface Named {
  name?: unknown;
}

export function workspaceDisplayName(slug: string, cfg?: Named): string {
  return typeof cfg?.name === "string" && cfg.name.trim()
    ? cfg.name.trim()
    : slug;
}

export function projectDisplayName(
  slug: string,
  cfg?: Named & { hub_project?: unknown },
): string {
  const h = cfg?.hub_project as { name?: unknown } | undefined;
  return typeof h?.name === "string" && h.name.trim()
    ? h.name.trim()
    : workspaceDisplayName(slug, cfg);
}

export const LEGACY_DEFAULT = "default";

export function workspaceNameRefusal(
  name: string | undefined,
  existing: Record<string, Named>,
): string | null {
  const n = String(name ?? "").trim();
  if (!n) return "name required";
  // eslint-disable-next-line no-control-regex
  if (/["\\/<>\x00-\x1f]/.test(n))
    return "name must not contain quotes, slashes, or control characters";
  if (n.length > WORKSPACE_NAME_MAX)
    return `name must be ${WORKSPACE_NAME_MAX} characters or fewer`;
  const slug = workspaceSlug(n);
  if (!slug) return "name needs at least one letter or digit";
  if (slug === LEGACY_DEFAULT)
    return "the default is a setting, not a project's name: pick another name";
  for (const [key, cfg] of Object.entries(existing)) {
    if (
      key === slug ||
      workspaceDisplayName(key, cfg).toLowerCase() === n.toLowerCase()
    )
      return `project "${workspaceDisplayName(key, cfg)}" already exists`;
  }
  return null;
}

export function resolveWorkspaceKey(
  input: string | undefined | null,
  existing: Record<string, Named>,
): string | undefined {
  if (typeof input !== "string" || !input) return undefined;
  if (Object.prototype.hasOwnProperty.call(existing, input)) return input;
  const t = input.trim().toLowerCase();
  for (const [key, cfg] of Object.entries(existing))
    if (workspaceDisplayName(key, cfg).toLowerCase() === t) return key;
  const slug = workspaceSlug(input);
  if (slug && Object.prototype.hasOwnProperty.call(existing, slug)) return slug;
  return undefined;
}

export function migrateWorkspaceKeys<T extends Named>(
  workspaces: Record<string, T>,
): { workspaces: Record<string, T>; moved: Map<string, string> } {
  const moved = new Map<string, string>();
  const out: Record<string, T> = {};
  const taken = new Set(
    Object.keys(workspaces).filter((k) => WORKSPACE_NAME_RE.test(k)),
  );
  for (const [key, cfg] of Object.entries(workspaces)) {
    if (WORKSPACE_NAME_RE.test(key)) {
      out[key] = cfg;
      continue;
    }
    const base = workspaceSlug(key);
    let slug = base;
    for (let n = 2; slug && taken.has(slug) && n < 100; n++)
      slug = `${base!.slice(0, 60)}-${n}`;
    if (!slug || taken.has(slug)) {
      out[key] = cfg;
      continue;
    }
    taken.add(slug);
    moved.set(key, slug);
    out[slug] = {
      ...cfg,
      name: typeof cfg?.name === "string" && cfg.name ? cfg.name : key,
    };
  }
  return { workspaces: out, moved };
}
