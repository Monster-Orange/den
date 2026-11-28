
export interface FileSettings {
  deny: string[];
}

export const FILE_DENY_DEFAULTS: readonly string[] = [
  ".env",
  ".env.*",
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "id_rsa*",
  "id_dsa*",
  "id_ecdsa*",
  "id_ed25519*",
];

export const FILE_DEFAULTS: FileSettings = { deny: [...FILE_DENY_DEFAULTS] };

const isMapping = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function filesBlock(v: unknown): FileSettings {
  const out: FileSettings = { deny: [...FILE_DENY_DEFAULTS] };
  if (v === undefined || v === null) return out;
  if (!isMapping(v))
    throw new Error(
      `agents.files: must be a mapping with deny (got ${JSON.stringify(v)})`,
    );
  for (const [k, x] of Object.entries(v)) {
    if (k !== "deny")
      throw new Error(
        `agents.files.${k}: unknown key (agents.files takes deny)`,
      );
    if (
      !Array.isArray(x) ||
      x.some((g) => typeof g !== "string" || !g.trim() || g.includes("\0"))
    )
      throw new Error(
        `agents.files.deny: must be a list of globs, such as ".env" or "*.pem" (got ${JSON.stringify(x)})`,
      );
    out.deny = (x as string[]).map((g) => g.trim());
  }
  return out;
}

function globRe(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[\\^$.|+()[\]{}]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "i");
}

export function denied(rel: string, deny: readonly string[]): boolean {
  if (!deny.length || !rel) return false;
  const parts = rel.split("/").filter(Boolean);
  const whole = parts.join("/");
  return deny.some((g) => {
    const clean = g.replace(/^\/+|\/+$/g, "");
    const re = globRe(clean);
    return clean.includes("/")
      ? re.test(whole)
      : parts.some((p) => re.test(p));
  });
}
