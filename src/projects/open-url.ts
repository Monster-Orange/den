import { manifestStackName } from "./stacks/config.js";
import { parseTarget } from "./stacks/render.js";
import type { RawManifest as DenManifest } from "../shared/types/index.js";

export interface OpenLink {
  label: string;
  url: string;
}

export function httpUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export interface EdgeOrigin {
  https: boolean;
  port?: number | null;
}

function edgeRouteUrl(
  manifest: DenManifest,
  subsystem: string,
  repoName: string,
  edgeDomain: string,
  origin: EdgeOrigin,
): string | null {
  const routes = manifest.compose?.routes;
  if (!routes || !Object.keys(routes).length) return null;
  const stack = manifestStackName(manifest, repoName);
  const names = Object.keys(routes).sort();
  let route = names.find((r) => {
    try {
      return parseTarget(routes[r]).service === subsystem;
    } catch {
      return false;
    }
  });
  if (!route && (manifest.entrypoint === subsystem || subsystem === stack))
    route = routes.app ? "app" : names[0];
  if (!route) return null;
  const scheme = origin.https ? "https" : "http";
  const dflt = origin.https ? 443 : 80;
  const port = origin.port && origin.port !== dflt ? `:${origin.port}` : "";
  return `${scheme}://${route}.${stack}.${edgeDomain}${port}/`;
}

export function openUrlFor(opts: {
  manifest: DenManifest;
  subsystem: string;
  repoName: string;
  env: string;
  healthUrl?: string | null;
  edgeDomain?: string | null;
  edgeOrigin?: EdgeOrigin;
}): string | null {
  const svc = opts.manifest.services?.[opts.subsystem];
  const declared = httpUrl(
    (svc?.urls as Record<string, string> | undefined)?.[opts.env],
  );
  if (declared) return declared;
  if (opts.env === "local" && opts.edgeDomain) {
    const routed = edgeRouteUrl(
      opts.manifest,
      opts.subsystem,
      opts.repoName,
      opts.edgeDomain,
      opts.edgeOrigin ?? { https: true },
    );
    if (routed) return routed;
  }
  const health = httpUrl(opts.healthUrl);
  return health ? `${new URL(health).origin}/` : null;
}

export function linksFor(
  manifest: DenManifest,
  subsystem: string,
  env: string,
): OpenLink[] {
  const out: OpenLink[] = [];
  for (const l of manifest.services?.[subsystem]?.links ?? []) {
    const url = httpUrl((l?.urls as Record<string, string> | undefined)?.[env]);
    if (url && typeof l.label === "string") out.push({ label: l.label, url });
  }
  return out;
}

export function rehost(
  url: string,
  primary: string,
  host: string | undefined,
  aliases: string[],
): string {
  const h = (host ?? "").split(":")[0].toLowerCase();
  const alias = aliases.find((a) => h === a || h.endsWith(`.${a}`));
  if (!alias) return url;
  try {
    const u = new URL(url);
    if (u.hostname === primary || u.hostname.endsWith(`.${primary}`)) {
      u.hostname = u.hostname.slice(0, -primary.length) + alias;
      return u.href;
    }
  } catch {
    /* empty */
  }
  return url;
}
