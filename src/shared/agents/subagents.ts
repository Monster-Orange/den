const isMapping = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const INHERIT = "inherit";

export const SUBAGENT_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._@:[\]-]{0,99}$/;

export interface SubagentSettings {
  model: string;
  claudeAiConnectors: boolean;
  modelSet?: true;
}

export const orgModelFrom = (s: SubagentSettings): "org" | "default" =>
  s.modelSet || s.model !== SUBAGENT_DEFAULTS.model ? "org" : "default";

export const SUBAGENT_FORCE_MIN = "2.1.257";

export function forcesSubagentModel(
  version: string | undefined,
): boolean | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(version ?? "");
  if (!m) return null;
  const want = SUBAGENT_FORCE_MIN.split(".").map(Number);
  const have = [Number(m[1]), Number(m[2]), Number(m[3])];
  for (let i = 0; i < 3; i++) if (have[i] !== want[i]) return have[i] > want[i];
  return true;
}

export const SUBAGENT_DEFAULTS: SubagentSettings = {
  model: "sonnet",
  claudeAiConnectors: false,
};

export function checkSubagentModel(v: unknown, where: string): string {
  if (typeof v !== "string" || !SUBAGENT_MODEL_RE.test(v.trim()))
    throw new Error(
      `${where}: must be a model (sonnet, haiku, opus or a full model id) or inherit`,
    );
  return v.trim();
}

export function subagentsBlock(
  subagents: unknown,
  connectors: unknown,
): SubagentSettings {
  const out = { ...SUBAGENT_DEFAULTS };
  if (subagents !== undefined && subagents !== null) {
    if (!isMapping(subagents))
      throw new Error(`agents.subagents: must be a mapping of model`);
    for (const k of Object.keys(subagents))
      if (k !== "model")
        throw new Error(
          `agents.subagents.${k}: unknown key (agents.subagents takes model)`,
        );
    if (subagents.model !== undefined && subagents.model !== null) {
      out.model = checkSubagentModel(subagents.model, "agents.subagents.model");
      out.modelSet = true;
    }
  }
  if (connectors !== undefined && connectors !== null) {
    if (typeof connectors !== "boolean")
      throw new Error(`agents.claude_ai_connectors: must be true or false`);
    out.claudeAiConnectors = connectors;
  }
  return out;
}

export type SubagentModelFrom = "persona" | "org" | "default";

export interface EffectiveSubagentModel {
  model?: string;
  from: SubagentModelFrom;
}

export function effectiveSubagentModel(
  persona: { subagentModel?: string },
  org: SubagentSettings | undefined,
): EffectiveSubagentModel {
  const [value, from]: [string, SubagentModelFrom] = persona.subagentModel
    ? [persona.subagentModel, "persona"]
    : org
      ? [org.model, orgModelFrom(org)]
      : [SUBAGENT_DEFAULTS.model, "default"];
  return value === INHERIT ? { from } : { model: value, from };
}
