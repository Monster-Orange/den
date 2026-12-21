import { z } from "zod";
import { repoToolSchema } from "../../shared/repo-tool.js";
import { journeysAppSchema } from "../../gate/pillars/journeys/app-config.js";
import {
  SECRET_ENV_KEY_RE,
  secretEnvRefError,
} from "../../secrets/stores/secret-env.js";
import { reviewSchema } from "../../github/review/rules.js";
import { verifySchema } from "../../gate/verify/config.js";

export const CURRENT_SCHEMA_VERSION = 1;
export const KNOWN_VERSIONS = [1] as const;

const commandDef = z.union([
  z.string(),
  z.object({
    cmd: z.string(),
    detachable: z.boolean().optional(),
    interactive: z.boolean().optional(),
  }),
]);

const CONTAINER_HEALTH_KEYS = new Set([
  "type",
  "project",
  "service",
  "container_name",
  "label",
]);
export const CONTAINER_HEALTH_SHAPE =
  'container checks need "project" and "service" (compose labels), or "container_name"';
const containerHealth = z
  .object({
    type: z.literal("container"),
    project: z.string().min(1).optional(),
    service: z.string().min(1).optional(),
    container_name: z.string().min(1).optional(),
    label: z.string().optional(),
  })
  .passthrough()
  .superRefine((h, ctx) => {
    const unknown = Object.keys(h).filter((k) => !CONTAINER_HEALTH_KEYS.has(k));
    if (unknown.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `unknown key${unknown.length > 1 ? "s" : ""} ${unknown.map((k) => `"${k}"`).join(", ")} in a container check: ${CONTAINER_HEALTH_SHAPE}`,
      });
    const byLabels = h.project !== undefined || h.service !== undefined;
    const byName = h.container_name !== undefined;
    if (byLabels && byName)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `a container check matches by "project"/"service" or by "container_name", not both`,
      });
    else if (byLabels && (h.project === undefined || h.service === undefined))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `a container check by compose labels needs both "project" and "service"`,
      });
    else if (!byLabels && !byName)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: CONTAINER_HEALTH_SHAPE,
      });
  });

const healthConfig = z.union([
  containerHealth,
  z.object({
    type: z.literal("shell"),
    cmd: z.string({
      error: (iss) =>
        iss.input === undefined
          ? '"cmd" is required for shell health checks'
          : undefined,
    }),
    label: z.string().optional(),
  }),
  z.object({
    type: z.union([z.literal("http"), z.undefined()]).optional(),
    url: z.string({
      error: (iss) =>
        iss.input === undefined
          ? '"url" is required for HTTP health checks'
          : undefined,
    }),
    label: z.string().optional(),
  }),
]);

const logSource = z.union([
  z.object({ type: z.literal("process"), distinct: z.boolean().optional() }),
  z.object({
    type: z.literal("shell"),
    cmd: z.string(),
    distinct: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("cloudwatch"),
    logGroup: z.string(),
    logStream: z.string().optional(),
    region: z.string().optional(),
    distinct: z.boolean().optional(),
  }),
]);

const secretEnvConfig = z.record(
  z.string().regex(SECRET_ENV_KEY_RE, "must be a valid env var name"),
  z.string().superRefine((ref, ctx) => {
    const err = secretEnvRefError(ref);
    if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
  }),
);

const dependsOnEntry = z.union([
  z.string(),
  z.object({
    service: z.string(),
    wait: z.boolean().optional(),
  }),
]);

const httpUrlString = z
  .string()
  .regex(/^https?:\/\/\S+$/, "must be an http(s) URL");

const statusCode = z.number().int().min(100).max(599);
const serviceTarget = z
  .object({
    env: z.string().min(1),
    account: z.string().min(1).optional(),
    url: httpUrlString.optional(),
    expect: z.union([statusCode, z.array(statusCode).min(1)]).optional(),
  })
  .strict();

const serviceManagementConfig = z.object({
  runs: z.record(z.string(), z.enum(["local", "remote"])).optional(),
  target: serviceTarget.optional(),
  secret_env: secretEnvConfig.optional(),
  depends_on: z.array(dependsOnEntry).optional(),
  commands: z.record(z.string(), z.record(z.string(), commandDef)).optional(),
  logs: z.record(z.string(), logSource).optional(),
  health: z.record(z.string(), healthConfig).optional(),
  urls: z.record(z.string(), httpUrlString).optional(),
  links: z
    .array(
      z.object({
        label: z.string().min(1),
        urls: z.record(z.string(), httpUrlString),
      }),
    )
    .optional(),
});

const validAuthRoles = ["admin", "user", "beta"] as const;

const smokeServiceConfig = z.object({
  testDir: z.string(),
  testMatch: z.string(),
  baseUrlKey: z.enum(["api", "web"]),
  auth: z.array(z.enum(validAuthRoles)),
  fixtures: z.record(z.string(), z.unknown()).optional(),
});

const performanceServiceConfig = z.object({
  enabled: z.boolean().optional(),
  testDir: z.string(),
  testMatch: z.string(),
  baseUrlKey: z.enum(["api", "web"]),
  service: z.string(),
  tags: z.array(z.string()).optional(),
  fixtures: z.record(z.string(), z.unknown()).optional(),
});

