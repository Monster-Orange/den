
import type { ValidationError } from "../../shared/types/index.js";

export type ManifestMap = Record<string, unknown>;

export function isPlainMap(v: unknown): v is ManifestMap {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function mergeOverride(
  base: ManifestMap,
  override: ManifestMap,
): ManifestMap {
  const out: ManifestMap = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === null) delete out[key];
    else if (isPlainMap(value) && isPlainMap(out[key]))
      out[key] = mergeOverride(out[key] as ManifestMap, value);
    else out[key] = value;
  }
  return out;
}

const ADDABLE_SERVICE_KEYS = new Set(["runs", "target"]);

const ADDABLE_TOP_KEYS = new Set(["review"]);

export function overrideKeyErrors(
  base: ManifestMap,
  override: ManifestMap,
  at: string[] = [],
): ValidationError[] {
  const errors: ValidationError[] = [];
  const inService = at.length === 2 && at[0] === "services";
  for (const [key, value] of Object.entries(override)) {
    const here = [...at, key];
    if (!(key in base) && inService && ADDABLE_SERVICE_KEYS.has(key)) continue;
    if (!(key in base) && at.length === 0 && ADDABLE_TOP_KEYS.has(key))
      continue;
    if (!(key in base)) {
      const isService = at.length === 1 && at[0] === "services";
      errors.push({
        path: here.join("."),
        message: isService
          ? `unknown service "${key}": the base manifest has no such service`
          : `unknown key "${key}": not in the base manifest`,
        suggestion:
          "An override can only change or delete what the base manifest has.",
      });
    } else if (isPlainMap(value) && isPlainMap(base[key])) {
      errors.push(...overrideKeyErrors(base[key] as ManifestMap, value, here));
    }
  }
  return errors;
}
