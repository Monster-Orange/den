
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
import type { ValidationError, ValidationResult } from "../../shared/types/index.js";
import {
  isPlainMap,
  mergeOverride,
  overrideKeyErrors,
  type ManifestMap,
} from "./merge-override.js";
import {
  heldManifestPath,
  locateManifest,
  orphanOverrideMessage,
  overrideSuffix,
  parseManifestText,
  type ManifestLayer,
} from "./read-manifest.js";
import { product } from "../../shared/product.js";
import { reviewLoosenings, reviewSchema } from "../../shared/review/rules.js";

export interface SchemaTools {
  version: number;
  schema: z.ZodType;
  validate: (input: unknown) => ValidationResult;
  issuesToErrors: (
    issues: z.core.$ZodIssue[],
    input?: unknown,
  ) => ValidationError[];
}

export interface LayerValidation {
  layer: ManifestLayer | "merged";
  file: string | null;
  result: ValidationResult;
}

export interface LayeredValidation {
  valid: boolean;
  layers: LayerValidation[];
  applied?: ManifestLayer[];
}

export type ReadLayerFile = (file: string, layer: ManifestLayer) => string;

export interface ValidateLayersOptions {
  read?: ReadLayerFile;
  readFailure?: string;
  gitRoots?: readonly string[];
}

const readAsIs: ReadLayerFile = (file) => fs.readFileSync(file, "utf-8");

function unwrap(schema: z.ZodType): z.ZodType {
  let s = schema;
  for (;;) {
    if (s instanceof z.ZodOptional || s instanceof z.ZodNullable)
      s = s.unwrap() as z.ZodType;
    else if (s instanceof z.ZodDefault) s = s.def.innerType as z.ZodType;
    else return s;
  }
}

function overrideSchemaErrors(
  tools: SchemaTools,
  schema: z.ZodType,
  value: unknown,
  base: unknown,
  at: string[],
): ValidationError[] {
  if (value === null) return [];
  const node = unwrap(schema);
  const baseAt = (key: string): unknown =>
    isPlainMap(base) ? base[key] : undefined;
  if (isPlainMap(value) && node instanceof z.ZodObject) {
    const shape = node.shape as Record<string, z.ZodType>;
    return Object.entries(value).flatMap(([key, v]) =>
      key in shape
        ? overrideSchemaErrors(tools, shape[key], v, baseAt(key), [...at, key])
        : [],
    );
  }
  if (isPlainMap(value) && node instanceof z.ZodRecord) {
    const inner = node.valueType as z.ZodType;
    return Object.entries(value).flatMap(([key, v]) =>
      overrideSchemaErrors(tools, inner, v, baseAt(key), [...at, key]),
    );
  }
  const candidate =
    isPlainMap(value) && isPlainMap(base) ? mergeOverride(base, value) : value;
  const result = node.safeParse(candidate);
  return result.success
    ? []
    : tools.issuesToErrors(
        result.error.issues.map((i) => ({ ...i, path: [...at, ...i.path] })),
        at.reduceRight<unknown>((inner, k) => ({ [k]: inner }), candidate),
      );
}

export function validateOverride(
  tools: SchemaTools,
  override: unknown,
  base: ManifestMap,
): ValidationResult {
  const { version } = tools;
  if (!isPlainMap(override))
    return {
      valid: false,
      version,
      errors: [{ path: "", message: "an override must be a map" }],
      warnings: [],
    };
  const errors = [
    ...overrideKeyErrors(base, override),
    ...overrideSchemaErrors(tools, tools.schema, override, base, []),
  ];
  if (errors.length === 0) errors.push(...reviewTightenErrors(base, override));
  return { valid: errors.length === 0, version, errors, warnings: [] };
}

function reviewTightenErrors(
  base: ManifestMap,
  override: ManifestMap,
): ValidationError[] {
  if (!("review" in override)) return [];
  const was = reviewSchema.safeParse(base.review);
  const merged = mergeOverride(base, override).review;
  const now = merged === undefined ? undefined : reviewSchema.safeParse(merged);
  if (base.review !== undefined && !was.success) return [];
  if (now && !now.success) return [];
  const loosened = reviewLoosenings(
    base.review === undefined ? undefined : was.data,
    now?.data,
  );
  return loosened.length
    ? [
        {
          path: "review",
          message: `an override can only tighten review rules: ${loosened.join("; ")}`,
          suggestion:
            "Change the repo's own review rules to loosen them, through a reviewed pull request.",
        },
      ]
    : [];
}

