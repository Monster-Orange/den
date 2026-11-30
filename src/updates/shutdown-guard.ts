
const DEFAULT_DEADLINE_MS = 10_000;

let lost = false;
let started = false;

export function isLostOutputError(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "EPIPE" || code === "ERR_STREAM_DESTROYED";
}

export function outputLost(): boolean {
  return lost;
}

export function guardStdio(onLost: () => void): void {
  for (const s of [process.stdout, process.stderr]) {
    s.on("error", (e: unknown) => {
      if (!isLostOutputError(e) || lost) return;
      lost = true;
      onLost();
    });
  }
}

export function shutdownDeadlineMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const n = Number(env.DEN_SHUTDOWN_DEADLINE_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DEADLINE_MS;
}

function say(msg: string): void {
  if (lost) return;
  try {
    process.stderr.write(msg + "\n");
  } catch {
    /* empty */
  }
}

export function requestShutdown(
  signal: string,
  run: (signal: string) => void,
  opts: { interactive: boolean; deadlineMs?: number },
): void {
  if (started) {
    say(`[server] ${signal} again: exiting now.`);
    process.exit(1);
  }
  started = true;
  if (!opts.interactive) {
    const ms = opts.deadlineMs ?? shutdownDeadlineMs();
    setTimeout(() => {
      say(
        `[server] ${signal}: the shutdown did not finish within ${ms} ms; exiting.`,
      );
      process.exit(1);
    }, ms).unref();
  }
  run(signal);
}
