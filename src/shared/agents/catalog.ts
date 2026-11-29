import * as path from "path";
import { RULE_SETS } from "./detect/index.js";

export interface CatalogIdentity {
  output?: string;
  package?: string;
  realpath_under?: string[];
}

export const SOFT_NEWLINES = ["esc-cr", "lf", "none"] as const;
export type SoftNewline = (typeof SOFT_NEWLINES)[number];
const SOFT_NEWLINE_SEQ: Record<SoftNewline, string> = {
  "esc-cr": "\x1b\r",
  lf: "\n",
  none: "\r",
};
export const SESSION_NAME_SOURCES = ["official", "unofficial"] as const;
export type SessionNameSource = (typeof SESSION_NAME_SOURCES)[number];

export interface CatalogSignIn {
  env: string;
  command?: string;
  lastsDays?: number;
  docs?: string;
  limitPattern?: string;
}

export interface CatalogEntry {
  id: string;
  vendor: string;
  name: string;
  bins: string[];
  version: { args: string[]; identity: CatalogIdentity };
  dirs: string[];
  launch: { argv: string[] };
  softNewline?: SoftNewline;
  sessionName?: SessionNameSource;
  titleFromOsc?: boolean;
  screenRules?: string;
  signIn?: CatalogSignIn;
  accountName?: string;
}

export function accountNameOf(
  e: Pick<CatalogEntry, "name" | "accountName">,
): string {
  return e.accountName ?? e.name;
}

export function softNewlineSeq(
  e: Pick<CatalogEntry, "softNewline"> | undefined,
): string {
  return SOFT_NEWLINE_SEQ[e?.softNewline ?? "esc-cr"];
}

const ENTRY_KEYS = [
  "id",
  "vendor",
  "name",
  "bins",
  "version",
  "dirs",
  "launch",
  "softNewline",
  "sessionName",
  "titleFromOsc",
  "screenRules",
  "signIn",
  "accountName",
] as const;

const SIGN_IN_KEYS = [
  "env",
  "command",
  "lastsDays",
  "limitPattern",
  "docs",
] as const;

export const BUILTIN_CATALOG: readonly CatalogEntry[] = [
  {
    id: "den-claude",
    vendor: "Anthropic",
    name: "Claude Code",
    bins: ["claude"],
    version: {
      args: ["--version"],
      identity: {
        output: "\\(Claude Code\\)",
        package: "@anthropic-ai/claude-code",
        realpath_under: ["~/.local/share/claude"],
      },
    },
    dirs: ["~/.local/bin", "~/.claude/local", "{system}"],
    launch: { argv: ["{bin}"] },
    screenRules: "claude",
    softNewline: "esc-cr",
    sessionName: "unofficial",
    signIn: {
      env: "CLAUDE_CODE_OAUTH_TOKEN",
      command: "claude setup-token",
      lastsDays: 365,
      docs: "https://code.claude.com/docs/en/authentication",
      limitPattern:
        "usage limit reached|limit reached\\s*[∙·]\\s*resets|you've hit your (usage )?limit",
    },
    accountName: "Claude",
  },
  {
    id: "codex",
    vendor: "OpenAI",
    name: "Codex CLI",
    bins: ["codex"],
    version: {
      args: ["--version"],
      identity: { output: "codex", package: "@openai/codex" },
    },
    dirs: ["$CODEX_INSTALL_DIR", "~/.local/bin", "{system}"],
    launch: { argv: ["{bin}"] },
    softNewline: "lf",
    accountName: "ChatGPT",
    screenRules: "codex",
  },
  {
    id: "gemini",
    vendor: "Google",
    name: "Gemini CLI",
    bins: ["gemini"],
    version: {
      args: ["--version"],
      identity: { output: "gemini", package: "@google/gemini-cli" },
    },
    dirs: ["{system}"],
    launch: { argv: ["{bin}"] },
    softNewline: "esc-cr",
    accountName: "Google",
    screenRules: "gemini",
  },
  {
    id: "grok",
    vendor: "xAI",
    name: "Grok Build",
    bins: ["grok"],
    version: {
      args: ["--version"],
      identity: { output: "grok", realpath_under: ["~/.grok"] },
    },
    dirs: ["$GROK_BIN_DIR", "~/.grok/bin", "~/.local/bin", "/usr/local/bin"],
    launch: { argv: ["{bin}"] },
    accountName: "xAI",
    screenRules: "grok",
  },
  {
    id: "antigravity",
    vendor: "Google",
    name: "Antigravity CLI",
    bins: ["agy"],
    version: {
      args: ["--version"],
      identity: { output: "antigravity|\\bagy\\b" },
    },
    dirs: ["~/.local/bin", "{system}"],
    launch: { argv: ["{bin}"] },
    softNewline: "lf",
    accountName: "Google",
    screenRules: "antigravity",
  },
];

