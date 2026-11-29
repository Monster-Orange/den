
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { openLogNoFollow, rotateIfOversized } from "./log-rotation.js";
import { getStateDir } from "../paths.js";

import { product } from "../product.js";

export function getServiceLogPath(repoName: string, subsystem: string): string {
  const dir = path.join(getServiceLogRoot(), repoName);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, `${subsystem}.log`);
}

export function getServiceLogRoot(): string {
  return path.join(getStateDir(), "logs");
}


function stripAnsi(data: Buffer, onLine: (line: string) => void): void {
  // eslint-disable-next-line no-control-regex
  const text = data.toString().replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "");
  for (const line of text.split("\n")) {
    const visible = line.split("\r").filter(Boolean).pop() ?? "";
    if (visible.trim()) onLine(visible);
  }
}


export function spawnDaemon(
  command: string,
  env: NodeJS.ProcessEnv,
  logPath: string,
  onLine: (line: string) => void,
  onClose: (exitCode: number) => void,
  cwd?: string,
  onServiceExit?: (exitCode: number) => void,
  onSpawn?: (pid: number) => void,
): ReturnType<typeof spawn> {
  fs.mkdirSync(path.dirname(logPath), { recursive: true, mode: 0o700 });

  rotateIfOversized(logPath);

  const logFd = openLogNoFollow(logPath);
  const ts = new Date().toISOString();
  fs.writeSync(logFd, `\n\n─── ${product().cli} start ${ts} ───\n`);
  const startOffset = fs.fstatSync(logFd).size;

  const svcProc = spawn(command, [], {
    env,
    cwd,
    shell: true,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });
  if (onServiceExit) {
    svcProc.on("exit", (code) => onServiceExit(code ?? 0));
  }
  svcProc.on("error", (err) => {
    onLine(`Error: ${err.message}`);
    onServiceExit?.(1);
  });
  if (onSpawn && svcProc.pid) onSpawn(svcProc.pid);
  svcProc.unref();
  fs.closeSync(logFd);

  const tailProc = spawn("tail", ["-F", "-c", `+${startOffset + 1}`, logPath], {
    stdio: ["ignore", "pipe", "ignore"],
  });

  tailProc.stdout?.on("data", (data: Buffer) => stripAnsi(data, onLine));
  tailProc.on("close", () => onClose(0));
  tailProc.on("error", () => onClose(0));

  return tailProc;
}


export function spawnStreaming(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  onLine: (line: string) => void,
  onClose: (exitCode: number, signal?: NodeJS.Signals | null) => void,
  cwd?: string,
  detached?: boolean,
  logPath?: string,
  onServiceExit?: (exitCode: number) => void,
  onSpawn?: (pid: number) => void,
): ReturnType<typeof spawn> {
  if (detached && logPath) {
    return spawnDaemon(
      command,
      env,
      logPath,
      onLine,
      onClose,
      cwd,
      onServiceExit,
      onSpawn,
    );
  }

  const proc = spawn(command, args, {
    env,
    cwd,
    shell: args.length === 0,
    detached: detached ?? false,
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout?.on("data", (data: Buffer) => stripAnsi(data, onLine));
  proc.stderr?.on("data", (data: Buffer) => stripAnsi(data, onLine));

  proc.on("close", (code, signal) => onClose(code ?? 1, signal));
  proc.on("error", (err) => {
    onLine(`Error: ${err.message}`);
    onClose(1);
  });

  if (detached) proc.unref();

  return proc;
}


export function spawnInteractive(
  command: string,
  env: NodeJS.ProcessEnv,
  onClose: (exitCode: number) => void,
  cwd?: string,
): ReturnType<typeof spawn> {
  const proc = spawn(command, [], {
    env,
    cwd,
    shell: true,
    stdio: "inherit",
  });

  proc.on("close", (code) => onClose(code ?? 1));
  proc.on("error", (err) => {
    void err;
    onClose(1);
  });

  return proc;
}
