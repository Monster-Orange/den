import * as fs from "fs";
import * as path from "path";
import { redactSecrets } from "../secrets/redact.js";

export const WEB_LOG_KINDS: ReadonlySet<string> = new Set([
  "lifecycle",
  "warn",
  "error",
]);

export function webLogPath(stateDir: string, cli: string): string {
  return path.join(stateDir, "logs", cli, "web.log");
}

export function fdIsFile(fd = 1): boolean {
  try {
    return fs.fstatSync(fd).isFile();
  } catch {
    return false;
  }
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stdoutLine(msg: string): string {
  const plain = msg.replace(ANSI_RE, "");
  const safe = redactSecrets(plain);
  return `${safe === plain ? redactSecrets(msg) : safe}\n`;
}

export function webLogWriter(o: {
  stdoutIsFile: () => boolean;
  writeStdout: (s: string) => void;
  path: () => string;
}): (kind: string, text: string, onStdout: boolean) => void {
  const tightened = new Set<string>();
  return (kind, text, onStdout) => {
    if (!WEB_LOG_KINDS.has(kind)) return;
    try {
      const line = `${redactSecrets(text)}\n`;
      if (o.stdoutIsFile()) {
        if (!onStdout) o.writeStdout(line);
        return;
      }
      const file = o.path();
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.appendFileSync(file, line, { mode: 0o600 });
      if (!tightened.has(file)) {
        tightened.add(file);
        fs.chmodSync(file, 0o600);
      }
    } catch {
      /* empty */
    }
  };
}
