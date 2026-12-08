import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { settleCameWithDen } from "../shared/agents/came-with-den.js";
import {
  actorTokenOf,
  isActorTokenShape,
  isAgentTokenEnv,
} from "./actor-token.js";
import { getStateDir } from "../shared/paths.js";
import { AGENT_ACTOR_ENV } from "../sessions/env.js";
import {
  TEST_PERSON_HEADER,
  testPersonOn,
} from "../test-installs/test-person.js";

export const WEB_SECRET_FILE = "web.secret";
const SECRET_BYTES = 32;
export const PERSON_TOKEN_PREFIX = "den_pt_";
const PERSON_CONTEXT = "den-person-v1:";

export function webSecretPath(stateDir: string = getStateDir()): string {
  return path.join(stateDir, WEB_SECRET_FILE);
}

export function osUser(): string {
  try {
    return os.userInfo().username;
  } catch {
    return process.env.USER ?? process.env.LOGNAME ?? "unknown";
  }
}

export function readWebSecret(stateDir: string = getStateDir()): Buffer | null {
  try {
    const b = fs.readFileSync(webSecretPath(stateDir));
    return b.length === SECRET_BYTES ? b : null;
  } catch {
    return null;
  }
}

export function ensureWebSecret(stateDir: string = getStateDir()): Buffer {
  const file = webSecretPath(stateDir);
  const existing = readWebSecret(stateDir);
  if (existing) {
    settleCameWithDen(stateDir);
    tighten(file);
    return existing;
  }
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  settleCameWithDen(stateDir);
  const fresh = randomBytes(SECRET_BYTES);
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    writeFileAtomic(file, fresh, { mode: 0o600, exclusive: true });
  } catch (e) {
    const won = readWebSecret(stateDir);
    if (won) return won;
    throw e;
  }
  tighten(file);
  return fresh;
}

export function rotateWebSecret(stateDir: string = getStateDir()): void {
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const file = webSecretPath(stateDir);
  writeFileAtomic(file, randomBytes(SECRET_BYTES), { mode: 0o600 });
  tighten(file);
}

function tighten(file: string): void {
  try {
    if ((fs.statSync(file).mode & 0o077) !== 0) fs.chmodSync(file, 0o600);
  } catch {
    /* empty */
  }
}

export function personToken(secret: Buffer, user: string = osUser()): string {
  const mac = createHmac("sha256", secret)
    .update(PERSON_CONTEXT + user)
    .digest("base64url");
  return PERSON_TOKEN_PREFIX + mac;
}

export function verifyPersonToken(
  presented: string,
  secret: Buffer,
  user: string = osUser(),
): `person:${string}` | null {
  const expected = personToken(secret, user);
  const a = createHmac("sha256", "den-cmp").update(presented).digest();
  const b = createHmac("sha256", "den-cmp").update(expected).digest();
  return timingSafeEqual(a, b) ? `person:${user}` : null;
}

export function cliAuthHeaders(
  stateDir: string = getStateDir(),
  env: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  if (testPersonOn()) {
    const secret = readWebSecret(stateDir);
    return secret
      ? {
          Authorization: `Bearer ${personToken(secret)}`,
          [TEST_PERSON_HEADER]: "1",
        }
      : {};
  }
  const actorToken = actorTokenOf(env);
  if (isActorTokenShape(actorToken))
    return { Authorization: `Bearer ${actorToken}` };
  if (env[AGENT_ACTOR_ENV] !== undefined || isAgentTokenEnv(env)) return {};
  const secret = readWebSecret(stateDir);
  return secret ? { Authorization: `Bearer ${personToken(secret)}` } : {};
}

export class WebSecretStore {
  constructor(private readonly stateDir: () => string = getStateDir) {}

  ensure(): void {
    ensureWebSecret(this.stateDir());
  }

  current(): Buffer | null {
    return readWebSecret(this.stateDir());
  }
}
