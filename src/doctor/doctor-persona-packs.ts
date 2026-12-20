import type { DenConfig } from "../shared/den-config.js";
import type { OnboardCheck } from "./doctor-onboard.js";

export const PERSONA_PACKS_SETTINGS_LINK = "/settings?q=hub";

export function personaPacksRow(config: DenConfig | null): {
  checks: OnboardCheck[];
  lines: string[];
} {
  const raw = (config?.agents as { persona_packs?: unknown } | undefined)
    ?.persona_packs;
  if (!Array.isArray(raw)) return { checks: [], lines: [] };
  const paths = raw
    .map((p) =>
      typeof p === "string"
        ? p
        : p && typeof p === "object"
          ? (p as { path?: unknown }).path
          : undefined,
    )
    .filter((p): p is string => typeof p === "string" && p.length > 0);
  if (!paths.length) return { checks: [], lines: [] };
  const detail = `agents.persona_packs is deprecated: Den still reads ${paths.join(", ")}, but no longer ships a default pack; base personas move to Hub starters`;
  return {
    checks: [
      {
        id: "persona-packs",
        status: "warn",
        code: "persona_packs_deprecated",
        detail,
        settings: PERSONA_PACKS_SETTINGS_LINK,
      },
    ],
    lines: [`  persona packs  ⚠  ${detail} (${PERSONA_PACKS_SETTINGS_LINK})`],
  };
}
