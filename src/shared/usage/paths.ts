import * as os from "os";
import * as path from "path";

export function claudeProjectsDir(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const base =
    env.CLAUDE_CONFIG_DIR || path.join(env.HOME || os.homedir(), ".claude");
  return path.join(base, "projects");
}
