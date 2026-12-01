import type {
  HubProjectChoice,
  HubProjectLink,
} from "./hub-project-link.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import type { HeldAsker, HeldCheck } from "../approvals/approval-routes.js";
import type { AskedBy } from "../approvals/approvals.js";
import { hubMatchOf } from "./hub-link-all-routes.js";
import { isPersonal } from "../shared/agents/sandbox-rollout.js";

export interface HubLinkHeldDeps {
  exists: (ws: string) => boolean;
  read: (ws: string) => HubProjectLink | null;
  choices: (ws: string) => Promise<{
    suggestions: HubProjectChoice[];
    projects: HubProjectChoice[];
  } | null>;
  write: (ws: string, link: HubProjectLink, by?: string) => void;
  changed: () => void;
  picked?: (n: number) => void;
  personal?: () => boolean;
}

function pairedTarget(
  suggestions: HubProjectChoice[],
  pick: HubProjectChoice,
): boolean {
  const m = hubMatchOf(suggestions);
  return "clear" in m && m.clear.id === pick.id;
}

const label = (p: { name: string; slug: string }) =>
  p.name === p.slug ? p.slug : `${p.name} (${p.slug})`;

function byIdOrSlug(
  typed: string,
  projects: HubProjectChoice[],
): HubProjectChoice | null {
  const t = typed.toLowerCase();
  return (
    projects.find((p) => p.id === typed) ??
    projects.find((p) => p.slug.toLowerCase() === t) ??
    null
  );
}

export async function checkHubLinkHeld(
  d: HubLinkHeldDeps,
  a: Record<string, unknown>,
  who: HeldAsker = {},
): Promise<HeldCheck> {
  const no = (error: string) => ({ ok: false as const, error });
  const ws = typeof a.project === "string" ? a.project.trim() : "";
  if (!ws) return no("project: the project to link to a Hub project");
  if (isServerScope(ws))
    return no(`${ws} is Den's own agent's place, not a project`);
  if (!d.exists(ws)) return no(`no project "${ws}"`);
  if (who.project && !isServerScope(who.project) && who.project !== ws)
    return no(
      `${who.agent ?? "this agent"} works in project ${who.project}: it can link that project only, not project ${ws}`,
    );
  const typed = typeof a.hub === "string" ? a.hub.trim() : "";
  if (!typed) return no("hub: the Hub project's id or slug");
  let c: Awaited<ReturnType<HubLinkHeldDeps["choices"]>>;
  try {
    c = await d.choices(ws);
  } catch (e) {
    return no(`Hub didn't list its projects: ${(e as Error).message}`);
  }
  if (!c)
    return no(
      "this Den isn't connected to Hub: a person connects it in Settings › Hub first",
    );
  const pick = byIdOrSlug(typed, c.projects);
  if (!pick)
    return no(
      `the connected Hub has no Hub project "${typed}" for this company: an id from another Hub, or one removed since. Name one by its id or slug as this Hub lists it`,
    );
  const now = d.read(ws);
  if (now?.id === pick.id)
    return no(
      `project ${ws} is already linked to the Hub project ${label(pick)}`,
    );
  const then = label(pick);
  const lines: [string, { key: string; vars?: Record<string, string> }][] = [
    [`Project: ${ws}`, { key: "ap.hl.project", vars: { project: ws } }],
    now
      ? [`Now: ${label(now)}`, { key: "ap.hl.now", vars: { hub: label(now) } }]
      : ["Now: not linked to a Hub project", { key: "ap.hl.nowNone" }],
    [`Then: ${then}`, { key: "ap.hl.then", vars: { hub: then } }],
    [
      "Its agents' Hub work is filed there from their next call.",
      { key: "ap.hl.filed" },
    ],
  ];
  const personOnly =
    isPersonal(d.personal) && !pairedTarget(c.suggestions, pick);
  return {
    ok: true,
    ...(personOnly ? { personOnly: true as const } : {}),
    summary: `link project ${ws} to the Hub project ${then}`,
    params: { project: ws, hub: then },
    details: lines.map(([l]) => l),
    detailKeys: lines.map(([, k]) => k),
    args: { project: ws, hub: pick.id, slug: pick.slug, name: pick.name },
  };
}

export async function runHubLinkHeld(
  d: HubLinkHeldDeps,
  a: Record<string, unknown>,
  asked?: AskedBy,
): Promise<unknown> {
  const ws = String(a.project ?? "");
  const link = {
    id: String(a.hub ?? ""),
    slug: String(a.slug ?? ""),
    name: String(a.name ?? ""),
  };
  const wasUnlinked = !d.read(ws);
  d.write(ws, link, `hub_link, allowed (${asked?.agent ?? "agent"})`);
  d.changed();
  if (wasUnlinked && d.picked)
    try {
      const c = await d.choices(ws);
      if (c && "unclear" in hubMatchOf(c.suggestions)) d.picked(1);
    } catch {
      /* empty */
    }
  return {
    ok: true,
    project: ws,
    hub: link,
    next: `Project ${ws} is linked to the Hub project ${label(link)}. Its agents' Hub work is filed there from their next call.`,
  };
}

export async function defaultHubLinkHeldDeps(): Promise<HubLinkHeldDeps> {
  const [hp, link, w] = await Promise.all([
    import("./hub-project-routes.js"),
    import("./hub-project-link.js"),
    import("../projects/environment-manager/workspaces.js"),
  ]);
  return {
    exists: (ws) => {
      try {
        return Boolean(w.readWorkspacesFile().workspaces[ws]);
      } catch {
        return false;
      }
    },
    read: (ws) => link.hubProjectOf(ws),
    choices: hp.defaultChoices,
    write: (ws, l, by) => link.setHubProject(ws, l, by),
    changed: hp.defaultChanged,
    picked: (n) =>
      void Promise.all([
        import("./hub-link-all-routes.js"),
        import("../notifications/notification-service.js"),
      ])
        .then(([la, ns]) => la.pickDone(ns.notificationDeps().store, n))
        .catch(() => undefined),
  };
}
