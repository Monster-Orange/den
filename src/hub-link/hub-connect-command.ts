import { isAgentTokenEnv } from "../sign-in/actor-token.js";
import { readWebPort } from "../edge/config.js";
import { denWebBase } from "../edge/web-dial.js";
import { readWebUrl } from "../edge/web-url.js";
import { readUserConfig, writeUserConfig } from "../shared/den-config.js";
import { DEFAULT_PORT } from "../shared/constants.js";
import { product } from "../shared/product.js";
import { readDefaultHubUrl } from "./hub-default.js";
import { patchHubUrl, readHubConfig } from "./hub.js";

export interface HubConnectCommandDeps {
  defaultUrl: () => string;
  configured: () => string | null;
  readUser: () => Record<string, unknown>;
  writeUser: (user: Record<string, unknown>) => void;
}

function personBase(): string {
  const web = readWebUrl()?.url;
  if (web) return web;
  let port = DEFAULT_PORT;
  try {
    port = readWebPort();
  } catch {
    port = DEFAULT_PORT;
  }
  return denWebBase(port);
}

export async function defaultHubConnectDeps(): Promise<HubConnectCommandDeps> {
  return {
    defaultUrl: () => readDefaultHubUrl().url,
    configured: () => readHubConfig()?.url ?? null,
    readUser: () => readUserConfig() as Record<string, unknown>,
    writeUser: (u) => writeUserConfig(u),
  };
}

export function cmdHubConnect(
  args: readonly string[],
  d: HubConnectCommandDeps & {
    env: Record<string, string | undefined>;
    out: (line: string) => void;
    err: (line: string) => void;
    usage: () => number;
    base?: () => string;
  },
): number {
  const cli = product().cli;
  if (args.length > 1 || args[0]?.startsWith("-")) return d.usage();
  if (isAgentTokenEnv(d.env)) {
    d.err(
      `${cli} hub connect is a person's. An agent asks with hub_connect instead.`,
    );
    return 2;
  }
  const settings = `${(d.base ?? personBase)()}/?settings=agents.hub`;
  const fail = (why: string) => {
    d.err(`${cli} hub connect: ${why}`);
    return 1;
  };
  let was: string | null;
  try {
    was = d.configured();
  } catch (e) {
    return fail((e as Error).message);
  }
  const user = structuredClone(d.readUser());
  const connected = !!(user.hub as { token?: unknown } | undefined)?.token;
  const p = patchHubUrl(
    structuredClone(user),
    args[0] ?? was ?? d.defaultUrl(),
  );
  if (!p.ok) return fail(p.error);
  const url = p.url ?? "";
  if (url !== was) {
    if (connected)
      return fail(
        `this Den is connected to ${was}. Switch Hubs in Settings: ${settings}`,
      );
    patchHubUrl(user, url);
    d.writeUser(user);
  }
  d.out(`Hub address: ${url}`);
  d.out(`Sign in to Hub: open ${settings} and press Connect.`);
  return 0;
}
