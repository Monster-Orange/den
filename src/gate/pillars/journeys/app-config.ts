
import { z } from "zod";
import type {
  CleanupRequest,
  HttpMethod,
  LedgerRegistry,
  ObservedCall,
  ResourceDescriptor,
} from "./tools/ledger.js";

const HTTP_METHODS = [
  "GET",
  "HEAD",
  "OPTIONS",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
] as const;

const absolutePath = z
  .string()
  .regex(/^\//, { message: "must be an absolute path (start with /)" });

const routeString = z.string().regex(/^(?:[A-Z]+\s+)?\/\S*$/, {
  message: 'must look like "METHOD /path" or "/path"',
});

const sessionTokenSchema = z.strictObject({
  path: absolutePath,
  token_field: z.string().min(1).optional(),
  headers: z.record(z.string().min(1), z.string().min(1)).optional(),
});

const webApiSchema = z.strictObject({
  prefix: absolutePath,
  ignore: z.array(absolutePath).optional(),
  rewrites: z
    .array(z.strictObject({ from: absolutePath, to: absolutePath }))
    .optional(),
});

const resourceSchema = z.strictObject({
  type: z.string().regex(/^[a-z][a-z0-9_]*$/, {
    message: "must be lower-case letters, digits and _",
  }),
  create: routeString,
  delete: routeString.refine((v) => v.includes("{id}"), {
    message: "must contain {id}",
  }),
  id_field: z.string().min(1).optional(),
});

export const journeysAppSchema = z.strictObject({
  session_token: sessionTokenSchema.optional(),
  web_api: webApiSchema.optional(),
  resources: z.array(resourceSchema).optional(),
  actions: z.array(routeString).optional(),
});

export type JourneysAppConfig = z.infer<typeof journeysAppSchema>;
export type JourneysSessionTokenConfig = z.infer<typeof sessionTokenSchema>;
export type JourneysWebApiConfig = z.infer<typeof webApiSchema>;

export class JourneysAppConfigError extends Error {
  constructor(source: string, detail: string) {
    super(`Invalid journeys.app in ${source}: ${detail}`);
    this.name = "JourneysAppConfigError";
  }
}

export function parseJourneysAppConfig(
  raw: unknown,
  source: string,
): JourneysAppConfig {
  if (raw === undefined || raw === null) return {};
  const result = journeysAppSchema.safeParse(raw);
  if (!result.success) {
    throw new JourneysAppConfigError(
      source,
      result.error.issues
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; "),
    );
  }
  return result.data;
}


function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function segmentPatternToRegExp(pattern: string): RegExp {
  const source = pattern.split("*").map(escapeRegExp).join("[^/]+");
  return new RegExp(`^${source}$`);
}

function splitRoute(
  route: string,
  defaultMethod: HttpMethod,
): { method: HttpMethod; path: string } {
  const m = /^([A-Z]+)\s+(\S+)$/.exec(route.trim());
  if (!m) return { method: defaultMethod, path: route.trim() };
  if (!(HTTP_METHODS as readonly string[]).includes(m[1])) {
    throw new Error(`Unknown HTTP method "${m[1]}" in "${route}"`);
  }
  return { method: m[1] as HttpMethod, path: m[2] };
}

function idExtractor(
  field: string,
): (call: ObservedCall) => string | undefined {
  return (call) => {
    if (typeof call.body !== "object" || call.body === null) return undefined;
    const id = (call.body as Record<string, unknown>)[field];
    return typeof id === "string" && id.length > 0 ? id : undefined;
  };
}

export function ledgerRegistryFromApp(app: JourneysAppConfig): LedgerRegistry {
  const descriptors: ResourceDescriptor[] = (app.resources ?? []).map((r) => {
    const create = splitRoute(r.create, "POST");
    const del = splitRoute(r.delete, "DELETE");
    return {
      resourceType: r.type,
      creation: {
        method: create.method,
        pathPattern: segmentPatternToRegExp(create.path),
      },
      extractId: idExtractor(r.id_field ?? "id"),
      cleanup: (id: string): CleanupRequest => ({
        method: del.method,
        path: del.path.split("{id}").join(encodeURIComponent(id)),
      }),
    };
  });
  const actionPatterns = (app.actions ?? []).map((a) =>
    segmentPatternToRegExp(splitRoute(a, "POST").path),
  );
  return { descriptors, actionPatterns };
}


export function rewriteWebApiPath(
  pathname: string,
  webApi: JourneysWebApiConfig | undefined,
): string {
  let best: { from: string; to: string } | undefined;
  for (const rule of webApi?.rewrites ?? []) {
    const from = rule.from.replace(/\/+$/, "");
    const matches = pathname === from || pathname.startsWith(`${from}/`);
    if (matches && (best === undefined || from.length > best.from.length)) {
      best = { from, to: rule.to.replace(/\/+$/, "") };
    }
  }
  return best === undefined
    ? pathname
    : `${best.to}${pathname.slice(best.from.length)}`;
}

export function rewriteWebApiUrl(
  rawUrl: string,
  webApi: JourneysWebApiConfig | undefined,
): string {
  const url = new URL(rawUrl);
  url.pathname = rewriteWebApiPath(url.pathname, webApi);
  return url.toString();
}
