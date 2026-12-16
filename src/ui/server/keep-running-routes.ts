import * as fs from "fs";
import * as os from "os";
import type * as http from "http";
import * as path from "path";
import { writeFileAtomic } from "../../shared/atomic-write.js";
import { handleLoginEnvRoute } from "./login-env-routes.js";
import type { ServiceMode } from "../../doctor/doctor-where.js";
import {
  machineGaps,
  type AlwaysOnGap,
} from "../../shared/agents/always-on-check.js";
import { getDistRoot } from "../../shared/paths.js";
import { handleOpTokenHere, opTokenNow } from "./op-token-routes.js";
import {
  githubTokenNow,
  handleGithubTokenHere,
} from "./github-token-routes.js";

export const secretsNow = () => ({
  op_token: opTokenNow(),
  github_token: githubTokenNow(),
});

export interface KeepRunningDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  platform: () => NodeJS.Platform;
  installed: () => ServiceMode | null;
  sudoReady: () => boolean;
  current?: () => boolean | undefined;
  save: (on: boolean | null) => void;
  install: (mode: ServiceMode) => Promise<number>;
  gaps?: () => AlwaysOnGap[];
  cli: string;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

function gapsHere(): AlwaysOnGap[] {
  return machineGaps(os.homedir(), getDistRoot());
}

function gapAnswer(on: boolean, read: () => AlwaysOnGap[] = gapsHere) {
  const found = on ? read().map(({ code, what }) => ({ code, what })) : [];
  return found.length ? { gaps: found } : {};
}

export function installRunsSudo(
  mode: ServiceMode,
  installed: ServiceMode | null,
): boolean {
  return mode === "always" || installed === "always";
}

export function handleKeepRunningRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: KeepRunningDeps,
): boolean {
  if (handleLoginEnvRoute(req, res, pathname, d)) return true;
  if (handleOpTokenHere(req, res, pathname, d)) return true;
  if (handleGithubTokenHere(req, res, pathname, d)) return true;
  if (pathname !== "/api/keep-running-after-logout" || req.method !== "POST")
    return false;
  void (async () => {
    if (d.isAgent(req))
      return d.sendJson(
        res,
        { ok: false, error: "only a person changes how Den runs" },
        403,
      );
    let body: { on?: unknown };
    try {
      body = JSON.parse(await d.readBody(req)) as { on?: unknown };
    } catch {
      return d.sendJson(res, { ok: false, error: "not JSON" }, 400);
    }
    if (typeof body.on !== "boolean")
      return d.sendJson(res, { ok: false, error: "on is true or false" }, 400);
    if (d.platform() !== "darwin")
      return d.sendJson(
        res,
        {
          ok: false,
          error: "keeping agents running after logout is for macOS (launchd)",
        },
        409,
      );
    const on = body.on;
    const mode: ServiceMode = on ? "always" : "login";
    const installed = d.installed();
    const command = `${d.cli} service install --mode ${mode}`;
    const gaps = gapAnswer(on, d.gaps);
    if (installed === null) {
      d.save(on);
      return d.sendJson(res, {
        ok: true,
        applied: false,
        mode,
        message: `Saved. Den isn't running as a service yet: ${command} applies it.`,
        ...gaps,
      });
    }
    if (installed === mode) {
      d.save(on);
      return d.sendJson(res, {
        ok: true,
        applied: false,
        mode,
        message: "Saved. Den already runs this way.",
        ...gaps,
      });
    }
    if (installRunsSudo(mode, installed) && !d.sudoReady())
      return d.sendJson(res, { ok: false, needsSudo: { command } });
    const before = d.current?.();
    d.save(on);
    let code: number;
    try {
      code = await d.install(mode);
    } catch (e) {
      d.save(before ?? null);
      return d.sendJson(res, { ok: false, error: (e as Error).message }, 500);
    }
    if (code !== 0) {
      d.save(before ?? null);
      return d.sendJson(
        res,
        {
          ok: false,
          error: `${command} did not start (exit ${code}). Nothing changed.`,
        },
        500,
      );
    }
    return d.sendJson(res, { ok: true, applied: true, mode, ...gaps });
  })().catch((e) => {
    if (!res.headersSent)
      d.sendJson(res, { ok: false, error: (e as Error).message }, 500);
  });
  return true;
}

