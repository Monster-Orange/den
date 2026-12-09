import * as yaml from "yaml";

export type RouteFileProblem = {
  code: "no_routers" | "no_services" | "unknown_service";
  reason: string;
};

type Http = {
  routers?: Record<string, { service?: string }>;
  services?: Record<string, unknown>;
};

export function routeFileProblem(text: string): RouteFileProblem | null {
  const doc = yaml.parse(text) as { http?: Http | null } | null;
  if (doc?.http === undefined) return null;
  const routers = Object.entries(doc.http?.routers ?? {});
  if (!routers.length)
    return { code: "no_routers", reason: "it has no routers" };
  const services = doc.http?.services;
  if (services !== undefined && !Object.keys(services ?? {}).length)
    return { code: "no_services", reason: "it has an empty services map" };
  const known = new Set(Object.keys(services ?? {}));
  for (const [name, router] of routers) {
    const service = router?.service ?? "";
    if (!service.includes("@") && !known.has(service))
      return {
        code: "unknown_service",
        reason: `router ${name} names a service that is not in the file`,
      };
  }
  return null;
}

export class RouteFileError extends Error {
  constructor(
    readonly code: `${"stack" | "edge"}_routes.${RouteFileProblem["code"]}`,
    what: string,
    reason: string,
  ) {
    super(
      `${what}: route file not written, the edge would reject it and drop every route: ${reason} (${code})`,
    );
  }
}
