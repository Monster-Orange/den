import {
  mergeUserConfig,
  readUserConfig,
  type UserConfig,
} from "../shared/den-config.js";
import {
  aliasCandidates,
  checkWebUrl,
  isLoopbackUrl,
  loopbackRefusal,
} from "./web-url-check.js";
import { auditConfig } from "../logs-audit/config-audit.js";

export { checkWebUrl, isLoopbackUrl };

export interface WebUrl {
  url: string;
  confirmed: boolean;
  from?: string;
}

function webBlock(user: UserConfig): Record<string, unknown> {
  const w = user.web;
  return w && typeof w === "object" && !Array.isArray(w) ? w : {};
}

export function readWebUrl(
  read: () => UserConfig = readUserConfig,
): WebUrl | null {
  let user: UserConfig;
  try {
    user = read();
  } catch {
    return null;
  }
  const w = webBlock(user);
  const ok = checkWebUrl(w.url);
  if (!("url" in ok)) return null;
  return {
    url: ok.url,
    confirmed: w.url_confirmed !== false,
    ...(typeof w.url_from === "string" ? { from: w.url_from } : {}),
  };
}

export interface WebUrlChange {
  path: string;
  who?: string;
}

function auditChange(
  from: string | null,
  to: string,
  how: WebUrlChange,
  refused?: string,
): void {
  auditConfig({
    verb: "web-url",
    detail: `${from ?? "unset"} → ${to} (by ${how.path}${how.who ? `, ${how.who}` : ""})`,
    ...(refused ? { outcome: "refused" as const, reason: refused } : {}),
  });
}

function storedUrl(read: () => UserConfig): string | null {
  try {
    const u = webBlock(read()).url;
    return typeof u === "string" && u ? u : null;
  } catch {
    return null;
  }
}

export function setWebUrl(
  address: string,
  merge: (p: Partial<UserConfig>) => unknown = mergeUserConfig,
  read: () => UserConfig = readUserConfig,
  how: WebUrlChange = { path: "setWebUrl" },
): string {
  const ok = checkWebUrl(address);
  if (!("url" in ok)) throw new Error(ok.error);
  const before = storedUrl(read);
  const loop = loopbackRefusal(ok.url);
  if (loop) {
    auditChange(before, ok.url, how, loop);
    throw new Error(loop);
  }
  const web: Record<string, unknown> = { ...webBlock(read()), url: ok.url };
  delete web.url_confirmed;
  delete web.url_from;
  merge({ web });
  auditChange(before, ok.url, how);
  return ok.url;
}

export interface WebUrlFinding {
  url: string;
  from: string;
  named?: boolean;
}

export function rankFindings(
  hits: readonly WebUrlFinding[],
): { url: string; hit: WebUrlFinding }[] {
  const origin = (u: string) => {
    const c = checkWebUrl(u);
    return "url" in c ? c.url : null;
  };
  const ranked = aliasCandidates(hits.map((h) => h.url)).flatMap((url) => {
    const same = hits.filter((h) => origin(h.url) === url);
    const hit = same.find((h) => h.named) ?? same[0];
    return hit ? [{ url, hit }] : [];
  });
  const key = (r: { url: string; hit: WebUrlFinding }) =>
    (r.url.startsWith("https:") ? 0 : 2) + (r.hit.named ? 0 : 1);
  return ranked
    .map((r, i) => ({ r, i }))
    .sort((a, b) => key(a.r) - key(b.r) || a.i - b.i)
    .map(({ r }) => r);
}

function readFindings(
  found: () => WebUrlFinding | readonly WebUrlFinding[] | undefined,
): readonly WebUrlFinding[] {
  try {
    const f = found();
    return !f ? [] : Array.isArray(f) ? f : [f as WebUrlFinding];
  } catch {
    return [];
  }
}

export function migrateWebUrl(
  found: () => WebUrlFinding | readonly WebUrlFinding[] | undefined,
  merge: (p: Partial<UserConfig>) => unknown = mergeUserConfig,
  read: () => UserConfig = readUserConfig,
): WebUrl | null {
  const now = readWebUrl(read);
  const migrated = !!now && !now.confirmed && now.from !== undefined;
  if (now && !isLoopbackUrl(now.url) && !migrated) return now;
  const hits = readFindings(found);
  const best = rankFindings(hits)[0];
  if (!best) return now;
  const { url, hit } = best;
  let from: string;
  if (!now) from = hit.from;
  else if (isLoopbackUrl(now.url))
    from = `${hit.from}, in place of ${now.url}, which only this machine opens`;
  else {
    const tookBrand = hits.some((h) => {
      const c = checkWebUrl(h.url);
      return !h.named && "url" in c && c.url === now.url;
    });
    if (!hit.named || url === now.url || !tookBrand) return now;
    from = `${hit.from}, in place of ${now.url}, the route made from the brand name`;
  }
  try {
    merge({
      web: {
        ...webBlock(read()),
        url,
        url_confirmed: false,
        url_from: from,
      },
    });
  } catch {
    return now;
  }
  auditChange(now?.url ?? null, url, { path: "the one-time migration" });
  return { url, confirmed: false, from };
}

export function notSetLine(cli: string): string {
  return `address not set: run \`${cli} web url <address>\``;
}

export function publicLink(path = "/", w = readWebUrl()): string | null {
  if (!w) return null;
  return `${w.url}${path.startsWith("/") ? path : `/${path}`}`;
}

export function placeUrl(path: string, read?: () => UserConfig): string {
  const w = readWebUrl(read);
  return w && !isLoopbackUrl(w.url)
    ? `${w.url.replace(/\/+$/, "")}${path}`
    : path;
}

export function requireWebUrl(cli: string, w = readWebUrl()): string {
  if (!w) throw new Error(notSetLine(cli));
  return w.url;
}