export const KEEP_OFFER_FILE = "keep-running-offer.json";

export function noteKeepRunningOffer(
  store: Pick<
    import("../../notifications/notifications.js").NotificationStore,
    "add"
  >,
  stateDir: string,
  d: {
    installed: () => ServiceMode | null;
    keep: () => boolean | undefined;
    gaps?: () => AlwaysOnGap[];
  },
): boolean {
  if (d.installed() !== "login") return false;
  let keep: boolean | undefined;
  try {
    keep = d.keep();
  } catch {
    return false;
  }
  if (keep !== undefined) return false;
  const file = path.join(stateDir, KEEP_OFFER_FILE);
  if (fs.existsSync(file) || (d.gaps ?? gapsHere)().length) return false;
  store.add({
    kind: "decision",
    subject: "record:keep-running-offer",
    scope: "workspace/den-server",
    text: "Keep agents running after logout: Apply",
    msg: { key: "bell.m.keepOffer", vars: {} },
    link: "/settings#agents.keep_running",
  });
  try {
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    writeFileAtomic(
      file,
      JSON.stringify({ offeredAt: new Date().toISOString() }) + "\n",
      { mode: 0o600 },
    );
  } catch {
    /* empty */
  }
  return true;
}

export interface SignInTokenDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  save: (token: string) => Promise<{ ref: string; store: string }>;
  clear?: () => Promise<{ cleared: boolean; store?: string }>;
  status: () => unknown | Promise<unknown>;
  log?: (line: string) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

function configGapCode(e: unknown): string | null {
  const code = (e as { code?: unknown })?.code;
  if (code === "no_secrets_store") return "no_secrets_store";
  if (code === "not-configured") return "secrets_not_configured";
  if (code === "keyring_unavailable") return code;
  return null;
}

function gapBody(e: unknown, gap: string | null, error: string) {
  const provider = (e as { provider?: unknown })?.provider;
  return gap
    ? {
        ok: false,
        code: gap,
        error,
        ...(typeof provider === "string" ? { provider } : {}),
      }
    : { ok: false, error };
}

export function handleSignInTokenRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: SignInTokenDeps,
): boolean {
  if (pathname !== "/api/agents/signin-token") return false;
  if (req.method === "DELETE" && d.clear) {
    const clear = d.clear;
    void (async () => {
      if (d.isAgent(req))
        return d.sendJson(
          res,
          {
            ok: false,
            error: "only a person removes the agents' sign-in token",
          },
          403,
        );
      let r: { cleared: boolean; store?: string };
      try {
        r = await clear();
      } catch (e) {
        const error =
          String((e as Error)?.message ?? e).trim() ||
          "the secrets store refused it";
        const gap = configGapCode(e);
        return d.sendJson(res, gapBody(e, gap, error), gap ? 409 : 500);
      }
      if (r.cleared)
        d.log?.(`agents' sign-in token removed from ${r.store} (by a person)`);
      return d.sendJson(res, {
        ok: true,
        cleared: r.cleared,
        signin: await d.status(),
      });
    })().catch(() => {
      if (!res.headersSent)
        d.sendJson(res, { ok: false, error: "not removed" }, 500);
    });
    return true;
  }
  if (req.method !== "POST") return false;
  void (async () => {
    if (d.isAgent(req))
      return d.sendJson(
        res,
        {
          ok: false,
          error: "only a person sets the agents' sign-in token",
        },
        403,
      );
    let token: unknown;
    try {
      token = (JSON.parse(await d.readBody(req)) as { token?: unknown })?.token;
    } catch {
      return d.sendJson(res, { ok: false, error: "not JSON" }, 400);
    }
    if (typeof token !== "string")
      return d.sendJson(res, { ok: false, error: "token is a string" }, 400);
    const { tokenShapeError, withoutSecret } =
      await import("../../shared/agents/signin-token.js");
    const bad = tokenShapeError(token);
    if (bad) return d.sendJson(res, { ok: false, error: bad }, 400);
    const value = token.trim();
    let saved: { store: string };
    try {
      saved = await d.save(value);
    } catch (e) {
      const error =
        withoutSecret(String((e as Error)?.message ?? e), value) ||
        "the secrets store refused it";
      const gap = configGapCode(e);
      return d.sendJson(res, gapBody(e, gap, error), gap ? 409 : 500);
    }
    d.log?.(`agents' sign-in token saved in ${saved.store} (by a person)`);
    return d.sendJson(res, {
      ok: true,
      store: saved.store,
      signin: await d.status(),
    });
  })().catch(() => {
    if (!res.headersSent)
      d.sendJson(res, { ok: false, error: "not saved" }, 500);
  });
  return true;
}

