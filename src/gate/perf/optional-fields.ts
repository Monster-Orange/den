
import type { PerfOptionalField } from "../../shared/types/index.js";

type FieldValue = string | number | boolean | undefined;

function isTruthy(value: FieldValue): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    return v === "true" || v === "1" || v === "yes" || v === "on";
  }
  return false;
}

export function resolveFieldEnv(
  fields: PerfOptionalField[],
  values: Record<string, FieldValue>,
): Record<string, string> {
  const effective = (field: PerfOptionalField): FieldValue =>
    values[field.name] ?? field.default;

  const byName = new Map(fields.map((f) => [f.name, f]));

  const env: Record<string, string> = {};

  for (const field of fields) {
    if (field.disabledWhen) {
      const controller = byName.get(field.disabledWhen.field);
      const controllerValue = controller
        ? effective(controller)
        : values[field.disabledWhen.field];
      if (matchesEquals(controllerValue, field.disabledWhen.equals)) {
        continue;
      }
    }

    const value = effective(field);

    switch (field.type) {
      case "boolean": {
        if (isTruthy(value)) {
          env[field.env] = field.emit ?? "1";
        }
        break;
      }
      case "select": {
        const candidate =
          value === undefined || value === null ? undefined : String(value);
        const allowed = (field.options ?? []).some(
          (opt) => opt.value === candidate,
        );
        if (candidate !== undefined && allowed) {
          env[field.env] = candidate;
        }
        break;
      }
      case "string":
      case "number": {
        if (value !== undefined && value !== null && String(value) !== "") {
          env[field.env] = String(value);
        }
        break;
      }
    }
  }

  return env;
}

function matchesEquals(
  value: FieldValue,
  equals: string | number | boolean,
): boolean {
  if (typeof equals === "boolean") {
    return isTruthy(value) === equals;
  }
  if (value === undefined || value === null) return false;
  return String(value) === String(equals);
}
