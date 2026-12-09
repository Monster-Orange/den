export function patchPinCommit(
  user: Record<string, unknown>,
  value: unknown,
): { ok: true } | { ok: false; error: string } {
  if (value !== null && value !== "push" && value !== "pr" && value !== "off")
    return {
      ok: false,
      error: "server_agent.pin_commit: push, pr, off or null",
    };
  const sa = { ...((user.server_agent as Record<string, unknown>) ?? {}) };
  if (value === null) delete sa.pin_commit;
  else sa.pin_commit = value;
  if (Object.keys(sa).length) user.server_agent = sa;
  else delete user.server_agent;
  return { ok: true };
}
