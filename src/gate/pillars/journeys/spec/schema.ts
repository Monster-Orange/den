
import { z } from "zod";


export const MAX_TIMEOUT_S = 600;

const budgetsSchema = z
  .strictObject({
    max_turns: z.int().positive(),
    timeout_s: z.int().positive().max(MAX_TIMEOUT_S),
    max_total_tokens: z.int().positive(),
  })
  .describe(
    "All budgets are required and fail-closed; no defaults are injected.",
  );


const personaRoleSchema = z.enum(["admin", "user", "beta"]);

const personaSchema = z.strictObject({
  role: personaRoleSchema,
  brief: z.string().min(1),
});

const surfaceSchema = z.enum(["browser", "api", "mixed"]);


const httpCapabilityMethodSchema = z.enum(["POST", "PUT", "PATCH"]);

const httpCapabilitySchema = z.strictObject({
  methods: z.array(httpCapabilityMethodSchema).min(1),
  path_pattern: z.string().min(1),
});

const environmentNameSchema = z.enum([
  "local",
  "dev",
  "sandbox",
  "staging",
  "beta",
  "prod",
  "production",
]);


const probeMethodSchema = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]);

const probeRequestSchema = z.strictObject({
  method: probeMethodSchema,
  path: z.string().min(1),
  body: z.record(z.string(), z.unknown()).optional(),
});

const jsonLiteralSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);


const httpStatusAssertion = z.strictObject({
  kind: z.literal("http_status"),
  request: probeRequestSchema,
  equals: z.int().min(100).max(599),
});

const jsonPathExistsAssertion = z.strictObject({
  kind: z.literal("json_path_exists"),
  request: probeRequestSchema,
  path: z.string().min(1),
});

const jsonPathEqualsAssertion = z.strictObject({
  kind: z.literal("json_path_equals"),
  request: probeRequestSchema,
  path: z.string().min(1),
  equals: jsonLiteralSchema,
});

const jsonPathContainsAssertion = z.strictObject({
  kind: z.literal("json_path_contains"),
  request: probeRequestSchema,
  path: z.string().min(1),
  contains: jsonLiteralSchema,
});

const arrayMinLengthAssertion = z.strictObject({
  kind: z.literal("array_min_length"),
  request: probeRequestSchema,
  path: z.string().min(1),
  min: z.int().positive(),
});

const arrayContainsMatchAssertion = z.strictObject({
  kind: z.literal("array_contains_match"),
  request: probeRequestSchema,
  path: z.string().min(1),
  match: z
    .record(z.string(), jsonLiteralSchema)
    .refine((m) => Object.keys(m).length > 0, {
      message: "match must declare at least one field predicate",
    }),
});

export const journeyAssertionSchema = z.discriminatedUnion("kind", [
  httpStatusAssertion,
  jsonPathExistsAssertion,
  jsonPathEqualsAssertion,
  jsonPathContainsAssertion,
  arrayMinLengthAssertion,
  arrayContainsMatchAssertion,
]);


const successSchema = z.strictObject({
  assertions: z.array(journeyAssertionSchema).min(1),
  rubric: z.array(z.string()).optional(),
});

export const journeySpecSchema = z.strictObject({
  name: z.string().min(1),
  persona: personaSchema,
  surface: surfaceSchema,
  model: z.string().min(1).optional(),
  environments: z.array(environmentNameSchema).min(1),
  budgets: budgetsSchema,
  http_capabilities: z.array(httpCapabilitySchema).optional(),
  success: successSchema,
});

export type JourneySpec = z.infer<typeof journeySpecSchema>;
export type JourneyHttpCapability = z.infer<typeof httpCapabilitySchema>;
export type JourneyAssertion = z.infer<typeof journeyAssertionSchema>;
export type JourneyProbeRequest = z.infer<typeof probeRequestSchema>;
export type JourneyBudgets = z.infer<typeof budgetsSchema>;
export type JourneyPersonaRole = z.infer<typeof personaRoleSchema>;
export type JourneySurface = z.infer<typeof surfaceSchema>;
