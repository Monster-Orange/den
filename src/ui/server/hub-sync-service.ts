import {
  ProjectSync,
  projectList,
  syncAgents,
} from "../../hub-link/hub-project-sync.js";
import { readWorkspacesFile } from "../../projects/environment-manager/workspaces.js";
import { projectRepos } from "../../projects/project-repos.js";
import { listRecords, type AgentRecord } from "../../shared/agents/records.js";
import { readPocs } from "../../shared/agents/standing.js";
import type { SessionInfo } from "../../sessions/types.js";
import { agentRows, isStoppedState } from "../../agents/rows-cli.js";
import { getStateDir } from "../../shared/paths.js";
import { keepHubCompanyName } from "../../projects/org.js";

let sync: ProjectSync | null = null;

export async function hubAndToken(): Promise<{
  url: string;
  token: string;
} | null> {
  const hub = await import("../../hub-link/hub.js");
  const cfg = hub.readHubConfig();
  if (!cfg) return null;
  const token = await hub.readHubToken(cfg);
  return token ? { url: cfg.url, token } : null;
}

export function agentSyncSource(io: {
  records: () => AgentRecord[];
  sessions: () => Promise<SessionInfo[]>;
}) {
  let seen: SessionInfo[] | null = null;
  return {
    prepare: async (): Promise<void> => {
      try {
        seen = await io.sessions();
      } catch (e) {
        void e;
      }
    },
    agents: () => {
      const records = io.records();
      const rows = seen ? agentRows(seen, records) : [];
      const stopped = rows.filter((r) => isStoppedState(r.state));
      return syncAgents(records, new Set(stopped.map((r) => r.agent)));
    },
  };
}

async function hostSessions(): Promise<SessionInfo[]> {
  const { webDeps } = await import("../../agents/agent-route-base.js");
  const c = await webDeps().connectExisting();
  try {
    return c ? await c.list() : [];
  } finally {
    c?.close();
  }
}

export function projectSync(): ProjectSync {
  if (sync) return sync;
  const source = agentSyncSource({
    records: () => listRecords(getStateDir()),
    sessions: hostSessions,
  });
  return (sync = new ProjectSync({
    prepare: source.prepare,
    list: () => {
      const agents = source.agents();
      const pocs = readPocs(getStateDir());
      return projectList(
        readWorkspacesFile(),
        projectRepos,
        (ws) => agents.get(ws) ?? [],
        (ws) => pocs[ws],
      );
    },
    spelling: projectRepos,
    moved: (m) =>
      void Promise.all([
        import("../../hub-link/hub-moved.js"),
        import("../../notifications/notification-service.js"),
      ])
        .then(([hm, ns]) => {
          const store = ns.notificationDeps().store;
          for (const x of m) store.add(hm.movedNote(x));
        })
        .catch(() => undefined),
    send: async (projects) => {
      const at = await hubAndToken();
      if (!at) return null;
      const hub = await import("../../hub-link/hub.js");
      return hub.hubPutProjects(at.url, at.token, {
        projects,
        sent_at: new Date().toISOString(),
      });
    },
  }));
}

export async function retryDenUrlTellNow(): Promise<void> {
  try {
    const [{ retryDenUrlTell }, { readWebUrl }, hub] = await Promise.all([
      import("../../hub-link/hub-den-url.js"),
      import("../../edge/web-url.js"),
      import("../../hub-link/hub.js"),
    ]);
    await retryDenUrlTell({
      hub: hubAndToken,
      put: hub.hubPutDenUrl,
      stateDir: getStateDir(),
      denUrl: () => readWebUrl()?.url ?? null,
    });
  } catch {
    return;
  }
}

let following: Promise<unknown> | null = null;

function followHubMoveNow(): void {
  following ??= import("../../hub-link/hub-change.js")
    .then(async (c) => c.followHubMove(await c.defaultHubChangeDeps()))
    .catch(() => undefined)
    .finally(() => (following = null));
}

export function startProjectSync(checkSeconds: number): void {
  const s = projectSync();
  s.request();
  const ms = Math.max(5, checkSeconds) * 1000;
  setInterval(() => {
    void s.tick();
    void retryDenUrlTellNow();
    followHubMoveNow();
    void import("./release-shipped-start.js")
      .then((m) => m.reportShippedNow(hubAndToken))
      .catch(() => undefined);
    void import("../../hub-link/hub-create-routes.js")
      .then((m) => m.settleAllHubCreates())
      .catch(() => undefined);
  }, ms).unref();
}

