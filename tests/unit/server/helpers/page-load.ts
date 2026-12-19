import type { ChildProcess } from "child_process";

const BROKE =
  /requestfailed \S+\.(js|css)(\?\S*)? WebKit encountered an internal error$/;

export class PageNotLoaded extends Error {
  override name = "PageNotLoaded";
}

export class ServerGone extends Error {
  override name = "ServerGone";
}

export function browserLoadFailed(trace: string[]): boolean {
  return trace.some((line) => BROKE.test(line));
}

export async function serverAnswers(
  server: Pick<ChildProcess, "exitCode" | "signalCode"> | undefined,
  url: string,
): Promise<boolean> {
  if (!server || server.exitCode !== null || server.signalCode !== null)
    return false;
  return fetch(url, { signal: AbortSignal.timeout(5_000) }).then(
    () => true,
    () => false,
  );
}

export async function retryUnloaded<T>(
  what: string,
  attempt: () => Promise<T>,
  alive: () => Promise<boolean>,
  say: (line: string) => void = console.warn,
): Promise<T> {
  try {
    return await attempt();
  } catch (err) {
    if (!(err instanceof PageNotLoaded)) throw err;
    if (!(await alive()))
      throw Object.assign(
        new ServerGone(
          `Den's server is not answering; ${what} is not loaded again\n${err.message}`,
        ),
        { cause: err },
      );
    say(
      `the browser failed to load ${what}; loading it once more (issue 2273)\n${err.message}`,
    );
    return attempt();
  }
}
