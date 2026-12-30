import * as fs from "fs";
import * as path from "path";

export const CODEX_T0 = Date.parse("2026-11-05T09:00:00.000Z");
export const at = (s: number) => new Date(CODEX_T0 + s * 1000).toISOString();

type Line = Record<string, unknown> | string;

export const entry = (s: number, type: string, payload: object): Line => ({
  timestamp: at(s),
  type,
  payload,
});
export const event = (s: number, type: string, more: object = {}): Line =>
  entry(s, "event_msg", { type, ...more });
export const item = (s: number, type: string, more: object = {}): Line =>
  entry(s, "response_item", { type, ...more });
export const model = (s: number, name: string): Line =>
  entry(s, "turn_context", { cwd: "/work/north", model: name });

export interface Use {
  input: number;
  cached: number;
  output: number;
}

const usage = (u: Use) => ({
  input_tokens: u.input,
  cached_input_tokens: u.cached,
  output_tokens: u.output,
  reasoning_output_tokens: 1,
  total_tokens: u.input + u.output,
});

export const count = (s: number, last: Use, total: Use): Line =>
  event(s, "token_count", {
    info: {
      last_token_usage: usage(last),
      total_token_usage: usage(total),
    },
  });

export const done = (s: number, what: object): Line =>
  event(s, "item_completed", { item: what });
export const userItem = (s: number, text: string): Line =>
  done(s, { type: "UserMessage", content: [{ type: "text", text }] });
export const commandItem = (
  s: number,
  id: string,
  command: string,
  code: number,
  text = "",
): Line =>
  done(s, {
    type: "CommandExecution",
    id,
    command: ["/bin/zsh", "-lc", command],
    exit_code: code,
    aggregated_output: text,
  });
export const script = (s: number, id: string): Line =>
  item(s, "custom_tool_call", { name: "exec", call_id: id, input: "..." });

export const shell = (s: number, id: string, command: string[]): Line =>
  item(s, "function_call", {
    name: "shell",
    call_id: id,
    arguments: JSON.stringify({ command }),
  });
export const exec = (s: number, id: string, cmd: string): Line =>
  item(s, "function_call", {
    name: "exec_command",
    call_id: id,
    arguments: JSON.stringify({ cmd }),
  });
export const oldOutput = (
  s: number,
  id: string,
  code: number,
  text = "",
): Line =>
  item(s, "function_call_output", {
    call_id: id,
    output: JSON.stringify({ output: text, metadata: { exit_code: code } }),
  });
export const newOutput = (
  s: number,
  id: string,
  code: number,
  text = "",
): Line =>
  item(s, "function_call_output", {
    call_id: id,
    output: `Chunk ID: abc123\nProcess exited with code ${code}\nOutput:\n${text}`,
  });

export function writeSession(
  home: string,
  o: { id: string; cwd: string; start: number; lines?: Line[] },
): string {
  const day = path.join(home, "sessions", "2026", "11", "05");
  fs.mkdirSync(day, { recursive: true });
  const file = path.join(day, `rollout-2026-11-05T09-00-00-${o.id}.jsonl`);
  const meta = entry(o.start, "session_meta", {
    id: o.id,
    cwd: o.cwd,
    timestamp: at(o.start),
  });
  fs.writeFileSync(
    file,
    [meta, ...(o.lines ?? [])]
      .map((l) => (typeof l === "string" ? l : JSON.stringify(l)))
      .join("\n") + "\n",
  );
  return file;
}

export function oneCall(s: number, last: Use): Line[] {
  return [model(s, "gpt-test"), count(s + 1, last, last)];
}
