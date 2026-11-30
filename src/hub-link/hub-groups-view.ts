import type { HubGroupsMode } from "./hub.js";
import {
  fetchHubGroups,
  GROUPS_FEATURE,
  groupComposeUrl,
  groupHubUrl,
  isGroupSlug,
  isOwnAgent,
  type GroupsRead,
} from "./hub-groups.js";

export interface HubGroupsDeps {
  hub: () => Promise<{ url: string; token: string } | null>;
  company: () => string | null;
  self: () => Promise<{
    install?: string;
    login?: string;
    features?: readonly string[];
  }>;
  cacheSeconds: () => number;
  mode: () => HubGroupsMode;
  cache: Map<
    string,
    { at: number; read: GroupsRead; self: { install?: string; login?: string } }
  >;
  now?: () => number;
}

const memory: HubGroupsDeps["cache"] = new Map();

function companyUrl(hubUrl: string, company: string): string | null {
  const g = groupHubUrl(hubUrl, company, "x");
  return g ? g.replace(/\/groups\/x$/, "") : null;
}

export async function groupsView(
  d: HubGroupsDeps,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<Record<string, unknown>> {
  const mode = d.mode();
  if (mode === "off") {
    d.cache.clear();
    return { ok: true, state: "off" };
  }
  const hub = await d.hub().catch(() => null);
  if (!hub) {
    d.cache.clear();
    return { ok: true, state: mode === "auto" ? "off" : "none" };
  }
  const now = (d.now ?? Date.now)();
  const kept = d.cache.get(`${mode} ${hub.url}`);
  let read: GroupsRead;
  let self: { install?: string; login?: string };
  if (!fresh && kept && now - kept.at < d.cacheSeconds() * 1000) {
    read = kept.read;
    self = kept.self;
  } else if (mode === "auto") {
    const w = await d.self().catch(() => null);
    d.cache.clear();
    if (!w) {
      return { ok: true, state: "off" };
    }
    self = { install: w.install, login: w.login };
    read = w.features?.includes(GROUPS_FEATURE)
      ? await fetchHubGroups(hub.url, hub.token)
      : { state: "absent", noFeature: true };
    if (read.state !== "unreachable")
      d.cache.set(`${mode} ${hub.url}`, { at: now, read, self });
  } else {
    read = await fetchHubGroups(hub.url, hub.token);
    self = read.state === "ok" ? await d.self().catch(() => ({})) : {};
    d.cache.clear();
    if (read.state !== "unreachable")
      d.cache.set(`${mode} ${hub.url}`, { at: now, read, self });
  }
  const own = d.company();
  const company = isGroupSlug(own)
    ? own
    : read.state === "ok"
      ? read.groups.team
      : "";
  const home = companyUrl(hub.url, company);
  if (read.state === "absent") {
    return {
      ok: true,
      state: "off",
      ...(read.noFeature ? { why: "hub-lacks-groups-read" } : {}),
    };
  }
  if (read.state !== "ok") {
    return {
      ok: true,
      state: read.state,
      ...(read.state === "unavailable" ? { hub: home ?? hub.url } : {}),
    };
  }
  return {
    ok: true,
    state: "ok",
    rule: read.groups.rule,
    hub: home ?? hub.url,
    groupsUrl: home ? `${home}/groups` : null,
    groups: read.groups.groups.map((g) => ({
      ...g,
      lead: g.lead
        ? { ...g.lead, ...(isOwnAgent(g.lead, self) ? { here: true } : {}) }
        : null,
      members: g.members.map((m) =>
        isOwnAgent(m, self) ? { ...m, here: true } : m,
      ),
      open: groupHubUrl(hub.url, company, g.slug),
      compose: groupComposeUrl(hub.url, company, g.slug),
    })),
  };
}

export async function defaultHubGroupsDeps(): Promise<HubGroupsDeps> {
  const [hub, binding, paths] = await Promise.all([
    import("./hub.js"),
    import("./hub-binding.js"),
    import("../shared/paths.js"),
  ]);
  const cfg = (() => {
    try {
      return hub.readHubConfig();
    } catch {
      return null;
    }
  })();
  const token = async () => (cfg ? hub.readHubToken(cfg) : null);
  return {
    hub: async () => {
      const t = await token();
      return cfg && t ? { url: cfg.url, token: t } : null;
    },
    company: () => {
      const b = binding.readHubBinding(paths.getStateDir());
      return b && cfg && b.origin === binding.hubOrigin(cfg.url)
        ? (b.company ?? null)
        : null;
    },
    self: async () => {
      const t = await token();
      if (!cfg || !t) return {};
      const w = await hub.hubWhoami(cfg.url, t);
      return {
        ...(w.install ? { install: w.install } : {}),
        ...(w.login ? { login: w.login } : {}),
        ...(w.features ? { features: w.features } : {}),
      };
    },
    cacheSeconds: () => cfg?.groupsCacheSeconds ?? 30,
    mode: () => cfg?.groups ?? "auto",
    cache: memory,
  };
}
