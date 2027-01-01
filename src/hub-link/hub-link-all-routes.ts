import type * as http from "http";
import type { HubProjectChoice, HubProjectLink } from "./hub-project-link.js";
import type {
  Notification,
  NotificationStore,
} from "../notifications/notifications.js";
import { readBody, sendJson } from "../ui/server/http-helpers.js";
import { agentPrincipalOf, auditActorOf } from "../sign-in/request-guard.js";

export const HUB_LINK_ALL_PATH = "/api/hub/link-suggestions";

type Suggestion = HubProjectChoice & { why?: "repo" | "name" };

export interface HubLinkAllDeps {
  projects: () => string[];
  empty?: (ws: string) => boolean;
  choices: (ws: string) => Promise<{
    suggestions: Suggestion[];
    projects: HubProjectChoice[];
  } | null>;
  read: (ws: string) => HubProjectLink | null;
  write: (ws: string, link: HubProjectLink) => void;
  changed: () => void;
  audit: (line: string) => void;
  picked?: (n: number) => void;
}

const MAX_LINKS = 200;

const linkable = (d: HubLinkAllDeps) =>
  d.projects().filter((p) => !d.empty?.(p));

export function hubMatchOf(
  suggestions: Suggestion[],
): { clear: Suggestion } | { unclear: Suggestion[] } | { none: true } {
  const seen = new Set<string>();
  const all = suggestions.filter((s) => !seen.has(s.id) && seen.add(s.id));
  if (!all.length) return { none: true };
  const byRepo = all.filter((s) => s.why === "repo");
  if (byRepo.length === 1 && all.length === 1) return { clear: byRepo[0] };
  if (byRepo.length === 0 && all.length === 1) return { clear: all[0] };
  return { unclear: all };
}

export function unclearReason(
  unclear: Suggestion[],
): "repos" | "split" | "names" {
  const byRepo = unclear.filter((s) => s.why === "repo").length;
  return byRepo >= 2 ? "repos" : byRepo === 1 ? "split" : "names";
}

export async function hubLinkAllRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  d: HubLinkAllDeps,
): Promise<true> {
  const method = (req.method ?? "GET").toUpperCase();
  const projects = linkable(d);

  if (method === "GET" || method === "HEAD") {
    let connected = true;
    const rows = await Promise.all(
      projects.map(async (project) => {
        const hub = d.read(project);
        if (hub) return { project, hub, suggestion: null };
        const c = await d.choices(project).catch(() => null);
        if (c === null) connected = false;
        const m = c ? hubMatchOf(c.suggestions) : null;
        if (m && "unclear" in m)
          return {
            project,
            hub: null,
            suggestion: null,
            reason: unclearReason(m.unclear),
            unclear: m.unclear.map((x) => ({
              id: x.id,
              slug: x.slug,
              name: x.name,
              ...(x.why ? { why: x.why } : {}),
            })),
          };
        const s = c?.suggestions[0];
        return {
          project,
          hub: null,
          suggestion: s
            ? {
                id: s.id,
                slug: s.slug,
                name: s.name,
                ...(s.why ? { why: s.why } : {}),
              }
            : null,
        };
      }),
    );
    if (rows.every((r) => r.hub) && projects.length)
      connected = (await d.choices(projects[0]).catch(() => null)) !== null;
    sendJson(res, { ok: true, connected, projects: rows });
    return true;
  }

  if (method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    sendJson(res, { ok: false, error: "use GET or POST" }, 405);
    return true;
  }
  if (agentPrincipalOf(req) || auditActorOf(req)) {
    sendJson(
      res,
      {
        ok: false,
        code: "person_only",
        error: "Linking projects to Hub is a person's ask; an agent can't.",
      },
      403,
    );
    return true;
  }
  let links: { project: string; hub: string }[];
  try {
    const raw = await readBody(req);
    const b = (raw ? JSON.parse(raw) : {}) as { links?: unknown };
    if (
      !Array.isArray(b.links) ||
      b.links.length > MAX_LINKS ||
      !b.links.every(
        (l) =>
          l &&
          typeof (l as { project?: unknown }).project === "string" &&
          typeof (l as { hub?: unknown }).hub === "string",
      )
    )
      throw new Error("bad");
    links = b.links as { project: string; hub: string }[];
  } catch {
    sendJson(
      res,
      {
        ok: false,
        error: `links: a list of {project, hub} (at most ${MAX_LINKS})`,
      },
      400,
    );
    return true;
  }
  const known = new Set(projects);
  const linked: { project: string; hub: HubProjectLink }[] = [];
  let picks = 0;
  const skipped: {
    project: string;
    code: "unknown" | "linked" | "offline" | "stale";
    why: string;
  }[] = [];
  for (const { project, hub } of links) {
    if (!known.has(project)) {
      skipped.push({ project, code: "unknown", why: "no such project" });
      continue;
    }
    if (d.read(project)) {
      skipped.push({ project, code: "linked", why: "already linked" });
      continue;
    }
    const c = await d.choices(project).catch(() => null);
    if (c === null) {
      skipped.push({ project, code: "offline", why: "Hub didn't answer" });
      continue;
    }
    const s = c.suggestions.find((x) => x.id === hub);
    if (!s) {
      skipped.push({
        project,
        code: "stale",
        why: "not Hub's suggestion for it",
      });
      continue;
    }
    const link = { id: s.id, slug: s.slug, name: s.name };
    d.write(project, link);
    d.audit(`${project} → ${s.slug}`);
    linked.push({ project, hub: link });
    if ("unclear" in hubMatchOf(c.suggestions)) picks++;
  }
  if (linked.length) d.changed();
  if (picks) d.picked?.(picks);
  sendJson(res, { ok: true, linked, skipped });
  return true;
}

