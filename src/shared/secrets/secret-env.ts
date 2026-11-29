import type { SecretRef, SecretsProvider } from "./types.js";

export type SecretEnvSpec = Record<string, string>;

export const SECRET_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function secretEnvRefError(raw: unknown): string | null {
  if (typeof raw !== "string")
    return 'must be a string "<vault>/<item>/<field>"';
  const parts = raw.split("/");
  if (
    parts.length !== 3 ||
    parts.some((p) => p.trim() === "" || p !== p.trim())
  )
    return `"${raw}" must be exactly three non-empty parts, "<vault>/<item>/<field>" (Doppler: <project>/<config>/<key>)`;
  return null;
}

export function parseSecretEnvRef(raw: string): SecretRef {
  const err = secretEnvRefError(raw);
  if (err) throw new Error(`secret_env ref ${err}`);
  const [vault, item, field] = raw.split("/");
  return { vault, item, field, scoped: true };
}

export function secretEnvSpecErrors(spec: unknown, where: string): string[] {
  if (spec === undefined) return [];
  if (spec === null || typeof spec !== "object" || Array.isArray(spec))
    return [`${where} must be a map of ENV_NAME: "<vault>/<item>/<field>"`];
  const out: string[] = [];
  for (const [k, v] of Object.entries(spec)) {
    if (!SECRET_ENV_KEY_RE.test(k))
      out.push(`${where}.${k}: "${k}" is not a valid env var name`);
    const err = secretEnvRefError(v);
    if (err) out.push(`${where}.${k}: ref ${err}`);
  }
  return out;
}

export function assertSecretEnvSpec(
  spec: unknown,
  where: string,
): SecretEnvSpec | undefined {
  if (spec === undefined) return undefined;
  const errors = secretEnvSpecErrors(spec, where);
  if (errors.length) throw new Error(errors.join("\n"));
  return { ...(spec as SecretEnvSpec) };
}

export interface SecretEnvMissing {
  key: string;
  ref: string;
  reason?: string;
}

export type SecretEnvResolution =
  | { ok: true; env: Record<string, string> }
  | { ok: false; missing: SecretEnvMissing[]; message: string };

export function describeSecretEnvMissing(
  target: string,
  missing: SecretEnvMissing[],
  provider: string,
): string {
  const lines = missing.map(
    (m) =>
      `  ${m.key} (ref ${m.ref}, provider ${provider}): not resolved${m.reason ? `: ${m.reason}` : ""}`,
  );
  return (
    `${target}: ${missing.length} secret_env key(s) could not be resolved; not starting it:\n` +
    lines.join("\n")
  );
}

export async function resolveSecretEnv(
  spec: SecretEnvSpec | undefined,
  provider: SecretsProvider,
  target: string,
): Promise<SecretEnvResolution> {
  const entries = Object.entries(spec ?? {});
  if (!entries.length) return { ok: true, env: {} };
  const results = await Promise.all(
    entries.map(async ([key, raw]) => {
      if (secretEnvRefError(raw)) return { key, raw, value: null };
      let value: string | null = null;
      let reason: string | undefined;
      try {
        const ref = parseSecretEnvRef(raw);
        if (provider.tryGetWithReason) {
          ({ value, reason } = await provider.tryGetWithReason(ref));
        } else value = await provider.tryGet(ref);
      } catch {
        value = null;
      }
      return { key, raw, value, reason };
    }),
  );
  const missing = results
    .filter((r) => !r.value)
    .map((r) => ({
      key: r.key,
      ref: String(r.raw),
      ...(r.reason ? { reason: r.reason } : {}),
    }));
  if (missing.length)
    return {
      ok: false,
      missing,
      message: describeSecretEnvMissing(target, missing, provider.name),
    };
  return {
    ok: true,
    env: Object.fromEntries(results.map((r) => [r.key, r.value as string])),
  };
}

export function secretEnvKeys(spec: SecretEnvSpec | undefined): string[] {
  return Object.keys(spec ?? {}).sort();
}
