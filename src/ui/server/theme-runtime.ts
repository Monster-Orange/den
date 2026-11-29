import * as fs from "fs";
import * as path from "path";
import {
  installedThemeIds,
  readLock,
  themeDirFor,
  validationSummary,
} from "../cli/theme-command.js";
import {
  themeDirIn,
  validatePluginDir,
} from "../../shared/plugins/manifest.js";
import {
  markImage,
  OPTIONAL_COLOR_TOKENS,
  themeFiles,
  validateThemeDir,
  type ColorToken,
  type ThemeManifest,
  type ThemeMode,
} from "../../shared/theme/contract.js";

export const BUILTIN_THEME = "den";

export type ThemeOrigin = "built-in" | "locked" | "local";

export interface ThemeRoots {
  distRoot: string;
  engineRoot: string;
}

export interface InstalledTheme {
  id: string;
  name: string;
  version: string;
  source: ThemeOrigin;
  ok: boolean;
  problem?: string;
  dir: string;
  theme?: ThemeManifest;
}

export const COLOR_TOKENS: readonly ColorToken[] = [
  "bg",
  "surface",
  "raised",
  "sunken",
  "text",
  "muted",
  "faint",
  "border",
  "border-strong",
  "accent",
  "accent-text",
  "accent-fill",
  "on-accent",
  "ok",
  "warn",
  "bad",
  "remote",
];

export function builtinThemeDir(engineRoot: string): string {
  return path.join(engineRoot, "themes", BUILTIN_THEME);
}

function inspect(
  id: string,
  dir: string,
  source: ThemeOrigin,
  expectId?: string,
  pluginDir?: string,
): InstalledTheme {
  const v = validateThemeDir(dir, expectId ? { expectId } : {});
  const verdict = validatePluginDir(
    pluginDir ?? dir,
    expectId ? { expectId } : {},
  );
  const ok = v.ok && verdict.ok;
  return {
    id,
    name: v.theme?.name ?? id,
    version: v.theme?.version ?? "?",
    source,
    ok,
    ...(ok ? {} : { problem: validationSummary(verdict.ok ? v : verdict) }),
    dir,
    ...(v.theme ? { theme: v.theme } : {}),
  };
}

function pluginThemeDir(distRoot: string, id: string): string {
  const dir = themeDirFor(distRoot, id);
  return themeDirIn(dir) ?? dir;
}

export function listThemes(roots: ThemeRoots): InstalledTheme[] {
  let lock: ReturnType<typeof readLock> = {};
  try {
    lock = readLock(roots.distRoot);
  } catch {
    /* empty */
  }
  const out = [
    inspect(BUILTIN_THEME, builtinThemeDir(roots.engineRoot), "built-in"),
  ];
  for (const id of installedThemeIds(roots.distRoot)) {
    if (id === BUILTIN_THEME) continue;
    out.push(
      inspect(
        id,
        pluginThemeDir(roots.distRoot, id),
        lock[id]?.kinds?.includes("theme") ? "locked" : "local",
        id,
        themeDirFor(roots.distRoot, id),
      ),
    );
  }
  return out;
}

export function findTheme(
  roots: ThemeRoots,
  id: string,
): InstalledTheme | null {
  if (id === BUILTIN_THEME)
    return inspect(id, builtinThemeDir(roots.engineRoot), "built-in");
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(id)) return null;
  if (!installedThemeIds(roots.distRoot).includes(id)) return null;
  let locked = false;
  try {
    locked = !!readLock(roots.distRoot)[id]?.kinds?.includes("theme");
  } catch {
    /* empty */
  }
  return inspect(
    id,
    pluginThemeDir(roots.distRoot, id),
    locked ? "locked" : "local",
    id,
    themeDirFor(roots.distRoot, id),
  );
}

export interface ThemeChoice {
  user?: string | null;
  distribution?: string | null;
}

export interface ActiveTheme {
  id: string;
  theme: ThemeManifest;
  dir: string;
  source: ThemeOrigin;
  chosenBy: "user" | "distribution" | "default";
}

const warned = new Set<string>();

export function resetThemeWarnings(): void {
  warned.clear();
}

