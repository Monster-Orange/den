import type { Browser, BrowserType, LaunchOptions, Page } from "playwright";
import {
  allowFromEnv,
  connectGuarded,
  guardBrowser,
  type ConnectGuard,
  ownPorts,
  pinLoopbackNames,
} from "@monster-orange/den/pw-guard";

export { boxOwnPort } from "@monster-orange/den/pw-guard";

export type BrowserEngine = "chromium" | "firefox" | "webkit";

async function browserType(
  engine: BrowserEngine | BrowserType,
): Promise<BrowserType> {
  if (typeof engine !== "string") return engine;
  const pw = await import("playwright");
  return pw[engine];
}

export function hostWebkitRefusal(
  engine: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): string | null {
  if (engine !== "webkit" || platform !== "darwin") return null;
  if (env.DEN_PW_WS || env.CI === "true" || env.DEN_HOST_WEBKIT === "1")
    return null;
  return (
    "A local WebKit on macOS is refused: it can take down the window " +
    "server and log every session out. Set DEN_PW_WS to the Linux " +
    "Playwright server, run it in CI, or on your own Mac set " +
    "DEN_HOST_WEBKIT=1."
  );
}

const blocks: string[] = [];
let pinned = false;

export function boxGuardBlocks(): string[] {
  return [...blocks];
}

function reportBlock(allow: string[]): (url: string) => void {
  return (url) => {
    blocks.push(url);
    console.error(
      `box guard: refused ${url} (allowed: ${allow.join(", ")}; a "host:*" ` +
        "entry covers only the ports this test process opened)",
    );
  };
}

function pinOnce(): void {
  if (pinned) return;
  pinLoopbackNames();
  pinned = true;
}

function boxGuarded(browser: Browser, env: NodeJS.ProcessEnv): Browser {
  if (!env.DEN_GATE_BOX) return browser;
  pinOnce();
  const allow = allowFromEnv(env);
  return guardBrowser(browser, allow, reportBlock(allow), ownPorts());
}

function connectGuard(env: NodeJS.ProcessEnv): ConnectGuard {
  if (env.DEN_GATE_BOX) pinOnce();
  const given = allowFromEnv(env);
  const allow = given.length ? given : ["127.0.0.1:*"];
  return { allow, onBlock: reportBlock(allow), ownPorts: ownPorts() };
}

export async function launchBrowser(
  engine: BrowserEngine | BrowserType = "chromium",
  options?: LaunchOptions,
): Promise<Browser> {
  if (process.env.DEN_GATE_BOX && !allowFromEnv(process.env).length)
    throw new Error(
      `The gate gave this run test box ${process.env.DEN_GATE_BOX} but no ` +
        "base URLs (DEN_GATE_ALLOW is empty): no browser opens. Ask with " +
        "gate run --base-url http://127.0.0.1:* (any port but 80 and 443).",
    );
  const type = await browserType(engine);
  const ws = process.env.DEN_PW_WS;
  if (!ws) {
    const refused = hostWebkitRefusal(
      type.name(),
      process.env,
      process.platform,
    );
    if (refused) throw new Error(refused);
    return boxGuarded(await type.launch(options), process.env);
  }
  try {
    return await connectGuarded(
      type,
      ws,
      { exposeNetwork: process.env.DEN_PW_EXPOSE?.trim() || "<loopback>" },
      process.env,
      undefined,
      connectGuard(process.env),
    );
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(
      `DEN_PW_WS is set (${ws}) but its Playwright server gave no ` +
        `${type.name()} browser; no local browser is started instead. ${why}`,
    );
  }
}

export async function openBrowser(
  engine: BrowserEngine | BrowserType = "chromium",
  options?: LaunchOptions,
): Promise<Browser | null> {
  try {
    return await launchBrowser(engine, options);
  } catch (err) {
    if (process.env.DEN_SKIP_BROWSER_TESTS === "1") return null;
    throw err;
  }
}

export function browserWaitMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.DEN_BROWSER_WAIT_MS);
  return Number.isFinite(n) && n > 0 ? n : 20_000;
}

export function pageIsMac(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const nav = navigator as Navigator & {
      userAgentData?: { platform?: string };
    };
    return /mac|iphone|ipad/i.test(
      nav.userAgentData?.platform || nav.platform || "",
    );
  });
}

export function directBrowserOpens(source: string): string[] {
  if (!/["']playwright["']/.test(source)) return [];
  const out: string[] = [];
  source.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (/\.launch(PersistentContext|Server)?\s*\(/.test(line))
      out.push(`line ${i + 1}: launches a browser without launchBrowser`);
    else if (/exposeNetwork/.test(line))
      out.push(`line ${i + 1}: connects to DEN_PW_WS without launchBrowser`);
  });
  return out;
}

export function localBrowserAssumptions(source: string): string[] {
  const out: string[] = [];
  source.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    if (/process\.platform/.test(line))
      out.push(`line ${i + 1}: the runner's OS, not the browser's`);
    for (const m of line.matchAll(/MAP\s+([^\s,`'"]+)/g))
      if (!/\.localhost$|^\$\{/.test(m[1]))
        out.push(`line ${i + 1}: maps ${m[1]} by a launch argument`);
    if (/\.path\(\)/.test(line) && /download|\bdl\b/i.test(line))
      out.push(`line ${i + 1}: a download's local path`);
  });
  return out;
}