export async function refreshHubNamesNow(): Promise<string[]> {
  const at = await hubAndToken();
  if (!at) return [];
  const { refreshHubNames, recordHubNamesCheck } =
    await import("../../hub-link/hub-project-names.js");
  const link = await import("../../hub-link/hub-project-link.js");
  const hub = await import("../../hub-link/hub.js");
  const who = await hub
    .hubWhoami(at.url, at.token, { timeoutMs: 5000 })
    .catch(() => null);
  const still = who?.company?.name ? await hubAndToken() : null;
  if (still?.url === at.url && still.token === at.token)
    keepHubCompanyName(who?.company?.name);
  return refreshHubNames({
    linked: () => {
      const out: [
        string,
        import("../../hub-link/hub-project-link.js").HubProjectLink,
      ][] = [];
      for (const ws of Object.keys(readWorkspacesFile().workspaces)) {
        const l = link.hubProjectOf(ws);
        if (l) out.push([ws, l]);
      }
      return out;
    },
    hubProjects: async () => {
      const first = Object.keys(readWorkspacesFile().workspaces)[0] ?? "";
      const c = await hub.hubProjectChoices(at.url, at.token, {
        workspace: first,
        repos: [],
      });
      return c?.projects ?? null;
    },
    write: (ws, l) => link.setHubProject(ws, l, "Hub (its project's name)"),
    checked: (ok) => recordHubNamesCheck(getStateDir(), ok),
    named: (ws, name) => {
      if (link.hubRenameOf(ws)?.to === name)
        link.setHubRename(ws, null, "Hub (the rename was approved)");
    },
  });
}

export function startHubNameRefresh(seconds: number): void {
  const run = () => void refreshHubNamesNow().catch(() => undefined);
  run();
  setInterval(run, Math.max(5, seconds) * 1000).unref();
}

export function startMcpReconnect(
  seconds: number,
  attempts: () => number,
): void {
  let rc: import("../cli/mcp-reconnect.js").McpReconnect | null = null;
  let busy = false;
  void (async () => {
    try {
      const { notificationDeps } =
        await import("../../notifications/notification-service.js");
      const u = await import("../../updates/update-check.js");
      u.clearToolsNotesHeld(notificationDeps().store);
    } catch {
      /* empty */
    }
  })();
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      if (!rc) {
        const m = await import("../cli/mcp-reconnect.js");
        const { webDeps } = await import("../../agents/agent-routes.js");
        const hub = await import("../../hub-link/hub.js");
        rc = m.mcpReconnect(webDeps(), {
          hubUp: async () => {
            const at = await hubAndToken();
            if (!at) return false;
            await hub.hubWhoami(at.url, at.token, { timeoutMs: 5000 });
            return true;
          },
          attempts,
          log: (line) => console.log(`[hub] ${line}`),
          held: (id, ws) => void bellToolsNote(id, ws, true),
          cleared: (id) => void bellToolsNote(id, "", false),
          gaveUp: (id, ws, error) => void bellToolsListFailed(id, ws, error),
          listed: (id) => void bellToolsListFailed(id, "", null),
        });
      }
      await rc.tick();
    } finally {
      busy = false;
    }
  };
  setInterval(
    () => void run().catch(() => undefined),
    Math.max(5, seconds) * 1000,
  ).unref();
}

async function bellToolsNote(
  id: string,
  workspace: string,
  on: boolean,
): Promise<void> {
  try {
    const { notificationDeps } =
      await import("../../notifications/notification-service.js");
    const u = await import("../../updates/update-check.js");
    const { product } = await import("../../shared/product.js");
    const store = notificationDeps().store;
    if (on) u.toolsNoteHeldNote(store, product().title, id, workspace);
    else
      store.remove((x) => x.subject === `${u.TOOLS_NOTE_HELD_SUBJECT}:${id}`);
  } catch {
    /* empty */
  }
}

async function bellToolsListFailed(
  id: string,
  workspace: string,
  error: string | null,
): Promise<void> {
  try {
    const { notificationDeps } =
      await import("../../notifications/notification-service.js");
    const u = await import("../../updates/update-check.js");
    const { product } = await import("../../shared/product.js");
    const store = notificationDeps().store;
    if (error !== null)
      u.toolsListFailedNote(store, product().title, id, workspace, error);
    else
      store.remove((x) => x.subject === `${u.TOOLS_LIST_FAILED_SUBJECT}:${id}`);
  } catch {
    /* empty */
  }
}

export { githubCoverage } from "../../hub-link/hub-github.js";