export interface AccountsRouteDeps {
  isAgent: (req: http.IncomingMessage) => boolean;
  add: (runtime: string, name?: string) => void;
  order: (runtime: string, ids: string[]) => void;
  remove: (
    runtime: string,
    account: string,
  ) => Promise<{ label: string; store?: string }>;
  saveToken: (
    runtime: string,
    account: string,
    token: string,
  ) => Promise<{ store: string }>;
  view: () => unknown | Promise<unknown>;
  log?: (line: string) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
}

export function handleAccountsRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  d: AccountsRouteDeps,
): boolean {
  if (
    (pathname !== "/api/agents/accounts" &&
      pathname !== "/api/agents/accounts/token" &&
      pathname !== "/api/agents/accounts/order" &&
      pathname !== "/api/agents/accounts/remove") ||
    req.method !== "POST"
  )
    return false;
  void (async () => {
    if (d.isAgent(req))
      return d.sendJson(
        res,
        { ok: false, error: "only a person changes the agents' sign-in" },
        403,
      );
    let body: Record<string, unknown>;
    try {
      body = (JSON.parse(await d.readBody(req)) ?? {}) as Record<
        string,
        unknown
      >;
    } catch {
      return d.sendJson(res, { ok: false, error: "not JSON" }, 400);
    }
    const runtime = typeof body.runtime === "string" ? body.runtime : "";
    if (!runtime)
      return d.sendJson(res, { ok: false, error: "runtime is a string" }, 400);
    const bad = (error: string) => d.sendJson(res, { ok: false, error }, 400);
    const { withoutSecret, tokenShapeError } =
      await import("../../shared/agents/signin-token.js");
    let value = "";
    let removed: { label: string; store?: string } | undefined;
    try {
      if (pathname === "/api/agents/accounts") {
        if (body.name !== undefined && typeof body.name !== "string")
          return bad("name is a string");
        d.add(runtime, body.name as string | undefined);
      } else if (pathname === "/api/agents/accounts/order") {
        const order = body.order;
        if (!Array.isArray(order) || !order.every((x) => typeof x === "string"))
          return bad("order is a list of ids");
        d.order(runtime, order as string[]);
      } else if (pathname === "/api/agents/accounts/remove") {
        if (typeof body.account !== "string" || !body.account)
          return bad("`account` is a string");
        removed = await d.remove(runtime, body.account);
        d.log?.(
          `agents' sign-in for ${runtime}: ${removed.label} removed (by a person)`,
        );
      } else {
        if (typeof body.account !== "string")
          return bad("`account` is a string");
        if (typeof body.token !== "string") return bad("token is a string");
        const shape = tokenShapeError(body.token);
        if (shape) return bad(shape);
        value = body.token.trim();
        const saved = await d.saveToken(runtime, body.account, value);
        d.log?.(
          `agents' sign-in token for ${runtime} ${body.account} saved in ${saved.store} (by a person)`,
        );
      }
    } catch (e) {
      const error =
        withoutSecret(String((e as Error)?.message ?? e), value) ||
        "the secrets store refused it";
      const code = (e as { code?: unknown })?.code;
      const status =
        code === "accounts"
          ? 400
          : configGapCode(e) || code === "env_outside_den"
            ? 409
            : 500;
      const gap = configGapCode(e);
      return d.sendJson(res, gapBody(e, gap, error), status);
    }
    return d.sendJson(res, {
      ok: true,
      accounts: await d.view(),
      ...(removed
        ? {
            removed: removed.label,
            ...(removed.store ? { store: removed.store } : {}),
          }
        : {}),
    });
  })().catch(() => {
    if (!res.headersSent)
      d.sendJson(res, { ok: false, error: "not saved" }, 500);
  });
  return true;
}
