import {
  SUBAGENT_DEFAULTS,
  INHERIT,
  type SubagentModelFrom,
  orgModelFrom,
} from "../shared/agents/subagents.js";
import { listRecords } from "../shared/agents/records.js";
import { agentsConfig } from "./rows-cli.js";
import { type AgentsResolved } from "./deps-cli.js";
import { listPersonas } from "./personas-cli.js";

export interface SubagentsReport {
  model: string;
  from: "org" | "default";
  claudeAiConnectors: boolean;
  personas: Array<{ id: string; model: string }>;
  agents: Array<{ id: string; model: string; from: SubagentModelFrom }>;
  personasError?: string;
}

export function subagentsReport(d: AgentsResolved): SubagentsReport {
  const s = agentsConfig(d).subagents ?? SUBAGENT_DEFAULTS;
  let personas: SubagentsReport["personas"] = [];
  let personasError: string | undefined;
  try {
    personas = listPersonas(d).flatMap((p) =>
      p.subagentModel ? [{ id: p.id, model: p.subagentModel }] : [],
    );
  } catch (e) {
    personasError = (e as Error).message;
  }
  const agents = listRecords(d.stateDir())
    .flatMap((r) =>
      r.subagents
        ? [
            {
              id: r.id,
              model: r.subagents.model ?? INHERIT,
              from: r.subagents.from,
            },
          ]
        : [],
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    model: s.model,
    from: orgModelFrom(s),
    claudeAiConnectors: s.claudeAiConnectors,
    personas,
    agents,
    ...(personasError ? { personasError } : {}),
  };
}
