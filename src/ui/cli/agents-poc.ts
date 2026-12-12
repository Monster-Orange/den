import {
  AgentError,
  agentRecord,
  type AgentsResolved,
} from "../../agents/agent-ops.js";
import { policyResolver } from "../../agents/personas-cli.js";
import {
  noExtra,
  parseArgs,
  UsageError,
  workspaceFlag,
} from "../../sessions/sessions-command.js";
import { setPoc } from "../../shared/agents/standing.js";
import { isAgentTokenEnv } from "../../sign-in/actor-token.js";

export const POC_HELP = [
  "{cli} agents poc <id> [-w <project>] | --none -w <project>",
  "    the project's one point of contact, a standing agent; a person's only",
];

export function idAndWorkspace(
  where: string,
  args: string[],
): { id: string; ws?: string } {
  const p = parseArgs(where, args, { "--workspace": true });
  noExtra(where, p, 1);
  const id = p.positional[0];
  if (!id) throw new UsageError(`${where} needs <id>`);
  return { id, ws: workspaceFlag(where, p) };
}

export function personOnly(
  where: string,
  d: AgentsResolved,
  what = "rotation",
): void {
  if (isAgentTokenEnv(d.env))
    throw new AgentError(
      `${where}: only a person can change ${what} (this is an agent)`,
    );
}

export function pointOfContact(args: string[], d: AgentsResolved): number {
  const where = "agents poc";
  personOnly(where, d, "a project's point of contact");
  const p = parseArgs(
    where,
    args.filter((a) => a !== "--none"),
    { "--workspace": true },
  );
  noExtra(where, p, 1);
  const id = p.positional[0];
  const ws = workspaceFlag(where, p);
  if (args.includes("--none")) {
    if (id || !ws)
      throw new UsageError(`${where} --none takes -w <project> and no id`);
    setPoc(d.stateDir(), ws, null);
    d.out(`${ws} has no point of contact`);
    return 0;
  }
  if (!id) throw new UsageError(`${where} needs <id> or --none`);
  const rec = agentRecord(d, id, ws);
  if (!policyResolver(d)(rec)?.standing)
    throw new AgentError(
      `${rec.id} is not a standing agent, so it can't be ${rec.workspace}'s point of contact`,
      { code: "not_standing" },
    );
  setPoc(d.stateDir(), rec.workspace, rec.id);
  d.out(`${rec.id} is ${rec.workspace}'s point of contact`);
  return 0;
}
