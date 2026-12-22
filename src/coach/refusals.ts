import { commandProblem } from "../shared/agents/permissions.js";
import { POLL } from "../shared/usage/transcript.js";

export type ToolUses = Map<
  string,
  { label: string; rule?: string; path?: string }
>;

const REFUSED = /doesn't want to proceed|denied|rejected|blocked/i;
const PLAIN_COMMAND = /^[A-Za-z][\w.-]*\s+[A-Za-z][\w:.-]*(?=\s|$)/;

function refusedOf(
  name: string,
  input: Record<string, unknown>,
  keep: (text: string) => string,
) {
  if (name === "Read" && typeof input.file_path === "string")
    return { label: name, path: keep(input.file_path) };
  if (name !== "Bash") return { label: name };
  const cmd = String(input.command ?? "").trim();
  const first = cmd.split(/\s+/)[0];
  if (first === "cd" || first === "sleep") return { label: first };
  const rule = PLAIN_COMMAND.exec(cmd)?.[0].replace(/\s+/, " ");
  if (rule && !commandProblem(rule)) return { label: rule, rule };
  return { label: keep(cmd.split(/\s+/)[0] || name) };
}

export function noteUse(
  uses: ToolUses,
  polls: { at: number; text: string }[],
  use: {
    id: unknown;
    name: string;
    input: Record<string, unknown>;
    at: number;
  },
  keep: (text: string) => string,
): void {
  const { id, name, input, at } = use;
  if (typeof id === "string" && name)
    uses.set(id, refusedOf(name, input, keep));
  if (name === "Bash" && POLL.test(String(input.command ?? "")))
    polls.push({ at, text: keep(String(input.command)) });
}

export function noteResult(
  uses: ToolUses,
  refused: { at: number; label: string; rule?: string; path?: string }[],
  result: Record<string, unknown>,
  at: number,
  textOf: (content: unknown) => string,
): void {
  const use = uses.get(String(result.tool_use_id ?? ""));
  if (use && result.is_error === true && REFUSED.test(textOf(result.content)))
    refused.push({ at, ...use });
}
