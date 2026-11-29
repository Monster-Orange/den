import {
  bindHub,
  decideHubBinding,
  dropUnrevoked,
  hubOrigin,
  readHubBinding,
  readUnrevoked,
  recordUnrevoked,
  unrevokedToken,
  type ArchivedHub,
  type HubNow,
} from "../../shared/hub/hub-binding.js";
import { forgetHubToken, type HubConfig } from "../../shared/hub.js";
import type {
  Notification,
  NotificationStore,
} from "../../shared/notifications.js";
import type { WorkspacesFile } from "../../shared/types/index.js";
import { pickNote } from "./hub-link-all-routes.js";
import { clearHubSwitch, readHubSwitch } from "./hub-switch.js";

export interface HubChangeDeps {
  stateDir: () => string;
  now?: () => Date;
  readWorkspaces: () => WorkspacesFile;
  writeWorkspaces: (f: WorkspacesFile, by: string) => void;
  bell: () => Pick<NotificationStore, "remove" | "add">;
  stopLoops: () => Promise<void>;
  audit: (detail: string) => void;
  readToken: (cfg: HubConfig) => Promise<string | null>;
  revoke: (url: string, token: string) => Promise<boolean>;
  forget: (cfg: HubConfig) => Promise<void>;
  owns: (cfg: HubConfig) => boolean;
  config: () => HubConfig | null;
  readUser: () => Record<string, unknown>;
  writeUser: (u: Record<string, unknown>) => void;
}

export const HUB_CHANGE_PICK_LINK = "/settings#agents.hub";

const HUB_KEYS = new Set([
  "bell.m.hub",
  "bell.m.hubOn",
  "bell.m.hubNoAnswer",
  "bell.m.notAtPrompt",
]);

export function isHubBellItem(n: Notification): boolean {
  if (n.source === "hub") return true;
  if (n.subject.startsWith("record:hub-")) return true;
  if (n.subject.startsWith("record:not-at-prompt:")) return true;
  const k = n.msg?.key ?? "";
  return HUB_KEYS.has(k) || k.startsWith("bell.m.held.");
}

const hubWords = (
  b: { origin?: string; url?: string | null; company?: string } | null,
) =>
  b
    ? `${b.origin || hubOrigin(b.url ?? "") || "none"}${b.company ? ` (${b.company})` : ""}`
    : "none";

export async function noteHub(
  d: HubChangeDeps,
  now: HubNow,
): Promise<{
  kind: "same" | "bind" | "change" | "cleared";
  archived?: ArchivedHub;
  repick: number;
}> {
  const stateDir = d.stateDir();
  const bound = readHubBinding(stateDir);
  const sw = readHubSwitch(stateDir);
  if (sw && (!now.url || hubOrigin(now.url) !== hubOrigin(sw.from)))
    clearHubSwitch(stateDir);
  if (!now.url) {
    if (!bound) return { kind: "same", repick: 0 };
    d.bell().remove(isHubBellItem);
    return { kind: "cleared", repick: 0 };
  }
  const kind = decideHubBinding(bound, now);
  if (kind === "same") return { kind, repick: 0 };
  if (kind === "change") await d.stopLoops();
  const r = bindHub(
    {
      stateDir,
      now: d.now,
      readWorkspaces: d.readWorkspaces,
      writeWorkspaces: d.writeWorkspaces,
    },
    now,
  );
  if (r.kind !== "change" || !r.archived) return { kind: r.kind, repick: 0 };
  const store = d.bell();
  store.remove(isHubBellItem);
  const repick = r.archived.projects.length;
  if (repick) store.add({ ...pickNote(repick), link: HUB_CHANGE_PICK_LINK });
  d.audit(
    `Hub changed: ${hubWords(bound)} → ${hubWords({ url: now.url, company: now.company })}; its state is archived in ${r.archived.dir}; ${repick} project${repick === 1 ? "" : "s"} unlinked, to pick again`,
  );
  return { kind: "change", archived: r.archived, repick };
}

