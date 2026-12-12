import { execFile } from "child_process";
import * as fs from "fs";
import * as yaml from "yaml";
import { applyEnvHold, DEFAULT_ENV_HOLD } from "../shared/agents/env-hold.js";
import { withSessionPath } from "../shared/agents/runtimes.js";
import {
  OP_TOKEN_ENV,
  parseOpTokenSource,
  readOpToken,
} from "./stores/op-token.js";

const WHOAMI_TIMEOUT_MS = 15_000;

export async function agentOpEnv(
  source: string | undefined,
  env: NodeJS.ProcessEnv,
): Promise<Record<string, string>> {
  if (source === undefined) return {};
  try {
    const r = await readOpToken(parseOpTokenSource(source), { env });
    return r.ok ? { [OP_TOKEN_ENV]: r.token } : {};
  } catch {
    return {};
  }
}

export async function withAgentOp(
  signInEnv: Record<string, string>,
  held: string[],
  d: { userConfigFile: () => string; env: NodeJS.ProcessEnv },
): Promise<Record<string, string>> {
  let source: string | undefined;
  try {
    const user = yaml.parse(fs.readFileSync(d.userConfigFile(), "utf-8"));
    source = user?.secrets?.onepassword?.token ?? undefined;
  } catch {
    source = undefined;
  }
  const op = await agentOpEnv(source, d.env);
  held.push(...Object.keys(op));
  return { ...signInEnv, ...op };
}

export async function agentOpAccess(i: {
  source: string | undefined;
  env: NodeJS.ProcessEnv;
}): Promise<boolean> {
  const op = await agentOpEnv(i.source, i.env);
  if (!op[OP_TOKEN_ENV]) return false;
  const from: Record<string, string> = {};
  for (const [k, v] of Object.entries(withSessionPath(i.env)))
    if (v !== undefined) from[k] = v;
  const env = { ...applyEnvHold(from, DEFAULT_ENV_HOLD), ...op };
  return new Promise((resolve) => {
    execFile("op", ["whoami"], { env, timeout: WHOAMI_TIMEOUT_MS }, (err) =>
      resolve(!err),
    ).stdin?.end();
  });
}
