import * as fs from "fs";
import { writeFileAtomic } from "./atomic-write.js";
import { stableNode, versionedNode } from "./stable-node.js";

const FIRST_ARG =
  /(<key>ProgramArguments<\/key>\s*<array>\s*<string>)([^<]+)(<\/string>)/;

export function rewriteLoginItemNode(
  plist: string,
  exists: (p: string) => boolean = fs.existsSync,
): { from: string; to: string } | null {
  let text: string;
  try {
    text = fs.readFileSync(plist, "utf8");
  } catch {
    return null;
  }
  const m = FIRST_ARG.exec(text);
  if (!m) return null;
  const from = m[2]!.trim();
  if (exists(from) && !versionedNode(from)) return null;
  const to = stableNode(from, exists);
  if (to === from) return null;
  try {
    writeFileAtomic(plist, text.replace(FIRST_ARG, `$1${to}$3`), {
      mode: 0o644,
    });
  } catch {
    return null;
  }
  return { from, to };
}

export async function reloadLoginItem(o: {
  label: string;
  plist: string;
  domain: string;
  run: (argv: string[]) => Promise<number>;
}): Promise<void> {
  await o.run(["launchctl", "bootout", `${o.domain}/${o.label}`]);
  await o.run(["launchctl", "bootstrap", o.domain, o.plist]);
}
