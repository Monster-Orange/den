import * as os from "os";

export function homeTilde(dir: string, home = os.homedir()): string {
  if (!home || home === "/") return dir;
  if (dir === home) return "~";
  return dir.startsWith(`${home}/`) ? `~${dir.slice(home.length)}` : dir;
}