export async function defaultLinkAllDeps(
  why: string,
  audit: (line: string) => void,
): Promise<HubLinkAllDeps> {
  const [hp, link, w, sa] = await Promise.all([
    import("./hub-project-routes.js"),
    import("./hub-project-link.js"),
    import("../projects/environment-manager/workspaces.js"),
    import("../shared/agents/server-agent.js"),
  ]);
  const { emptyProjectsNow } = await import("../projects/empty-project.js");
  return {
    empty: await emptyProjectsNow(),
    projects: () => {
      try {
        return Object.keys(w.readWorkspacesFile().workspaces ?? {})
          .filter((k) => !sa.isServerScope(k))
          .sort();
      } catch {
        return [];
      }
    },
    choices: hp.defaultChoices,
    read: (ws) => link.hubProjectOf(ws),
    write: (ws, l) => link.setHubProject(ws, l, why),
    changed: hp.defaultChanged,
    audit,
    picked: (n) =>
      void import("../notifications/notification-service.js")
        .then((m) => pickDone(m.notificationDeps().store, n))
        .catch(() => undefined),
  };
}

export const HUB_PICK_LINK = "/settings#agents.hub_link_all";

const PICK_SUBJECT = "record:hub-pick";

export function pickNote(n: number) {
  return {
    kind: "decision" as const,
    subject: PICK_SUBJECT,
    scope: "workspace/den-server",
    text: `${n} project${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} your pick`,
    msg: { key: "bell.m.pick", vars: { n } },
    link: HUB_PICK_LINK,
  };
}

const isPick = (x: { subject: string; kind: string }) =>
  x.subject === PICK_SUBJECT && x.kind === "decision";

type PickStore = Pick<NotificationStore, "list" | "add" | "remove">;

const pickCount = (item: Notification) => {
  const n = Number(item.msg?.vars?.n);
  return Number.isFinite(n) ? n : 0;
};

export function pickShown(
  store: PickStore,
  n: number,
  link = HUB_PICK_LINK,
): void {
  const item = store.list().find(isPick);
  store.remove(isPick);
  if (n > 0)
    store.add({
      ...pickNote(n),
      link,
      read: item ? item.read && n <= pickCount(item) : false,
    });
}

export function pickDone(store: PickStore, n: number): void {
  const item = store.list().find(isPick);
  if (item) pickShown(store, pickCount(item) - n, item.link || HUB_PICK_LINK);
}
