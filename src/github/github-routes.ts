import type * as http from "http";
import { githubPrincipal } from "./github-device.js";
import {
  clearWebOwner,
  readWebOwner,
  syncWebOwnerName,
  writeWebOwner,
} from "../shared/web/web-owner.js";
import type {
  Decide,
  Decision,
  DeviceFlows,
  FlowView,
} from "../ui/server/device-flows.js";
import { browserTagFor } from "../ui/server/device-flows.js";

export interface ClaimRules {
  ownerGithub?: string;
  allowedGithubOrg?: string;
  allowedGithubOrgFile?: string;
}

const sameLogin = (a: string, b: string | undefined) =>
  !!b && a.toLowerCase() === b.toLowerCase();

export function unclaimedSigninReason(
  login: string | null,
  r: ClaimRules,
): string {
  const who = login ? `@${login}` : "This account";
  if (r.allowedGithubOrg)
    return (
      `${who} can't claim this Den from here: it has no owner yet. ` +
      `A member of the ${r.allowedGithubOrg} GitHub org claims it on the computer it runs on: ` +
      `open this page there and choose This is my computer.` +
      (r.ownerGithub
        ? ` From another computer, only @${r.ownerGithub} (web.owner_github) can.`
        : "")
    );
  if (r.ownerGithub)
    return `${who} isn't the account this Den was started by (@${r.ownerGithub}, web.owner_github). Sign in as @${r.ownerGithub}.`;
  return noRuleMessage(r);
}

export function noRuleMessage(r: ClaimRules): string {
  return (
    "This Den has no owner yet, and nothing says who may claim it. " +
    `Set web.allowed_github_org (your GitHub org) in ${r.allowedGithubOrgFile ?? "the distribution config"}, ` +
    "or web.owner_github (your GitHub login) in config/local/user.yml on the computer it runs on."
  );
}

export interface GithubRouteDeps {
  flows: DeviceFlows;
  clientId: () => string;
  client?: (req: http.IncomingMessage) => string | undefined;
  https?: (req: http.IncomingMessage) => boolean;
  tokensExpire?: () => boolean;
  cli: string;
  sendJson: (res: http.ServerResponse, body: unknown, status?: number) => void;
  readBody: (req: http.IncomingMessage) => Promise<string>;
  signIn: (
    req: http.IncomingMessage,
    via: "github" | "link",
    login?: string,
    name?: string,
  ) => { cookie: string; approveKey: string };
  edgeRoutes: () => { host: string; url: string }[];
  mintLink: (origin: string) => { url: string; expiresAt: number } | null;
  log: (line: string) => void;
  stateDir: () => string;
  claimRules?: () => ClaimRules;
  spendAttest?: (req: http.IncomingMessage, code: string) => boolean;
}

const SIGNIN_PATH = /^\/api\/github\/signin\/([A-Za-z0-9_-]{16,64})$/;
const LINK_PATH = /^\/api\/web\/owner\/link\/([A-Za-z0-9_-]{16,64})$/;

export function decideFlow(
  stateDir: () => string,
  log: (line: string) => void,
  rules: () => ClaimRules = () => ({}),
): Decide {
  const claim = (
    identity: { id: number; login: string; name?: string },
    how: string,
  ): "ok" | "refused" => {
    const now = readWebOwner(stateDir());
    if (now)
      return now.owner === githubPrincipal(identity.id) ? "ok" : "refused";
    writeWebOwner(identity, stateDir());
    log(`  ✓ owner linked: @${identity.login} (${how})`);
    return "ok";
  };
  const memberClaim = async (
    identity: { id: number; login: string; name?: string },
    org: string,
    ctx: { orgMember(org: string): Promise<string> },
  ): Promise<Decision> => {
    const m = await ctx.orgMember(org);
    if (m === "member") return claim(identity, `member of ${org}`);
    log(
      `  ✗ owner claim refused: @${identity.login} ${m === "not_member" ? "isn't a member of" : "has no readable membership in"} ${org}`,
    );
    return {
      refused:
        m === "not_member"
          ? `@${identity.login} isn't a member of the ${org} GitHub org (web.allowed_github_org), so it can't own this Den.`
          : `Den couldn't tell whether @${identity.login} is a member of ${org}: the membership is private, and the GitHub App can't read it. ` +
            `Either make your membership public (github.com/orgs/${org}/people), or have an ${org} org admin grant the GitHub App Members (read) access. ` +
            `Or set web.owner_github: ${identity.login} in config/local/user.yml on this computer (\`gh auth login\` before \`web up\` does it for you).`,
    };
  };
  return async (purpose, identity, ctx) => {
    const owner = readWebOwner(stateDir());
    const r = rules();
    const named = sameLogin(identity.login, r.ownerGithub);
    if (purpose === "signin") {
      if (!owner) {
        if (named) return claim(identity, "web.owner_github");
        if (r.allowedGithubOrg && ctx.local)
          return memberClaim(identity, r.allowedGithubOrg, ctx);
        log(
          `  ✗ GitHub sign-in refused: @${identity.login} can't claim this Den (no owner yet)`,
        );
        return { refused: unclaimedSigninReason(identity.login, r) };
      }
      const ok = owner.owner === githubPrincipal(identity.id);
      if (ok) syncWebOwnerName(identity.id, identity.name, stateDir());
      log(
        ok
          ? `  ✓ signed in with GitHub (@${identity.login})`
          : `  ✗ GitHub sign-in refused: @${identity.login} isn't this Den's owner`,
      );
      return ok ? "ok" : "refused";
    }
    if (owner) return "refused";
    if (named) return claim(identity, "web.owner_github");
    if (r.allowedGithubOrg)
      return memberClaim(identity, r.allowedGithubOrg, ctx);
    if (r.ownerGithub) {
      log(
        `  ✗ owner link refused: @${identity.login} isn't web.owner_github (@${r.ownerGithub})`,
      );
      return {
        refused: `@${identity.login} isn't the account this Den was started by (@${r.ownerGithub}, web.owner_github). Link @${r.ownerGithub}, or change web.owner_github in config/local/user.yml.`,
      };
    }
    return claim(identity, "linked in Settings");
  };
}

