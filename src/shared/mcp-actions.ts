export const MCP_ACTIONS = [
  "service_up",
  "service_down",
  "service_restart",
  "workspace_sync",
  "run_tests",
  "agent_resume",
  "agent_import",
] as const;
export type McpAction = (typeof MCP_ACTIONS)[number];

export const DEFAULT_MCP_ACTIONS: readonly McpAction[] = [
  "service_up",
  "service_down",
  "service_restart",
];

export function serviceVerbRules(server: string): string[] {
  return DEFAULT_MCP_ACTIONS.map((a) => `mcp__${server}__${a}`);
}

export function resolveMcpActions(mine: readonly unknown[]): McpAction[] {
  const named = new Set<McpAction>(DEFAULT_MCP_ACTIONS);
  const off = new Set<McpAction>();
  for (const entry of mine) {
    const optOut = String(entry).startsWith("-");
    const a = String(entry).slice(optOut ? 1 : 0);
    if (!(MCP_ACTIONS as readonly string[]).includes(a))
      throw new Error(
        `mcp.actions: unknown action "${a}" (known: ${MCP_ACTIONS.join(", ")}; -<name> turns one off)`,
      );
    (optOut ? off : named).add(a as McpAction);
  }
  return MCP_ACTIONS.filter((a) => named.has(a) && !off.has(a));
}
