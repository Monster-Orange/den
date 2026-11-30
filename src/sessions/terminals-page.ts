
const SHELL = '<div id="den-shell" data-page="agents"';
const TITLE = "· Agents</title>";

export function terminalsPageHtml(agents: string): string {
  if (!agents.includes(SHELL) || !agents.includes(TITLE))
    throw new Error("agents.html: the Terminals page's markers are missing");
  return agents
    .replace(SHELL, '<div id="den-shell" data-page="terminal"')
    .replace(TITLE, "· Terminals</title>");
}

export function terminalLinkRedirect(
  pathname: string,
  query: URLSearchParams,
): string | null {
  if (pathname !== "/agents" && pathname !== "/agents.html") return null;
  if (query.get("terminal") !== "1") return null;
  return `/terminals?${query.toString()}`;
}