export async function retireHubToken(
  d: Pick<
    HubChangeDeps,
    "stateDir" | "readToken" | "revoke" | "forget" | "now"
  >,
  cfg: HubConfig,
): Promise<{ revoked: boolean; recorded: boolean }> {
  let token: string | null = null;
  let revoked = false;
  let recorded = false;
  try {
    token = await d.readToken(cfg);
  } catch {
    token = null;
  }
  if (token) {
    try {
      revoked = await d.revoke(cfg.url, token);
    } catch (e) {
      recordUnrevoked(
        d.stateDir(),
        { url: cfg.url, why: (e as Error).message, token },
        d.now?.(),
      );
      recorded = true;
    }
  }
  await d.forget(cfg).catch(() => undefined);
  forgetHubToken(undefined, Date.now(), { now: true });
  return { revoked, recorded };
}

export async function retryUnrevoked(
  d: Pick<HubChangeDeps, "stateDir" | "revoke">,
): Promise<number> {
  const stateDir = d.stateDir();
  let n = 0;
  for (const u of readUnrevoked(stateDir)) {
    const token = unrevokedToken(stateDir, u.id);
    try {
      if (token) await d.revoke(u.url, token);
    } catch {
      continue;
    }
    dropUnrevoked(stateDir, u.id);
    n++;
  }
  return n;
}

const hasToken = (c: HubConfig | null): c is HubConfig =>
  !!c && !!(c.tokenRef || c.tokenSource);

export async function hubUrlSaved(
  d: HubChangeDeps,
  before: HubConfig | null,
  url: string | null,
): Promise<void> {
  const was = before ? hubOrigin(before.url) : "";
  const moved = was !== (url ? hubOrigin(url) : "");
  if (moved && hasToken(before)) await retireHubToken(d, before);
  if (moved) await noteHub(d, { url });
}

export async function hubChangeAtStart(
  d: HubChangeDeps,
): Promise<{ kind: string }> {
  let cfg: HubConfig | null = null;
  try {
    cfg = d.config();
  } catch {
    cfg = null;
  }
  const stateDir = d.stateDir();
  const bound = readHubBinding(stateDir);
  let kind = "same";
  if (cfg?.url) {
    if (
      bound &&
      decideHubBinding(bound, { url: cfg.url }) === "change" &&
      hasToken(cfg) &&
      d.owns(cfg)
    ) {
      await retireHubToken(d, { ...cfg, url: bound.url });
      const user = d.readUser();
      const hub = { ...((user.hub as Record<string, unknown>) ?? {}) };
      delete hub.token;
      delete hub.mcp_url;
      user.hub = hub;
      d.writeUser(user);
    }
    kind = (await noteHub(d, { url: cfg.url })).kind;
  }
  await retryUnrevoked(d).catch(() => 0);
  return { kind };
}

export async function defaultHubChangeDeps(): Promise<HubChangeDeps> {
  const [paths, wsm, hub, connect, audit, notes, cfg] = await Promise.all([
    import("../../shared/paths.js"),
    import("../../shared/environment-manager/workspaces.js"),
    import("../../shared/hub.js"),
    import("./hub-connect.js"),
    import("./audit.js"),
    import("./notification-service.js"),
    import("../../shared/den-config.js"),
  ]);
  const cd = connect.defaultHubConnectDeps();
  const rotation = connect.hubTokenRotation();
  return {
    stateDir: () => paths.getStateDir(),
    readWorkspaces: () => wsm.readWorkspacesFile(),
    writeWorkspaces: (f, by) => wsm.writeWorkspacesFile(f, by),
    bell: () => notes.notificationDeps().store,
    stopLoops: async () => {
      const [dl, tools] = await Promise.all([
        import("./hub-delivery-service.js"),
        import("./hub-tools-service.js"),
      ]);
      dl.dropDeliveryState();
      tools.dropToolsWatch();
    },
    audit: (detail) =>
      audit.recordAction(null, {
        verb: "hub-change",
        detail: detail.slice(0, 400),
      }),
    readToken: cd.readToken,
    revoke: (url, token) => hub.hubRevoke(url, token),
    forget: cd.forget,
    owns: (c) => rotation.owns(c),
    config: () => hub.readHubConfig(),
    readUser: () =>
      structuredClone(cfg.readUserConfig()) as Record<string, unknown>,
    writeUser: (u) => cfg.writeUserConfig(u as never),
  };
}
