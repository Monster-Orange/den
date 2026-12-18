import { fullLink, peopleWebUrl } from "./agent-links.js";
import type { UserConfig } from "./den-config.js";

export const PLACES = {
  accessWaiting: "/settings#access.waiting",
  accessDevices: "/settings#access.devices",
  accessPair: "/settings#access.pair",
  accessOwner: "/settings#access.owner",
  accessTestInstall: "/settings#access.test_install",
  accessAgentView: "/settings#access.agent_view",
  hub: "/settings#agents.hub",
  hubLinkAll: "/settings#agents.hub_link_all",
  hubGithub: "/settings#agents.hub_github",
  embedContextMaxKb: "/settings#embed.context_max_kb",
  embedUrlMax: "/settings#embed.url_max",
  embedAppKeys: "/settings#embed.app_keys",
  embedOrigins: "/settings#embed.origins",
  keepRunning: "/settings#agents.keep_running",
  notifications: "/settings#notifications",
  editorOpen: "/settings#editor.open",
  terminalApp: "/settings#terminal",
  secrets: "/settings#secrets",
  tests: "/settings#tests",
  projects: "/local-dev",
} as const;

export function placeUrl(path: string, read?: () => UserConfig): string {
  const at = peopleWebUrl(read);
  return at ? fullLink(at, path) : path;
}

export function atPlace(
  words: string,
  path: string,
  read?: () => UserConfig,
): string {
  return `${words} (${placeUrl(path, read)})`;
}