function flowJson(v: FlowView): Record<string, unknown> {
  return {
    id: v.id,
    state: v.state,
    ...(v.state === "pending"
      ? {
          userCode: v.userCode,
          verificationUri: v.verificationUri,
          expiresAt: new Date(v.expiresAt).toISOString(),
        }
      : {}),
    ...(v.login ? { login: v.login } : {}),
  };
}

function finishedMessage(v: FlowView, cli: string): string | undefined {
  switch (v.state) {
    case "refused":
      if (v.message) return v.message;
      return v.purpose === "signin"
        ? `@${v.login} isn't the owner of this Den. Only the owner's account can use Sign in with GitHub. Use Approve this computer instead.`
        : `An owner is linked already; \`${cli} web owner unlink\` first.`;
    case "expired":
      return "The code expired before it was approved. Start again.";
    case "denied":
      return "The request was cancelled on GitHub.";
    case "error":
      return v.message ?? "GitHub couldn't be reached.";
    default:
      return undefined;
  }
}

async function startFlow(
  deps: GithubRouteDeps,
  res: http.ServerResponse,
  purpose: "signin" | "link",
  meta: { local?: boolean; client?: string; browser?: string } = {},
): Promise<void> {
  let r;
  try {
    r = await deps.flows.start(purpose, meta);
  } catch (e) {
    return deps.sendJson(
      res,
      { ok: false, code: "github_unreachable", error: (e as Error).message },
      502,
    );
  }
  if ("error" in r)
    return r.error === "busy"
      ? deps.sendJson(
          res,
          {
            ok: false,
            code: "busy",
            error:
              "Too many GitHub sign-ins are in progress. Try again in a few minutes.",
          },
          429,
        )
      : deps.sendJson(
          res,
          {
            ok: false,
            code: "no_client_id",
            error: `Sign in with GitHub needs a GitHub App client id: set web.github_client_id in config/local/user.yml and restart (\`${deps.cli} web restart\`).`,
          },
          409,
        );
  return deps.sendJson(res, { ok: true, ...flowJson(r) });
}

export function isGithubSigninPoll(pathname: string): boolean {
  return SIGNIN_PATH.test(pathname);
}

export function isGithubRoute(pathname: string): boolean {
  return /^\/api\/(github\/|web\/owner(\/|$)|web\/pair$)/.test(pathname);
}

