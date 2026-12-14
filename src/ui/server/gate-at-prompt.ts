export async function atPrompt(
  agent: string,
  waiting: ReadonlySet<string>,
): Promise<boolean> {
  const [{ webDeps }, ops] = await Promise.all([
    import("../../agents/agent-routes.js"),
    import("../../agents/agent-ops.js"),
  ]);
  return (await ops.agentInputState(webDeps(), agent, waiting)) === "idle";
}