const RESERVED_IDS = ["generic"];
const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const BIN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENV_DIR_RE = /^\$[A-Z_][A-Z0-9_]*$/;
const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;
const PKG_RE = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

const isMapping = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const shown = (v: unknown) =>
  JSON.stringify(v)
    ?.replace(/[^\x20-\x7e]/g, "?")
    .slice(0, 60) ?? "undefined";

function text(where: string, v: unknown, max = 60): string {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw new Error(`${where}: must be a name of 1-${max} characters`);
  return v.trim();
}

function list(
  where: string,
  v: unknown,
  each: (x: unknown, at: string) => string,
  { min = 1, max = 16 } = {},
): string[] {
  if (!Array.isArray(v) || v.length < min || v.length > max)
    throw new Error(`${where}: must be a list of ${min}-${max} entries`);
  return v.map((x, i) => each(x, `${where}[${i}]`));
}

function dirOk(at: string, x: unknown): string {
  if (
    typeof x === "string" &&
    (x === "{system}" ||
      ENV_DIR_RE.test(x) ||
      (x.startsWith("~/") && !x.includes("..")) ||
      (path.isAbsolute(x) && !x.includes("..")))
  )
    return x;
  throw new Error(
    `${at}: ${shown(x)} must be "~/…", an absolute path, "$NAME" or "{system}"`,
  );
}

function denOwnsEnv(name: string): boolean {
  return (
    name.startsWith("DEN_") ||
    name.startsWith("LC_") ||
    [
      "PATH",
      "HOME",
      "USER",
      "LOGNAME",
      "SHELL",
      "TERM",
      "COLORTERM",
      "LANG",
      "TZ",
      "TMPDIR",
    ].includes(name)
  );
}

function validateSignIn(raw: unknown, where: string): CatalogSignIn {
  if (!isMapping(raw))
    throw new Error(
      `${where}: must be a mapping { env, command, lastsDays, limitPattern, docs }`,
    );
  for (const k of Object.keys(raw))
    if (!(SIGN_IN_KEYS as readonly string[]).includes(k))
      throw new Error(
        `${where}.${k}: unknown key (signIn takes ${SIGN_IN_KEYS.join(", ")})`,
      );
  const env = raw.env;
  if (typeof env !== "string" || !ENV_NAME_RE.test(env))
    throw new Error(
      `${where}.env: must be an environment variable's name (A-Z, 0-9, _)`,
    );
  if (denOwnsEnv(env))
    throw new Error(`${where}.env: "${env}" is a variable Den sets itself`);
  const out: CatalogSignIn = { env };
  if (raw.command !== undefined) {
    if (
      typeof raw.command !== "string" ||
      !raw.command.trim() ||
      raw.command.length > 200 ||
      /[\0\n\r]/.test(raw.command)
    )
      throw new Error(`${where}.command: must be one line of 1-200 characters`);
    out.command = raw.command.trim();
  }
  if (raw.lastsDays !== undefined) {
    const n = raw.lastsDays;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 3650)
      throw new Error(
        `${where}.lastsDays: must be a whole number of days, 1-3650`,
      );
    out.lastsDays = n;
  }
  if (raw.docs !== undefined) {
    const d = raw.docs;
    let ok = typeof d === "string" && d.length <= 300 && !/\s/.test(d);
    if (ok)
      try {
        ok = new URL(d as string).protocol === "https:";
      } catch {
        ok = false;
      }
    if (!ok)
      throw new Error(
        `${where}.docs: must be the vendor's https URL, up to 300 characters`,
      );
    out.docs = d as string;
  }
  if (raw.limitPattern !== undefined) {
    const p = raw.limitPattern;
    if (typeof p !== "string" || !p || p.length > 200)
      throw new Error(
        `${where}.limitPattern: must be a pattern of 1-200 characters`,
      );
    try {
      new RegExp(p, "i");
    } catch {
      throw new Error(
        `${where}.limitPattern: ${shown(p)} is not a valid pattern`,
      );
    }
    out.limitPattern = p;
  }
  return out;
}