const syntheticsConfig = z.object({
  testDir: z.string(),
  testMatch: z.string(),
  baseUrlKey: z.enum(["api", "web"]),
  auth: z.array(z.enum(validAuthRoles)),
});

const journeysConfig = z.object({
  testDir: z.string(),
  testMatch: z.string(),
  app: journeysAppSchema.optional(),
});

const securityEnvironments = [
  "local",
  "dev",
  "sandbox",
  "staging",
  "production",
] as const;
const securityModes = ["baseline", "api", "full"] as const;

const securityServiceConfig = z
  .object({
    baseUrlKey: z.enum(["api", "web"]).optional(),
    hosts: z
      .partialRecord(
        z.enum(securityEnvironments),
        z.array(
          z
            .string()
            .url()
            .refine((u) => /^https?:\/\//.test(u), {
              message: "host must be an http(s) URL",
            }),
        ),
      )
      .optional(),
    openapi: z.string().min(1).optional(),
    auth: z.array(z.enum(validAuthRoles)).optional(),
    exclude: z
      .array(
        z
          .string()
          .min(1)
          .refine((r) => !/\s/.test(r), {
            message: "exclude regex must not contain whitespace (use \\s)",
          })
          .refine(
            (r) => {
              try {
                new RegExp(r);
                return true;
              } catch {
                return false;
              }
            },
            { message: "exclude entry is not a valid regular expression" },
          ),
      )
      .optional(),
    modes: z
      .partialRecord(
        z.enum(securityEnvironments),
        z.array(z.enum(securityModes)),
      )
      .optional(),
  })
  .refine((c) => c.baseUrlKey !== undefined || c.hosts !== undefined, {
    message: 'one of "baseUrlKey" or "hosts" is required',
  })
  .refine(
    (c) => (c.modes?.production ?? ["baseline"]).every((m) => m === "baseline"),
    {
      message: 'production may only allow the passive "baseline" mode',
      path: ["modes", "production"],
    },
  );
const releaseSource = z.object({
  version: z.string().optional(),
  field: z.string().optional(),
  deployment: z.string().optional(),
});
const releaseConfig = z.object({
  workflow: z.string().optional(),
  environments: z.record(z.string(), releaseSource).optional(),
});

const testSuite = z.object({
  cmd: z.string(),
  cwd: z.string().optional(),
  label: z.string().optional(),
  environments: z.array(z.string()).optional(),
});

const githubManifestConfig = z.object({
  environments: z.record(z.string(), z.string()).optional(),
});

const argv = z.array(z.string()).min(1);
const listing = z.object({ service: z.string(), run: argv });
const databaseConfig = z.object({
  service: z.string(),
  stamp: argv,
  known: listing,
  heads: listing,
});

const composeConfig = z.object({
  name: z.string().optional(),
  dir: z.string().optional(),
  files: z.array(z.string()).optional(),
  routes: z.record(z.string(), z.string()).optional(),
  generate: z.array(z.string()).optional(),
  uses: z.array(z.string()).optional(),
  env: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
  profiles: z.array(z.string()).optional(),
  healthchecks: z.record(z.string(), z.array(z.string()).min(1)).optional(),
  service_env: z
    .record(
      z.string(),
      z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    )
    .optional(),
  secret_env: secretEnvConfig.optional(),
  database: databaseConfig.optional(),
});

export const loginAgentSchema = z
  .object({ label: z.string(), script: z.string(), plist: z.string() })
  .strict();

export const v1ManifestSchema = z.object({
  version: z.number().int().positive().optional(),
  name: z.string({
    error: (iss) => (iss.input === undefined ? "name is required" : undefined),
  }),
  entrypoint: z.string().optional(),
  services: z
    .preprocess(
      (v) => (Array.isArray(v) && v.length === 0 ? {} : v),
      z.record(z.string(), serviceManagementConfig),
    )
    .optional(),
  smoke: z.record(z.string(), smokeServiceConfig).optional(),
  performance: z.record(z.string(), performanceServiceConfig).optional(),
  synthetics: syntheticsConfig.optional(),
  journeys: journeysConfig.optional(),
  security: z.record(z.string(), securityServiceConfig).optional(),
  github: githubManifestConfig.optional(),
  compose: composeConfig.optional(),
  application: z.string().optional(),
  kind: z.enum(["service", "module", "library"]).optional(),
  contributes_to: z.array(z.string()).optional(),
  release: releaseConfig.optional(),
  tests: z.record(z.string(), testSuite).optional(),
  verify: verifySchema.optional(),
  review: reviewSchema.optional(),
  agents: z.enum(["api_only"]).optional(),
  data_paths: z.array(z.string().min(1)).optional(),
  machine: z.string().min(1).optional(),
  tools: z.array(repoToolSchema).optional(),
  login_agent: loginAgentSchema.optional(),
});

export type V1Manifest = z.infer<typeof v1ManifestSchema>;

export const schemaByVersion: Record<number, z.ZodTypeAny> = {
  1: v1ManifestSchema,
};
