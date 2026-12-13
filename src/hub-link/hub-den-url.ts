import * as fs from "fs";
import * as path from "path";
import { auditConfig } from "../logs-audit/config-audit.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { hubVersionSeen } from "./hub-url.js";
import { isLoopbackUrl } from "../edge/web-url-check.js";

export const DEN_URL_TELL_FILE = "hub-den-url.json";

export type DenUrlOutcome =
  | "changed"
  | "unchanged"
  | "refused"
  | "old_hub"
  | "not_sent"
  | "unreachable"
  | "not_connected";

export interface DenUrlTell {
  at: string;
  url: string;
  outcome: DenUrlOutcome;
  status?: number;
  error?: string;
  hub?: string;
  hubVersion?: string;
  code?: DenUrlRefusal;
}

export type DenUrlRefusal = "not_https" | "loopback" | "port";

export function denUrlRefusal(denUrl: string): DenUrlRefusal | null {
  let u: URL;
  try {
    u = new URL(denUrl);
  } catch {
    return "not_https";
  }
  if (u.protocol !== "https:") return "not_https";
  if (isLoopbackUrl(denUrl)) return "loopback";
  return u.port ? "port" : null;
}

export interface DenUrlTellDeps {
  hub: () => Promise<{ url: string; token: string } | null>;
  put: (hubUrl: string, token: string, denUrl: string) => Promise<unknown>;
  stateDir: string;
  now?: () => Date;
}

const printable = (v: unknown, max = 200): string =>
  String(v ?? "")
    .replace(/[^\x20-\x7e]/g, "?")
    .slice(0, max);

const originOf = (u: string | null | undefined): string | null => {
  try {
    return u ? new URL(u).origin : null;
  } catch {
    return null;
  }
};

const OWED = new Set<DenUrlOutcome>([
  "refused",
  "unreachable",
  "not_connected",
]);

const OLD_HUB_RETRY_MS = 24 * 60 * 60_000;

export function denUrlTellDue(
  t: DenUrlTell | null,
  denUrl: string | null | undefined,
  hubUrl: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const hub = originOf(hubUrl);
  if (!denUrl || !hub) return false;
  if (!t || t.url !== denUrl || originOf(t.hub) !== hub) return true;
  if (t.outcome !== "old_hub") return OWED.has(t.outcome);
  const version = hubVersionSeen(hub);
  if (version && version !== t.hubVersion) return true;
  return !(now.getTime() - Date.parse(t.at) < OLD_HUB_RETRY_MS);
}

export function denUrlTellRow(
  t: DenUrlTell | null,
  denUrl: string | null | undefined,
  hubUrl: string | null | undefined,
): { detail: string } | null {
  const code = denUrl && originOf(hubUrl) ? denUrlRefusal(denUrl) : null;
  if (!code && !denUrlTellDue(t, denUrl, hubUrl)) return null;
  const same = t?.url === denUrl && originOf(t?.hub) === originOf(hubUrl);
  if (!code && t?.outcome === "old_hub" && same) return null;
  if (code)
    return {
      detail: `Den doesn't send Hub this address (${printable(denUrl!)}): ${code}. Set an https address with no port, not this machine's own name`,
    };
  const last =
    t && originOf(t.hub) === originOf(hubUrl) && t.url === denUrl
      ? `; the last try: ${printable(t.outcome, 40)}${typeof t.status === "number" ? ` (${t.status})` : ""}${t.error ? `: ${printable(t.error)}` : ""}`
      : "";
  return {
    detail: `Hub doesn't know this Den's address yet (${denUrl}). Den tells it again at the next project sync${last}`,
  };
}

export async function retryDenUrlTell(
  d: DenUrlTellDeps & { denUrl: () => string | null | undefined },
): Promise<DenUrlTell | null> {
  const denUrl = d.denUrl();
  if (!denUrl) return null;
  let at: { url: string; token: string } | null = null;
  try {
    at = await d.hub();
  } catch {
    at = null;
  }
  const due =
    at && denUrlTellDue(readDenUrlTell(d.stateDir), denUrl, at.url, d.now?.());
  if (!at || !due) return null;
  const got = at;
  return tellHubDenUrl(denUrl, { ...d, hub: async () => got });
}

