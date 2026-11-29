import { bareIds, checkHandback, looksLikeHandback } from "../handback.js";
import {
  dueFor,
  readHandoff,
  readRotation,
  rotationInstruction,
} from "../rotation.js";
import { parseHookArgs, type RotationHookArgs } from "./rotation-hook.js";
import { INBOX_CACHE_SECONDS, inboxArgs, inboxBlock } from "./hub-inbox.js";
import { hookCallOf } from "./hook-call.js";

function rotationBlock(
  input: { session_id?: unknown },
  args: RotationHookArgs,
): string {
  const s = readRotation(args.files);
  const conversation =
    typeof input.session_id === "string" ? input.session_id : undefined;
  const due = dueFor(s, conversation);
  if (!due) return "";
  const h = readHandoff(args.files);
  if (h.status === "ok") return "";
  return JSON.stringify({
    decision: "block",
    reason: [
      rotationInstruction(args.files, due, s!.compactions),
      ...(h.status === "invalid"
        ? [
            "Den checked the handoff there and it is not ready. Fix these:",
            ...h.problems.map((p) => `- ${p}`),
          ]
        : []),
    ].join("\n"),
  });
}

export function knownArgs(argv: readonly string[]): string[] {
  const out: string[] = [];
  argv.forEach((a, i) => {
    if (a === "--known" && argv[i + 1]) out.push(argv[i + 1]);
  });
  return out;
}

export function stopDecision(
  input: unknown,
  rotation?: RotationHookArgs | null,
  knownNames: readonly string[] = [],
  handbackCheck: boolean = true,
): string {
  const known = new Set(knownNames);
  if (!input || typeof input !== "object") return "";
  const i = input as {
    stop_hook_active?: unknown;
    last_assistant_message?: unknown;
    session_id?: unknown;
  };
  if (i.stop_hook_active === true) return "";
  if (rotation) {
    const block = rotationBlock(i, rotation);
    if (block) return block;
  }
  const msg = i.last_assistant_message;
  if (typeof msg !== "string") return "";
  const handback = handbackCheck && looksLikeHandback(msg);
  const problems = handback
    ? checkHandback(msg, known).problems
    : bareIds(msg, new Set(), known).map(
        (id) =>
          `"${id}" is not explained. Say what it is, e.g. "${id} (what it is)".`,
      );
  if (problems.length === 0) return "";
  return JSON.stringify({
    decision: "block",
    reason: [
      handback
        ? "Den checked your hand-back and it is not ready. Fix these, then send it again:"
        : "Den checked your message to the person and it is not plain yet. Fix these, then send it again:",
      ...problems.map((p) => `- ${p}`),
    ].join("\n"),
  });
}

export async function stopHook(
  text: string,
  argv: readonly string[],
  inbox: typeof inboxBlock = inboxBlock,
): Promise<string> {
  try {
    const input = JSON.parse(text) as { stop_hook_active?: unknown };
    const out = argv.includes("--inbox-only")
      ? ""
      : stopDecision(
          input,
          parseHookArgs(argv),
          knownArgs(argv),
          !argv.includes("--no-handback"),
        );
    if (out) return out;
    const a = inboxArgs(argv);
    return a && input.stop_hook_active !== true
      ? await inbox(
          { ...a, cacheSeconds: a.cacheSeconds ?? INBOX_CACHE_SECONDS },
          { call: hookCallOf(argv) },
        )
      : "";
  } catch {
    return "";
  }
}

async function main(): Promise<void> {
  let text = "";
  for await (const chunk of process.stdin) text += String(chunk);
  const out = await stopHook(text, process.argv.slice(2));
  if (out) process.stdout.write(`${out}\n`);
}

if (process.argv[1] && /stop-hook\.[jt]s$/.test(process.argv[1]))
  main().then(
    () => process.exit(0),
    () => process.exit(0),
  );
