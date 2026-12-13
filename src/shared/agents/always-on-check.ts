import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { product } from "../product.js";
import {
  parseOpTokenSource,
  readOpTokenSync,
} from "../../secrets/stores/op-token.js";
import {
  readSecretsConfig,
  type SecretsConfig,
} from "../../secrets/stores/index.js";

export const PROVIDER_TOKEN_UNREACHABLE = "provider_token_unreachable";
export const GH_TOKEN_UNREACHABLE = "gh_token_unreachable";

export interface AlwaysOnGap {
  code: typeof PROVIDER_TOKEN_UNREACHABLE | typeof GH_TOKEN_UNREACHABLE;
  what: "1password" | "doppler" | "gh";
  fix: string;
}

export interface AlwaysOnCheck {
  secrets: SecretsConfig;
  env: NodeJS.ProcessEnv;
  home: string;
  root: string;
}

function readYaml(file: string): Record<string, unknown> | null {
  try {
    const v = yaml.parse(fs.readFileSync(file, "utf-8")) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function dopplerCliTokenInFile(d: AlwaysOnCheck): boolean {
  const dir = d.env.DOPPLER_CONFIG_DIR ?? path.join(d.home, ".doppler");
  const scoped = readYaml(path.join(dir, ".doppler.yaml"))?.scoped as
    | Record<string, { token?: unknown }>
    | undefined;
  let best = -1;
  let token: unknown;
  for (const [key, v] of Object.entries(scoped ?? {})) {
    const scope = key === "*" ? "/" : key;
    const covers =
      scope === "/" || d.root === scope || d.root.startsWith(`${scope}/`);
    if (covers && v?.token && scope.length > best) {
      best = scope.length;
      token = v.token;
    }
  }
  return typeof token === "string" && !token.startsWith("secret-");
}

function sourceReadable(raw: string | undefined, d: AlwaysOnCheck): boolean {
  try {
    const src = parseOpTokenSource(raw);
    if (src.kind === "keychain") return false;
    return readOpTokenSync(src, { env: d.env, home: d.home }).ok;
  } catch {
    return false;
  }
}

function providerGap(d: AlwaysOnCheck): AlwaysOnGap | null {
  const what = d.secrets.provider;
  if (what !== "1password" && what !== "doppler") return null;
  const token =
    what === "doppler"
      ? d.secrets.doppler?.token
      : d.secrets.onepassword?.token;
  const readable =
    what === "doppler" && token === undefined
      ? dopplerCliTokenInFile(d)
      : sourceReadable(token, d);
  if (readable) return null;
  const holds =
    what === "doppler"
      ? "a Doppler service token"
      : "the 1Password token Den uses";
  return {
    code: PROVIDER_TOKEN_UNREACHABLE,
    what,
    fix: `set secrets.${what === "doppler" ? "doppler" : "onepassword"}.token to file:<path> (mode 600) holding ${holds}, in config/local/user.yml`,
  };
}

function ghGap(d: AlwaysOnCheck): AlwaysOnGap | null {
  if (d.env.GH_TOKEN || d.env.GITHUB_TOKEN) return null;
  const dir = d.env.GH_CONFIG_DIR ?? path.join(d.home, ".config", "gh");
  const hosts = readYaml(path.join(dir, "hosts.yml"));
  const inKeychain = Object.values(hosts ?? {}).some(
    (h) => !JSON.stringify(h ?? {}).includes('"oauth_token":'),
  );
  return inKeychain
    ? {
        code: GH_TOKEN_UNREACHABLE,
        what: "gh",
        fix: "gh auth login --insecure-storage keeps gh's token in a file the service can read",
      }
    : null;
}

export function alwaysOnGaps(d: AlwaysOnCheck): AlwaysOnGap[] {
  return [providerGap(d), ghGap(d)].filter((g): g is AlwaysOnGap => !!g);
}

export function gapLine(g: AlwaysOnGap): string {
  return `⚠ ${g.code} (${g.what}): the always-on service can't read this token without the login keychain. Fix: ${g.fix}`;
}

export function machineGaps(
  home: string,
  root: string,
  secrets: () => SecretsConfig = readSecretsConfig,
): AlwaysOnGap[] {
  let cfg: SecretsConfig;
  try {
    cfg = secrets();
  } catch {
    cfg = {};
  }
  return alwaysOnGaps({ secrets: cfg, env: { HOME: home }, home, root });
}

export function installChoice(
  wanted: "login" | "always" | undefined,
  gaps: AlwaysOnGap[],
): { mode: "login" | "always"; lines: string[] } {
  const mode = wanted ?? (gaps.length ? "login" : "always");
  const lines =
    mode === "always" || wanted === undefined ? gaps.map(gapLine) : [];
  if (gaps.length && wanted === undefined)
    lines.push(
      `mode login, not always, until those are fixed; then: ${product().cli} service install --mode always`,
    );
  return { mode, lines };
}