export function denUrlTellPath(stateDir: string): string {
  return path.join(stateDir, DEN_URL_TELL_FILE);
}

export function readDenUrlTell(stateDir: string): DenUrlTell | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(denUrlTellPath(stateDir), "utf-8"),
    ) as DenUrlTell;
    return v && typeof v.outcome === "string" && typeof v.url === "string"
      ? v
      : null;
  } catch {
    return null;
  }
}

export function denUrlTellProblem(t: DenUrlTell | null): DenUrlTell | null {
  return t && t.outcome === "refused" ? t : null;
}

function errInfo(e: unknown): { status?: number; message: string } {
  const o = (e ?? {}) as {
    status?: unknown;
    kind?: unknown;
    message?: unknown;
  };
  const status =
    typeof o.status === "number"
      ? o.status
      : o.kind === "rejected"
        ? 401
        : o.kind === "forbidden"
          ? 403
          : undefined;
  return {
    ...(status !== undefined ? { status } : {}),
    message: printable(typeof o.message === "string" ? o.message : String(e)),
  };
}

export async function tellHubDenUrl(
  denUrl: string,
  d: DenUrlTellDeps,
): Promise<DenUrlTell> {
  const at = (d.now ?? (() => new Date()))().toISOString();
  let tell: DenUrlTell;
  let at_: { url: string; token: string } | null = null;
  try {
    at_ = await d.hub();
  } catch {
    at_ = null;
  }
  if (!at_) return { at, url: denUrl, outcome: "not_connected" };
  const code = denUrlRefusal(denUrl);
  try {
    if (code) throw new Error(code);
    const b = (await d.put(at_.url, at_.token, denUrl)) as {
      changed?: unknown;
    } | null;
    tell = {
      at,
      url: denUrl,
      outcome: b && b.changed === false ? "unchanged" : "changed",
      status: 200,
    };
  } catch (e) {
    const { status, message } = errInfo(e);
    tell = code
      ? { at, url: denUrl, outcome: "not_sent", code }
      : status === 404
        ? {
            at,
            url: denUrl,
            outcome: "old_hub",
            status,
            hubVersion: hubVersionSeen(at_.url),
          }
        : status === 400 || status === 401 || status === 403
          ? { at, url: denUrl, outcome: "refused", status, error: message }
          : {
              at,
              url: denUrl,
              outcome: "unreachable",
              ...(status !== undefined ? { status } : {}),
              error: message,
            };
  }
  const told = originOf(at_.url);
  if (told) tell = { ...tell, hub: told };
  const detail =
    tell.outcome === "changed"
      ? `told Hub this Den's address: ${denUrl}`
      : tell.outcome === "unchanged"
        ? `told Hub this Den's address: ${denUrl} (Hub had it)`
        : tell.outcome === "not_sent"
          ? `didn't send Hub this Den's address (${printable(denUrl)}): ${tell.code}`
          : tell.outcome === "old_hub"
            ? `didn't tell Hub this Den's address (${denUrl}): this Hub is older and doesn't take it`
            : `couldn't tell Hub this Den's address (${denUrl})`;
  const failed = tell.outcome === "refused" || tell.outcome === "unreachable";
  auditConfig(
    {
      verb: "hub-den-url",
      detail,
      ...(failed
        ? {
            outcome: "refused" as const,
            reason: `${tell.status ?? "no answer"}: ${tell.error ?? ""}`.trim(),
          }
        : {}),
    },
    d.stateDir,
  );
  try {
    writeFileAtomic(
      denUrlTellPath(d.stateDir),
      JSON.stringify(tell, null, 2) + "\n",
      { mode: 0o600 },
    );
  } catch {
    /* empty */
  }
  return tell;
}
