import { spawn } from "child_process";
import type {
  PtyFactory,
  PtyProcess,
  PtySpawnOptions,
} from "../../../../src/sessions/pty.js";

export class ScriptedPty implements PtyProcess {
  readonly pid = process.pid;
  readonly writes: Buffer[] = [];
  readonly resizes: Array<[number, number]> = [];
  readonly signals: string[] = [];
  private dataFns: Array<(d: Buffer) => void> = [];
  private exitFns: Array<(e: { exitCode: number; signal?: number }) => void> =
    [];

  constructor(
    readonly file: string,
    readonly args: string[],
    readonly opts: PtySpawnOptions,
  ) {}

  onData(fn: (d: Buffer) => void): void {
    this.dataFns.push(fn);
  }
  onExit(fn: (e: { exitCode: number; signal?: number }) => void): void {
    this.exitFns.push(fn);
  }
  echo = false;
  write(data: Buffer): void {
    this.writes.push(Buffer.from(data));
    const shown = data.toString("utf-8").replace(/\r/g, "");
    if (this.echo && shown) this.emit(shown);
    if (this.echo && data.toString("utf-8") === "\r") this.emit("\r\n> ");
  }
  resize(cols: number, rows: number): void {
    this.resizes.push([cols, rows]);
  }
  kill(signal: string): void {
    this.signals.push(signal);
  }
  closed = 0;
  close(): void {
    this.closed++;
  }

  emit(text: string | Buffer): void {
    const buf = Buffer.isBuffer(text) ? text : Buffer.from(text);
    for (const fn of this.dataFns) fn(buf);
  }
  exit(exitCode = 0, signal?: number): void {
    for (const fn of this.exitFns) fn({ exitCode, signal });
  }
}

export function scriptedFactory(echo = false): {
  factory: PtyFactory;
  made: ScriptedPty[];
} {
  const made: ScriptedPty[] = [];
  return {
    made,
    factory: (file, args, opts) => {
      const p = new ScriptedPty(file, args, opts);
      p.echo = echo;
      made.push(p);
      return p;
    },
  };
}

export const pipePtyFactory: PtyFactory = (file, args, opts) => {
  const child = spawn(file, args, {
    cwd: opts.cwd,
    env: opts.env,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
  });
  const dataFns: Array<(d: Buffer) => void> = [];
  const exitFns: Array<(e: { exitCode: number; signal?: number }) => void> = [];
  const relay = (d: Buffer) => {
    for (const fn of dataFns) fn(d);
  };
  child.stdout.on("data", relay);
  child.stderr.on("data", relay);
  child.stdin.on("error", () => undefined);
  child.on("exit", (code, signal) => {
    const signo = signal ? 15 : undefined;
    for (const fn of exitFns) fn({ exitCode: code ?? 0, signal: signo });
  });
  return {
    pid: child.pid ?? -1,
    onData: (fn) => void dataFns.push(fn),
    onExit: (fn) => void exitFns.push(fn),
    write: (d) => void child.stdin.write(d),
    resize: () => undefined,
    kill: (signal) => {
      try {
        process.kill(-(child.pid ?? 0), signal as NodeJS.Signals);
      } catch {
        /* empty */
      }
    },
  };
};
