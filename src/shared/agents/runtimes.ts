import { BUILTIN_CATALOG, type CatalogEntry } from "./catalog.js";
import { catalogRuntime } from "./catalog-runtime.js";
import { denClaude } from "./den-claude.js";
import { generic } from "./generic.js";
import {
  allScrubEnv,
  getRuntime,
  registerRuntime,
  runtimeIds,
  unregisterRuntime,
  type Runtime,
} from "./runtime.js";
import { sessionPath, type RuntimeFind } from "./runtime-search.js";
import { ACTOR_TOKEN_FILE_ENV } from "../../sign-in/actor-token.js";
import { installLocationEnv } from "../product.js";
import { AGENT_ACTOR_ENV, buildSessionEnv } from "../../sessions/env.js";
import { applyEnvHold, DEFAULT_ENV_HOLD } from "./env-hold.js";

registerRuntime(denClaude);
for (const e of BUILTIN_CATALOG)
  if (e.id !== denClaude.id) registerRuntime(catalogRuntime(e));
registerRuntime(generic);

let configured: string[] = [];

export function syncConfiguredRuntimes(entries: readonly CatalogEntry[]): void {
  const ids = entries.map((e) => e.id);
  for (const id of configured) if (!ids.includes(id)) unregisterRuntime(id);
  for (const e of entries) registerRuntime(catalogRuntime(e));
  configured = ids;
}

export {
  allScrubEnv,
  DEFAULT_RUNTIME_ID,
  getRuntime,
  LaunchError,
  RUNTIME_KIND,
  runtimeIds,
  type AgentMcp,
  type LaunchInput,
  type LaunchOutput,
  type ResumeInput,
  type Runtime,
} from "./runtime.js";

export function allRuntimeFinds(): (RuntimeFind | undefined)[] {
  return runtimeIds().map((id) => getRuntime(id)?.find);
}

export function withSessionPath(
  caller: NodeJS.ProcessEnv,
  extraDirs: readonly string[] = [],
): NodeJS.ProcessEnv {
  const PATH = sessionPath(caller, allRuntimeFinds(), extraDirs);
  return PATH === caller.PATH ? caller : { ...caller, PATH };
}

export function agentSessionEnv(
  caller: NodeJS.ProcessEnv,
  rt: Pick<Runtime, "envPassthrough" | "launchEnv">,
  launch: Record<string, string>,
  agentId: string,
  actorTokenFile?: string,
  extraDirs: readonly string[] = [],
  declared: Record<string, string> = {},
  signIn: Record<string, string> = {},
  hold: { hold: readonly string[]; allow: readonly string[] } = {
    hold: DEFAULT_ENV_HOLD,
    allow: [],
  },
): Record<string, string> {
  const from = withSessionPath(caller, extraDirs);
  const defined: Record<string, string> = {};
  for (const [k, v] of Object.entries(from))
    if (v !== undefined) defined[k] = v;
  return buildSessionEnv({
    caller: applyEnvHold(defined, hold.hold, hold.allow),
    keep: hold.allow,
    passthrough: rt.envPassthrough,
    launch,
    extra: declared,
    den: {
      ...installLocationEnv(caller),
      [AGENT_ACTOR_ENV]: `agent:${agentId}`,
      ...(actorTokenFile ? { [ACTOR_TOKEN_FILE_ENV]: actorTokenFile } : {}),
    },
    scrub: allScrubEnv(),
    ownLaunch: rt.launchEnv ?? [],
    signIn,
  });
}
