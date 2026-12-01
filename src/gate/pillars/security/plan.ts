
import * as path from "path";
import { readSecurityOwnedHosts } from "../../../shared/den-config.js";
import type {
  Environment,
  SecurityMode,
  SecurityServiceConfig,
} from "../../../shared/types/index.js";

import { envKey, product } from "../../../shared/product.js";

const ALL_MODES: readonly SecurityMode[] = ["baseline", "api", "full"];

export const MODE_CEILING: Readonly<
  Record<Environment, readonly SecurityMode[]>
> = {
  local: ALL_MODES,
  dev: ALL_MODES,
  sandbox: ALL_MODES,
  staging: ALL_MODES,
  beta: ["baseline"],
  prod: [],
  production: ["baseline"],
};

export const DEFAULT_MODES: Readonly<
  Record<Environment, readonly SecurityMode[]>
> = MODE_CEILING;

export function allowedModes(
  config: SecurityServiceConfig,
  env: Environment,
): SecurityMode[] {
  const requested = config.modes?.[env] ?? DEFAULT_MODES[env];
  return requested.filter((mode) => MODE_CEILING[env].includes(mode));
}


export interface SecurityEnvConfigLike {
  baseUrls: { web: string; api: string; services?: Record<string, string> };
}

export const EXTRA_HOSTS_ENV = `${envKey("SECURITY_EXTRA_HOSTS")}`;

export function ownedHostSuffixes(
  configured: readonly string[] = readSecurityOwnedHosts(),
  extra: string | undefined = process.env[EXTRA_HOSTS_ENV],
): string[] {
  const added = (extra ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h.length > 0);
  return [...new Set([...configured, ...added])];
}

export function isOwnedHost(
  hostname: string,
  suffixes: readonly string[] = ownedHostSuffixes(),
): boolean {
  const host = hostname.toLowerCase();
  return suffixes.some((s) => {
    const bare = s.replace(/^\./, "");
    return bare.length > 0 && (host === bare || host.endsWith(`.${bare}`));
  });
}

