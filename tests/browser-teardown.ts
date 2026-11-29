import { ChildProcess } from "child_process";
import * as net from "net";
import type { Browser, BrowserContext } from "playwright";
import { stopServer } from "./child-servers.js";

type Maybe<T> = T | null | undefined;

export type SuiteServer = Maybe<
  | ChildProcess
  | net.Server
  | { stop(): unknown }
  | { close(): unknown }
  | (() => unknown)
>;

export interface BrowserSuiteParts {
  contexts?: Iterable<Maybe<BrowserContext>>;
  browsers?: Iterable<Maybe<Browser>>;
  servers?: Iterable<SuiteServer>;
  after?: () => unknown;
}

function closeNetServer(s: net.Server): Promise<void> {
  const h = s as net.Server & { closeAllConnections?: () => void };
  h.closeAllConnections?.();
  return new Promise<void>((r) => s.close(() => r()));
}

async function stopOne(s: NonNullable<SuiteServer>): Promise<void> {
  if (typeof s === "function") await s();
  else if (s instanceof ChildProcess) await stopServer(s);
  else if (s instanceof net.Server) await closeNetServer(s);
  else if ("stop" in s && typeof s.stop === "function") await s.stop();
  else if ("close" in s && typeof s.close === "function") await s.close();
}

export async function closeBrowserSuite(
  parts: BrowserSuiteParts,
): Promise<void> {
  const errors: unknown[] = [];
  const attempt = async (fn: () => unknown): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      errors.push(e);
    }
  };
  const browsers = [...(parts.browsers ?? [])].filter((b): b is Browser => !!b);
  const contexts = new Set<BrowserContext>();
  for (const c of parts.contexts ?? []) if (c) contexts.add(c);
  for (const b of browsers) for (const c of b.contexts()) contexts.add(c);
  await Promise.all(
    [...contexts].map(async (c) => {
      await c.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
      await c.close().catch(() => {});
    }),
  );
  await Promise.all(browsers.map((b) => attempt(() => b.close())));
  for (const s of parts.servers ?? []) if (s) await attempt(() => stopOne(s));
  if (parts.after) await attempt(parts.after);
  if (errors.length) throw errors[0];
}

function afterAllCalls(src: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  const re = /\bafterAll\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < src.length; i++) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")" && --depth === 0) break;
    }
    out.push({
      text: src.slice(m.index, i + 1),
      line: src.slice(0, m.index).split("\n").length,
    });
  }
  return out;
}

const code = (s: string): string =>
  s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

export function bareTeardowns(source: string): string[] {
  const src = code(source);
  const found: string[] = [];
  let helped = false;
  for (const { text, line } of afterAllCalls(src)) {
    if (/\bcloseBrowserSuite\s*\(/.test(text)) {
      helped = true;
      continue;
    }
    if (/\.(close|stop|destroy)\s*\(|\bstopServer\s*\(/.test(text))
      found.push(`line ${line}: an afterAll closes without closeBrowserSuite`);
  }
  if (
    !helped &&
    /\.(launch|connect)\s*\(|\b(launchBrowser|openBrowser)\s*\(/.test(src)
  )
    found.push("it opens a browser and no afterAll calls closeBrowserSuite");
  return found;
}
