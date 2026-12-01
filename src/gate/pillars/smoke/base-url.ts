import type {
  Environment,
  RawManifest,
  SmokeServiceConfig,
} from "../../../shared/types/index.js";
import {
  resolveManifestBaseUrl,
  resolveServiceBaseUrl,
} from "../../../projects/service-url.js";

export {
  resolveManifestBaseUrl as resolveManifestSmokeBaseUrl,
  resolveServiceBaseUrl as resolveSmokeBaseUrl,
} from "../../../projects/service-url.js";

export type {
  ResolveManifestBaseUrlOptions as ResolveManifestSmokeBaseUrlOptions,
  ResolveServiceBaseUrlOptions as ResolveSmokeBaseUrlOptions,
} from "../../../projects/service-url.js";

export function resolveSmokeBaseUrlForService(
  manifest: RawManifest,
  repoName: string,
  serviceName: string,
  service: SmokeServiceConfig,
  environment: Environment,
  envConfig: { baseUrls: { api: string; web: string } },
  overrideUrl?: string | null,
): string {
  const configuredUrl =
    service.baseUrlKey === "api"
      ? envConfig.baseUrls.api
      : envConfig.baseUrls.web;
  const manifestUrl = resolveManifestBaseUrl({
    manifest,
    repoName,
    serviceName,
    environment,
    baseUrlKey: service.baseUrlKey,
  });
  return resolveServiceBaseUrl({
    baseUrlKey: service.baseUrlKey,
    configuredUrl,
    manifestUrl,
    overrideUrl,
  });
}