function normalizeTarget(
  raw: string,
  env: Environment,
  suffixes: readonly string[],
): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Security target "${raw}" is not a valid URL.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Security target "${raw}" must be http(s).`);
  }
  if (
    url.protocol === "http:" &&
    env !== "dev" &&
    env !== "sandbox" &&
    env !== "local"
  ) {
    throw new Error(
      `Security target "${raw}" must be https outside dev/sandbox/local (env=${env}).`,
    );
  }
  if (!isOwnedHost(url.hostname, suffixes)) {
    throw new Error(
      `Refusing to scan "${url.hostname}": not an owned host (add it to ` +
        `security.owned_hosts in ${product().configFile}). Allowed: ` +
        `${suffixes.length > 0 ? suffixes.join(", ") : "(none)"}.`,
    );
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

export function resolveTargets(
  config: SecurityServiceConfig,
  env: Environment,
  envConfig: SecurityEnvConfigLike,
  suffixes: readonly string[] = ownedHostSuffixes(),
): string[] {
  const explicit = config.hosts?.[env];
  let raw: string[];
  if (explicit !== undefined && explicit.length > 0) {
    raw = explicit;
  } else if (config.baseUrlKey === "api") {
    raw = [envConfig.baseUrls.api];
  } else if (config.baseUrlKey === "web") {
    raw = [envConfig.baseUrls.web];
  } else {
    throw new Error(`No security target resolvable for env "${env}".`);
  }
  return [...new Set(raw.map((r) => normalizeTarget(r, env, suffixes)))];
}


export const ZAP_IMAGE = "ghcr.io/zaproxy/zaproxy:stable";

export const DEFAULT_EXCLUDES: readonly string[] = ["(?i).*/(log|sign)out.*"];

export const SCAN_TIMEOUT_MS: Readonly<Record<SecurityMode, number>> = {
  baseline: 10 * 60_000,
  api: 30 * 60_000,
  full: 60 * 60_000,
};

const SCAN_SCRIPT: Readonly<Record<SecurityMode, string>> = {
  baseline: "zap-baseline.py",
  api: "zap-api-scan.py",
  full: "zap-full-scan.py",
};

export const AUTH_HEADER_ENV = "ZAP_AUTH_HEADER_VALUE";

export interface ZapPlanInput {
  mode: SecurityMode;
  target: string;
  reportDir: string;
  openapiFile?: string;
  openapiUrl?: string;
  exclude?: readonly string[];
  authenticated: boolean;
}

export interface ZapPlan {
  command: "docker";
  args: string[];
  envPassthrough: string[];
  timeoutMs: number;
}

export function resolveOpenapi(
  openapi: string | undefined,
  target: string,
  repoPath: string,
): { file?: string; url?: string } {
  if (openapi === undefined) return {};
  if (/^(https?:\/\/|\{baseUrl\})/.test(openapi)) {
    return { url: openapi.replace(/\{baseUrl\}/g, target) };
  }
  const file = path.resolve(repoPath, openapi);
  if (!file.startsWith(path.resolve(repoPath) + path.sep)) {
    throw new Error(`openapi path "${openapi}" escapes the repo checkout.`);
  }
  return { file };
}

function hostGatewayArgs(urls: readonly (string | undefined)[]): string[] {
  const hosts = new Set<string>();
  for (const raw of urls) {
    if (raw === undefined) continue;
    try {
      const host = new URL(raw).hostname.toLowerCase();
      if (host === "localhost" || host.endsWith(".localhost")) hosts.add(host);
    } catch {
      /* empty */
    }
  }
  return [...hosts].sort().flatMap((h) => ["--add-host", `${h}:host-gateway`]);
}

export function buildZapPlan(input: ZapPlanInput): ZapPlan {
  const { mode, target } = input;
  const args: string[] = [
    "run",
    "--rm",
    "-v",
    `${input.reportDir}:/zap/wrk:rw`,
  ];
  const envPassthrough: string[] = [];

  args.push(
    ...hostGatewayArgs([target, mode === "api" ? input.openapiUrl : undefined]),
  );

  if (input.authenticated) {
    args.push("-e", "ZAP_AUTH_HEADER=Authorization", "-e", AUTH_HEADER_ENV);
    envPassthrough.push(AUTH_HEADER_ENV);
  }

  let scanTarget = target;
  if (mode === "api") {
    if (input.openapiFile !== undefined) {
      const mounted = `/zap/spec/${path.basename(input.openapiFile)}`;
      args.push("-v", `${input.openapiFile}:${mounted}:ro`);
      scanTarget = mounted;
    } else if (input.openapiUrl !== undefined) {
      scanTarget = input.openapiUrl;
    } else {
      throw new Error('mode "api" requires an openapi spec for the service.');
    }
  }

  args.push(process.env.DEN_ZAP_IMAGE ?? ZAP_IMAGE, SCAN_SCRIPT[mode]);
  args.push("-t", scanTarget);
  if (mode === "api") {
    args.push("-f", "openapi", "-O", target);
  }
  args.push("-J", "report.json", "-r", "report.html", "-I");
  if (mode !== "api") args.push("-m", mode === "full" ? "10" : "3");

  const excludes = [...DEFAULT_EXCLUDES, ...(input.exclude ?? [])];
  const zapOpts = excludes
    .map(
      (re, i) =>
        `-config globalexcludeurl.url_list.url(${i}).regex=${re} ` +
        `-config globalexcludeurl.url_list.url(${i}).enabled=true`,
    )
    .join(" ");
  args.push("-z", zapOpts);

  return {
    command: "docker",
    args,
    envPassthrough,
    timeoutMs: SCAN_TIMEOUT_MS[mode],
  };
}


export interface AlertCounts {
  high: number;
  medium: number;
  low: number;
  informational: number;
}

export function summarizeZapReport(report: unknown): AlertCounts {
  const sites = (report as { site?: unknown })?.site;
  if (!Array.isArray(sites)) {
    throw new Error("ZAP report has no `site` array — not a ZAP JSON report.");
  }
  const counts: AlertCounts = { high: 0, medium: 0, low: 0, informational: 0 };
  for (const site of sites) {
    const alerts = (site as { alerts?: unknown }).alerts;
    if (!Array.isArray(alerts)) continue;
    for (const alert of alerts) {
      switch (String((alert as { riskcode?: unknown }).riskcode)) {
        case "3":
          counts.high += 1;
          break;
        case "2":
          counts.medium += 1;
          break;
        case "1":
          counts.low += 1;
          break;
        default:
          counts.informational += 1;
      }
    }
  }
  return counts;
}

export function scanFailed(counts: AlertCounts): boolean {
  return counts.high > 0;
}
