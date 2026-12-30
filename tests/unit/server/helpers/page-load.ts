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

const INTERNAL = /requestfailed (\S+) WebKit encountered an internal error$/;

function pathOf(url: string): string {
  const u = new URL(url);
  return u.pathname + u.search;
}

function isPage(path: string): boolean {
  const name = path.split("?")[0]!;
  return !name.startsWith("/api/") && !/\.[^/]*$/.test(name);
}

export function reloadable(trace: string[], requests: string[]): boolean {
  const failed = trace.flatMap((line) => {
    const m = INTERNAL.exec(line);
    return m ? [pathOf(m[1]!)] : [];
  });
  if (!browserLoadFailed(trace) && !failed.some(isPage)) return false;
  return failed.every((path) =>
    requests.every((r) => !r.endsWith(` ${path}`) || r === `200 ${path}`),
  );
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

interface Failing {
  url(): string;
  failure(): { errorText: string } | null;
}

export interface Watchable {
  on?(event: "requestfailed", listener: (r: Failing) => void): unknown;
  off?(event: "requestfailed", listener: (r: Failing) => void): unknown;
}

export function openLoaded<T>(
  page: Watchable,
  base: string,
  what: string,
  open: () => Promise<T>,
): Promise<T> {
  return retryUnloaded(
    what,
    async () => {
      const trace: string[] = [];
      const note = (r: Failing) =>
        trace.push(`requestfailed ${r.url()} ${r.failure()?.errorText ?? ""}`);
      page.on?.("requestfailed", note);
      try {
        const opened = await open();
        if (browserLoadFailed(trace)) throw new PageNotLoaded(trace.join("\n"));
        return opened;
      } catch (err) {
        if (err instanceof PageNotLoaded || !browserLoadFailed(trace))
          throw err;
        throw new PageNotLoaded(
          `${(err as Error).message}\n${trace.join("\n")}`,
        );
      } finally {
        page.off?.("requestfailed", note);
      }
    },
    () =>
      serverAnswers(
        { exitCode: null, signalCode: null },
        new URL("/login", base).href,
      ),
  );
}
