import { listServicesWithManifests } from "../projects/manifest/workspace-manifests.js";
import { agentOpAccess } from "../secrets/agent-op.js";
import { githubIdentityRows } from "./doctor-agent-github.js";
import { readSecretsConfig } from "../secrets/stores/index.js";
import {
  OP_TOKEN_ENV,
  opTokenSourceProblem,
  parseOpTokenSource,
} from "../secrets/stores/op-token.js";
import type { RawManifest } from "../shared/types/index.js";
import type { OnboardCheck } from "./doctor-onboard.js";
import { placeUrl } from "../edge/web-url.js";

export const OP_ACCESS_SETTINGS_LINK = "/settings?q=1password";

export function opAccessCheck(ok: boolean, inUse: boolean): OnboardCheck {
  return {
    id: "agents-1password",
    status: !ok && inUse ? "warn" : "ok",
    code: ok ? "yes" : "no",
    detail: `Agents can read 1Password: ${ok ? "yes" : "no"}`,
    ...(ok ? {} : { settings: OP_ACCESS_SETTINGS_LINK }),
  };
}

const RUNS_OP = /(^|[;&|(\s'"=/])op\s+[a-z-]/;

interface CommandService {
  address: string;
  service: string;
  manifest: RawManifest;
}

function usingOp(services: CommandService[]): string[] {
  return services
    .filter(({ manifest, service }) => {
      const svc = manifest.services?.[service];
      return Object.values(svc?.commands?.local ?? {}).some((c) =>
        RUNS_OP.test(typeof c === "string" ? c : c.cmd),
      );
    })
    .map((s) => s.address);
}

function heldKind(env: NodeJS.ProcessEnv): string | null {
  try {
    const source = readSecretsConfig().onepassword?.token;
    if (source) {
      const src = parseOpTokenSource(source);
      if (opTokenSourceProblem(src, { env }) === null) return src.kind;
    }
  } catch {
    return null;
  }
  return env[OP_TOKEN_ENV] ? "env" : null;
}

export function manifestOpCheck(
  services: CommandService[],
  env: NodeJS.ProcessEnv,
): OnboardCheck {
  const names = usingOp(services).join(", ");
  const kind = heldKind(env);
  return {
    id: "manifest-1password",
    status: kind ? "ok" : "warn",
    code: kind ? "ok" : "no_token",
    detail: kind
      ? `Manifest commands that use op get the token (${kind})`
      : `No 1Password token for commands that use op: ${names}`,
    ...(kind ? {} : { settings: OP_ACCESS_SETTINGS_LINK }),
  };
}

function manifestOpRows(env: NodeJS.ProcessEnv): OnboardCheck[] {
  try {
    const services = listServicesWithManifests();
    return usingOp(services).length ? [manifestOpCheck(services, env)] : [];
  } catch {
    return [];
  }
}

export async function opAccessRow(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ checks: OnboardCheck[]; lines: string[] }> {
  let source: string | undefined;
  let provider: string | undefined;
  try {
    const cfg = readSecretsConfig();
    source = cfg.onepassword?.token ?? undefined;
    provider = cfg.provider;
  } catch {
    source = undefined;
  }
  const ok = await agentOpAccess({ source, env });
  const check = opAccessCheck(
    ok,
    source !== undefined || provider === "1password",
  );
  const checks = [check, ...manifestOpRows(env)];
  const lines = checks.map((c) =>
    c.settings
      ? `${c.detail} (Settings › Secrets: ${placeUrl(c.settings)})`
      : c.detail,
  );
  const gh = await githubIdentityRows(env);
  return { checks: [...checks, ...gh.checks], lines: [...lines, ...gh.lines] };
}