export function validateCatalogEntry(
  raw: unknown,
  where: string,
): CatalogEntry {
  if (!isMapping(raw)) throw new Error(`${where}: must be a mapping`);
  for (const k of Object.keys(raw))
    if (!(ENTRY_KEYS as readonly string[]).includes(k))
      throw new Error(
        `${where}.${k}: unknown key (an entry takes ${ENTRY_KEYS.join(", ")})`,
      );
  const id = raw.id;
  if (typeof id !== "string" || !ID_RE.test(id) || RESERVED_IDS.includes(id))
    throw new Error(
      `${where}.id: ${shown(id)} must be lowercase letters, digits and "-" (1-32), not ${RESERVED_IDS.join(", ")}`,
    );
  const bins = list(`${where}.bins`, raw.bins, (x, at) => {
    if (typeof x === "string" && BIN_RE.test(x)) return x;
    throw new Error(`${at}: ${shown(x)} must be an executable's name, no path`);
  });
  const version = raw.version;
  if (!isMapping(version))
    throw new Error(`${where}.version: must be a mapping { args, identity }`);
  for (const k of Object.keys(version))
    if (k !== "args" && k !== "identity")
      throw new Error(
        `${where}.version.${k}: unknown key (version takes args, identity)`,
      );
  const args = list(
    `${where}.version.args`,
    version.args,
    (x, at) => {
      if (typeof x === "string" && x.length <= 40 && !/[\0\n]/.test(x))
        return x;
      throw new Error(`${at}: must be an argument of up to 40 characters`);
    },
    { min: 1, max: 4 },
  );
  const idn = version.identity;
  if (!isMapping(idn))
    throw new Error(
      `${where}.version.identity: must be a mapping with output, package or realpath_under`,
    );
  const identity: CatalogIdentity = {};
  for (const [k, v] of Object.entries(idn)) {
    const at = `${where}.version.identity.${k}`;
    if (k === "output") {
      if (typeof v !== "string" || !v || v.length > 100)
        throw new Error(`${at}: must be a pattern of 1-100 characters`);
      try {
        new RegExp(v, "i");
      } catch {
        throw new Error(`${at}: ${shown(v)} is not a valid pattern`);
      }
      identity.output = v;
    } else if (k === "package") {
      if (typeof v !== "string" || !PKG_RE.test(v))
        throw new Error(`${at}: ${shown(v)} is not an npm package name`);
      identity.package = v;
    } else if (k === "realpath_under") {
      identity.realpath_under = list(at, v, (x, a) => dirOk(a, x)).map((d) => {
        if (d === "{system}" || d.startsWith("$"))
          throw new Error(`${at}: ${shown(d)} must be "~/…" or absolute`);
        return d;
      });
    } else
      throw new Error(
        `${at}: unknown key (identity takes output, package, realpath_under)`,
      );
  }
  if (!identity.output && !identity.package && !identity.realpath_under)
    throw new Error(
      `${where}.version.identity: needs output, package or realpath_under (how a path is known to be ${id})`,
    );
  const dirs = list(`${where}.dirs`, raw.dirs, (x, at) => dirOk(at, x), {
    min: 0,
    max: 16,
  });
  const launch = raw.launch;
  if (!isMapping(launch) || Object.keys(launch).some((k) => k !== "argv"))
    throw new Error(`${where}.launch: must be a mapping { argv: [...] }`);
  const argv = list(
    `${where}.launch.argv`,
    launch.argv,
    (x, at) => {
      if (typeof x === "string" && x.length <= 200 && !/[\0\n]/.test(x))
        return x;
      throw new Error(`${at}: must be an argument of up to 200 characters`);
    },
    { min: 1, max: 16 },
  );
  if (argv[0] !== "{bin}")
    throw new Error(
      `${where}.launch.argv[0]: must be "{bin}" (the path Den found)`,
    );
  const traits: Pick<
    CatalogEntry,
    "softNewline" | "sessionName" | "titleFromOsc" | "screenRules"
  > = {};
  if (raw.softNewline !== undefined) {
    if (!(SOFT_NEWLINES as readonly unknown[]).includes(raw.softNewline))
      throw new Error(
        `${where}.softNewline: ${shown(raw.softNewline)} must be one of ${SOFT_NEWLINES.join(", ")}`,
      );
    traits.softNewline = raw.softNewline as SoftNewline;
  }
  if (raw.sessionName !== undefined) {
    if (!(SESSION_NAME_SOURCES as readonly unknown[]).includes(raw.sessionName))
      throw new Error(
        `${where}.sessionName: ${shown(raw.sessionName)} must be one of ${SESSION_NAME_SOURCES.join(", ")}`,
      );
    traits.sessionName = raw.sessionName as SessionNameSource;
  }
  if (raw.titleFromOsc !== undefined) {
    if (typeof raw.titleFromOsc !== "boolean")
      throw new Error(`${where}.titleFromOsc: must be true or false`);
    traits.titleFromOsc = raw.titleFromOsc;
  }
  if (raw.screenRules !== undefined) {
    const r = raw.screenRules;
    if (typeof r !== "string" || !Object.hasOwn(RULE_SETS, r))
      throw new Error(
        `${where}.screenRules: ${shown(r)} must be one of ${Object.keys(RULE_SETS).join(", ")}`,
      );
    traits.screenRules = r;
  }
  const signIn =
    raw.signIn === undefined
      ? undefined
      : validateSignIn(raw.signIn, `${where}.signIn`);
  let accountName: string | undefined;
  if (raw.accountName !== undefined) {
    const a = raw.accountName;
    if (
      typeof a !== "string" ||
      !a.trim() ||
      a.length > 40 ||
      /[\0\n\r@]/.test(a)
    )
      throw new Error(
        `${where}.accountName: must name the vendor as it names its sign-in ("Claude", as in Claude account), 1-40 characters, one line, no @`,
      );
    accountName = a.trim();
  }
  return {
    id,
    vendor: text(`${where}.vendor`, raw.vendor),
    name: text(`${where}.name`, raw.name),
    bins,
    version: { args, identity },
    dirs,
    launch: { argv },
    ...traits,
    ...(signIn ? { signIn } : {}),
    ...(accountName ? { accountName } : {}),
  };
}

