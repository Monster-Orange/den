import { readWebOwner } from "../sign-in/web-owner.js";
import { placeUrl } from "../edge/web-url.js";
import {
  readWebAuthConfig,
  type WebAuthConfig,
} from "../sign-in/web-session.js";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { readEdgeConfig, readWebPort } from "../edge/config.js";
import { edgeNames, webRouteHosts } from "../edge/render.js";
import { edgeExposure } from "../edge/exposure.js";
import type { OnboardCheck } from "./doctor-onboard.js";
import { ghLogin, ghNotSignedInHint } from "../github/owner-github.js";

export interface OwnerCheckDeps {
  owner?: () => { login: string } | null;
  web?: () => WebAuthConfig;
  exposed?: () => Promise<string | null>;
  configFile?: string;
  ghLogin?: () => string | null;
}

export function ownerGithubHint(login: string | null, cli: string): string {
  return login
    ? `gh is signed in as @${login}: run \`${cli} web restart\` to record it as this Den's owner (web.owner_github), then connect your GitHub account from any browser (Settings › Access, ${placeUrl("/settings#access.owner")}).`
    : ghNotSignedInHint(cli);
}

async function defaultExposed(): Promise<string | null> {
  try {
    const cfg = readEdgeConfig();
    const hosts = webRouteHosts(cfg, new Set([readWebPort()])).map(
      (r) => r.host,
    );
    return await edgeExposure(
      hosts,
      cfg.ports ? edgeNames(cfg.org).container : null,
    );
  } catch {
    return null;
  }
}

export async function ownerCheck(
  deps: OwnerCheckDeps = {},
): Promise<OnboardCheck> {
  const owner = (deps.owner ?? (() => readWebOwner(getStateDir())))();
  if (owner)
    return {
      id: "web:owner",
      status: "ok",
      detail: `owner: @${owner.login} (linked; Sign in with GitHub from any browser)`,
    };
  let web: WebAuthConfig;
  try {
    web = (
      deps.web ?? (() => readWebAuthConfig(getDistRoot(), product().configFile))
    )();
  } catch (e) {
    return { id: "web:owner", status: "fail", detail: (e as Error).message };
  }
  const configFile = deps.configFile ?? product().configFile;
  const who = [
    ...(web.ownerGithub
      ? [`@${web.ownerGithub} from any browser (web.owner_github)`]
      : []),
    ...(web.allowedGithubOrg
      ? [
          `a member of ${web.allowedGithubOrg} on this computer (web.allowed_github_org)`,
        ]
      : []),
  ];
  const ghHint = web.ownerGithub
    ? {}
    : { ask: ownerGithubHint((deps.ghLogin ?? ghLogin)(), product().cli) };
  if (who.length)
    return {
      id: "web:owner",
      status: "ok",
      detail: `no owner yet; who may connect GitHub to claim it: ${who.join(", or ")} (Settings › Access, ${placeUrl("/settings#access.owner")})`,
      ...ghHint,
    };
  const exposed = await (deps.exposed ?? defaultExposed)();
  return {
    id: "web:owner",
    status: exposed ? "fail" : "ok",
    detail:
      `no owner, and nothing says who may claim it, so nobody can connect GitHub from the browser (Settings › Access, ${placeUrl("/settings#access.owner")})` +
      (exposed
        ? `; the edge is reachable from other machines (${exposed})`
        : ""),
    ask: `Which GitHub org's members may claim it (web.allowed_github_org in ${configFile}), or which GitHub login runs it here (web.owner_github in config/local/user.yml)?`,
  };
}

export function ownerLine(c: OnboardCheck): string {
  const mark =
    c.status === "fail" ? "✗" : c.status === "warn" ? "⚠" : c.ask ? "ℹ" : "✓";
  return `  ${mark} ${c.detail}${c.ask ? `\n    ${c.ask}` : ""}`;
}
