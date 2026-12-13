
export const PERMISSION_INTENTS = ["ask", "edits", "auto", "all"] as const;
export type PermissionIntent = (typeof PERMISSION_INTENTS)[number];
export const DEFAULT_INTENT: PermissionIntent = "ask";

export const INTENT_RANK: Record<PermissionIntent, number> = {
  ask: 0,
  edits: 1,
  auto: 2,
  all: 3,
};

export function intentOf(
  mode: string | undefined,
): PermissionIntent | undefined {
  if (mode === undefined) return DEFAULT_INTENT;
  if ((PERMISSION_INTENTS as readonly string[]).includes(mode))
    return mode as PermissionIntent;
  if (mode === "default") return "ask";
  if (mode === "acceptEdits") return "edits";
  if (mode === "bypassPermissions") return "all";
  return undefined;
}

export const MAX_COMMANDS = 32;
export const MAX_COMMAND_LEN = 120;
const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9 ._/:=@%+,-]*$/;
const PATTERN_RE = /[*?[\]^$(){}|]/;

export type CommandProblem = "pattern" | "invalid" | "long";

export function commandProblem(c: string): CommandProblem | null {
  if ([...c].length > MAX_COMMAND_LEN) return "long";
  if (PATTERN_RE.test(c)) return "pattern";
  if (!PREFIX_RE.test(c) || /\s{2,}/.test(c) || c !== c.trim())
    return "invalid";
  return null;
}

const shown = (v: unknown) =>
  (JSON.stringify(v) ?? "undefined").replace(/[^\x20-\x7e]/g, "?").slice(0, 60);

export function checkCommands(v: unknown, where: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v))
    throw new Error(`${where}: must be a list of command prefixes`);
  if (v.length > MAX_COMMANDS)
    throw new Error(`${where}: at most ${MAX_COMMANDS} commands`);
  const out: string[] = [];
  v.forEach((x, i) => {
    if (typeof x !== "string")
      throw new Error(`${where}[${i}]: must be a string`);
    const c = x.trim();
    const why = c ? commandProblem(c) : "invalid";
    if (why === "pattern")
      throw new Error(
        `${where}[${i}]: ${shown(c)} is a pattern: use a plain prefix ("npm test")`,
      );
    if (why === "long")
      throw new Error(`${where}[${i}]: at most ${MAX_COMMAND_LEN} characters`);
    if (why)
      throw new Error(
        `${where}[${i}]: ${shown(c)} must be a plain prefix: letters, digits, single spaces and . _ / : = @ % + , -`,
      );
    if (!out.includes(c)) out.push(c);
  });
  return out;
}

export function checkIntent(v: unknown, where: string): PermissionIntent {
  if (
    typeof v === "string" &&
    (PERMISSION_INTENTS as readonly string[]).includes(v)
  )
    return v as PermissionIntent;
  throw new Error(
    `${where}: ${shown(v)} must be one of ${PERMISSION_INTENTS.join(", ")}`,
  );
}