export function validateCatalog(
  raw: unknown,
  where: string,
  taken: readonly string[] = BUILTIN_CATALOG.map((e) => e.id),
): CatalogEntry[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw))
    throw new Error(`${where}: must be a list of runtime entries`);
  const ids = [...taken];
  return raw.map((x, i) => {
    const e = validateCatalogEntry(x, `${where}[${i}]`);
    if (ids.includes(e.id))
      throw new Error(
        `${where}[${i}].id: "${e.id}" is already in the catalog (set its path with agents.runtimes.${e.id}.bin instead)`,
      );
    ids.push(e.id);
    return e;
  });
}

export function entryDirs(
  e: Pick<CatalogEntry, "dirs">,
  home: string | undefined,
  env: NodeJS.ProcessEnv,
  system: (env: NodeJS.ProcessEnv) => string[],
): string[] {
  const out: string[] = [];
  for (const d of e.dirs) {
    if (d === "{system}") out.push(...system(env));
    else if (d.startsWith("$")) {
      const v = env[d.slice(1)];
      if (v && path.isAbsolute(v)) out.push(v);
    } else if (d.startsWith("~/")) {
      if (home) out.push(path.join(home, d.slice(2)));
    } else out.push(d);
  }
  return out;
}

export function builtinEntry(id: string): CatalogEntry | undefined {
  return BUILTIN_CATALOG.find((e) => e.id === id);
}
