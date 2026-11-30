import type { WorkspaceStack } from "../../shared/stacks/status.js";

export function composeStacksNotice(
  cli: string,
  stacks: WorkspaceStack[] | null,
  heldBy: ReadonlyMap<string, string[]> = new Map(),
): string | null {
  if (stacks === null)
    return `compose stacks keep running: stop them with \`${cli} down <repo>\``;
  if (stacks.length === 0) return null;
  const held = stacks.filter((s) => heldBy.get(s.project)?.length);
  const heldRepos = new Set(held.map((s) => s.repo));
  const free = stacks.filter((s) => !heldRepos.has(s.repo));
  const inUse = held.map(
    (s) => `${s.project} (still in ${heldBy.get(s.project)!.join(", ")})`,
  );
  const parts: string[] = [];
  if (free.length) {
    const repos = [...new Set(free.map((s) => s.repo))];
    parts.push(
      `compose stacks keep running (${free.map((s) => s.project).join(", ")}): ` +
        `stop them with ${repos.map((r) => `\`${cli} down ${r}\``).join(", ")}`,
    );
  }
  if (inUse.length)
    parts.push(`in use by another project: ${inUse.join(", ")}`);
  return parts.join("; ");
}
