export async function healWorkspacesAtStart(
  stateDir: string,
  workspaces: () => Record<string, { name?: unknown }>,
  log: (line: string) => void,
): Promise<void> {
  const m = await import("../../shared/agents/heal-workspace.js");
  const { isServerScope } = await import("../../shared/agents/server-agent.js");
  try {
    const n = m.healRecordWorkspaces(stateDir, workspaces(), isServerScope);
    if (n.length) log(`  Moved ${n.length} agent(s) to their project's new key`);
  } catch {
    /* empty */
  }
}
