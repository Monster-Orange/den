import { criticalShell, isWriteKind, listAct } from "./write-kinds.js";
import { watchShell } from "./watch-picks.js";
import {
  renderRuntimes,
  runtimesAct,
  runtimesShell,
} from "./settings-ui-runtimes.js";
import {
  renderProjectActive,
  renderProjectCliDefault,
  renderDefaultProject,
  shellDefaultProject,
  actDefaultProject,
  renderProjectDelete,
  shellProjectActive,
  shellProjectCliDefault,
  shellProjectDelete,
  actProject,
} from "./settings-ui-project-actions.js";
import { themeNotice, themeOptions } from "/appearance.js";
import {
  browserTimeZone,
  setTimeZone,
  timeZones,
  upgradeTimes,
} from "/kit/time.js";
import { L, effective, graphRow, seg } from "./settings-common.js";
import { editorAct, editorShell } from "./settings-kit-editor.js";
import { orderAct, orderShell } from "./settings-kit-order.js";
import {
  renderAppFeeds,
  renderHubProject,
  renderProjectColour,
  renderProjectMcp,
  renderProjectMode,
  renderProjectName,
  renderProjectOrder,
} from "./settings-ui-projects.js";

const listOf = (s) =>
  String(s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const classList = (order, map) => [
  ...new Set([
    ...listOf(order),
    ...listOf(map)
      .map((e) => e.slice(e.indexOf("=") + 1).trim())
      .filter(Boolean),
  ]),
];
export function projectClass(map, ws) {
  if (!ws) return "";
  for (const e of listOf(map)) {
    const i = e.indexOf("=");
    if (i > 0 && e.slice(0, i).trim() === ws) return e.slice(i + 1).trim();
  }
  return "";
}
export function withProjectClass(map, ws, cls) {
  const rest = listOf(map).filter((e) => {
    const i = e.indexOf("=");
    return !(i > 0 && e.slice(0, i).trim() === ws);
  });
  const out = cls ? [`${ws}=${cls}`, ...rest] : rest;
  return out.length ? out.join(",") : null;
}

export const PAGE_ROWS = [
  {
    id: "appearance.mode",
    category: "appearance",
    label: "Mode",
    description: "System follows your computer's light or dark setting.",
    keywords: ["dark", "light", "system", "color scheme", "theme"],
    scope: "user",
    control: seg([
      { value: "system", label: "System" },
      { value: "dark", label: "Dark" },
      { value: "light", label: "Light" },
    ]),
    keys: ["appearance.mode"],
    read: (ctx) => ctx.appearance.mode,
    write: (v, ctx) => ctx.setAppearance({ mode: v }),
  },
  {
    id: "appearance.theme",
    category: "appearance",
    label: "Theme",
    description:
      "Org default follows the distribution's theme. Picking a theme by name keeps it, even when the distribution changes its own.",
    keywords: [
      "theme",
      "brand",
      "colors",
      "palette",
      "swatches",
      "org default",
    ],
    scope: "user",
    control: {
      type: "theme",
      options: (ctx) =>
        themeOptions(
          ctx.appearance.themes,
          ctx.appearance.prefsTheme,
          ctx.appearance.orgDefault,
        ),
      notice: (ctx) =>
        themeNotice(
          ctx.appearance.themes,
          ctx.appearance.prefsTheme,
          ctx.appearance.active,
        ),
    },
    keys: ["appearance.theme"],
    read: (ctx) => ctx.appearance.prefsTheme || "",
    write: (v, ctx) => ctx.setAppearance({ theme: v || null }),
  },
  {
    id: "language",
    category: "appearance",
    label: "Language",
    description:
      "The language of Den's own words. Names, logs and command output stay as they are. Changing it reloads the page.",
    keywords: [
      "language",
      "locale",
      "translation",
      "english",
      "japanese",
      "spanish",
      "日本語",
      "español",
    ],
    scope: "user",
    control: {
      type: "seg",
      options: (ctx) =>
        (ctx.shell?.languages?.() ?? []).map((l) => ({
          value: l.id,
          label: l.name,
        })),
    },
    keys: ["language"],
    read: (ctx) => ctx.data.language ?? ctx.shell?.lang?.() ?? "en",
    write: (v, ctx) => ctx.shell.setLanguage(v),
  },
  {
    id: "time_zone",
    category: "appearance",
    label: "Time zone",
    description:
      "Dates and times on these pages show in this zone. They are stored the same either way.",
    keywords: ["time zone", "timezone", "zone", "clock", "date", "time", "utc"],
    scope: "user",
    control: {
      type: "select",
      options: (ctx) => {
        const own = browserTimeZone();
        const zones = timeZones();
        const picked = ctx.data.time_zone;
        if (picked && !zones.includes(picked)) zones.unshift(picked);
        return [
          {
            value: "",
            label: L("set.ui.tzBrowser", "Your browser's ({zone})", {
              zone: own,
            }),
          },
          ...zones.map((z) => ({ value: z, label: z.replace(/_/g, " ") })),
        ];
      },
    },
    keys: ["time_zone"],
    read: (ctx) => ctx.data.time_zone ?? "",
    write: async (v, ctx) => {
      const ok = await ctx.post({ time_zone: v || null });
      if (ok) {
        setTimeZone(v || null);
        upgradeTimes();
      }
      return ok;
    },
  },
  {
    id: "appearance.org-theme",
    category: "distribution",
    label: "Org default theme",
    description: "The theme everyone gets until they pick one (brand.theme).",
    keywords: ["theme", "brand", "org default", "distribution"],
    scope: "distribution",
    control: { type: "readonly" },
    read: (ctx) => {
      const d = ctx.data.distribution || {};
      const org = ctx.appearance.orgDefault;
      if (d.theme) return org ? `${org.name} (${d.theme})` : d.theme;
      return org
        ? L("set.ui.themeUnset", "{name} (not set: Den's own)", {
            name: org.name,
          })
        : L("set.ui.notSet", "not set");
    },
  },

  {
    id: "editor",
    category: "editor",
    label: "Default IDE",
    description:
      "__DEN_TITLE__ opens repositories in this editor when you click ↗.",
    keywords: ["editor", "ide", "open", "code", "vscode", "cursor"],
    scope: "user",
    control: {
      type: "radio",
      options: (ctx) =>
        (ctx.data.editors || []).map((e) => ({
          value: e.key,
          label: e.name,
          disabled: !e.available,
          tags: [
            e.terminal ? L("set.ui.terminalTag", "terminal") : null,
            e.available ? null : L("set.ui.notFound", "not found"),
          ],
        })),
    },
    keys: ["editor"],
    read: (ctx) => effective(ctx.data.editors, ctx.data.editor),
    write: (v, ctx) => ctx.post({ editor: v || null }),
  },
  {
    id: "editor.open",
    category: "editor",
    label: "Open file links in",
    description:
      "⌘-click (Ctrl-click on Windows and Linux) on a file path in an agent's pane opens it here, at the line. None copies the path instead.",
    keywords: [
      "editor",
      "link",
      "path",
      "file",
      "agents",
      "vscode",
      "cursor",
      "zed",
    ],
    scope: "user",
    control: seg([
      { value: "vscode", label: "VS Code" },
      { value: "cursor", label: "Cursor" },
      { value: "zed", label: "Zed" },
      { value: "none", label: "None" },
    ]),
    keys: ["editor_open"],
    read: (ctx) => ctx.data.editor_open ?? "none",
    write: (v, ctx) => ctx.post({ editor_open: v }),
  },
  {
    id: "editor_overrides",
    category: "editor",
    label: "Per-language IDE",
    description:
      "For repos whose stack.yml names a language, open this editor instead of the default.",
    keywords: [
      "language",
      "override",
      "editor",
      "ide",
      "go",
      "python",
      "stack",
    ],
    scope: "user",
    control: {
      type: "langmap",
      languages: (ctx) => ctx.data.languages || [],
      options: (ctx) =>
        (ctx.data.editors || [])
          .filter((e) => e.available)
          .map((e) => ({ value: e.key, label: e.name })),
    },
    keys: ["editor_overrides"],
    read: (ctx) => ctx.data.editor_overrides || {},
    write: (map, ctx) =>
      ctx.post({
        editor_overrides: Object.keys(map).length > 0 ? map : null,
      }),
  },
  {
    id: "terminal",
    category: "editor",
    label: "Default terminal",
    description:
      "__DEN_TITLE__ opens a terminal to the service directory when you click >_.",
    keywords: ["terminal", "shell", "iterm", "ghostty", "console"],
    scope: "user",
    control: {
      type: "radio",
      options: (ctx) =>
        (ctx.data.terminals || []).map((t) => ({
          value: t.key,
          label: t.name,
          disabled: !t.available,
          tags: [t.available ? null : L("set.ui.notFound", "not found")],
        })),
    },
    keys: ["terminal"],
    read: (ctx) => effective(ctx.data.terminals, ctx.data.terminal),
    write: (v, ctx) => ctx.post({ terminal: v || null }),
  },

  {
    id: "shell.pages",
    category: "navigation",
    label: "Pages",
    description: "Show or hide each page, and move it within its group.",
    keywords: ["rail", "sidebar", "hide", "order", "reorder", "pages", "menu"],
    scope: "user",
    control: { type: "navlist" },
    keys: ["shell.hidden", "shell.order", "shell.folded"],
    read: (ctx) => {
      const s = ctx.shell.getState();
      return { hidden: s.hidden || [], order: s.order || [] };
    },
    write: (v, ctx) => ctx.shell.setNavPrefs(v),
  },
  {
    id: "projects.default",
    category: "projects",
    label: "Default project",
    description:
      "The project the den command and agents use when you don't name one.",
    keywords: ["default", "project", "cli"],
    scope: "user",
    control: { type: "custom", render: renderDefaultProject },
    shell: shellDefaultProject,
    act: actDefaultProject,
    read: () => null,
  },
  {
    id: "shell.projectOrder",
    category: "projects",
    label: "Project order",
    description:
      "The order of projects in the header's picker and Manage projects. A to Z by the name shown unless you move them in Manage projects. Yours only: never shared and never sent to Hub.",
    keywords: ["project", "order", "sort", "reorder", "picker", "a to z"],
    scope: "user",
    control: { type: "custom", render: renderProjectOrder },
    shell: orderShell,
    act: orderAct,
    keys: ["shell.projectOrder"],
    read: (ctx) => ctx.data?.shell?.projectOrder ?? [],
    write: (v, ctx) =>
      ctx.post({ shell: { projectOrder: v && v.length ? v : null } }),
  },
  {
    id: "shell.pins",
    category: "navigation",
    label: "Pinned",
    description:
      "Services and repos at the top of the rail. Pin them from Services, the graph or the health row.",
    keywords: ["pin", "pins", "pinned", "favorite", "rail"],
    scope: "user",
    control: { type: "pins" },
    keys: ["shell.pins"],
    read: (ctx) => ctx.shell.getState().pins || [],
    write: (v, ctx) => ctx.shell.setPins(v),
  },
  {
    id: "shell.collapsed",
    category: "navigation",
    label: "Collapse the rail",
    description:
      "Icons only. The rail's own button at the bottom does the same.",
    keywords: ["rail", "collapse", "icons", "sidebar", "compact"],
    scope: "user",
    control: { type: "toggle" },
    keys: ["shell.collapsed"],
    read: (ctx) => ctx.shell.getState().collapsed === true,
    write: (v, ctx) => ctx.shell.setCollapsed(v),
  },
  {
    id: "shell.dock",
    category: "navigation",
    label: "Open the runs dock",
    description:
      "The output of runs, at the foot of every page. Off, it is just its bar: a run's tab appears and the Runs chip pulses, and you open it. Drag its top edge to resize it, up to half the window.",
    keywords: ["runs", "dock", "output", "log", "panel", "console", "height"],
    scope: "user",
    control: { type: "toggle" },
    keys: ["shell.dock", "shell.dockHeight"],
    read: (ctx) => ctx.shell.getState().dock === true,
    write: (v, ctx) => ctx.shell.setDock(v),
  },

  graphRow(
    "workspaces",
    "Project list",
    "The Projects page's project list, open or collapsed to a strip so the table gets the width.",
    ["workspaces", "list", "sidebar", "collapse", "strip", "local dev"],
    seg([
      { value: "open", label: "Open" },
      { value: "collapsed", label: "Collapsed" },
    ]),
  ),
  graphRow(
    "groupBy",
    "Group repos by",
    "The Projects page's repo table: one list, or grouped by application (as __DEN_CLI__ apps) or by company.",
    [
      "workspaces",
      "group",
      "application",
      "apps",
      "org",
      "company",
      "table",
      "local dev",
    ],
    seg([
      { value: "none", label: "None" },
      { value: "app", label: "Application" },
      { value: "org", label: "Company" },
    ]),
  ),
  graphRow(
    "direction",
    "Direction",
    "Lay the graph out top-down or left to right.",
    ["layout", "direction", "orientation", "horizontal", "vertical"],
    seg([
      { value: "down", label: "Top-down" },
      { value: "right", label: "Left to right" },
    ]),
  ),
  graphRow(
    "group",
    "Frames",
    "The outer frames: by company or by application.",
    ["group", "frames", "org", "company", "application", "cluster"],
    seg([
      { value: "org", label: "By company" },
      { value: "app", label: "By application" },
    ]),
  ),
  graphRow(
    "density",
    "Cards",
    "Detailed cards show more; compact ones fit more on screen.",
    ["density", "cards", "compact", "detailed", "size"],
    seg([
      { value: "detailed", label: "Detailed" },
      { value: "compact", label: "Compact" },
    ]),
  ),
  graphRow(
    "panelWidth",
    "Details panel",
    "The width of the graph's details panel, in pixels (360 to 760).",
    ["panel", "width", "details", "sidebar"],
    { type: "number", min: 360, max: 760, step: 10, unit: "px" },
  ),

  {
    id: "workspace.name",
    category: "workspace",
    label: "Name",
    description:
      "The name Den shows for this project in the header, lists and pages. Linked to a Hub project, it is Hub's name. The slug never changes.",
    helpInControl: true,
    keywords: ["name", "rename", "project", "hub", "slug", "title"],
    scope: "workspace",
    control: { type: "custom", render: renderProjectName },
    read: () => null,
  },
  {
    id: "workspace.colour",
    category: "workspace",
    label: "Colour · only you see this",
    description:
      "The colour of this project's agents, tabs, To line and top bar chip. Automatic picks one, the same every time; yours only, never shared or sent to Hub.",
    keywords: ["colour", "color", "hue", "project"],
    scope: "workspace",
    control: { type: "custom", render: renderProjectColour },
    keys: ["shell.projectColours"],
    read: () => null,
    write: (v, ctx) =>
      ctx.post({
        shell: { projectColours: { [ctx.workspace]: v || null } },
      }),
  },
  {
    id: "workspace.editor",
    category: "workspace",
    label: "IDE for this project",
    description:
      "Opening this project, or a repo in it without a per-language override, uses this editor instead of your default.",
    keywords: ["workspace", "editor", "ide", "override"],
    scope: "workspace",
    control: { type: "workspace-editor" },
    shell: editorShell,
    act: editorAct,
    read: (ctx) => ctx.wsSettings?.editor ?? "",
    write: (v, ctx) => ctx.saveWorkspace({ editor: v || null }),
  },

  {
    id: "workspace.hub",
    category: "workspace",
    label: "Hub project",
    description:
      "The Hub project this project's agents file their Hub work in: docs, mocks, comments. Den never links on its own: Hub suggests one with the same repos or name, and you confirm. Not linked, Hub files the work in Unfiled. __DEN_CLI__ hub link -p <project>",
    keywords: ["hub", "hub project", "link", "unfiled", "company", "project"],
    scope: "workspace",
    control: { type: "custom", render: renderHubProject },
    read: () => null,
  },

  {
    id: "workspace.hub_delivery_loop",
    category: "workspace",
    label: "Hub delivery loop: this project",
    description:
      "Whether this project's agents get the Hub delivery loop in their instructions, over the install's Hub delivery loop. Reaches an agent at its next start.",
    keywords: [
      "hub",
      "delivery",
      "loop",
      "instructions",
      "project",
      "override",
    ],
    scope: "workspace",
    control: seg([
      { value: "install", label: "As everywhere" },
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ]),
    read: (ctx) =>
      ctx.wsSettings?.hub_delivery_loop === true
        ? "on"
        : ctx.wsSettings?.hub_delivery_loop === false
          ? "off"
          : "install",
    write: (v, ctx) =>
      ctx.saveWorkspace({
        hub_delivery_loop: v === "on" ? true : v === "off" ? false : null,
      }),
  },
  {
    id: "workspace.hub_delivery_loop_extra",
    category: "workspace",
    label: "Added to the Hub delivery loop",
    description:
      "This project's own text, added after Den's copy of the loop in its agents' instructions. Den's copy can't be edited. Empty adds nothing.",
    keywords: ["hub", "delivery", "loop", "add", "project", "instructions"],
    scope: "workspace",
    control: { type: "text", maxLength: 2000 },
    read: (ctx) => ctx.wsSettings?.hub_delivery_loop_extra ?? "",
    write: (v, ctx) =>
      ctx.saveWorkspace({
        hub_delivery_loop_extra: String(v ?? "").trim() || null,
      }),
  },

  {
    id: "workspace.active",
    category: "workspace",
    label: "Active",
    description:
      "Whether this project's services may run. Deactivate stops them and keeps everything else.",
    keywords: ["active", "activate", "deactivate", "project"],
    scope: "workspace",
    control: { type: "custom", render: renderProjectActive },
    shell: (ctx, row) => shellProjectActive(ctx, row),
    act: actProject,
    read: () => null,
  },
  {
    id: "workspace.cli_default",
    category: "workspace",
    label: "Default project",
    description:
      "The project the den command and agents use when you don't name one.",
    keywords: ["cli", "default", "focus", "project"],
    scope: "workspace",
    control: { type: "custom", render: renderProjectCliDefault },
    shell: (ctx, row) => shellProjectCliDefault(ctx, row),
    act: actProject,
    read: () => null,
  },
  {
    id: "workspace.delete",
    category: "workspace",
    label: "Delete project",
    description:
      "Removes this project from Den. You choose whether its folder, repos and agents go too.",
    keywords: ["delete", "remove", "project"],
    scope: "workspace",
    control: { type: "custom", render: renderProjectDelete },
    shell: (ctx, row) => shellProjectDelete(ctx, row),
    act: actProject,
    read: () => null,
  },
  {
    id: "workspace.agents_max_per_project",
    category: "project-agents",
    label: "Agents per project: this project",
    description:
      "How many of this project's agents may run at once. Empty or 0 uses Agents per project. It can only be lower than that. A start past it is refused, and says which cap holds it.",
    keywords: ["agents", "limit", "max_per_project", "project", "cap"],
    scope: "workspace",
    control: { type: "number", min: 0, max: 1000, step: 1 },
    read: (ctx) => ctx.wsSettings?.agents_max_per_project ?? 0,
    write: (v, ctx) =>
      ctx.saveWorkspace({
        agents_max_per_project: Number(v) > 0 ? Number(v) : null,
      }),
  },
  {
    id: "workspace.gate_class",
    category: "project-agents",
    label: "Gate class",
    description:
      "Which gate class this project's heavy runs wait in. Default follows the Den-wide class rules in This Den. The class list and windows stay there.",
    keywords: ["gate", "slot", "class", "priority", "project"],
    scope: "workspace",
    keys: ["gate_slots.class_map"],
    control: {
      type: "select",
      options: (ctx) => [
        {
          value: "",
          label:
            ctx.shell?.tr?.(
              "set.workspace.gate_class.default",
              "Default (Den-wide rules)",
            ) ?? "Default (Den-wide rules)",
        },
        ...classList(
          ctx.data.gate_slots?.classOrder,
          ctx.data.gate_slots?.classMap,
        ).map((c) => ({
          value: c,
          label: c,
        })),
      ],
    },
    read: (ctx) => projectClass(ctx.data.gate_slots?.classMap, ctx.workspace),
    write: (v, ctx) =>
      ctx.post({
        gate_slots: {
          class_map: withProjectClass(
            ctx.data.gate_slots?.classMap,
            ctx.workspace,
            v,
          ),
        },
      }),
  },
  {
    id: "workspace.runtimes",
    category: "project-agents",
    label: "Runtimes: this project",
    description:
      "The path each runtime uses in this project only, over the Den-wide path in This Den. Clear it to use the Den-wide path again.",
    keywords: ["runtime", "claude", "codex", "path", "bin", "project"],
    scope: "workspace",
    control: {
      type: "custom",
      render: (h, c) => renderRuntimes(h, c, { ws: c.workspace || "" }),
    },
    shell: (ctx, row) => runtimesShell(ctx, row, { ws: ctx.workspace || "" }),
    act: (action, ctx, el) =>
      runtimesAct(action, ctx, el, { ws: ctx.workspace || "" }),
    read: () => null,
  },
  {
    id: "workspace.agents_mode",
    category: "project-agents",
    label: "Agents' mode: this project (overrides the Den-wide default)",
    description:
      "The mode this project's agents run in, over the Den-wide default. Which wins: an agent's own setting, then the project, then the Den-wide default, then its persona. Each agent below says its mode and where it comes from. A change reaches running agents after their turn, on its own.",
    keywords: [
      "agents",
      "mode",
      "permission",
      "auto",
      "ask",
      "own setting",
      "override",
      "den-wide",
    ],
    scope: "workspace",
    control: { type: "custom", render: renderProjectMode },
    read: () => null,
  },

  {
    id: "workspace.approvals_policy",
    category: "project-agents",
    label: "Agents' writes here",
    description:
      "What an agent in this project may do without your Allow, over Agent writes. A write that widens what an agent may do, touches secrets, deletes data or spends money always asks.",
    keywords: ["approval", "allow", "policy", "notify", "ask", "auto"],
    scope: "workspace",
    control: seg([
      { value: "install", label: "As everywhere" },
      { value: "auto", label: "Run, no note" },
      { value: "notify", label: "Run and tell me" },
      { value: "ask", label: "Ask me" },
    ]),
    read: (ctx) => ctx.wsSettings?.approvals_policy ?? "install",
    write: (v, ctx) =>
      ctx.saveWorkspace({ approvals_policy: v === "install" ? null : v }),
  },
  {
    id: "workspace.approvals_watch",
    category: "project-agents",
    label: "Watched here",
    description:
      "An agent's write on any of these asks you first, whatever its kind. Comma-separated: project:<name>, repo:<name>, service:<repo>/<name>, persona:<id>, agent:<id>, or a bare name.",
    keywords: ["watch", "watched", "favorite", "approval", "allow", "ask"],
    scope: "workspace",
    control: { type: "text" },
    shell: async (ctx, row) =>
      watchShell(
        ctx,
        row,
        ctx.wsSettings?.approvals_watch,
        ctx.data?.approvals_watch ?? [],
      ),
    act: (action, ctx, el, value) =>
      listAct(action, ctx.wsSettings?.approvals_watch, value, (v) =>
        ctx.saveWorkspace({ approvals_watch: v || null }),
      ),
    read: (ctx) => (ctx.wsSettings?.approvals_watch ?? []).join(", "),
    write: (v, ctx) =>
      ctx.saveWorkspace({ approvals_watch: String(v ?? "").trim() || null }),
  },
  {
    id: "workspace.approvals_critical",
    category: "project-agents",
    label: "Critical here",
    description:
      "Kinds of agent write that always ask you in this project. Comma-separated, for example repo_clone, service_try.",
    keywords: ["critical", "approval", "allow", "ask", "policy"],
    scope: "workspace",
    control: { type: "text" },
    shell: (ctx, row) =>
      criticalShell(
        ctx,
        row,
        ctx.wsSettings?.approvals_critical,
        ctx.data?.approvals_critical ?? [],
      ),
    act: (action, ctx, el, value) =>
      listAct(
        action,
        ctx.wsSettings?.approvals_critical,
        value,
        (v) => ctx.saveWorkspace({ approvals_critical: v || null }),
        (k) => isWriteKind(k, ctx.shell.orderedNav?.()),
        ctx.data?.approvals_critical,
      ),
    read: (ctx) => (ctx.wsSettings?.approvals_critical ?? []).join(", "),
    write: (v, ctx) =>
      ctx.saveWorkspace({
        approvals_critical: String(v ?? "").trim() || null,
      }),
  },
  {
    id: "workspace.mcp_servers",
    category: "project-agents",
    label: "Agents' extra MCP servers: this project",
    description:
      "HTTP MCP servers this project's agents get, besides Den's and Hub's, by name and address. A bearer is read from the install's secrets store at each call and is never shown. Change or remove one here. An agent asks with project_mcp_add, project_mcp_update or project_mcp_remove, and you Allow it.",
    keywords: ["agents", "mcp", "mcp server", "tools", "bearer", "http"],
    scope: "workspace",
    control: { type: "custom", render: renderProjectMcp },
    read: () => null,
  },
  {
    id: "workspace.event_feeds",
    category: "project-agents",
    label: "App event feeds: this project",
    description:
      "Events an app of this project sends on its own stream, for one agent. Den types the agent a short line when some are unread, when it is idle, never mid-turn; the agent reads them with app_feed_read. Each feed says whether it is connected and when its last event came. Add or remove one here; an agent asks with project_event_feed_add or project_event_feed_remove. A bearer is a secrets.refs name, never a value.",
    keywords: ["feed", "events", "stream", "app", "sse"],
    scope: "workspace",
    control: { type: "custom", render: renderAppFeeds },
    read: () => null,
  },

  {
    id: "agents.approvals_policy",
    category: "defaults",
    label: "Agent writes",
    description:
      "What an agent may do without your Allow. Run and tell me: it runs, and your updates say so. A write that widens what an agent may do, touches secrets, deletes data or spends money always asks, as does one on something you watch or pinned.",
    keywords: ["approval", "allow", "policy", "notify", "ask", "auto"],
    scope: "user",
    keys: ["approvals_policy"],
    control: seg([
      { value: "auto", label: "Run, no note" },
      { value: "notify", label: "Run and tell me" },
      { value: "ask", label: "Ask me" },
    ]),
    read: (ctx) => ctx.data.approvals_policy ?? "notify",
    write: (v, ctx) => ctx.post({ approvals_policy: v }),
  },
  {
    id: "agents.settings_limits",
    category: "agents",
    label: "Agents changing settings: Limits and performance",
    description:
      "Caps, timeouts and intervals: how many agents at once, how long Den waits. A change made without asking is noted in the audit, and your updates say so.",
    keywords: [
      "setting",
      "settings",
      "setting_change",
      "approval",
      "ask",
      "agents",
    ],
    scope: "user",
    keys: ["approvals_settings"],
    control: seg([
      { value: "auto", label: "Change without asking (tell me)" },
      { value: "ask", label: "Ask me" },
      { value: "never", label: "Never" },
    ]),
    read: (ctx) => ctx.data.approvals_settings?.limits?.choice ?? "ask",
    write: (v, ctx) => ctx.post({ approvals_settings: { limits: v } }),
  },
  {
    id: "agents.settings_look",
    category: "agents",
    label: "Agents changing settings: Look and layout",
    description:
      "How Den looks and tells you: tabs, the rail, alerts and quiet hours. A change made without asking is noted in the audit, and your updates say so.",
    keywords: [
      "setting",
      "settings",
      "setting_change",
      "approval",
      "ask",
      "agents",
    ],
    scope: "user",
    keys: ["approvals_settings"],
    control: seg([
      { value: "auto", label: "Change without asking (tell me)" },
      { value: "ask", label: "Ask me" },
      { value: "never", label: "Never" },
    ]),
    read: (ctx) => ctx.data.approvals_settings?.look?.choice ?? "ask",
    write: (v, ctx) => ctx.post({ approvals_settings: { look: v } }),
  },
  {
    id: "agents.settings_integrations",
    category: "agents",
    label: "Agents changing settings: Integrations",
    description:
      "Editors, terminals, runtimes, Hub and GitHub. A change made without asking is noted in the audit, and your updates say so.",
    keywords: [
      "setting",
      "settings",
      "setting_change",
      "approval",
      "ask",
      "agents",
    ],
    scope: "user",
    keys: ["approvals_settings"],
    control: seg([
      { value: "auto", label: "Change without asking (tell me)" },
      { value: "ask", label: "Ask me" },
      { value: "never", label: "Never" },
    ]),
    read: (ctx) => ctx.data.approvals_settings?.integrations?.choice ?? "ask",
    write: (v, ctx) => ctx.post({ approvals_settings: { integrations: v } }),
  },
  {
    id: "agents.settings_network",
    category: "agents",
    label: "Agents changing settings: Network and access",
    description:
      "Den's address, the edge, sign-in limits and embedding. A change made without asking is noted in the audit, and your updates say so.",
    keywords: [
      "setting",
      "settings",
      "setting_change",
      "approval",
      "ask",
      "agents",
    ],
    scope: "user",
    keys: ["approvals_settings"],
    control: seg([
      { value: "auto", label: "Change without asking (tell me)" },
      { value: "ask", label: "Ask me" },
      { value: "never", label: "Never" },
    ]),
    read: (ctx) => ctx.data.approvals_settings?.network?.choice ?? "ask",
    write: (v, ctx) => ctx.post({ approvals_settings: { network: v } }),
  },
  {
    id: "agents.settings_agent_powers",
    category: "agents",
    label: "Agents changing settings: Agent powers",
    description:
      "The sandbox, grants, approvals, secrets and the install's mode. These always ask you, or are refused. A change made without asking is noted in the audit, and your updates say so.",
    keywords: [
      "setting",
      "settings",
      "setting_change",
      "approval",
      "ask",
      "agents",
    ],
    scope: "user",
    keys: ["approvals_settings"],
    control: seg([
      { value: "ask", label: "Ask me" },
      { value: "never", label: "Never" },
    ]),
    read: (ctx) => ctx.data.approvals_settings?.agent_powers?.choice ?? "ask",
    write: (v, ctx) => ctx.post({ approvals_settings: { agent_powers: v } }),
  },
  {
    id: "agents.approvals_watch",
    category: "defaults",
    label: "Watched",
    description:
      "An agent's write on any of these asks you first, whatever its kind; so does one on a repo or service you pinned. Comma-separated: project:<name>, repo:<name>, service:<repo>/<name>, persona:<id>, agent:<id>, or a bare name.",
    keywords: ["watch", "watched", "favorite", "pinned", "approval", "ask"],
    scope: "user",
    keys: ["approvals_watch"],
    control: { type: "text" },
    shell: async (ctx, row) => watchShell(ctx, row, ctx.data.approvals_watch),
    act: (action, ctx, el, value) =>
      listAct(action, ctx.data.approvals_watch, value, (v) =>
        ctx.post({ approvals_watch: v || null }),
      ),
    read: (ctx) => (ctx.data.approvals_watch ?? []).join(", "),
    write: (v, ctx) =>
      ctx.post({ approvals_watch: String(v ?? "").trim() || null }),
  },
  {
    id: "agents.approvals_critical",
    category: "defaults",
    label: "Critical",
    description:
      "Kinds of agent write that always ask you, in every project. Comma-separated, for example repo_clone, service_try.",
    keywords: ["critical", "approval", "allow", "ask", "policy"],
    scope: "user",
    keys: ["approvals_critical"],
    control: { type: "text" },
    shell: (ctx, row) => criticalShell(ctx, row, ctx.data.approvals_critical),
    act: (action, ctx, el, value) =>
      listAct(
        action,
        ctx.data.approvals_critical,
        value,
        (v) => ctx.post({ approvals_critical: v || null }),
        (k) => isWriteKind(k, ctx.shell.orderedNav?.()),
      ),
    read: (ctx) => (ctx.data.approvals_critical ?? []).join(", "),
    write: (v, ctx) =>
      ctx.post({ approvals_critical: String(v ?? "").trim() || null }),
  },
  {
    id: "agents.held_wait",
    category: "agents",
    label: "Requests wait for your Allow",
    description:
      "How long an agent's request waits for your Allow before it lapses: 10 minutes to 7 days (10080). It stays in the bell the whole time, and survives a restart. Allowing an old one checks it again first. __DEN_CLI__ config held_writes.wait_minutes=1440",
    keywords: [
      "approval",
      "allow",
      "wait",
      "expire",
      "lapse",
      "held",
      "request",
    ],
    scope: "user",
    keys: ["held_writes.wait_minutes"],
    control: { type: "number", min: 10, max: 10080, step: 1, unit: "min" },
    read: (ctx) => ctx.data.held_writes?.wait_minutes ?? 1440,
    write: (v, ctx) => ctx.post({ held_writes: { wait_minutes: v } }),
  },
];
