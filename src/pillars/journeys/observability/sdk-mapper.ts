
import type { SDKMessage } from "@cursor/sdk";
import type { JourneyEventBody } from "./events.js";

export interface MapperState {
  turn: number;
  textBuffer: string;
}

export function createMapperState(): MapperState {
  return { turn: 0, textBuffer: "" };
}

export function flushAssistantText(state: MapperState): JourneyEventBody[] {
  const text = state.textBuffer.trim();
  state.textBuffer = "";
  return text.length > 0 ? [{ kind: "assistant_text", text }] : [];
}

export function sdkMessageToEvents(
  message: SDKMessage,
  state: MapperState,
): JourneyEventBody[] {
  switch (message.type) {
    case "assistant":
      return mapAssistant(message, state);
    case "tool_call": {
      const { tool, args } = unwrapMcp(message.name, message.args);
      return [
        ...flushAssistantText(state),
        {
          kind: "tool_call",
          tool,
          callId: message.call_id,
          status: message.status,
          summary: summarizeArgs(tool, args),
          result: summarizeResult(message.status, message.result),
        },
      ];
    }
    case "thinking":
      return message.text.trim().length > 0
        ? [
            ...flushAssistantText(state),
            { kind: "thinking", text: message.text },
          ]
        : [];
    case "usage":
      state.turn += 1;
      return [
        ...flushAssistantText(state),
        {
          kind: "turn_ended",
          turn: state.turn,
          totalTokens: message.usage.totalTokens,
        },
      ];
    default:
      return [];
  }
}

function mapAssistant(
  message: Extract<SDKMessage, { type: "assistant" }>,
  state: MapperState,
): JourneyEventBody[] {
  const content = message.message?.content;
  if (!Array.isArray(content)) {
    return [];
  }

  const events: JourneyEventBody[] = [];
  for (const block of content) {
    if (block.type === "text") {
      state.textBuffer += block.text;
    } else {
      events.push(...flushAssistantText(state));
      const { tool, args } = unwrapMcp(block.name, block.input);
      events.push({
        kind: "tool_call",
        tool,
        callId: block.id,
        status: "running",
        summary: summarizeArgs(tool, args),
      });
    }
  }
  return events;
}

export function unwrapMcp(
  name: string,
  args: unknown,
): { tool: string; args: unknown } {
  if (name !== "mcp" || typeof args !== "object" || args === null) {
    return { tool: name, args };
  }
  const bag = args as Record<string, unknown>;
  const toolName = typeof bag.toolName === "string" ? bag.toolName : "mcp";
  return { tool: toolName, args: bag.args };
}

function unwrapMcpResult(result: unknown): {
  payload: unknown;
  isError: boolean;
} {
  if (typeof result !== "object" || result === null) {
    return { payload: result, isError: false };
  }
  const bag = result as Record<string, unknown>;
  const value = bag.value;
  if (typeof value !== "object" || value === null) {
    return { payload: result, isError: false };
  }
  const valueBag = value as Record<string, unknown>;
  const isError = valueBag.isError === true;
  const content = valueBag.content;
  if (!Array.isArray(content) || content.length === 0) {
    return { payload: result, isError };
  }
  const first = content[0] as { text?: { text?: unknown } } | undefined;
  const text = first?.text?.text;
  if (typeof text !== "string") {
    return { payload: result, isError };
  }
  try {
    return { payload: JSON.parse(text), isError };
  } catch {
    return { payload: text, isError };
  }
}

export function summarizeArgs(tool: string, args: unknown): string | undefined {
  if (typeof args !== "object" || args === null) return undefined;
  const bag = args as Record<string, unknown>;

  if (tool === "http_request" || tool === "journeys_http_request") {
    const method =
      typeof bag.method === "string" ? bag.method.toUpperCase() : "GET";
    const target =
      typeof bag.path === "string"
        ? bag.path
        : typeof bag.url === "string"
          ? bag.url
          : "";
    return `${method} ${sanitizeForSummary(target)}`.trim();
  }

  if (tool.startsWith("browser_")) {
    if (typeof bag.url === "string") return sanitizeForSummary(bag.url);
    if (typeof bag.selector === "string") return `selector=${bag.selector}`;
    if (typeof bag.text === "string") return `text="${truncate(bag.text, 40)}"`;
    if (typeof bag.action === "string") return bag.action;
  }

  const keys = Object.keys(bag);
  return keys.length > 0 ? `{${keys.join(", ")}}` : undefined;
}

export function summarizeResult(
  status: "running" | "completed" | "error",
  rawResult: unknown,
): string | undefined {
  if (status === "running") return undefined;
  const { payload: result, isError } = unwrapMcpResult(rawResult);
  if (result === undefined || result === null) {
    return status === "error" || isError ? "ERROR" : undefined;
  }

  if (typeof result === "string") {
    return withErrorPrefix(truncate(firstLine(result), 120), isError);
  }

  if (typeof result === "object") {
    const bag = result as Record<string, unknown>;
    if (typeof bag.error === "object" && bag.error !== null) {
      const err = bag.error as Record<string, unknown>;
      const code = typeof err.code === "string" ? err.code : "ERROR";
      const msg = typeof err.message === "string" ? ` ${err.message}` : "";
      return truncate(`${code}${msg}`, 120);
    }
    if (typeof bag.error === "string") {
      return truncate(bag.error, 120);
    }
    if (typeof bag.status === "number") {
      return `HTTP ${bag.status}`;
    }
    if (typeof bag.summary === "string") {
      return truncate(firstLine(bag.summary), 120);
    }
  }
  return status === "error" ? "error" : "done";
}

function sanitizeForSummary(pathOrUrl: string): string {
  if (pathOrUrl.length === 0) return "";
  try {
    const url = new URL(pathOrUrl, "http://placeholder.invalid");
    return url.pathname;
  } catch {
    return pathOrUrl.split("?")[0] ?? pathOrUrl;
  }
}

function withErrorPrefix(text: string, isError: boolean): string {
  if (!isError) return text;
  return /^error\b/i.test(text) ? text : `ERROR ${text}`;
}

function firstLine(text: string): string {
  return text.split("\n")[0] ?? text;
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}
