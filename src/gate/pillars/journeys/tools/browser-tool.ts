
import { chromium } from "@playwright/test";
import type { SDKCustomTool, SDKJsonValue } from "@cursor/sdk";
import { rewriteWebApiUrl, type JourneysWebApiConfig } from "../app-config.js";
import { RunLedger, sanitizePath, type HttpMethod } from "./ledger.js";
import type { SnapshotStore } from "./snapshot-store.js";

import { product } from "../../../../shared/product.js";
export const BROWSER_TOOL_NAMES = [
  "browser_navigate",
  "browser_snapshot",
  "browser_click",
  "browser_type",
  "browser_select",
  "browser_wait",
] as const;
export type BrowserToolName = (typeof BROWSER_TOOL_NAMES)[number];

export const WAIT_CAP_MS = 10_000;

const MAX_SNAPSHOT_ELEMENTS = 100;

export const INTERCEPTION_BODY_TIMEOUT_MS = 5_000;

export const INTERCEPTION_DRAIN_TIMEOUT_MS = 10_000;

export const INTERCEPTION_MAX_BODY_BYTES = 1_048_576;

const TIMED_OUT: unique symbol = Symbol("timed-out");

const MUTATING_METHODS: ReadonlySet<string> = new Set([
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);


export interface LocatorLike {
  click(): Promise<void>;
  fill(text: string): Promise<void>;
  press(key: string): Promise<void>;
  selectOption(value: string): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
}

export interface DownloadLike {
  cancel(): Promise<void>;
}

export interface PageLike {
  url(): string;
  title(): Promise<string>;
  goto(url: string, options?: { waitUntil?: string }): Promise<unknown>;
  goBack(): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  screenshot(options: { path: string }): Promise<unknown>;
  locator(selector: string): LocatorLike;
  waitForLoadState(state?: string): Promise<void>;
  waitForTimeout(milliseconds: number): Promise<void>;
  on(event: "download", handler: (download: DownloadLike) => unknown): unknown;
  close(): Promise<void>;
}

export interface ResponseLike {
  url(): string;
  status(): number;
  request(): { method(): string };
  headers(): Record<string, string>;
  json(): Promise<unknown>;
}

export interface ContextLike {
  newPage(): Promise<PageLike>;
  on(event: "page", handler: (page: PageLike) => unknown): unknown;
  on(event: "response", handler: (response: ResponseLike) => unknown): unknown;
  close(): Promise<void>;
}

export interface BrowserLike {
  newContext(options?: {
    storageState?: string;
    acceptDownloads?: boolean;
  }): Promise<ContextLike>;
  close(): Promise<void>;
}

export interface BrowserLauncher {
  launch(options?: { headless?: boolean }): Promise<BrowserLike>;
}


export interface PolicyReport {
  kind: "external-navigation-blocked" | "popup-closed" | "download-denied";
  detail: string;
  ts: string;
}


export interface BrowserToolsetEnv {
  baseUrls: {
    web: string;
    api: string;
    services: Record<string, string>;
  };
}

export interface BrowserToolsetTimeouts {
  bodyMs?: number;
  drainMs?: number;
}

export interface BrowserToolsetOptions {
  env: BrowserToolsetEnv;
  authFilePath: string;
  snapshotStore: SnapshotStore;
  ledger: RunLedger;
  launcher?: BrowserLauncher;
  timeouts?: BrowserToolsetTimeouts;
  webApi?: JourneysWebApiConfig;
}

export interface BrowserToolset {
  tools: Record<BrowserToolName, SDKCustomTool>;
  start(): Promise<void>;
  drain(): Promise<void>;
  dispose(): Promise<void>;
  readonly policyReports: readonly PolicyReport[];
}

export type BrowserToolErrorCode =
  | "INVALID_ARGS"
  | "UNKNOWN_REF"
  | "EXTERNAL_NAVIGATION_BLOCKED"
  | "ACTION_FAILED";

interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

interface PageElementSummary {
  ref: string;
  role: string;
  name: string;
}


const SNAPSHOT_SCRIPT = `(() => {
  const selector = 'a[href], button, input, select, textarea, ' +
    '[role="button"], [role="link"], [role="tab"], [role="menuitem"], ' +
    '[contenteditable="true"]';
  const nodes = Array.from(document.querySelectorAll(selector));
  const visible = nodes.filter((el) =>
    !el.disabled && el.getClientRects().length > 0);
  return visible.slice(0, ${MAX_SNAPSHOT_ELEMENTS}).map((el, i) => {
    const ref = "e" + (i + 1);
    el.setAttribute("data-${product().cli}-ref", ref);
    const name = (el.getAttribute("aria-label") || el.textContent ||
      el.getAttribute("placeholder") || el.getAttribute("name") || "")
      .trim().slice(0, 80);
    const role = el.getAttribute("role") || el.tagName.toLowerCase();
    return { ref, role, name };
  });
})()`;

const SENSITIVITY_SCRIPT = `((el) => ({
  type: (el.getAttribute("type") || "").toLowerCase(),
  autocomplete: (el.getAttribute("autocomplete") || "").toLowerCase(),
}))`;

function isSensitiveInput(meta: {
  type: string;
  autocomplete: string;
}): boolean {
  if (meta.type === "password") return true;
  return /password|one-time-code|otp/.test(meta.autocomplete);
}

function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}

