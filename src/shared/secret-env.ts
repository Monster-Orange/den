
import { redactSecrets, SECRET_PATTERNS } from "./redact.js";

const SECRET_NAME =
  /(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|PRIVATE_KEY|ACCESS_KEY|AUTH)/i;

const SECRET_PREFIX = /^(OP_|DOPPLER_|AWS_|GH_|GITHUB_|NPM_|ANTHROPIC_)/i;

const SECRET_VALUE =
  /(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|ops_[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|dp\.(st|ct|sa|scim)\.[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})/;

export function isCredentialEnv(
  name: string,
  value: string | undefined,
): boolean {
  return (
    SECRET_NAME.test(name) ||
    SECRET_PREFIX.test(name) ||
    (value !== undefined && SECRET_VALUE.test(value))
  );
}

export function isCredentialShaped(
  name: string,
  value: string | undefined,
): boolean {
  return (
    isCredentialEnv(name, value) ||
    (value !== undefined && value !== "" && redactSecrets(value) !== value)
  );
}

export function credentialPatternData(): {
  name: { source: string; flags: string }[];
  value: { source: string; flags: string }[];
} {
  const data = (re: RegExp) => ({
    source: re.source,
    flags: re.flags.replace("g", ""),
  });
  return {
    name: [SECRET_NAME, SECRET_PREFIX].map(data),
    value: [SECRET_VALUE, ...SECRET_PATTERNS.map((p) => p.re)].map(data),
  };
}

export const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
