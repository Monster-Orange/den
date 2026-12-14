import * as fs from "fs";
import * as path from "path";
import { SESSION_SIGNING_DIR } from "../shared/agents/sandbox.js";
import {
  AGENT_SIGN_GUARD,
  AGENT_SIGN_GUARD_X509,
} from "../shared/agents/agent-commit-env.js";

function hubTokenFiles(stateDir: string): boolean {
  try {
    return fs
      .readdirSync(path.join(stateDir, "hub"))
      .some((n) => n === "token" || /^token-[0-9a-f]{10}$/.test(n));
  } catch {
    return false;
  }
}

function hasSigningKey(dir: string): boolean {
  try {
    const guards = [AGENT_SIGN_GUARD, AGENT_SIGN_GUARD_X509];
    return fs.readdirSync(dir).some((f) => !guards.includes(f));
  } catch {
    return false;
  }
}

export function stateCredentialsPresent(stateDir: string): string[] {
  const has = (rel: string) => fs.existsSync(path.join(stateDir, rel));
  return [
    ...(has("web.secret") ? ["web.secret"] : []),
    ...(has("web-sessions.json") ? ["the browser sign-ins"] : []),
    ...(has("actor-token") ? ["the agents' tokens"] : []),
    ...(hubTokenFiles(stateDir) ? ["the Hub token"] : []),
    ...(has("push-vapid.json") ? ["the push key"] : []),
    ...(has("fixture-person.key") ? ["the test person's key"] : []),
    ...(hasSigningKey(path.join(stateDir, SESSION_SIGNING_DIR))
      ? ["the agents' signing key"]
      : []),
  ];
}
