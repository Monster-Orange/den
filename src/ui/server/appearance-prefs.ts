
export type ModePref = "system" | "dark" | "light";

export interface AppearancePrefs {
  theme: string | null;
  mode: ModePref;
}

export const APPEARANCE_DEFAULTS: AppearancePrefs = {
  theme: null,
  mode: "system",
};

export const MODES: readonly ModePref[] = ["system", "dark", "light"];
const THEME_ID = /^[a-z][a-z0-9-]{1,39}$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function appearancePrefs(stored: unknown): AppearancePrefs {
  const out: AppearancePrefs = { ...APPEARANCE_DEFAULTS };
  if (!isObject(stored)) return out;
  if (typeof stored.theme === "string" && THEME_ID.test(stored.theme))
    out.theme = stored.theme;
  if (MODES.includes(stored.mode as ModePref))
    out.mode = stored.mode as ModePref;
  return out;
}

export function mergeAppearancePrefs(
  current: AppearancePrefs,
  patch: unknown,
  isUsableTheme: (id: string) => boolean,
): { ok: true; value: AppearancePrefs } | { ok: false; error: string } {
  if (!isObject(patch))
    return { ok: false, error: "appearance must be an object" };
  const out: AppearancePrefs = { ...current };
  for (const [key, v] of Object.entries(patch)) {
    if (key === "mode") {
      if (v === null) out.mode = APPEARANCE_DEFAULTS.mode;
      else if (!MODES.includes(v as ModePref))
        return {
          ok: false,
          error: `appearance.mode must be one of ${MODES.map((m) => `"${m}"`).join(", ")}`,
        };
      else out.mode = v as ModePref;
    } else if (key === "theme") {
      if (v === null || v === "") out.theme = null;
      else if (typeof v !== "string" || !THEME_ID.test(v) || !isUsableTheme(v))
        return {
          ok: false,
          error: `appearance.theme: no valid installed theme "${String(v)}"`,
        };
      else out.theme = v;
    } else return { ok: false, error: `unknown appearance setting "${key}"` };
  }
  return { ok: true, value: out };
}

export function storedAppearance(
  p: AppearancePrefs,
): { theme?: string; mode?: ModePref } | undefined {
  const out: { theme?: string; mode?: ModePref } = {};
  if (p.theme) out.theme = p.theme;
  if (p.mode !== APPEARANCE_DEFAULTS.mode) out.mode = p.mode;
  return Object.keys(out).length ? out : undefined;
}
