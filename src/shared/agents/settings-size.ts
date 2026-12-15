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

const NEXT = {
  allow: "Shorten the persona's allowed commands, then start the agent again",
  deny: "Remove repos or services the project's agents don't need, then start the agent again",
};

function nextStep(files: Record<string, string> | undefined): string {
  let allow = 0;
  let deny = 0;
  for (const [f, text] of Object.entries(files ?? {})) {
    if (!f.endsWith("settings.json")) continue;
    const p = (
      JSON.parse(text) as {
        permissions?: { allow?: string[]; deny?: string[] };
      }
    ).permissions;
    allow = Math.max(allow, p?.allow?.length ?? 0);
    deny = Math.max(deny, p?.deny?.length ?? 0);
  }
  const largest = allow >= deny ? "allow" : "deny";
  return `allow=${allow} deny=${deny} largest=${largest}. ${NEXT[largest]}`;
}

export function fitted<T extends { files?: Record<string, string> }>(
  out: T,
): T {
  const bytes = settingsBytes(out.files);
  if (bytes > SETTINGS_LIMIT_BYTES)
    throw new LaunchError(
      `${SETTINGS_TOO_LARGE}: the agent's settings file would be ${bytes} bytes; the runtime refuses one over ${SETTINGS_LIMIT_BYTES}; ${nextStep(out.files)}`,
    );
  return out;
}