export async function handleGithubRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  deps: GithubRouteDeps,
): Promise<boolean> {
  const method = (req.method ?? "GET").toUpperCase();
  res.setHeader("Cache-Control", "no-store");

  if (pathname === "/api/github/signin" && method === "POST") {
    let body: { attest?: unknown } = {};
    try {
      body = (JSON.parse((await deps.readBody(req)) || "{}") ??
        {}) as typeof body;
    } catch {
      body = {};
    }
    const attest = typeof body.attest === "string" ? body.attest : "";
    const local = !!attest && !!deps.spendAttest?.(req, attest);
    if (attest && !local) {
      deps.sendJson(
        res,
        {
          ok: false,
          code: "attest_failed",
          error:
            "This browser isn't on the computer this Den runs on, or its proof expired. Try This is my computer again, on that computer.",
        },
        403,
      );
      return true;
    }
    const rules = deps.claimRules?.() ?? {};
    if (
      !readWebOwner(deps.stateDir()) &&
      !rules.ownerGithub &&
      !(local && rules.allowedGithubOrg)
    ) {
      deps.sendJson(
        res,
        {
          ok: false,
          code: rules.allowedGithubOrg ? "claim_here" : "no_owner",
          error: rules.allowedGithubOrg
            ? unclaimedSigninReason(null, rules)
            : `${noRuleMessage(rules)} Or, on that computer, run \`${deps.cli} web owner link\`.`,
        },
        409,
      );
      return true;
    }
    const client = deps.client?.(req);
    const tag = browserTagFor(
      req.headers.cookie,
      deps.flows,
      deps.https?.(req) === true,
    );
    if (tag.setCookie) res.setHeader("Set-Cookie", tag.setCookie);
    await startFlow(deps, res, "signin", {
      local,
      ...(client ? { client, browser: tag.tag } : {}),
    });
    return true;
  }
  const s = SIGNIN_PATH.exec(pathname);
  if (s && (method === "GET" || method === "HEAD")) {
    const v = deps.flows.get(s[1], "signin");
    if (!v) {
      deps.sendJson(
        res,
        {
          ok: false,
          state: "gone",
          code: "not_found",
          error: "That sign-in ended. Start again.",
        },
        404,
      );
      return true;
    }
    if (v.state === "ok") {
      const who = deps.flows.identity(v.id, "signin");
      if (!who) {
        deps.sendJson(res, { ok: false, state: "gone" }, 404);
        return true;
      }
      const s = deps.signIn(req, "github", v.login, who.name);
      deps.flows.claim(v.id, "signin");
      res.setHeader("Set-Cookie", s.cookie);
      res.setHeader("Cache-Control", "no-store");
      deps.sendJson(res, {
        ok: true,
        state: "ok",
        login: v.login,
        approveKey: s.approveKey,
      });
      return true;
    }
    const message = finishedMessage(v, deps.cli);
    deps.sendJson(res, {
      ok: v.state === "pending",
      ...flowJson(v),
      ...(message ? { error: message } : {}),
    });
    return true;
  }

  if (pathname === "/api/web/owner" && method === "GET") {
    const o = readWebOwner(deps.stateDir());
    deps.sendJson(res, {
      owner: o ? { id: o.owner, login: o.login, linkedAt: o.linkedAt } : null,
      clientId: deps.clientId() !== "",
      tokenExpiry: deps.tokensExpire?.() ?? false,
    });
    return true;
  }
  if (pathname === "/api/web/owner/link" && method === "POST") {
    const o = readWebOwner(deps.stateDir());
    if (o) {
      deps.sendJson(
        res,
        {
          ok: false,
          code: "already_linked",
          error: `This Den's owner is @${o.login} already; unlink first (\`${deps.cli} web owner unlink\`).`,
        },
        409,
      );
      return true;
    }
    await startFlow(deps, res, "link");
    return true;
  }
  const l = LINK_PATH.exec(pathname);
  if (l && (method === "GET" || method === "HEAD")) {
    const v = deps.flows.get(l[1], "link");
    if (!v) {
      deps.sendJson(res, { ok: false, state: "gone", code: "not_found" }, 404);
      return true;
    }
    if (v.state === "ok") deps.flows.claim(v.id, "link");
    const message = finishedMessage(v, deps.cli);
    deps.sendJson(res, {
      ok: v.state === "pending" || v.state === "ok",
      ...flowJson(v),
      ...(message ? { error: message } : {}),
    });
    return true;
  }
  if (pathname === "/api/web/owner/unlink" && method === "POST") {
    const was = clearWebOwner(deps.stateDir());
    if (was) deps.log(`  owner unlinked (was @${was.login})`);
    deps.sendJson(res, { ok: true, was: was ? was.login : null });
    return true;
  }

  if (pathname === "/api/web/pair" && method === "GET") {
    deps.sendJson(res, { hosts: deps.edgeRoutes().map((r) => r.host) });
    return true;
  }
  if (pathname === "/api/web/pair" && method === "POST") {
    let body: { host?: unknown } = {};
    try {
      body = (JSON.parse((await deps.readBody(req)) || "{}") ??
        {}) as typeof body;
    } catch {
      deps.sendJson(
        res,
        { ok: false, error: "the body must be JSON: { host }" },
        400,
      );
      return true;
    }
    const want = String(body.host ?? "")
      .trim()
      .toLowerCase();
    const routes = deps.edgeRoutes();
    const hit = routes.find((r) => r.host === want);
    if (!hit) {
      deps.sendJson(
        res,
        {
          ok: false,
          code: "unknown_host",
          error: routes.length
            ? `${want || "(none)"} isn't an edge hostname that routes here (${routes.map((r) => r.host).join(", ")}).`
            : "No edge hostname routes to this server: add one to edge.routes or edge.aliases, then `edge up`.",
        },
        400,
      );
      return true;
    }
    const link = deps.mintLink(hit.url);
    if (!link) {
      deps.sendJson(res, { ok: false, error: "web.secret is missing" }, 500);
      return true;
    }
    deps.sendJson(res, {
      ok: true,
      host: hit.host,
      url: link.url,
      expiresAt: new Date(link.expiresAt).toISOString(),
    });
    return true;
  }
  return false;
}
