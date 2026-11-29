import {
  dueFor,
  noteCompaction,
  notePendingCompaction,
  readHandoff,
  readRotation,
  rotationInstruction,
} from "../rotation.js";

export interface RotationHookArgs {
  files: string;
  after: number;
}

export function parseHookArgs(
  argv: readonly string[],
): RotationHookArgs | null {
  const at = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const files = at("--files");
  const after = Number(at("--after") ?? "");
  if (!files || !Number.isInteger(after) || after < 0) return null;
  return { files, after };
}

export function rotationHookOutput(
  input: unknown,
  args: RotationHookArgs,
  now: Date = new Date(),
): string {
  if (!input || typeof input !== "object") return "";
  const stored = readRotation(args.files);
  if (stored && stored.after !== args.after)
    args = { ...args, after: stored.after };
  const i = input as Record<string, unknown>;
  const event = i.hook_event_name;
  const conversation =
    typeof i.session_id === "string" && i.session_id ? i.session_id : undefined;
  if (event === "PreCompact" || (event === undefined && "trigger" in i)) {
    const prev = readRotation(args.files);
    notePendingCompaction(args.files, conversation, i.trigger, args.after);
    const counted =
      prev &&
      (!conversation ||
        !prev.conversation ||
        prev.conversation === conversation)
        ? prev
        : null;
    const next = (counted?.compactions ?? 0) + 1;
    const due =
      dueFor(counted, conversation) ??
      (args.after > 0 && next >= args.after ? "compactions" : undefined);
    if (!due) return "";
    return [
      "Keep this instruction, word for word, at the top of the summary:",
      rotationInstruction(
        args.files,
        due,
        Math.max(next, counted?.compactions ?? 0),
      ),
    ].join("\n");
  }
  if (event === "SessionStart" || (event === undefined && "source" in i)) {
    if (i.source !== "compact" && i.source !== "resume") return "";
    const s =
      i.source === "compact"
        ? noteCompaction(args.files, i, args.after, now)
        : readRotation(args.files);
    const due = dueFor(s, conversation);
    if (!due || readHandoff(args.files).status === "ok") return "";
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: rotationInstruction(args.files, due, s!.compactions),
      },
    });
  }
  return "";
}

async function main(): Promise<void> {
  const args = parseHookArgs(process.argv.slice(2));
  let text = "";
  for await (const chunk of process.stdin) text += String(chunk);
  if (!args) return;
  let out = "";
  try {
    out = rotationHookOutput(JSON.parse(text), args);
  } catch {
    out = "";
  }
  if (out) process.stdout.write(`${out}\n`);
}

if (process.argv[1] && /rotation-hook\.[jt]s$/.test(process.argv[1]))
  main().then(
    () => process.exit(0),
    () => process.exit(0),
  );
