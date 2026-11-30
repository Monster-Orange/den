import { isCredentialEnv } from "../src/shared/secret-env";
import { AGENT_ACTOR_ENV } from "../src/shared/sessions/env-names";

export const isSecretEnv = isCredentialEnv;

export function isDenIdentityEnv(name: string): boolean {
  return (
    name === AGENT_ACTOR_ENV ||
    name === "DEN_SESSION_ID" ||
    /^DEN_\w*(ACTOR|TOKEN)/.test(name)
  );
}

export function scrubSecretEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const removed: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (isSecretEnv(name, value) || isDenIdentityEnv(name)) {
      delete env[name];
      removed.push(name);
    }
  }
  return removed;
}
