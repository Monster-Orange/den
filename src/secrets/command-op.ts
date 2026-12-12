import { envKey } from "../shared/product.js";
import { rememberSecretValues } from "./secret-values.js";
import { readSecretsConfig } from "./stores/index.js";
import {
  OP_TOKEN_ENV,
  parseOpTokenSource,
  readOpTokenSync,
} from "./stores/op-token.js";

const ADDED = envKey("OP_ADDED");

function savedToken(): string | null {
  try {
    const source = readSecretsConfig().onepassword?.token;
    if (!source) return null;
    const r = readOpTokenSync(parseOpTokenSource(source));
    return r.ok ? r.token : null;
  } catch {
    return null;
  }
}

export function withCommandOp(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const token = savedToken();
  if (token === null) return env;
  rememberSecretValues([token]);
  return { ...env, [OP_TOKEN_ENV]: token, [ADDED]: "1" };
}

export function withoutAddedOp(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (!env[ADDED]) return env;
  const out = { ...env };
  delete out[OP_TOKEN_ENV];
  delete out[ADDED];
  return out;
}