function withFile(result: ValidationResult, file: string): ValidationResult {
  const tag = (e: ValidationError): ValidationError => ({ ...e, file });
  return {
    ...result,
    errors: result.errors.map(tag),
    warnings: result.warnings.map(tag),
  };
}

function failure(
  version: number,
  file: string,
  message: string,
): ValidationResult {
  return {
    valid: false,
    version,
    errors: [{ path: "", message, file }],
    warnings: [],
  };
}

function readLayer(
  file: string,
  layer: ManifestLayer,
  read: ReadLayerFile,
  readFailure?: string,
): { value: unknown } | { error: string } {
  try {
    const raw = read(file, layer);
    let value: unknown;
    try {
      value = parseManifestText(file, raw);
    } catch (e) {
      return { error: `could not parse: ${(e as Error).message}` };
    }
    return { value: value ?? (raw.trim() ? raw : null) };
  } catch (e) {
    return { error: readFailure ?? `could not read: ${(e as Error).message}` };
  }
}

function redundantHeldWarning(
  heldFile: string,
  overrideFile: string | null,
): ValidationError {
  const yml = product().manifestYml;
  const name = path.basename(heldFile);
  const key = name.endsWith(yml) ? name.slice(0, -yml.length) : name;
  const asOverride = path.join(
    path.dirname(heldFile),
    `${key}${overrideSuffix()}`,
  );
  return {
    path: "",
    file: heldFile,
    message: `${heldFile} is not used: the repo now carries its own manifest, which always wins`,
    suggestion: overrideFile
      ? `delete it; ${overrideFile} already layers onto the repo's manifest`
      : `delete it, or turn it into an override (${asOverride}) that keeps only what this distribution changes`,
  };
}

export function validateLayers(
  tools: SchemaTools,
  repoPath: string,
  opts: ValidateLayersOptions = {},
): LayeredValidation {
  const read = opts.read ?? readAsIs;
  const look = opts.gitRoots ? { gitRoots: opts.gitRoots } : {};
  const { baseFile, baseLayer, overrideFile } = locateManifest(repoPath, look);
  const layers: LayerValidation[] = [];

  if (!baseFile || !baseLayer) {
    if (overrideFile)
      layers.push({
        layer: "override",
        file: overrideFile,
        result: failure(tools.version, overrideFile, orphanOverrideMessage()),
      });
    return { valid: false, layers, applied: [] };
  }

  const base = readLayer(baseFile, baseLayer, read, opts.readFailure);
  let baseResult =
    "error" in base
      ? failure(tools.version, baseFile, base.error)
      : withFile(tools.validate(base.value), baseFile);
  const redundantHeld =
    baseLayer === "repo" ? heldManifestPath(repoPath, look) : null;
  if (redundantHeld)
    baseResult = {
      ...baseResult,
      warnings: [
        ...baseResult.warnings,
        redundantHeldWarning(redundantHeld, overrideFile),
      ],
    };
  layers.push({ layer: baseLayer, file: baseFile, result: baseResult });

  let overrideRead: ReturnType<typeof readLayer> | null = null;
  if (overrideFile) {
    const override = readLayer(
      overrideFile,
      "override",
      read,
      opts.readFailure,
    );
    overrideRead = override;
    const baseMap = "value" in base && isPlainMap(base.value) ? base.value : {};
    const overrideResult =
      "error" in override
        ? failure(tools.version, overrideFile, override.error)
        : withFile(
            validateOverride(tools, override.value, baseMap),
            overrideFile,
          );
    layers.push({
      layer: "override",
      file: overrideFile,
      result: overrideResult,
    });
    if (
      baseResult.valid &&
      overrideResult.valid &&
      "value" in override &&
      isPlainMap(override.value)
    )
      layers.push({
        layer: "merged",
        file: null,
        result: tools.validate(mergeOverride(baseMap, override.value)),
      });
  }

  return {
    valid: layers.every((l) => l.result.valid),
    layers,
    applied: appliedLayers(baseLayer, base, overrideFile, overrideRead),
  };
}

function appliedLayers(
  baseLayer: "repo" | "held",
  base: { value: unknown } | { error: string },
  overrideFile: string | null,
  override: { value: unknown } | { error: string } | null,
): ManifestLayer[] {
  if (!("value" in base) || !isPlainMap(base.value)) return [];
  if (!overrideFile) return [baseLayer];
  return override && "value" in override && isPlainMap(override.value)
    ? [baseLayer, "override"]
    : [];
}
