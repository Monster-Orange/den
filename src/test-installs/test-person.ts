import { AsyncLocalStorage } from "async_hooks";
import {
  ACTOR_TOKEN_ENV,
  ACTOR_TOKEN_FILE_ENV,
  TEST_PERSON_ENV,
} from "../shared/actor-token.js";

export { TEST_PERSON_ENV };
import { AGENT_ACTOR_ENV } from "../shared/sessions/env.js";

export const TEST_PERSON_FLAG = "--test-person";
export const TEST_PERSON_HEADER = "x-den-test-person";
export const TEST_PERSON_VIA = "test-person";

export const AGENT_MARKER_ENV: readonly string[] = [
  AGENT_ACTOR_ENV,
  ACTOR_TOKEN_ENV,
  ACTOR_TOKEN_FILE_ENV,
];

let on = false;

export function useTestPerson(v = true): void {
  on = v;
}

export function testPersonOn(): boolean {
  return on;
}

export function dropAgentMarkers(env: NodeJS.ProcessEnv): void {
  for (const k of AGENT_MARKER_ENV) delete env[k];
}

const scope = new AsyncLocalStorage<typeof TEST_PERSON_VIA>();

export function inTestPersonScope<T>(fn: () => T): T {
  return scope.run(TEST_PERSON_VIA, fn);
}

export function auditVia(): typeof TEST_PERSON_VIA | undefined {
  return scope.getStore() ?? (on ? TEST_PERSON_VIA : undefined);
}

export function notTestBedRefusal(configFile = "config/den.yml"): string {
  return (
    "--test-person is refused: this install isn't a test bed. A test bed is marked at install " +
    `time (create --test-bed, or web.test_install: true in ${configFile}) and started by the ` +
    "test launcher on its own state folder, with no owner. Nothing ran."
  );
}

export function testPersonCredentialRefusal(): string {
  return (
    "--test-person is refused: it works only with the person's own token, from this " +
    "computer, never with an agent's token or a browser sign-in. Nothing ran."
  );
}