export function resolveActiveTheme(
  roots: ThemeRoots,
  choice: ThemeChoice,
  warn: (line: string) => void = (l) => console.warn(l),
): ActiveTheme | null {
  const candidates: [string, ActiveTheme["chosenBy"], string][] = [];
  if (choice.user) candidates.push([choice.user, "user", "your appearance"]);
  if (choice.distribution)
    candidates.push([
      choice.distribution,
      "distribution",
      "the distribution's `brand.theme`",
    ]);
  candidates.push([BUILTIN_THEME, "default", "the default"]);
  for (const [id, chosenBy, label] of candidates) {
    let t: InstalledTheme | null = null;
    try {
      t = findTheme(roots, String(id));
    } catch (e) {
      t = null;
      warnOnce(
        warn,
        `${id}:error`,
        () =>
          `theme "${id}" (${label}) could not be read: ${(e as Error).message}`,
      );
    }
    if (t?.ok && t.theme)
      return {
        id: t.id,
        theme: t.theme,
        dir: t.dir,
        source: t.source,
        chosenBy,
      };
    if (id === BUILTIN_THEME && chosenBy === "default") {
      warnOnce(
        warn,
        "den:broken",
        () =>
          `the built-in theme is not valid (${t?.problem ?? "missing"}); the UI has no theme`,
      );
      return null;
    }
    warnOnce(warn, `${id}:${t ? "invalid" : "missing"}`, () =>
      t
        ? `theme "${id}" (${label}) is not valid under this Den: ${t.problem}; using the next choice`
        : `theme "${id}" (${label}) is not installed; using the next choice`,
    );
  }
  return null;
}

function warnOnce(
  warn: (line: string) => void,
  key: string,
  line: () => string,
): void {
  if (warned.has(key)) return;
  warned.add(key);
  warn(`[theme] ${line()}`);
}

export function themeAssetUrl(id: string, rel: string): string {
  return `/theme/${id}/${rel.split("/").map(encodeURIComponent).join("/")}`;
}

const DEFAULT_TYPE = {
  sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
  ja: '"Hiragino Sans", "Noto Sans JP", "Yu Gothic", Meiryo, sans-serif',
};

const GENERIC_FAMILY =
  /(?:^|,)\s*(?:sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|ui-rounded|math|emoji)\s*$/i;

export function fontStack(stack: string | undefined, fallback: string): string {
  if (!stack?.trim()) return fallback;
  return GENERIC_FAMILY.test(stack) ? stack : `${stack}, ${fallback}`;
}

const BASE_CSS = [
  "/* Den base (every theme) */",
  ':where(a[href]:not(nav a, header a, .topbar a, [role="button"], [class*="btn"], [class*="pill"], [class*="tab"])) {',
  "  text-decoration-line: underline;",
  "  text-decoration-thickness: 1px;",
  "  text-underline-offset: 0.2em;",
  "  text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);",
  "}",
  ':where(a[href]:not(nav a, header a, .topbar a, [role="button"], [class*="btn"], [class*="pill"], [class*="tab"])):hover {',
  "  text-decoration-color: currentColor;",
  "}",
];

export const PROJECT_COLOUR_TOKENS: Record<
  ThemeMode,
  Record<string, string>
> = {
  light: {
    blue: "hsl(212 70% 42%)",
    teal: "hsl(176 60% 30%)",
    green: "hsl(135 50% 30%)",
    purple: "hsl(272 50% 48%)",
    pink: "hsl(330 60% 44%)",
    gold: "hsl(44 80% 36%)",
    brown: "hsl(25 40% 34%)",
    slate: "hsl(215 14% 40%)",
  },
  dark: {
    blue: "hsl(212 80% 66%)",
    teal: "hsl(176 55% 55%)",
    green: "hsl(135 45% 58%)",
    purple: "hsl(272 70% 76%)",
    pink: "hsl(330 70% 70%)",
    gold: "hsl(44 85% 60%)",
    brown: "hsl(25 45% 62%)",
    slate: "hsl(215 18% 68%)",
  },
};

function shapeTokenLines(shape: NonNullable<ThemeManifest["shape"]>): string[] {
  const out = [
    `  --edge-style: ${shape.edge === "dashed" ? "dashed" : "solid"};`,
  ];
  if (shape.buttons === "outline")
    out.push(
      "  --primary-bg: transparent;",
      "  --primary-border: var(--border-strong);",
      "  --primary-text: var(--text);",
      "  --danger-bg: transparent;",
      "  --danger-border: var(--bad);",
      "  --danger-text: var(--bad);",
      "  --danger-edge-width: 2px;",
      "  --danger-edge-style: solid;",
      "  --hover-tint: color-mix(in srgb, var(--text) 6%, transparent);",
      "  --btn-disabled-text: var(--faint);",
      "  --btn-disabled-opacity: 1;",
      "  --focus-ring: var(--text);",
      "  --focus-offset: 2px;",
    );
  return out;
}

