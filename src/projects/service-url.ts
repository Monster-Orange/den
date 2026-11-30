import type {
  Environment,
  RawManifest,
  ServiceHealthConfig,
} from "../shared/types/index.js";

export interface ResolveManifestBaseUrlOptions {
  manifest: RawManifest;
  repoName: string;
  serviceName: string;
  environment: Environment;
  baseUrlKey: "api" | "web";
}

export interface ResolveServiceBaseUrlOptions {
  baseUrlKey: "api" | "web";
  configuredUrl: string;
  manifestUrl?: string | null;
  overrideUrl?: string | null;
}

function healthUrlForConfig(healthConfig?: ServiceHealthConfig): string | null {
  if (!healthConfig) {
    return null;
  }

  return "url" in healthConfig ? healthConfig.url : null;
}

function normalizeServiceBaseUrl(
  healthUrl: string,
  baseUrlKey: "api" | "web",
): string {
  if (baseUrlKey !== "api") {
    return healthUrl;
  }

  const url = new URL(healthUrl);
  url.pathname =
    url.pathname.replace(/\/(healthz|readyz|version)\/?$/, "") || "/";

  const normalized = url.toString();
  return normalized.endsWith("/") ? normalized.slice(0, -1) : normalized;
}

export function resolveManifestBaseUrl({
  manifest,
  repoName,
  serviceName,
  environment,
  baseUrlKey,
}: ResolveManifestBaseUrlOptions): string | null {
  const entrypointConfig = manifest.entrypoint
    ? manifest.services?.[manifest.entrypoint]
    : undefined;
  const serviceConfig =
    manifest.services?.[serviceName] ??
    manifest.services?.[repoName] ??
    entrypointConfig;
  const healthConfig = serviceConfig?.health?.[environment];
  const healthUrl = healthUrlForConfig(healthConfig);
  if (!healthUrl) {
    return null;
  }

  return normalizeServiceBaseUrl(healthUrl, baseUrlKey);
}

export function resolveServiceBaseUrl({
  baseUrlKey,
  configuredUrl,
  manifestUrl,
  overrideUrl,
}: ResolveServiceBaseUrlOptions): string {
  const trimmedOverride = baseUrlKey === "api" ? overrideUrl?.trim() : "";
  if (trimmedOverride) {
    return trimmedOverride;
  }

  const trimmedManifestUrl = manifestUrl?.trim();
  if (trimmedManifestUrl) {
    return trimmedManifestUrl;
  }

  return configuredUrl;
}
