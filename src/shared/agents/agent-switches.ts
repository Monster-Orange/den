const SWITCHES = {
  subagents_respect_load_hold: "subagentsRespectLoadHold",
  restart_after_update: "restartAfterUpdate",
} as const;

type Field = (typeof SWITCHES)[keyof typeof SWITCHES];

export function agentSwitches(raw: object): Partial<Record<Field, boolean>> {
  const out: Partial<Record<Field, boolean>> = {};
  for (const [key, field] of Object.entries(SWITCHES)) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== "boolean")
      throw new Error(
        `agents.${key}: true or false (got ${JSON.stringify(v)})`,
      );
    out[field] = v;
  }
  return out;
}