function tokenLines(theme: ThemeManifest): string[] {
  const type = theme.type ?? {};
  const shape = theme.shape ?? {};
  const sans = fontStack(type.sans, DEFAULT_TYPE.sans);
  const lines: string[] = [
    ":root {",
    `  --sans: ${sans};`,
    `  --mono: ${fontStack(type.mono, DEFAULT_TYPE.mono)};`,
    `  --display: ${fontStack(type.display, sans)};`,
    `  --ja: ${fontStack(type.ja, DEFAULT_TYPE.ja)};`,
    `  --radius: ${shape.radius ?? "8px"};`,
    `  --radius-button: ${shape["radius-button"] ?? "6px"};`,
    `  --density: ${shape.density === "compact" ? "0.85" : "1"};`,
    ...shapeTokenLines(shape),
    "}",
  ];
  const def: ThemeMode = theme.default_mode ?? "dark";
  for (const mode of [def, def === "dark" ? "light" : "dark"] as ThemeMode[]) {
    const c = theme.modes[mode];
    const sel =
      mode === def
        ? `:root,\n:root[data-mode="${mode}"]`
        : `:root[data-mode="${mode}"]`;
    lines.push(`${sel} {`, `  color-scheme: ${mode};`);
    for (const t of COLOR_TOKENS) lines.push(`  --${t}: ${c[t]};`);
    for (const t of OPTIONAL_COLOR_TOKENS)
      if (c[t]) lines.push(`  --${t}: ${c[t]};`);
    for (const [name, v] of Object.entries(PROJECT_COLOUR_TOKENS[mode]))
      lines.push(`  --pc-${name}: ${v};`);
    lines.push(
      `  --shadow: ${c.shadow ?? (mode === "dark" ? "0 12px 30px rgb(0 0 0 / 0.5)" : "0 8px 24px rgb(0 0 0 / 0.14)")};`,
      `  --bar: ${c.bar ?? "none"};`,
      "}",
    );
  }
  return lines;
}

export function renderThemeCss(id: string, theme: ThemeManifest): string {
  const lines: string[] = [
    `/* ${theme.name} ${theme.version} (${id}, den.theme/v1). Generated by Den from den-theme.json. */`,
  ];
  for (const f of theme.fonts ?? [])
    for (const file of f.files) {
      const [lo, hi] = (file.weight ?? "400").split(" ");
      lines.push(
        `@font-face { font-family: "${f.family}"; src: url("${themeAssetUrl(id, file.path)}") format("woff2"); font-weight: ${hi ? `${lo} ${hi}` : lo}; font-style: ${file.style ?? "normal"}; font-display: swap; }`,
      );
    }
  lines.push(...tokenLines(theme), ...BASE_CSS);
  return `${lines.join("\n")}\n`;
}

export function renderThemeTokens(id: string, theme: ThemeManifest): string {
  if (theme.fonts?.length)
    throw new Error(`${id}: a theme with fonts needs Den to serve them`);
  const lines = [
    `/* ${theme.name} ${theme.version} (${id}, den.theme/v1). Built from den-theme.json by scripts/build-sketch-theme.ts: do not edit. */`,
    ...tokenLines(theme),
  ];
  return `${lines.join("\n")}\n`;
}

const ASSET_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export function faviconFile(
  theme: ThemeManifest,
  mode: ThemeMode,
): string | null {
  return theme.favicon ?? markImage(theme.mark, mode)?.file ?? null;
}

export function themeAsset(
  roots: ThemeRoots,
  id: string,
  rel: string,
): { file: string; type: string } | null {
  const type = ASSET_TYPES[path.extname(rel).toLowerCase()];
  if (!type) return null;
  const t = findTheme(roots, id);
  if (!t?.ok || !t.theme) return null;
  if (!themeFiles(t.theme).includes(rel)) return null;
  const root = path.resolve(t.dir);
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep)) return null;
  try {
    const real = fs.realpathSync(file);
    const realRoot = fs.realpathSync(root);
    if (!real.startsWith(realRoot + path.sep) || !fs.statSync(real).isFile())
      return null;
    return { file: real, type };
  } catch {
    return null;
  }
}
