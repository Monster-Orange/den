import {
  type DenTool,
  workspaceArg,
  noRunArg,
  str,
  type Args,
  HELD_WAIT,
} from "./tool-context.js";
import {
  HELD,
  noteArg,
  askArg,
  refuseScoped,
  needArg,
  askPerson,
  RESTART_NEXT,
  UPDATE_NEXT,
  updateWaitingScoped,
  personaShape,
  personaArgs,
  projectMcpProject,
} from "./approval-ask.js";
import { z } from "zod";
import { ScopeRefusal } from "../ui/mcp/scope.js";
import { gateBoxTools } from "../ui/mcp/gate-box-tools.js";
import { Refusal } from "../ui/mcp/guards.js";
import { NOTHING_RAN_EXIT } from "../gate/run-outcome.js";
import { agentImportTool } from "./action-tools.js";
import { visibilityWords, visibleToEveryone } from "../reports/feedback.js";
import { shotFileDataUrl } from "../reports/report-shots.js";
import * as path from "path";

export const APPROVAL_TOOLS: DenTool[] = [
  {
    name: "workspace_create",
    title: "Create a project",
    description:
      "Create an empty Den project named `name` and make it active, so service_try can start its services." +
      HELD,
    action: true,
    shape: {
      name: z
        .string()
        .describe(
          "The project name (no quotes, slashes or control characters)",
        ),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      refuseScoped("workspace_create", ctx.scope);
      const name = needArg("workspace_create", a, "name", "the project name");
      return askPerson(
        "workspace_create",
        "workspace_create",
        { name },
        a,
        ctx,
      );
    },
  },
  {
    name: "repo_add",
    title: "Add a repo",
    description:
      "Add the local repo at `path` to a project, as `repo add` does (manifest_draft first shows what it would write). A repo that runs nothing (config, docs, rulesets, shared CI) is added with `no_run: true`: never invent a start command for it. A repo can be in more than one project (a shared repo, such as one holding shared components)." +
      HELD,
    action: true,
    shape: {
      path: z
        .string()
        .describe(
          "The repo's folder: absolute, or ~/… inside the person's home",
        ),
      workspace: workspaceArg,
      name: z
        .string()
        .optional()
        .describe("The repo name (default: its folder)"),
      run: z
        .string()
        .optional()
        .describe("The start command, when detection asked which"),
      no_run: noRunArg,
      down: z.string().optional().describe("The stop command"),
      health: z
        .string()
        .optional()
        .describe("An http(s) URL for the health check"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      refuseScoped("repo_add", ctx.scope);
      const p = needArg("repo_add", a, "path", "the repo's folder");
      return askPerson(
        "repo_add",
        "repo_add",
        {
          path: p,
          workspace: str(a.workspace),
          name: str(a.name),
          run: str(a.run),
          ...(a.no_run === true ? { no_run: true } : {}),
          down: str(a.down),
          health: str(a.health),
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "hub_connect",
    title: "Set Hub's address",
    description:
      "Set, change or clear Hub's address for this whole install (`url`, https; none clears it). Checked as Settings › Hub checks it. On the person's Allow, Den disconnects from the Hub it uses now (so that Hub revokes its key), saves the address and restarts. The key itself still needs the person's Connect in Settings › Hub, in a browser: tell them so after. Den's own agent only." +
      HELD,
    action: true,
    shape: {
      url: z
        .string()
        .describe("Hub's address (https://…), or none to clear it"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      refuseScoped("hub_connect", ctx.scope);
      const url = needArg("hub_connect", a, "url", "Hub's address, or none");
      return askPerson("hub_connect", "hub_connect", { url }, a, ctx);
    },
  },
  {
    name: "den_restart_server",
    title: "Restart Den",
    description:
      'Restart this Den in place, on the version installed now: after an update, or when Den misbehaves. This Den only. Agents and terminals carry on where they were. When Den is up again it types "Server is back on <version> (pid …)" to you: end your turn after this call, and carry on when that line comes. With server_agent.self_update: auto (the distribution\'s choice) your own ask runs at once; with ask (the default) it is held for the person.' + // words-ok: SRV-1's own line
      HELD,
    action: true,
    shape: {
      reason: z
        .string()
        .max(300)
        .describe("One line for the person and the audit trail: why restart"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      refuseScoped("den_restart_server", ctx.scope);
      const reason = needArg(
        "den_restart_server",
        a,
        "reason",
        "one line: why restart",
      );
      const r = await askPerson(
        "den_restart_server",
        "den_restart",
        { reason },
        a,
        ctx,
        `Den stopped answering after the ask: if it was allowed, Den is restarting. ${RESTART_NEXT}`,
      );
      return typeof r === "string"
        ? r
        : { ...(r as object), next: RESTART_NEXT };
    },
  },
  {
    name: "den_update",
    title: "Update Den",
    description:
      "Update this Den to another version from npm (`latest` by default, or one like 0.4.44), then restart on it. Den saves the pin, installs, runs the new version's doctor (Den's line when it is back says what it found, and so do release_status's doctor results), and restarts; if the new version isn't up in time it rolls back by itself and tells you why. Only for a Den installed from npm in the distribution; a Den run from a checkout is updated with git. When Den is up again it types \"Server is back on <version> (pid …)\" to you: end your turn after this call. With server_agent.self_update: auto your own ask runs at once; with ask (the default) it is held for the person. A project's agent's ask is always held for a person's Allow." + // words-ok: SRV-1's own line
      HELD,
    action: true,
    shape: {
      version: z
        .string()
        .max(64)
        .optional()
        .describe("latest (the default), or an exact version like 0.4.44"),
      reason: z
        .string()
        .max(300)
        .describe("One line for the person and the audit trail: why update"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const reason = needArg("den_update", a, "reason", "one line: why update");
      const r = await askPerson(
        "den_update",
        "den_update",
        { version: str(a.version) ?? "latest", reason },
        a,
        ctx,
        `Den stopped answering after the ask: if it was allowed, Den is updating and restarting. ${UPDATE_NEXT}`,
        ctx.scope ? updateWaitingScoped : undefined,
      );
      return typeof r === "string"
        ? r
        : { ...(r as object), next: UPDATE_NEXT };
    },
  },
  {
    name: "agent_create",
    title: "Add an agent",
    description:
      "Start a new agent in a project, with one of the personas (`persona`, its id: personas lists them), as `agents start` does. It works in `repo` (one of the project's repos) or `folder` (inside the project), else in the project's first repo. `mode` is the project's mode or stricter (ask < edits < auto < all); with none given, the project's. A project's agent adds agents to its own project only (`project` defaults to it); Den's own agent, to any project." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project it works in (a project's agent: its own)"),
      persona: z.string().describe("A persona's id"),
      name: z
        .string()
        .max(64)
        .optional()
        .describe("A name to tell it apart (default: the persona's)"),
      runtime: z
        .string()
        .optional()
        .describe("The runtime (default: the persona's)"),
      mode: z
        .enum(["ask", "edits", "auto", "all"])
        .optional()
        .describe("ask, edits, auto or all; at most the project's"),
      repo: z.string().optional().describe("One of the project's repos"),
      folder: z
        .string()
        .optional()
        .describe("A folder inside the project, instead of a repo"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("agent_create", a, "project", "the project");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `agent_create: you work in project "${ctx.scope.workspace}" and can add agents there only, not to project "${project}"; nothing was asked.`,
        );
      const persona = needArg("agent_create", a, "persona", "a persona's id");
      return askPerson(
        "agent_create",
        "agent_create",
        {
          project,
          persona,
          name: str(a.name),
          runtime: str(a.runtime),
          mode: str(a.mode),
          repo: str(a.repo),
          folder: str(a.folder),
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "persona_create",
    title: "Add a persona",
    description:
      "Add a persona (a reusable role an agent starts from), as the Personas page's New persona does. The person's Allow shows every field and the instructions in full. personas lists the roles, categories and runtimes it may name. It gets an id from its name. A project's agent adds it to its project: a file in the project's repo (.den/personas) for the person to commit; Den's own agent adds this machine's own, or a project's when it names `project`." +
      HELD,
    action: true,
    shape: personaShape(false),
    async run(a, ctx) {
      return askPerson(
        "persona_create",
        "persona_create",
        personaArgs(a),
        a,
        ctx,
      );
    },
  },
  {
    name: "persona_update",
    title: "Change a persona",
    description:
      "Change a persona (`id`), giving only the fields that change. A project's agent changes its project's personas (its repos' .den/personas files); Den's own agent changes this machine's own, or a project's when it names `project`. A built-in persona, or one the distribution ships, can't change: add a copy with persona_create." +
      HELD,
    action: true,
    shape: personaShape(true),
    async run(a, ctx) {
      const id = needArg("persona_update", a, "id", "the persona's id");
      return askPerson(
        "persona_update",
        "persona_update",
        { id, ...personaArgs(a) },
        a,
        ctx,
      );
    },
  },
  {
    name: "repo_clone",
    title: "Clone a repo",
    description:
      "Clone a repo into the folder Den finds repos in: `source` is owner/name (GitHub, with the person's gh login) or a git URL (with git and the person's own credentials). A folder that is there already is refused: add it with repo_add instead. Then draft its manifest (manifest_draft) and ask to add it (repo_add). Den's own agent asks this; the folder is shared by every project." +
      HELD,
    action: true,
    shape: {
      source: z.string().describe("owner/name (GitHub), or the repo's git URL"),
      name: z
        .string()
        .optional()
        .describe("The folder's name (default: the repo's)"),
      branch: z
        .string()
        .optional()
        .describe("The branch to check out (default: the repo's default)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const source = needArg(
        "repo_clone",
        a,
        "source",
        "owner/name or a git URL",
      );
      return askPerson(
        "repo_clone",
        "repo_clone",
        { source, name: str(a.name), branch: str(a.branch) },
        a,
        ctx,
      );
    },
  },
  {
    name: "project_mode",
    title: "Set a project's mode",
    description:
      "Set the mode a project's agents start in (ask, edits, auto or all), or none to clear it (they then follow the install's mode, else their persona's). The person's Allow shows the change. New agents start in it; running agents switch after their current turn, in the same conversation. A project's agent sets its own project's mode; Den's own agent any project's." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      mode: z
        .enum(["ask", "edits", "auto", "all", "none"])
        .describe("The mode, or none to clear it"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("project_mode", a, "project", "the project");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `project_mode: you work in project "${ctx.scope.workspace}" and can set its mode only, not project "${project}"'s; nothing was asked.`,
        );
      const mode = needArg(
        "project_mode",
        a,
        "mode",
        "ask, edits, auto, all or none",
      );
      return askPerson(
        "project_mode",
        "project_mode",
        { project, mode: mode === "none" ? null : mode },
        a,
        ctx,
      );
    },
  },
  {
    name: "project_agent_cap",
    title: "Set a project's agent cap",
    description:
      "Set how many of a project's agents may run at once (`max`, a whole number), or 0 to clear it and use the install's agents.max_per_project. It can only be lower than the install's when that is set. The person's Allow shows the change; raising it is always the person's own Allow. A start past the cap is refused and says so. A project's agent sets its own project's; Den's own agent any project's." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      max: z
        .number()
        .int()
        .min(0)
        .describe("Agents at once, or 0 for the install's"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("project_agent_cap", a, "project", "the project");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `project_agent_cap: you work in project "${ctx.scope.workspace}" and can set its cap only, not project "${project}"'s; nothing was asked.`,
        );
      return askPerson(
        "project_agent_cap",
        "project_agent_cap",
        { project, max: a.max as number } as Args,
        a,
        ctx,
      );
    },
  },
  {
    name: "hub_project_create",
    title: "Create a Hub project for a project",
    description:
      "Ask Hub to create a new Hub project for a project that isn't linked to one, named `name` (default: the project's name), and link the project to it. Hub holds it for an owner of the company, who allows it in Hub; Den links the project by itself once they do, and Hub tells you what they decided. A project already linked, or with an ask waiting, is refused. A project's agent asks for its own project; Den's own agent for any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      name: z
        .string()
        .optional()
        .describe(
          "The Hub project's name, up to 80 characters (default: the project's)",
        ),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("hub_project_create", a, "project", "the project");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `hub_project_create: you work in project "${ctx.scope.workspace}" and can ask for it only, not project "${project}"; nothing was asked.`,
        );
      return askPerson(
        "hub_project_create",
        "hub_project_create",
        { project, name: str(a.name) },
        a,
        ctx,
      );
    },
  },
  {
    name: "hub_link",
    title: "Link a project to an existing Hub project",
    description:
      "Link a project to an existing Hub project, named by its id or slug as the connected Hub lists it (never its name), as `hub link` does. A project already linked to another is relinked: the Allow shows what it is now and what it will be. One the connected Hub doesn't list (an id from another Hub, say) is refused, saying so. Hub's own tools list its projects and their ids. A project's agent links its own project; Den's own agent any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      hub: z
        .string()
        .describe(
          "The Hub project's id (or its slug), as the connected Hub lists it",
        ),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("hub_link", a, "project", "the project");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `hub_link: you work in project "${ctx.scope.workspace}" and can link it only, not project "${project}"; nothing was asked.`,
        );
      const hub = needArg("hub_link", a, "hub", "the Hub project's id or slug");
      return askPerson("hub_link", "hub_link", { project, hub }, a, ctx);
    },
  },
  {
    name: "project_mcp_add",
    title: "Add an HTTP MCP server to a project",
    description:
      "Add an HTTP MCP server (`name`, `url`) for a project's agents. `bearer`, when it needs one, is the name of a secrets.refs entry the person has set: never a token itself. Den reads the bearer from the install's store at each call; it is never in an agent's files or env. The person's own Allow always decides. Agents get it at their next start or resume. A project's agent adds to its own project; Den's own agent to any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      name: z
        .string()
        .describe("Its name: lower-case letters, digits, - and _"),
      url: z
        .string()
        .describe(
          "Its Streamable HTTP address: https, or http to this machine",
        ),
      bearer: z
        .string()
        .optional()
        .describe("The name of a secrets.refs entry, never a value"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : needArg("project_mcp_add", a, "project", "the project");
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `project_mcp_add: you work in project "${ctx.scope.workspace}" and can add to it only, not project "${project}"; nothing was asked.`,
        );
      const name = needArg("project_mcp_add", a, "name", "its name");
      const url = needArg("project_mcp_add", a, "url", "its address");
      return askPerson(
        "project_mcp_add",
        "project_mcp_add",
        { project, name, url, bearer: str(a.bearer) },
        a,
        ctx,
      );
    },
  },
  {
    name: "project_mcp_remove",
    title: "Remove an HTTP MCP server from a project",
    description:
      "Remove one of a project's extra HTTP MCP servers (`name`), so its agents no longer get it. The person's own Allow always decides. Agents lose it at their next start or resume. A project's agent removes from its own project; Den's own agent from any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      name: z.string().describe("Its name, as the project's MCP list shows it"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = projectMcpProject("project_mcp_remove", a, ctx);
      const name = needArg("project_mcp_remove", a, "name", "its name");
      return askPerson(
        "project_mcp_remove",
        "project_mcp_remove",
        { project, name },
        a,
        ctx,
      );
    },
  },
  {
    name: "project_mcp_update",
    title: "Change a project's HTTP MCP server",
    description:
      "Change one of a project's extra HTTP MCP servers (`name`): a new `url`, a new `bearer` (the name of a secrets.refs entry the person has set: never a token itself), or `bearer: null` to send none. The person's own Allow always decides. Agents get the change at their next start or resume. A project's agent changes its own project's; Den's own agent any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      name: z.string().describe("Its name, as the project's MCP list shows it"),
      url: z
        .string()
        .optional()
        .describe(
          "Its new Streamable HTTP address: https, or http to this machine",
        ),
      bearer: z
        .string()
        .nullable()
        .optional()
        .describe(
          "The name of a secrets.refs entry, never a value; null: none",
        ),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = projectMcpProject("project_mcp_update", a, ctx);
      const name = needArg("project_mcp_update", a, "name", "its name");
      return askPerson(
        "project_mcp_update",
        "project_mcp_update",
        {
          project,
          name,
          url: str(a.url),
          bearer: a.bearer === null ? null : str(a.bearer),
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "project_event_feed_add",
    title: "Add an app's event feed to a project",
    description:
      "Add an app's event feed (`name`, `agent`, `url`) to a project: Den keeps the app's event stream (SSE) open and types `agent` (one of the project's agents) a short line when events are unread; it reads them with app_feed_read. `bearer`, when the stream needs one, is the name of a secrets.refs entry: never a token itself (a value is refused, and never echoed). An optional list address answers the events after a cursor. A feed with a bearer, or whose address is this machine or a private network, always waits for the person's own Allow. A public feed with no bearer follows the approval policy: on a personal install it applies at once and the person can Undo it; on a strict one it waits for the person's Allow. Den's own address and its Hub's are refused. A project's agent adds to its own project; Den's own agent to any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      name: z
        .string()
        .describe("Its name: lower-case letters, digits, - and _"),
      agent: z.string().describe("The id of the project's agent it goes to"),
      url: z
        .string()
        .describe("The stream's address: https, or http to this machine"),
      bearer: z
        .string()
        .optional()
        .describe("The name of a secrets.refs entry, never a value"),
      list_url: z
        .string()
        .optional()
        .describe("Optional: the address that lists events after a cursor"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = projectMcpProject("project_event_feed_add", a, ctx);
      const name = needArg("project_event_feed_add", a, "name", "its name");
      const agent = needArg(
        "project_event_feed_add",
        a,
        "agent",
        "the agent it goes to",
      );
      const url = needArg("project_event_feed_add", a, "url", "its address");
      return askPerson(
        "project_event_feed_add",
        "project_event_feed_add",
        {
          project,
          name,
          agent,
          url,
          bearer: str(a.bearer),
          list_url: str(a.list_url),
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "project_event_feed_remove",
    title: "Remove an app's event feed from a project",
    description:
      "Remove one of a project's app event feeds (`name`): Den closes its stream and types its agent no more lines about it. The approval policy decides: on a personal install it applies at once and the person can Undo it; on a strict one it waits for the person's Allow. A project's agent removes from its own project; Den's own agent from any." +
      HELD,
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      name: z
        .string()
        .describe("Its name, as the project's feed list shows it"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = projectMcpProject("project_event_feed_remove", a, ctx);
      const name = needArg("project_event_feed_remove", a, "name", "its name");
      return askPerson(
        "project_event_feed_remove",
        "project_event_feed_remove",
        { project, name },
        a,
        ctx,
      );
    },
  },
  {
    name: "agent_folder",
    title: "Move an agent's folder",
    description:
      "Move an agent (`agent`, its id) to a repo of its project, or a folder in it. A running agent is stopped, moved and started fresh there (a new conversation; the old one stays in its history); a stopped one stays stopped. The person's Allow shows where from and where to. A project's agent moves its own project's agents, itself too (it stops on Allow). Den's own agent never moves." +
      HELD,
    action: true,
    shape: {
      agent: z.string().describe("The agent's id"),
      repo: z.string().optional().describe("A repo of its project"),
      folder: z
        .string()
        .optional()
        .describe("A folder inside its project, instead of a repo"),
      project: z
        .string()
        .optional()
        .describe("Its project (default: the one it is in)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const agent = needArg("agent_folder", a, "agent", "the agent's id");
      const project = ctx.scope ? ctx.scope.workspace : str(a.project);
      return askPerson(
        "agent_folder",
        "agent_folder",
        {
          agent,
          repo: str(a.repo),
          folder: str(a.folder),
          project,
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "agent_stop",
    title: "Stop a batch of agents",
    description:
      "Stop agents of your own project (`agents`: a list of { agent, reason }, a one-line reason each), so one Allow covers the batch. The Allow shows each agent, its reason, and whether it is mid-turn: a mid-turn agent stops after its turn. A stopped agent stays resumable; `remove: true` stops each and then removes it (its history stays in the audit), and refuses an agent with a pending held write or an open ask, saying which. Self-end: your own id alone needs no Allow: Den stops you after your turn ends (and removes you with `remove: true`); that is how a worker ends once its PR merges. Den's own agent is never named, and no other project's agent." +
      HELD,
    action: true,
    shape: {
      agents: z
        .array(
          z.object({
            agent: z.string().describe("The agent's id"),
            reason: z.string().describe("Why, in one line"),
          }),
        )
        .describe("The agents to stop, each with its reason"),
      remove: z
        .boolean()
        .optional()
        .describe("Remove each agent after it stops (default: false)"),
      project: z
        .string()
        .optional()
        .describe("Their project (default: the one you work in)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      if (!Array.isArray(a.agents) || a.agents.length === 0)
        throw new Refusal(
          "agent_stop: agents is required: a list of { agent, reason }",
        );
      const project = ctx.scope ? ctx.scope.workspace : str(a.project);
      return askPerson(
        "agent_stop",
        "agent_stop",
        {
          agents: a.agents,
          remove: a.remove === true ? true : undefined,
          project,
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "agent_mode",
    title: "Make an agent follow its project's mode",
    description:
      "Clear an agent's own mode (`agent`, its id), so it follows its project's mode again (else the install's, else its persona's). The person's own Allow shows what it lets the agent do; a running agent restarts after its turn, on the same conversation, in that mode. A project's agent asks for its own project's agents; Den's own agent for any. Setting a mode of its own is a person's." +
      HELD,
    action: true,
    shape: {
      agent: z.string().describe("The agent's id"),
      project: z
        .string()
        .optional()
        .describe("Its project (default: the one it is in)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const agent = needArg("agent_mode", a, "agent", "the agent's id");
      const project = ctx.scope ? ctx.scope.workspace : str(a.project);
      return askPerson("agent_mode", "agent_mode", { agent, project }, a, ctx);
    },
  },
  {
    name: "agent_sandbox_set",
    title: "Turn an agent's sandbox off or on",
    description:
      "Turn one agent's sandbox off (`on: false`) or back on (`on: true`), so the person never edits config/local/user.yml by hand. `agent` is its id; `reason` says what it needs that the sandbox blocks (required to turn it off, one line). Off widens what the agent may do: it always waits for the person's own Allow, and the Review says so when an agent asks for itself. Back on runs as the approval policy says. Den writes only agents.<id>.sandbox, and restarts a running agent after its turn, on the same conversation. A project's agent asks for its own project's agents; Den's own agent for any." +
      HELD,
    action: true,
    shape: {
      agent: z.string().describe("The agent's id"),
      on: z.boolean().describe("true: back in the sandbox; false: out of it"),
      reason: z
        .string()
        .max(300)
        .optional()
        .describe("What it needs that the sandbox blocks (required for off)"),
      project: z
        .string()
        .optional()
        .describe("Its project (default: the one it is in)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const agent = needArg("agent_sandbox_set", a, "agent", "the agent's id");
      const project = ctx.scope ? ctx.scope.workspace : str(a.project);
      return askPerson(
        "agent_sandbox_set",
        "agent_sandbox_set",
        {
          agent,
          on: a.on,
          ...(str(a.reason) ? { reason: str(a.reason) } : {}),
          ...(project ? { project } : {}),
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "setting_change",
    title: "Change one of Den's settings",
    description:
      "Propose one of Den's settings, `key` = `value`, for the person to Allow, so they never edit config/local/user.yml by hand. `key` is the setting's dotted name as `config` and Settings know it (e.g. sessions.max_concurrent, agents.max_concurrent, web.agent_view, held_writes.wait_minutes); `value` is its new value (a number, true/false, text or a list), or null for Den's default; `reason` says why, in one line. Den checks the key and value with its own parser before anything is held: an unknown key or a refused value comes back at once, with why. The person sees the key, its value now, the new one and the reason. A setting that widens what agents can do (an agent's grants or sandbox, mcp.actions, web.edge_unattested, the approval policy and the like) waits for the person's own Allow. On Allow Den writes only that key, keeps a copy of the file and notes the change in the audit. A setting Den reads when it starts says so: then ask for den_restart_server." +
      HELD,
    action: true,
    shape: {
      key: z.string().max(200).describe("The setting's dotted name"),
      value: z
        .union([
          z.string(),
          z.number(),
          z.boolean(),
          z.null(),
          z.array(z.union([z.string(), z.number()])),
        ])
        .describe("Its new value; null puts Den's default back"),
      reason: z.string().max(300).describe("Why it should change (one line)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const key = needArg(
        "setting_change",
        a,
        "key",
        "the setting's dotted name",
      );
      return askPerson(
        "setting_change",
        "setting_change",
        { key, value: a.value ?? null, reason: str(a.reason) ?? "" },
        a,
        ctx,
      );
    },
  },
  {
    name: "gate_settings_set",
    title: "Change this machine's gate slot settings",
    description:
      "Issue 1395: propose a change to this machine's gate slot settings (Settings › Gate: the gates folder's settings.json, which setting_change can't reach), so the person never edits the file by hand. `settings` maps each key to its new value, with Settings › Gate's names and ranges (e.g. gate.cpu_slots, gate.local_browser_slots, gate.reap_grace_seconds, gate.priority_agents as 0 or 1; the gate. prefix may be left off; null puts a key's default back); `reason` says why, in one line. Den checks every key and value before anything is held: an unknown key, a value out of range or no change comes back at once, with why, and nothing is written. The person sees each key's value now and the new one. On a personal install it's written at once and the person is told; on a strict one it follows the person's choice for Limits and performance, and gate.browser_requires_container going to 0 waits for their own Allow. Den writes them under the gate's lock, all or none, and the slot log names who asked." +
      HELD,
    action: true,
    shape: {
      settings: z
        .record(z.string(), z.union([z.number(), z.string(), z.null()]))
        .describe(
          "Each key (gate.<name>, as Settings › Gate) and its new value",
        ),
      reason: z.string().max(300).describe("Why they should change (one line)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      return askPerson(
        "gate_settings_set",
        "gate_settings_set",
        { settings: a.settings ?? {}, reason: str(a.reason) ?? "" },
        a,
        ctx,
      );
    },
  },
  {
    name: "gate_runner_token_create",
    title: "Make a gate-only token for a CI runner",
    description:
      "Issue 621: a token a CI job in a runner VM uses to take this machine's gate slots over HTTP (ask, renew, release; docs/gate-slots.md). It can do nothing else in Den. `name`: the runner's name, as `gate status` will show it. Always the person's own Allow; on Allow the token is in this tool's result (or approval_check's) once, and never again: store it as the CI system's secret at once, and never print it or put it in a file, a log or a message. Deny makes nothing." +
      HELD,
    action: true,
    shape: {
      name: z
        .string()
        .describe(
          "The runner's name: letters, digits, dot, dash or underscore (ci-linux)",
        ),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const name = needArg(
        "gate_runner_token_create",
        a,
        "name",
        "the CI runner's name",
      );
      return askPerson(
        "gate_runner_token_create",
        "gate_runner_token_create",
        { name },
        a,
        ctx,
      );
    },
  },
  ...gateBoxTools({ ask: askPerson, noteArg, askArg, held: HELD }),
  {
    name: "host_restart",
    title: "Restart the terminal host when agents are idle",
    description:
      "Issue 731: doctor's fix when its terminal host row says a restart is needed and Den's own restart of it failed or is not known to have run. On the person's Allow, Den waits until no agent is mid-turn (at most sessions.host_restart_wait_seconds), restarts the terminal host on the installed Den, resumes the agents it ran and records it in the activity trail (terminal-host). Open terminals end. Never stop the terminal host any other way: that stops every agent at once. Refused while Den is already waiting to restart it (doctor says since when). Den's own agent only; always the person's own Allow." +
      HELD,
    action: true,
    shape: {
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      refuseScoped("host_restart", ctx.scope);
      return askPerson("host_restart", "host_restart", {}, a, ctx);
    },
  },
  {
    name: "web_url_set",
    title: "Propose this install's address",
    description:
      "Issue 869: when this install's address (web.url) is wrong or missing, propose the right one instead of asking the person to type a command. Check it first: the name answers (curl it) and an edge route sends it to this Den (edge_status). Den checks it answers as this Den, at the ask and again at the Allow; an address that doesn't is never written. On the person's Allow it is saved as confirmed, the way Settings' address saves it, takes effect without a restart, and Den tells the connected Hub. Den's own agent only; always the person's own Allow." +
      HELD,
    action: true,
    shape: {
      url: z
        .string()
        .describe(
          "The address other machines open, e.g. https://den.example.com (never localhost)",
        ),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      refuseScoped("web_url_set", ctx.scope);
      return askPerson(
        "web_url_set",
        "web_url_set",
        { url: str(a.url) },
        a,
        ctx,
      );
    },
  },
  {
    name: "gate_runner_entry_set",
    title: "Let a repo's CI jobs run on a test box",
    description:
      "Issue 642: a CI runner entry, set or changed: `repo`'s jobs whose runs-on labels are all in `labels` may run on the test box `box` (one a person set), at most `slots` at a time; `heavy` (default true) means each job takes one of the box's gate slots, so it never runs beside another heavy job there; `routing_variable` is the repo variable that sends its jobs to the box or back to hosted runners; `owner` says who answers for it. Settings only: nothing starts a runner yet. It widens what runs on a box: always the person's own Allow. `gate runner list` shows the entries." +
      HELD,
    action: true,
    shape: {
      repo: z.string().describe("owner/name"),
      box: z.string().describe("A test box's name (gate box list)"),
      labels: z
        .array(z.string())
        .describe("The runner labels its jobs ask for (runs-on)"),
      routing_variable: z
        .string()
        .describe("The repo variable that routes its jobs (CI_RUNNER)"),
      slots: z
        .number()
        .int()
        .optional()
        .describe("Its jobs on the box at once (default 1)"),
      heavy: z
        .boolean()
        .optional()
        .describe("Each job takes a box gate slot (default true)"),
      owner: z.string().describe("Who answers for it, in words"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const repo = needArg("gate_runner_entry_set", a, "repo", "owner/name");
      const box = needArg("gate_runner_entry_set", a, "box", "a test box");
      return askPerson(
        "gate_runner_entry_set",
        "gate_runner_entry_set",
        {
          repo,
          box,
          labels: a.labels,
          routing_variable: a.routing_variable,
          owner: a.owner,
          ...(a.slots !== undefined ? { slots: a.slots } : {}),
          ...(a.heavy !== undefined ? { heavy: a.heavy } : {}),
        },
        a,
        ctx,
      );
    },
  },
  {
    name: "service_try",
    title: "Start one service",
    description:
      "Start one service locally (`up`, as the Services page does) and report how it went: the exit code and the last lines of output. A `workspace` that is not active is activated on the same Allow." +
      HELD,
    action: true,
    shape: {
      service: z.string().describe("The service: <repo> or <repo>/<service>"),
      workspace: workspaceArg,
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const service = needArg(
        "service_try",
        a,
        "service",
        "<repo> or <repo>/<service>",
      );
      return askPerson(
        "service_try",
        "service_try",
        { service, workspace: str(a.workspace) },
        a,
        ctx,
      );
    },
  },
  {
    name: "verify_run",
    title: "Run Verify checks",
    description:
      "Run the project's Verify checks (the `verify:` block's modules) on one environment, and answer the verdict and exit code (0 passed, 1 failed, 3 nothing ran). scope `changed` (the default): smoke, plus checks whose watched files changed since their last result, plus the layers that depend on them; nothing changed means nothing ran (exit 3). scope `all`: every check; `modules`: just those. On local it runs at once (on when mcp.actions lists run_tests). On any other environment the person allows the plan first: they see each check, its mark (enforced, declared read-only, reads code only, declared by the service) and what can't run." +
      HELD,
    action: true,
    shape: {
      env: z.string().optional().describe("The environment (default local)"),
      scope: z
        .enum(["changed", "all"])
        .optional()
        .describe("What changed (default), or everything"),
      modules: z
        .array(z.string())
        .optional()
        .describe("Just these checks, like web/checkout"),
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      note: noteArg,
    },
    async run(a, ctx) {
      const env = str(a.env) ?? "local";
      const project = ctx.scope ? ctx.scope.workspace : str(a.project);
      const modules = Array.isArray(a.modules)
        ? (a.modules as unknown[]).filter(
            (m): m is string => typeof m === "string",
          )
        : [];
      const body = {
        ...(project ? { project } : {}),
        env,
        scope: str(a.scope) ?? "changed",
        ...(modules.length ? { modules } : {}),
      };
      if (env === "local") {
        if (!ctx.cfg.actions.includes("run_tests"))
          throw new Refusal(
            "verify_run on local runs commands on this machine: it is on when mcp.actions lists run_tests. Nothing ran.",
          );
        return ctx.api.get("/api/verify/run", {}, "POST", body);
      }
      const plan = (await ctx.api.get(
        "/api/verify/plan",
        {},
        "POST",
        body,
      )) as {
        nothingToRun?: boolean;
        reason?: string;
      };
      if (plan?.nothingToRun)
        return {
          verdict: "nothing ran",
          exitCode: NOTHING_RAN_EXIT,
          ...(plan.reason ? { reason: plan.reason } : {}),
          env,
          ...(project ? { project } : {}),
        };
      return askPerson("verify_run", "verify_run", body, a, ctx);
    },
  },
  {
    ...agentImportTool,
    description: agentImportTool.description + HELD,
    shape: { ...agentImportTool.shape, note: noteArg, ask: askArg },
  },
  {
    name: "approval_policy",
    title: "Change the approval policy",
    description:
      "Ask the person to change Den's approval policy: the install's (every project), or one project's with `project`. `approvals` is the whole setting: { policy: auto | notify | ask, writes: { <write>: auto | notify | ask }, watch: [project:<name>, repo:<name>, …], critical: [<write>, …] }, or null to clear it. It always waits for the person's Allow: only a person changes the policy without one. A project's agent asks for its own project only.",
    action: true,
    shape: {
      project: z
        .string()
        .optional()
        .describe("The project (omit: the install's policy, every project)"),
      approvals: z
        .union([z.record(z.string(), z.unknown()), z.null()])
        .describe("The setting: { policy, writes, watch, critical }, or null"),
      note: noteArg,
    },
    async run(a, ctx) {
      if (a.approvals === undefined)
        throw new Refusal(
          "approval_policy: give approvals ({ policy, writes, watch, critical }, or null)",
        );
      return askPerson(
        "approval_policy",
        "approval_policy",
        {
          project: str(a.project),
          approvals: a.approvals as unknown,
        } as Args,
        a,
        ctx,
      );
    },
  },
  {
    name: "pr_close",
    title: "Close a pull request",
    description:
      "Close a stale or superseded pull request after a Hub note says so: `repo` (owner/name), `pr` (its number) and `comment` (why, posted on the pull request; name what supersedes it). Nothing is merged and no branch is deleted. A project's agent closes for its own project." +
      HELD,
    action: true,
    shape: {
      repo: z.string().describe("The GitHub repo, owner/name"),
      pr: z.number().int().positive().describe("The pull request number"),
      comment: z
        .string()
        .describe(
          "Posted on the pull request: why it closes (stale, or superseded by which)",
        ),
      project: z
        .string()
        .optional()
        .describe("The project (default: the one you work in)"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const project = ctx.scope
        ? (str(a.project) ?? ctx.scope.workspace)
        : str(a.project);
      if (ctx.scope && project !== ctx.scope.workspace)
        throw new ScopeRefusal(
          `pr_close: you work in project "${ctx.scope.workspace}" and close pull requests for it only, not project "${project}"; nothing was asked.`,
        );
      const repo = needArg("pr_close", a, "repo", "owner/name");
      const pr = typeof a.pr === "number" ? a.pr : Number(str(a.pr));
      if (!Number.isSafeInteger(pr) || pr < 1)
        throw new Refusal("pr_close: give pr (the pull request number).");
      const comment = needArg(
        "pr_close",
        a,
        "comment",
        "why it closes, posted on the pull request",
      );
      return askPerson(
        "pr_close",
        "pr_close",
        { project, repo, pr, comment } as Args,
        a,
        ctx,
      );
    },
  },
  {
    name: "report",
    title: "Report an issue",
    description:
      "Report an issue with Den, the same as the Report button on every page: it goes to one of this install's report destinations as a GitHub issue filed as your person, with the Den version, the page you name and an optional screenshot. Secrets, tokens, emails, IP addresses and store references are removed first, as on the page. With no `title`: lists the destinations, each with who can see it (Public repository, Private repository, or Visibility not known), and files nothing. To a public destination, or one whose visibility is not known, it always waits for the person's Allow, and they see exactly what will be posted; to a private one Den's approval policy decides. `screenshot` is a PNG file's path on this machine: it is posted as it is (nothing in it is masked), so leave out anything private. An open report with the same title is answered with its number: ask again with `addTo` (a comment there) or `fileNew`." +
      " A request waits up to " +
      HELD_WAIT +
      " for the person (held_writes.wait_minutes); this call waits up to 2 minutes for the answer, then returns the request id for approval_check.",
    action: true,
    shape: {
      title: z
        .string()
        .max(200)
        .optional()
        .describe("The report's title (none: list the destinations)"),
      kind: z
        .enum(["bug", "idea", "question"])
        .optional()
        .describe("bug (the default), idea or question"),
      description: z
        .string()
        .max(20_000)
        .optional()
        .describe("What happened, what you expected, how to see it again"),
      page: z
        .string()
        .max(2000)
        .optional()
        .describe("The page it is about (its path, e.g. /agents)"),
      repo: z
        .string()
        .optional()
        .describe(
          "The destination, owner/name (default: the first one the list gives)",
        ),
      screenshot: z
        .string()
        .optional()
        .describe("A PNG file's path on this machine, posted with the report"),
      addTo: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Add it as a comment to this open report instead"),
      fileNew: z
        .boolean()
        .optional()
        .describe("true: file a new one even though one has the same title"),
      note: noteArg,
      ask: askArg,
    },
    async run(a, ctx) {
      const title = str(a.title)?.trim();
      if (!title) {
        const info = (await ctx.api.get("/api/report")) as {
          enabled?: unknown;
          repos?: { repo?: unknown; visibility?: unknown }[];
        };
        if (info.enabled === false)
          return "Reports are turned off here (feedback.enabled: false).";
        const repos = Array.isArray(info.repos) ? info.repos : [];
        return repos.length
          ? `This install's report destinations:\n${repos
              .map(
                (r) =>
                  `- ${String(r.repo)}: ${visibilityWords(r.visibility)}${visibleToEveryone(r.visibility) ? " (a report there waits for the person's Allow)" : ""}`,
              )
              .join("\n")}`
          : "This install has no report destination.";
      }
      const kind = str(a.kind) ?? "bug";
      const args: Args = {
        kind,
        title,
        ...(str(a.description) !== undefined
          ? { description: str(a.description) }
          : {}),
        ...(str(a.page)?.trim() ? { page: str(a.page)!.trim() } : {}),
        ...(str(a.repo)?.trim() ? { repo: str(a.repo)!.trim() } : {}),
        ...(typeof a.addTo === "number" ? { addTo: a.addTo } : {}),
        ...(a.fileNew === true ? { fileNew: true } : {}),
      };
      const file = str(a.screenshot)?.trim();
      if (file) {
        let shot: string;
        try {
          shot = shotFileDataUrl(path.resolve(file));
        } catch (e) {
          throw new Refusal(
            `report: ${(e as Error).message}; nothing was asked.`,
          );
        }
        const saved = (await ctx.api.get("/api/report/drafts", {}, "POST", {
          kind,
          title,
          description: args.description ?? "",
          ...(args.repo ? { repo: args.repo } : {}),
          sections: {},
          redact: true,
          shot,
        })) as { draft?: { id?: unknown } };
        const id = saved?.draft?.id;
        if (typeof id !== "string")
          throw new Refusal(
            "report: the screenshot wasn't kept; nothing was asked.",
          );
        args.draftId = id;
      }
      return askPerson("report", "report", args, a, ctx);
    },
  },
];

export const APPROVAL_TOOL_NAMES: readonly string[] = APPROVAL_TOOLS.map(
  (t) => t.name,
);
