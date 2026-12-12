import { LaunchError } from "./runtime.js";

export const SETTINGS_LIMIT_BYTES = 2 * 1024 * 1024;
export const SETTINGS_WARN_BYTES = Math.floor(SETTINGS_LIMIT_BYTES * 0.75);
export const SETTINGS_TOO_LARGE = "settings_too_large";

export function settingsBytes(
  files: Record<string, string> | undefined,
): number {
  return Math.max(
    0,
    ...Object.entries(files ?? {})
      .filter(([f]) => f.endsWith("settings.json"))
      .map(([, t]) => Buffer.byteLength(t)),
  );
}

export function fitted<T extends { files?: Record<string, string> }>(
  out: T,
): T {
  const bytes = settingsBytes(out.files);
  if (bytes > SETTINGS_LIMIT_BYTES)
    throw new LaunchError(
      `${SETTINGS_TOO_LARGE}: the agent's settings file would be ${bytes} bytes; the runtime refuses one over ${SETTINGS_LIMIT_BYTES}`,
    );
  return out;
}