function errorResult(code: BrowserToolErrorCode, message: string): ToolResult {
  return {
    content: [{ type: "text", text: `ERROR ${code}: ${message}` }],
    isError: true,
  };
}

export function buildBrowserToolset(
  options: BrowserToolsetOptions,
): BrowserToolset {
  const { env, authFilePath, snapshotStore, ledger, webApi } = options;
  const launcher: BrowserLauncher =
    options.launcher ?? (chromium as unknown as BrowserLauncher);

  const webOrigin = new URL(env.baseUrls.web).origin;
  const apiOrigins = new Set(
    [env.baseUrls.api, ...Object.values(env.baseUrls.services)].map(
      (base) => new URL(base).origin,
    ),
  );

  const policyReports: PolicyReport[] = [];
  let browser: BrowserLike | undefined;
  let context: ContextLike | undefined;
  let page: PageLike | undefined;
  let knownRefs = new Set<string>();

  function report(kind: PolicyReport["kind"], detail: string): void {
    policyReports.push({ kind, detail, ts: new Date().toISOString() });
  }

  const pendingInterceptions = new Set<Promise<void>>();

  const bodyTimeoutMs =
    options.timeouts?.bodyMs ?? INTERCEPTION_BODY_TIMEOUT_MS;
  const drainTimeoutMs =
    options.timeouts?.drainMs ?? INTERCEPTION_DRAIN_TIMEOUT_MS;

  async function readBodyBounded(
    response: ResponseLike,
    method: string,
  ): Promise<unknown> {
    const headers = response.headers();
    const contentType = (headers["content-type"] ?? "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return undefined;
    }
    const contentLength = Number(headers["content-length"] ?? Number.NaN);
    if (
      Number.isFinite(contentLength) &&
      contentLength > INTERCEPTION_MAX_BODY_BYTES
    ) {
      return undefined;
    }

    const read = response.json().catch(() => undefined);
    let timer: NodeJS.Timeout | undefined;
    const cap = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), bodyTimeoutMs);
    });
    try {
      const result = await Promise.race([read, cap]);
      if (result === TIMED_OUT) {
        ledger.recordInterceptionError(
          `interception body read timed out after ${bodyTimeoutMs}ms: ` +
            `${method} ${sanitizePath(response.url())} — recorded without a body`,
        );
        return undefined;
      }
      return result;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async function onResponse(response: ResponseLike): Promise<void> {
    try {
      const method = response.request().method().toUpperCase();
      if (!MUTATING_METHODS.has(method)) return;
      const url = new URL(response.url());
      const onApiOrigin = apiOrigins.has(url.origin);
      const onWebApiPath =
        webApi !== undefined &&
        url.origin === webOrigin &&
        url.pathname.startsWith(webApi.prefix);
      if (!onApiOrigin && !onWebApiPath) return;

      if (
        onWebApiPath &&
        (webApi.ignore ?? []).some((prefix) => url.pathname.startsWith(prefix))
      ) {
        return;
      }

      const pathOrUrl = onWebApiPath
        ? rewriteWebApiUrl(response.url(), webApi)
        : response.url();

      const body = await readBodyBounded(response, method);
      ledger.record(
        {
          method: method as HttpMethod,
          pathOrUrl,
          status: response.status(),
          body,
        },
        "browser",
      );
    } catch (error) {
      ledger.recordInterceptionError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  function trackInterception(response: ResponseLike): Promise<void> {
    const pending = onResponse(response).finally(() => {
      pendingInterceptions.delete(pending);
    });
    pendingInterceptions.add(pending);
    return pending;
  }

  async function drain(): Promise<void> {
    if (pendingInterceptions.size === 0) return;
    const settleAll = (async () => {
      while (pendingInterceptions.size > 0) {
        await Promise.all([...pendingInterceptions]);
      }
    })();
    let timer: NodeJS.Timeout | undefined;
    const cap = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), drainTimeoutMs);
    });
    try {
      const result = await Promise.race([settleAll, cap]);
      if (result === TIMED_OUT) {
        ledger.recordInterceptionError(
          `interception drain timed out after ${drainTimeoutMs}ms — late ` +
            "network records may be missing from the ledger",
        );
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  async function ensureStarted(): Promise<void> {
    if (page) return;
    browser = await launcher.launch({ headless: true });
    context = await browser.newContext({
      storageState: authFilePath,
      acceptDownloads: false,
    });
    context.on("response", (response: ResponseLike) =>
      trackInterception(response),
    );

    page = await context.newPage();
    page.on("download", async (download: DownloadLike) => {
      try {
        await download.cancel();
      } catch {
        /* empty */
      }
      report("download-denied", "download attempt cancelled");
    });

    context.on("page", async (extra: PageLike) => {
      try {
        await extra.close();
      } catch {
        /* empty */
      }
      report("popup-closed", "new page/popup closed by policy");
    });

    await page.goto(new URL(env.baseUrls.web).toString(), {
      waitUntil: "domcontentloaded",
    });
  }

  function requirePage(): PageLike {
    if (!page) throw new Error("browser toolset not started");
    return page;
  }

  async function buildSummary(): Promise<string> {
    const current = requirePage();
    const elements = (await current.evaluate(
      SNAPSHOT_SCRIPT,
    )) as PageElementSummary[];
    knownRefs = new Set(elements.map((element) => element.ref));
    const title = await current.title();
    const lines = [
      `URL: ${current.url()}`,
      `Title: ${title}`,
      "Interactable elements:",
      ...elements.map(
        (element) => `  [${element.ref}] ${element.role} "${element.name}"`,
      ),
    ];
    return lines.join("\n");
  }

  async function buildCompactSummary(): Promise<string> {
    const current = requirePage();
    const title = await current.title();
    return [
      `URL: ${current.url()}`,
      `Title: ${title}`,
      "(page changed — call browser_snapshot for fresh element refs)",
    ].join("\n");
  }

  async function captureSnapshot(
    action: string,
    flags: { failure?: boolean; masked?: boolean; suppress?: boolean } = {},
  ): Promise<void> {
    const current = requirePage();
    try {
      await snapshotStore.persist({
        action,
        url: current.url(),
        capture: (filePath) =>
          current.screenshot({ path: filePath }).then(() => undefined),
        ...flags,
      });
    } catch {
      /* empty */
    }
  }

  async function performAction(
    action: string,
    act: () => Promise<void>,
    flags: {
      masked?: boolean;
      resultPrefix?: string;
      full?: boolean;
    } = {},
  ): Promise<ToolResult> {
    await ensureStarted();
    const current = requirePage();

    try {
      await act();
    } catch (error) {
      await captureSnapshot(action, {
        failure: true,
        masked: flags.masked,
        suppress: flags.masked,
      });
      if (flags.masked) {
        return errorResult(
          "ACTION_FAILED",
          `${action} failed on a sensitive input; error details suppressed ` +
            "to avoid leaking the typed value.",
        );
      }
      const message = error instanceof Error ? error.message : String(error);
      return errorResult("ACTION_FAILED", `${action} failed: ${message}`);
    }

    const landedOrigin = new URL(current.url()).origin;
    if (landedOrigin !== webOrigin) {
      report("external-navigation-blocked", landedOrigin);
      try {
        await current.goBack();
      } catch {
        /* empty */
      }
      await captureSnapshot(action, {
        failure: true,
        masked: flags.masked,
        suppress: flags.masked,
      });
      return errorResult(
        "EXTERNAL_NAVIGATION_BLOCKED",
        `Action navigated to external origin ${landedOrigin}; navigation ` +
          "was reverted. Journeys may only travel the app under test.",
      );
    }

    await captureSnapshot(action, {
      masked: flags.masked,
      suppress: flags.masked,
    });

    const summary = flags.full
      ? await buildSummary()
      : await buildCompactSummary();
    return textResult(
      flags.resultPrefix ? `${flags.resultPrefix}\n${summary}` : summary,
    );
  }

  function refFromArgs(
    args: Record<string, SDKJsonValue>,
  ): string | ToolResult {
    const ref = typeof args.ref === "string" ? args.ref : "";
    if (ref.length === 0) {
      return errorResult("INVALID_ARGS", "ref is required.");
    }
    if (!knownRefs.has(ref)) {
      return errorResult(
        "UNKNOWN_REF",
        `Ref "${ref}" was not issued by the latest snapshot. Take a fresh ` +
          "browser_snapshot and use its refs.",
      );
    }
    return ref;
  }

  function locatorFor(ref: string): LocatorLike {
    return requirePage().locator(`[data-${product().cli}-ref="${ref}"]`);
  }

  const refProperty = {
    ref: {
      type: "string",
      description: "Element ref from the latest page snapshot (e.g. e3)",
    },
  } as const;

  const tools: Record<BrowserToolName, SDKCustomTool> = {
    browser_navigate: {
      description:
        "Navigate the browser to a path or URL on the app under test. " +
        "Only the app's own origin is reachable.",
      inputSchema: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "Path (e.g. /settings) or absolute app URL",
          },
        },
        required: ["url"],
        additionalProperties: false,
      },
      execute: async (args: Record<string, SDKJsonValue>) => {
        const raw = typeof args.url === "string" ? args.url : "";
        if (raw.length === 0) {
          return errorResult("INVALID_ARGS", "url is required.");
        }
        let target: URL;
        try {
          target = new URL(raw, env.baseUrls.web);
        } catch {
          return errorResult("INVALID_ARGS", `Malformed URL: ${raw}`);
        }
        if (target.origin !== webOrigin) {
          report("external-navigation-blocked", target.origin);
          return errorResult(
            "EXTERNAL_NAVIGATION_BLOCKED",
            `Origin ${target.origin} is outside the app under test ` +
              `(${webOrigin}); navigation refused.`,
          );
        }
        return performAction(
          "navigate",
          async () => {
            await requirePage().goto(target.toString(), {
              waitUntil: "domcontentloaded",
            });
          },
          { full: true },
        );
      },
    },

    browser_snapshot: {
      description:
        "Take a fresh text snapshot of the current page: URL, title, and " +
        "interactable elements with refs for use in other browser tools.",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: async () => {
        return performAction("snapshot", async () => undefined, {
          full: true,
        });
      },
    },

    browser_click: {
      description: "Click an element identified by its snapshot ref.",
      inputSchema: {
        type: "object",
        properties: { ...refProperty },
        required: ["ref"],
        additionalProperties: false,
      },
      execute: async (args: Record<string, SDKJsonValue>) => {
        await ensureStarted();
        const ref = refFromArgs(args);
        if (typeof ref !== "string") return ref;
        return performAction("click", () => locatorFor(ref).click());
      },
    },

    browser_type: {
      description:
        "Type text into an input identified by its snapshot ref. Values " +
        "typed into password/OTP fields are masked in results.",
      inputSchema: {
        type: "object",
        properties: {
          ...refProperty,
          text: { type: "string", description: "Text to type" },
          submit: {
            type: "boolean",
            description: "Press Enter after typing",
          },
        },
        required: ["ref", "text"],
        additionalProperties: false,
      },
      execute: async (args: Record<string, SDKJsonValue>) => {
        await ensureStarted();
        const ref = refFromArgs(args);
        if (typeof ref !== "string") return ref;
        const value = typeof args.text === "string" ? args.text : "";
        const locator = locatorFor(ref);

        let sensitive = false;
        try {
          const meta = (await locator.evaluate(SENSITIVITY_SCRIPT)) as {
            type?: string;
            autocomplete?: string;
          };
          sensitive = isSensitiveInput({
            type: (meta.type ?? "").toLowerCase(),
            autocomplete: (meta.autocomplete ?? "").toLowerCase(),
          });
        } catch {
          sensitive = true;
        }

        return performAction(
          "type",
          async () => {
            await locator.fill(value);
            if (args.submit === true) {
              await locator.press("Enter");
            }
          },
          {
            masked: sensitive,
            resultPrefix: sensitive
              ? `Typed [MASKED] into [${ref}]`
              : `Typed ${JSON.stringify(value)} into [${ref}]`,
          },
        );
      },
    },

    browser_select: {
      description:
        "Select an option (by value or label) in a select element " +
        "identified by its snapshot ref.",
      inputSchema: {
        type: "object",
        properties: {
          ...refProperty,
          value: { type: "string", description: "Option value or label" },
        },
        required: ["ref", "value"],
        additionalProperties: false,
      },
      execute: async (args: Record<string, SDKJsonValue>) => {
        await ensureStarted();
        const ref = refFromArgs(args);
        if (typeof ref !== "string") return ref;
        const value = typeof args.value === "string" ? args.value : "";
        return performAction("select", async () => {
          await locatorFor(ref).selectOption(value);
        });
      },
    },

    browser_wait: {
      description:
        "Wait for the page to settle (default: load state) or for an " +
        `explicit duration (capped at ${WAIT_CAP_MS} ms).`,
      inputSchema: {
        type: "object",
        properties: {
          milliseconds: {
            type: "number",
            description: `Explicit wait in ms (capped at ${WAIT_CAP_MS})`,
          },
        },
        additionalProperties: false,
      },
      execute: async (args: Record<string, SDKJsonValue>) => {
        return performAction("wait", async () => {
          const current = requirePage();
          if (typeof args.milliseconds === "number") {
            await current.waitForTimeout(
              Math.min(Math.max(args.milliseconds, 0), WAIT_CAP_MS),
            );
          } else {
            await current.waitForLoadState("load");
          }
        });
      },
    },
  };

  return {
    tools,
    start: ensureStarted,
    drain,
    dispose: async () => {
      const closingPage = page;
      const closingContext = context;
      const closingBrowser = browser;
      page = undefined;
      context = undefined;
      browser = undefined;
      try {
        await closingPage?.close();
      } catch {
        /* empty */
      }
      try {
        await closingContext?.close();
      } catch {
        /* empty */
      }
      try {
        await closingBrowser?.close();
      } catch {
        /* empty */
      }
    },
    get policyReports(): readonly PolicyReport[] {
      return policyReports;
    },
  };
}
