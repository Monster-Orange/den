import type { SecretRef } from "./types.js";

export function toEnvName(label: string): string {
  return label
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();
}

export function refPath(ref: SecretRef): string {
  return `${ref.vault}/${ref.item}/${ref.field}`;
}

export function flatKeyFor(
  ref: SecretRef,
  overrides: Record<string, string> = {},
): string {
  if (ref.scoped) return ref.field;
  if (ref.key) return ref.key;
  const mapped = overrides[refPath(ref)];
  if (mapped) return mapped;
  if (/^[A-Z][A-Z0-9_]*$/.test(ref.field)) return ref.field;
  return toEnvName(`${ref.item} ${ref.field}`);
}
