import * as path from "path";

export function runtimeArgs(m: { file: string; args: string[] }): string[] {
  const tool = path.basename(m.file);
  if (tool === "bwrap") {
    const end = m.args.indexOf("--");
    return end < 0 ? m.args : m.args.slice(end + 2);
  }
  if (tool === "sandbox-exec" && m.args[0] === "-p") return m.args.slice(3);
  return m.args;
}
