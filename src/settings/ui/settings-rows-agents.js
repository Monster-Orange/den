import { personasPane } from "/persona-pane.js";
import { L, distRow, seg } from "./settings-common.js";
import { AGENT_LIMIT_ROWS } from "./settings-rows-agent-limits.js";
import { SIGNIN_ROWS } from "./settings-rows-signin.js";
import { drawOpToken } from "./settings-ui-op-token.js";
import { drawGithubToken } from "./settings-ui-github-token.js";
import { renderDenWideMode } from "./settings-ui-projects.js";
import {
  drawSkillPack,
  skillPackAct,
  skillPackShell,
} from "./settings-ui-gates.js";
import { resetOrderRow, unpinAllRow } from "./settings-ui-agents-kept.js";
import { bellRows } from "./settings-ui-devices.js";
import {
  renderRuntimes,
  runtimesAct,
  runtimesShell,
} from "./settings-ui-runtimes.js";
import {
  renderHub,
  renderHubGithub,
  renderHubLinkAll,
  renderRotation,
} from "./settings-ui-hub-project.js";
import {
  ACCESS_ROWS,
  EMBED_ROWS,
  renderKeepRunning,
} from "./settings-ui-access.js";
import { keepRunningAct, keepRunningShell } from "./settings-kit-keep.js";

export const AGENT_ROWS = [
  {
    id: "server.install_mode",
    category: "server",
    label: "This install is",
    description:
      "Personal: one person's own machine. Agents run outside the sandbox, so Docker, sockets and your tools work, and they change settings without asking, except money, deleting, security and acting on others. Strict: for a company's install or a shared machine. The sandbox is on, and agents' writes follow your approval policy. A setting you made yourself stays as you set it. __DEN_CLI__ config install_mode=strict",
    keywords: ["personal", "strict", "mode", "sandbox", "install"],
    scope: "user",
    keys: ["install_mode"],
    control: seg([
      { value: "personal", label: "Personal" },
      { value: "strict", label: "Strict" },
    ]),
    read: (ctx) => ctx.data.install_mode ?? "personal",
    write: (v, ctx) => ctx.post({ install_mode: v }),
  },
  {
    id: "server.restore_services",
    category: "server",
    label: "Bring back services after a restart",
    description:
      "On, after the machine or __DEN_TITLE__ restarts, the services that were up come back by themselves, a few at a time. A service you stopped stays stopped. The bell says what came back. __DEN_CLI__ config services.restore_on_boot=true",
    keywords: ["restart", "reboot", "services", "restore", "resume", "boot"],
    scope: "user",
    keys: ["restore_services_on_boot"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.restore_services_on_boot !== false,
    write: (v, ctx) => ctx.post({ restore_services_on_boot: !!v }),
  },
  {
    id: "agents.resume_batch",
    category: "agents",
    label: "Agents restarted at a time",
    description:
      "After a restart, or when Hub's tools change, agents restart this many at a time; the ones that were working go first. 0 restarts every agent at once. __DEN_CLI__ config agents.resume.batch=4",
    keywords: ["restart", "resume", "agents", "batch", "load", "stagger"],
    scope: "user",
    keys: ["agents_resume.batch"],
    control: { type: "number", min: 0, max: 1000, step: 1 },
    read: (ctx) => ctx.data.agents_resume?.batch ?? 4,
    write: (v, ctx) => ctx.post({ agents_resume: { batch: v } }),
  },
  {
    id: "agents.resume_gap",
    category: "agents",
    label: "Wait between restart batches",
    description:
      "How long the next batch of agent restarts waits after one starts. __DEN_CLI__ config agents.resume.gap_seconds=30",
    keywords: ["restart", "resume", "gap", "wait", "stagger"],
    scope: "user",
    keys: ["agents_resume.gap_seconds"],
    control: { type: "number", min: 0, max: 3600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.agents_resume?.gap_seconds ?? 30,
    write: (v, ctx) => ctx.post({ agents_resume: { gap_seconds: v } }),
  },
  {
    id: "agents.resume_load",
    category: "agents",
    label: "Load that holds restarts",
    description:
      "While the machine's 1-minute load is over this, the next batch of agent restarts waits. 0: no limit. The default is the number of cores × 2. __DEN_CLI__ config agents.resume.load_ceiling=16",
    keywords: ["restart", "resume", "load", "cpu", "ceiling"],
    scope: "user",
    keys: ["agents_resume.load_ceiling"],
    control: { type: "number", min: 0, max: 10000, step: 1 },
    read: (ctx) => ctx.data.agents_resume?.load_ceiling ?? null,
    write: (v, ctx) => ctx.post({ agents_resume: { load_ceiling: v } }),
  },
  {
    id: "agents.resume_max_wait",
    category: "agents",
    label: "Longest a restart waits for the load",
    description:
      "Once an agent has waited this long, its batch restarts even if the load is still high, a few at a time as before. 0: the load may hold restarts as long as it stays high. __DEN_CLI__ config agents.resume.max_wait_seconds=600",
    keywords: ["restart", "resume", "wait", "load", "longest"],
    scope: "user",
    keys: ["agents_resume.max_wait_seconds"],
    control: { type: "number", min: 0, max: 86400, step: 1, unit: "s" },
    read: (ctx) => ctx.data.agents_resume?.max_wait_seconds ?? 600,
    write: (v, ctx) => ctx.post({ agents_resume: { max_wait_seconds: v } }),
  },
  {
    id: "server.health_poll",
    category: "server",
    label: "Health checks while you look",
    description:
      "How often an open, visible page checks every service's health: 2 to 300 seconds. __DEN_CLI__ config health_poll.visible_seconds=5",
    keywords: ["health", "poll", "check", "status", "interval", "visible"],
    scope: "user",
    keys: ["health_poll.visible_seconds"],
    control: { type: "number", min: 2, max: 300, step: 1, unit: "s" },
    read: (ctx) => ctx.data.health_poll?.visible ?? 5,
    write: (v, ctx) => ctx.post({ health_poll: { visible_seconds: v } }),
  },
  {
    id: "server.health_poll_hidden",
    category: "server",
    label: "Health checks in a hidden tab",
    description:
      "How often a page in a hidden tab checks health: 10 to 3600 seconds. With no page in view, the checks run at most this often. Back in view, the page checks at once. __DEN_CLI__ config health_poll.hidden_seconds=60",
    keywords: [
      "health",
      "poll",
      "check",
      "hidden",
      "background",
      "tab",
      "interval",
    ],
    scope: "user",
    keys: ["health_poll.hidden_seconds"],
    control: { type: "number", min: 10, max: 3600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.health_poll?.hidden ?? 60,
    write: (v, ctx) => ctx.post({ health_poll: { hidden_seconds: v } }),
  },
  {
    id: "server.git_reads",
    category: "server",
    label: "Git reads at once",
    description:
      "How many git processes Den runs at once when a page reads its repos, such as the Tests page's branch and commit: 1 to 64. __DEN_CLI__ config git_reads.at_once=16",
    keywords: ["git", "repos", "processes", "parallel", "concurrency", "tests"],
    scope: "user",
    keys: ["git_reads.at_once"],
    control: { type: "number", min: 1, max: 64, step: 1 },
    read: (ctx) => ctx.data.git_reads?.at_once ?? 16,
    write: (v, ctx) => ctx.post({ git_reads: { at_once: v } }),
  },
  {
    id: "agents.issue_writes",
    category: "agents",
    label: "Who writes GitHub issues",
    description:
      "The roles whose agents may create issues, comment, label and set milestones in their own project's GitHub repos, at once and recorded. Comma-separated; empty: none. Unset: planner, orchestrator, lead, sde, builder, reviewer and install (__DEN_TITLE__'s own agent). __DEN_CLI__ config agents.issue_writes=[planner,sde]",
    keywords: [
      "issue",
      "issues",
      "github",
      "role",
      "comment",
      "label",
      "agents.issue_writes",
    ],
    scope: "user",
    keys: ["agent_issue_writes.roles"],
    control: { type: "text" },
    read: (ctx) => (ctx.data.agent_issue_writes?.roles ?? []).join(", "),
    write: (v, ctx) =>
      ctx.post({
        agent_issue_writes: {
          roles: String(v ?? "")
            .split(",")
            .map((r) => r.trim())
            .filter(Boolean),
        },
      }),
  },
  {
    id: "agents.issue_writes_per_hour",
    category: "agents",
    label: "GitHub issue writes an hour",
    description:
      "How many issue writes all agents together may make in an hour. Past it, an agent is told how long to wait. __DEN_CLI__ config agents.issue_writes_per_hour=60",
    keywords: [
      "issue",
      "issues",
      "github",
      "limit",
      "rate",
      "hour",
      "agents.issue_writes",
    ],
    scope: "user",
    keys: ["agent_issue_writes.per_hour"],
    control: { type: "number", min: 1, max: 10000, step: 1 },
    read: (ctx) => ctx.data.agent_issue_writes?.per_hour ?? 60,
    write: (v, ctx) => ctx.post({ agent_issue_writes: { per_hour: v } }),
  },
  {
    id: "agents.issue_writes_visibility_minutes",
    category: "agents",
    label: "Recheck a repo's visibility after",
    description:
      "Text an agent files in a public repo, or one whose visibility isn't known, is checked for listed names first. This is how many minutes a repo's visibility is kept before GitHub is asked again, so a repo made public is checked soon after. 1 to 1440. __DEN_CLI__ config agents.issue_writes_visibility_minutes=10",
    keywords: [
      "issue",
      "github",
      "visibility",
      "public",
      "names",
      "words",
      "agents.issue_writes",
    ],
    scope: "user",
    keys: ["agent_issue_writes.visibility_minutes"],
    control: { type: "number", min: 1, max: 1440, step: 1 },
    read: (ctx) => ctx.data.agent_issue_writes?.visibility_minutes ?? 10,
    write: (v, ctx) =>
      ctx.post({ agent_issue_writes: { visibility_minutes: v } }),
  },
  {
    id: "agents.issue_writes_public",
    category: "agents",
    label: "Agents write issues in public repos",
    description:
      "On, agents may create issues and comments in public repos. Their text is first checked for listed names, and the footer names no agent or install. Off, a write to a public repo is refused. Turning it on needs your Allow. __DEN_CLI__ config agents.issue_writes_public=false",
    keywords: [
      "issue",
      "github",
      "public",
      "names",
      "footer",
      "agents.issue_writes",
    ],
    scope: "user",
    keys: ["agent_issue_writes.public"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.agent_issue_writes?.public !== false,
    write: (v, ctx) => ctx.post({ agent_issue_writes: { public: !!v } }),
  },
  {
    id: "agents.default_mode",
    category: "defaults",
    label: "Agents' mode: Den-wide default",
    description:
      "The mode every agent runs in, the __DEN_TITLE__ agent too, unless its project overrides it. Which wins: an agent's own setting, then the project, then the Den-wide default, then its persona. A change reaches running agents after their turn, on its own.",
    keywords: [
      "agents",
      "mode",
      "permission",
      "auto",
      "ask",
      "approve",
      "den-wide",
      "default",
      "override",
    ],
    scope: "user",
    control: { type: "custom", render: renderDenWideMode },
    keys: ["agents_default_mode"],
    read: (ctx) => ctx.data.agents_default_mode ?? "persona",
    write: (v, ctx) =>
      ctx.post({ agents_default_mode: v === "persona" ? null : v }),
  },
  ...[
    {
      key: "name",
      label: "Agents' commit name",
      description:
        "The name on commits Den makes itself and on agents' commits. Empty: they keep the git name of the repo or the person.",
      keywords: ["agents", "git", "commit", "author", "name", "identity"],
    },
    {
      key: "email",
      label: "Agents' commit email",
      description:
        "The email on commits Den makes itself and on agents' commits. Empty: they keep the git email of the repo or the person, and the agents' key still signs them.",
      keywords: ["agents", "git", "commit", "author", "email", "identity"],
    },
  ].map((r) => ({
    id: `agents.git_${r.key}`,
    category: "agents",
    label: r.label,
    description: r.description,
    keywords: r.keywords,
    scope: "user",
    control: { type: "text" },
    keys: [`agents_git_${r.key}`],
    read: (ctx) => ctx.data[`agents_git_${r.key}`] ?? "",
    write: (v, ctx) =>
      ctx.post({ [`agents_git_${r.key}`]: String(v ?? "").trim() || null }),
  })),
  {
    id: "agents.pane_reconnect",
    category: "agents",
    label: "Terminal reconnect tries",
    description:
      "A terminal whose connection drops tries again on its own, waiting longer each time. After this many failed tries within the time below, it stops and shows Reconnect. __DEN_CLI__ config panes.reconnect_max_failures=20",
    keywords: ["reconnect", "terminal", "pane", "disconnected", "retry"],
    scope: "user",
    keys: ["panes_reconnect.max_failures"],
    control: { type: "number", min: 1, max: 10000, step: 1 },
    read: (ctx) => ctx.data.panes_reconnect?.max_failures ?? 10,
    write: (v, ctx) => ctx.post({ panes_reconnect: { max_failures: v } }),
  },
  {
    id: "agents.pane_reconnect_window",
    category: "agents",
    label: "Terminal reconnect window",
    description:
      "The time the failed tries above are counted in. __DEN_CLI__ config panes.reconnect_window_seconds=300",
    keywords: ["reconnect", "terminal", "window", "retry"],
    scope: "user",
    keys: ["panes_reconnect.window_seconds"],
    control: { type: "number", min: 1, max: 86400, step: 1, unit: "s" },
    read: (ctx) => ctx.data.panes_reconnect?.window_seconds ?? 300,
    write: (v, ctx) => ctx.post({ panes_reconnect: { window_seconds: v } }),
  },
  {
    id: "agents.pane_reconnect_wait",
    category: "agents",
    label: "Longest wait between tries",
    description:
      "The first try waits 1 s, and each wait doubles, up to this. __DEN_CLI__ config panes.reconnect_max_seconds=30",
    keywords: ["reconnect", "terminal", "wait", "backoff"],
    scope: "user",
    keys: ["panes_reconnect.max_seconds"],
    control: { type: "number", min: 1, max: 3600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.panes_reconnect?.max_seconds ?? 30,
    write: (v, ctx) => ctx.post({ panes_reconnect: { max_seconds: v } }),
  },
  ...AGENT_LIMIT_ROWS,
  {
    id: "agents.skill_packs",
    category: "agents",
    label: "Skill packs",
    description:
      "Skill packs Den gives its agents. Each is vendored in Den at a pinned version and never fetched. __DEN_CLI__ config skill_packs.on=false",
    keywords: ["agents", "skills", "skill packs", "plugin", "skill_packs"],
    scope: "user",
    keys: ["skill_packs"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.skill_packs?.on !== false,
    write: (v, ctx) =>
      ctx.post({
        skill_packs: { key: "skill_packs.on", value: v ? null : false },
      }),
  },
  {
    id: "agents.skill_packs.pstack",
    category: "agents",
    label: "pstack",
    description:
      "Open-source skills for coding agents. Choose which of them Den's agents get. __DEN_CLI__ config skill_packs",
    keywords: ["agents", "skills", "skill packs", "pstack", "licence", "MIT"],
    scope: "user",
    keys: ["skill_packs"],
    control: {
      type: "custom",
      render: (host, ctx, api) => drawSkillPack(host, ctx, api, "pstack"),
    },
    shell: (ctx, row) => skillPackShell(ctx, row, "pstack"),
    act: (action, ctx, el, value) => skillPackAct(action, ctx, "pstack", value),
    read: (ctx) =>
      ctx.data.skill_packs?.packs?.find((p) => p.name === "pstack") ?? null,
    write: (v, ctx) => ctx.post({ skill_packs: v }),
  },
  {
    id: "agents.list_host_wait",
    category: "agents",
    label: "Terminal host wait",
    description:
      "How long the Agents list waits for the terminal host. After this, the list says it couldn't reach it and tries again. __DEN_CLI__ config agents_list.host_timeout_seconds=10",
    keywords: ["timeout", "terminal", "host", "list", "wait"],
    scope: "user",
    keys: ["agents_list.host_timeout_seconds"],
    control: { type: "number", min: 1, max: 600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.agents_list?.host_timeout_seconds ?? 10,
    write: (v, ctx) => ctx.post({ agents_list: { host_timeout_seconds: v } }),
  },
  {
    id: "agents.shell_path_wait",
    category: "agents",
    label: "Shell PATH wait",
    description:
      "How long __DEN_TITLE__ waits for your shell to say where programs are installed, when it looks for agent tools: what a new shell gets, startup files and all. After this, it looks in the usual places instead. __DEN_CLI__ config agents.shell_path_timeout_seconds=10",
    keywords: ["timeout", "shell", "path", "zshrc", "cli", "runtime", "wait"],
    scope: "user",
    keys: ["agents_shell.path_timeout_seconds"],
    control: { type: "number", min: 1, max: 120, step: 1, unit: "s" },
    read: (ctx) => ctx.data.agents_shell?.path_timeout_seconds ?? 10,
    write: (v, ctx) => ctx.post({ agents_shell: { path_timeout_seconds: v } }),
  },
  {
    id: "agents.draft_hold_max",
    category: "agents",
    label: "Draft hold before the bell",
    description:
      "While you have an unsent message typed into an agent's terminal, __DEN_TITLE__ holds what it would type there, and never sends your draft. After this long, the bell says messages are waiting. __DEN_CLI__ config agents.draft_hold_max_minutes=30",
    keywords: [
      "draft",
      "typing",
      "hold",
      "wait",
      "message",
      "bell",
      "terminal",
    ],
    scope: "user",
    keys: ["agents_draft.hold_max_minutes"],
    control: { type: "number", min: 1, max: 1440, step: 1, unit: "min" },
    read: (ctx) => ctx.data.agents_draft?.hold_max_minutes ?? 30,
    write: (v, ctx) => ctx.post({ agents_draft: { hold_max_minutes: v } }),
  },
  {
    id: "agents.list_refresh_wait",
    category: "agents",
    label: "Agents list wait",
    description:
      "How long the Agents page waits for its list. After this, it says the list may be out of date and tries again. __DEN_CLI__ config agents_list.refresh_timeout_seconds=15",
    keywords: ["timeout", "list", "refresh", "wait", "out of date"],
    scope: "user",
    keys: ["agents_list.refresh_timeout_seconds"],
    control: { type: "number", min: 1, max: 600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.agents_list?.refresh_timeout_seconds ?? 15,
    write: (v, ctx) =>
      ctx.post({ agents_list: { refresh_timeout_seconds: v } }),
  },
  {
    id: "agents.hook_wait",
    category: "agents",
    label: "Agent hook wait",
    description:
      "How long an agent's hooks wait for __DEN_TITLE__ on each try when they tell it the agent needs you, or check the Hub inbox. A busy machine can be slow to answer. Applies when an agent next starts. __DEN_CLI__ config agent_hooks.timeout_seconds=20",
    keywords: ["timeout", "hook", "attention", "bell", "wait"],
    scope: "user",
    keys: ["agent_hooks.timeout_seconds"],
    control: { type: "number", min: 1, max: 600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.agent_hooks?.timeout_seconds ?? 20,
    write: (v, ctx) => ctx.post({ agent_hooks: { timeout_seconds: v } }),
  },
  {
    id: "agents.hook_retries",
    category: "agents",
    label: "Agent hook retries",
    description:
      "How many more times an agent's hook tries when __DEN_TITLE__ didn't answer in time or turned the call away. Applies when an agent next starts. __DEN_CLI__ config agent_hooks.retries=2",
    keywords: ["retry", "hook", "attention", "bell"],
    scope: "user",
    keys: ["agent_hooks.retries"],
    control: { type: "number", min: 0, max: 10, step: 1 },
    read: (ctx) => ctx.data.agent_hooks?.retries ?? 2,
    write: (v, ctx) => ctx.post({ agent_hooks: { retries: v } }),
  },
  {
    id: "agents.hook_backoff",
    category: "agents",
    label: "Agent hook pause",
    description:
      "How long an agent's hook waits before its first retry. Each later pause doubles. Applies when an agent next starts. __DEN_CLI__ config agent_hooks.backoff_seconds=1",
    keywords: ["retry", "backoff", "pause", "hook"],
    scope: "user",
    keys: ["agent_hooks.backoff_seconds"],
    control: { type: "number", min: 0, max: 60, step: 0.5, unit: "s" },
    read: (ctx) => ctx.data.agent_hooks?.backoff_seconds ?? 1,
    write: (v, ctx) => ctx.post({ agent_hooks: { backoff_seconds: v } }),
  },
  {
    id: "agents.compaction_loop",
    category: "agents",
    label: "Compacting repeatedly: compactions",
    description:
      "How many automatic compactions an agent may have within the minutes below before the bell says it is compacting repeatedly. One bell per episode. __DEN_CLI__ config agent_context.compaction_loop_count=3",
    keywords: ["compaction", "compact", "loop", "context", "bell"],
    scope: "user",
    keys: ["agent_context.compaction_loop_count"],
    control: { type: "number", min: 1, max: 1000, step: 1 },
    read: (ctx) => ctx.data.agent_context?.compaction_loop_count ?? 3,
    write: (v, ctx) =>
      ctx.post({ agent_context: { compaction_loop_count: v } }),
  },
  {
    id: "agents.compaction_minutes",
    category: "agents",
    label: "Compacting repeatedly: minutes",
    description:
      "The window the compactions above are counted in. __DEN_CLI__ config agent_context.compaction_loop_minutes=10",
    keywords: ["compaction", "compact", "loop", "minutes", "window"],
    scope: "user",
    keys: ["agent_context.compaction_loop_minutes"],
    control: { type: "number", min: 1, max: 1440, step: 1, unit: "min" },
    read: (ctx) => ctx.data.agent_context?.compaction_loop_minutes ?? 10,
    write: (v, ctx) =>
      ctx.post({ agent_context: { compaction_loop_minutes: v } }),
  },
  {
    id: "agents.compaction_pause",
    category: "agents",
    label: "Hold deliveries after a compaction loop",
    description:
      "On: once the bell says an agent is compacting repeatedly, new deliveries to it (Hub comments, notes) wait until a person clears it on the Agents page. Off (the default): they go as usual. __DEN_CLI__ config agent_context.pause_after_loop=true",
    keywords: ["compaction", "pause", "hold", "deliveries", "loop"],
    scope: "user",
    keys: ["agent_context.pause_after_loop"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.agent_context?.pause_after_loop === true,
    write: (v, ctx) => ctx.post({ agent_context: { pause_after_loop: v } }),
  },
  {
    id: "agents.instruction_share",
    category: "agents",
    label: "Instruction files: warn above",
    description:
      "When the written instructions an agent loads at start (those in its folder and the folders above) are more than this share of its model's context, its row and Den's health check warn, naming the largest. Sizes are estimated as bytes / 4 tokens. __DEN_CLI__ config agent_context.instruction_share_percent=15",
    keywords: ["instructions", "CLAUDE.md", "AGENTS.md", "context", "size"],
    scope: "user",
    keys: ["agent_context.instruction_share_percent"],
    control: { type: "number", min: 1, max: 100, step: 1, unit: "%" },
    read: (ctx) => ctx.data.agent_context?.instruction_share_percent ?? 15,
    write: (v, ctx) =>
      ctx.post({ agent_context: { instruction_share_percent: v } }),
  },
  {
    id: "agents.context_tokens",
    category: "agents",
    label: "Context size when unknown",
    description:
      "The context size, in tokens, the share above is taken of when __DEN_TITLE__ doesn't know the model's own. __DEN_CLI__ config agent_context.context_tokens=200000",
    keywords: ["context", "tokens", "size", "model"],
    scope: "user",
    keys: ["agent_context.context_tokens"],
    control: { type: "number", min: 1000, max: 100000000, step: 1000 },
    read: (ctx) => ctx.data.agent_context?.context_tokens ?? 200000,
    write: (v, ctx) => ctx.post({ agent_context: { context_tokens: v } }),
  },
  {
    id: "agents.list_view",
    category: "agents",
    label: "Agents list view",
    description:
      "Need puts agents that want you first, Project groups them by project, My order keeps the order you set. Pinned agents stay on top in all three.",
    keywords: ["agents", "list", "view", "need", "project", "order", "pinned"],
    scope: "user",
    control: seg([
      { value: "need", label: "Need" },
      { value: "project", label: "Project" },
      { value: "mine", label: "My order" },
    ]),
    keys: ["agents_list_view"],
    read: (ctx) => ctx.data.agents_list_view ?? "need",
    write: (v, ctx) => {
      localStorage.setItem("den-agents-by", v);
      return ctx.post({ agents_list_view: v });
    },
  },
  {
    id: "agents.pins",
    category: "agents",
    label: "Pinned agents",
    description: "Agents you pinned stay on top of the Agents list.",
    keywords: ["agents", "pin", "pinned", "unpin"],
    scope: "user",
    keys: ["agents_pins"],
    read: (ctx) => ctx.data.agents_pins_count ?? 0,
    write: (_, ctx) => ctx.post({ agents_pins: null }),
    control: { type: "custom", render: unpinAllRow.render },
    shell: unpinAllRow.shell,
    act: unpinAllRow.act,
  },
  {
    id: "agents.my_order",
    category: "agents",
    label: "My order",
    description: "Set by dragging on the Agents page.",
    keywords: ["agents", "order", "reset", "drag"],
    scope: "user",
    keys: ["agents_mine"],
    read: (ctx) => ctx.data.agents_mine_count ?? 0,
    write: (_, ctx) => ctx.post({ agents_mine: null }),
    control: { type: "custom", render: resetOrderRow.render },
    shell: resetOrderRow.shell,
    act: resetOrderRow.act,
  },
  {
    id: "agents.layout",
    category: "agents",
    label: "Agents tab layout",
    description:
      "Focus shows one agent, Tabs shows one with a tab for each, Tile shows up to four in a grid. The Agents tab's switch, ⌃⇧1, ⌃⇧2, ⌃⇧3 and ⌘K set it too.",
    keywords: ["agents", "layout", "focus", "tabs", "tile", "grid", "panes"],
    scope: "user",
    control: seg([
      { value: "focus", label: "Focus" },
      { value: "tabs", label: "Tabs" },
      { value: "tile", label: "Tile" },
    ]),
    keys: ["agents_layout"],
    read: (ctx) => ctx.data.agents_layout ?? "focus",
    write: (v, ctx) => ctx.post({ agents_layout: v }),
  },
  {
    id: "agents.coach",
    category: "agents",
    label: "Coach",
    description:
      "On (the default), the Coach tab reads how this __DEN_TITLE__'s own agents spend tokens and time, and writes a report. It reads only on this machine, sends nothing anywhere and changes nothing. Off, the Coach tab says it's off. A step on the release path (a merge, a dev tag, a bed verdict, a promote, an agent waiting on you) that hasn't moved for a while (30 minutes unless changed) sends one bell alert with the line to paste, a backup owner and a yes/no question.",
    keywords: ["coach", "tokens", "usage", "report", "coach.stuck_minutes"],
    scope: "user",
    keys: ["coach.enabled"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.coach?.enabled !== false,
    write: (v, ctx) => ctx.post({ coach: { enabled: !!v } }),
  },
  {
    id: "agents.coach_run_at",
    category: "agents",
    label: "Coach: daily run time",
    description:
      "The local time, as HH:MM, when the Coach runs by itself once a day, with no one on the Coach page. If this __DEN_TITLE__ was off then, it runs when it next starts. Run now stays on the Coach page. 06:00 unless changed.",
    keywords: ["coach", "daily", "run", "time", "morning", "coach.run_at"],
    scope: "user",
    keys: ["coach.run_at"],
    control: { type: "text", maxLength: 5 },
    read: (ctx) => ctx.data.coach?.run_at ?? "06:00",
    write: (v, ctx) =>
      ctx.post({ coach: { run_at: String(v ?? "").trim() || null } }),
  },
  {
    id: "agents.coach_counts",
    category: "agents",
    label: "Coach tab: show counts as",
    description:
      "Total shows the window's counts; Per day divides them by its days. Percents and averages stay the same. The Coach tab's switch sets it too.",
    keywords: ["coach", "counts", "total", "per day", "usage", "tokens"],
    scope: "user",
    control: seg([
      { value: "total", label: "Total" },
      { value: "per_day", label: "Per day" },
    ]),
    keys: ["coach_counts"],
    read: (ctx) => ctx.data.coach_counts ?? "total",
    write: (v, ctx) => ctx.post({ coach_counts: v }),
  },
  ...bellRows(),
  {
    id: "agents.helpers_shown",
    category: "agents",
    label: "Show up to this many helpers under an agent",
    description:
      "More open in Show all. The badge always counts every running helper.",
    keywords: ["agents", "helpers", "subagents", "badge", "shown", "list"],
    scope: "user",
    control: seg([
      { value: "1", label: "1" },
      { value: "3", label: "3" },
      { value: "5", label: "5" },
      { value: "10", label: "10" },
    ]),
    keys: ["agents_helpers_shown"],
    read: (ctx) => String(ctx.data.agents_helpers_shown ?? 3),
    write: (v, ctx) => ctx.post({ agents_helpers_shown: Number(v) }),
  },
  {
    id: "agents.runtimes",
    category: "agents",
    label: "Runtimes",
    description:
      "Each runtime's status and version, the path in use and where it came from. Set path… runs its version command first and refuses a path that isn't that runtime.",
    keywords: [
      "runtime",
      "claude",
      "codex",
      "gemini",
      "grok",
      "path",
      "bin",
      "cli",
      "agent",
    ],
    scope: "user",
    shell: (ctx, row) => runtimesShell(ctx, row, { ws: "" }),
    act: (action, ctx, el) => runtimesAct(action, ctx, el, { ws: "" }),
    control: {
      type: "custom",
      render: (h, c) => renderRuntimes(h, c, { ws: "" }),
    },
    read: () => null,
  },

  {
    id: "agents.rotation",
    category: "agents",
    label: "Rotation",
    description:
      "When an agent's conversation has compacted this many times (or its pull request merged), Den starts it again from its handoff: a fresh conversation, the same name, persona, project and folder. Auto asks the agent for its handoff when it is idle, then relaunches it by itself; Ask shows buttons on the agent; Off does nothing. Overrides win over this install's value: agent, persona in a project, persona, project, service. A standing agent is also rotated when its context passes the size limit, or at the daily rotation hour. __DEN_CLI__ agents rotate",
    keywords: [
      "rotation",
      "rotate",
      "relaunch",
      "handoff",
      "compaction",
      "compactions",
      "context",
      "session",
      "restart",
      "agent",
    ],
    scope: "user",
    control: { type: "custom", render: renderRotation },
    read: () => null,
  },

  {
    id: "agents.hub",
    category: "hub",
    label: "Hub",
    description:
      "Connect this install to your company's Hub: sign in there and approve it. Every agent then gets Hub's tools: search Hub, publish docs and mocks there. Its company comes from this install's token, its Hub project from Project setup › Hub project.",
    keywords: [
      "hub",
      "den hub",
      "connect",
      "disconnect",
      "mcp",
      "team",
      "company",
      "token",
      "docs",
      "mocks",
    ],
    scope: "user",
    control: { type: "custom", render: renderHub },
    keys: ["hub_allow_tools", "hub_url"],
    read: () => null,
    write: (v, ctx) => ctx.post({ hub_allow_tools: v }),
  },

  {
    id: "agents.hub_delivery_loop",
    category: "defaults",
    label: "Hub delivery loop",
    description:
      "On, every agent Den starts in a project connected to Hub gets the delivery loop in its instructions: requirement docs in Hub, issues linked in full, review and feedback in Hub's threads, status from git. Off for every project here unless a project turns it on. Reaches an agent at its next start.",
    keywords: ["hub", "delivery", "loop", "instructions", "agents", "review"],
    scope: "user",
    keys: ["hub_delivery_loop"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.hub_delivery_loop !== false,
    write: (v, ctx) =>
      ctx.post({ hub_delivery_loop: v === true ? null : false }),
  },
  {
    id: "agents.hub_skills",
    category: "hub",
    label: "Skills from Hub",
    description:
      "On, Den keeps a copy of the skills your Hub has approved for you and gives them to Claude Code agents at their next start. A version that carries code is held back. Off, Den fetches none and gives none.",
    keywords: ["hub", "skills", "company", "agents"],
    scope: "user",
    keys: ["hub_skills"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.hub_skills === true,
    write: (v, ctx) => ctx.post({ hub_skills: v === true }),
  },
  {
    id: "agents.hub_new_text_versions",
    category: "hub",
    label: "New text versions",
    description:
      "What Den does with a newer approved version of a shared persona's text. Use them when they're approved: an agent takes it at its next start. Ask me first: Den holds the agent on the version it has until you allow the new one. A version that asks for more permission always waits for you. __DEN_CLI__ config hub.new_text_versions=auto",
    keywords: ["hub", "persona", "text", "versions", "update", "approve"],
    scope: "user",
    keys: ["hub_new_text_versions"],
    control: seg([
      { value: "auto", label: "Use them when they're approved" },
      { value: "ask", label: "Ask me first" },
    ]),
    read: (ctx) => ctx.data.hub_new_text_versions ?? "auto",
    write: (v, ctx) =>
      ctx.post({ hub_new_text_versions: v === "ask" ? "ask" : null }),
  },
  {
    id: "agents.hub_delivery_max_queue_days",
    category: "hub",
    label: "Hub items kept for",
    description:
      "How many days Den keeps a Hub comment or message waiting for an agent that can't take it yet (stopped, busy, or asking you something): 1 to 365. After that Den drops it and tells you it wasn't delivered. The clock restarts when Den restarts. __DEN_CLI__ config hub.delivery_max_queue_days=7",
    keywords: ["hub", "delivery", "queue", "days", "expire", "held", "agents"],
    scope: "user",
    keys: ["hub_delivery_max_queue_days"],
    control: { type: "number", min: 1, max: 365, step: 1, unit: "days" },
    read: (ctx) => ctx.data.hub_delivery_max_queue_days ?? 7,
    write: (v, ctx) => ctx.post({ hub_delivery_max_queue_days: v }),
  },
  {
    id: "agents.hub_groups",
    category: "hub",
    label: "Groups from Hub",
    description:
      "Whether the Agents page shows your Hub's groups (Group, beside Project in the list's switch). Auto: when your Den Hub supports groups. Off: Den never asks Hub for them. __DEN_CLI__ config hub.groups=auto",
    keywords: ["hub", "groups", "group", "lead", "agents", "by group"],
    scope: "user",
    keys: ["hub_groups.mode"],
    control: seg([
      { value: "auto", label: "Auto" },
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ]),
    read: (ctx) => ctx.data.hub_groups?.mode ?? "auto",
    write: (v, ctx) =>
      ctx.post({ hub_groups: { mode: v === "auto" ? null : v } }),
  },
  {
    id: "agents.hub_groups_cache",
    category: "hub",
    label: "Groups kept for",
    description:
      "How long Den keeps a copy of Hub's groups in memory before it asks Hub again: 5 to 3600 seconds. Try again on the Agents page asks Hub now. __DEN_CLI__ config hub.groups_cache_seconds=30",
    keywords: ["hub", "groups", "cache", "seconds", "memory", "refresh"],
    scope: "user",
    keys: ["hub_groups.cache_seconds"],
    control: { type: "number", min: 5, max: 3600, step: 1, unit: "s" },
    read: (ctx) => ctx.data.hub_groups?.cache_seconds ?? 30,
    write: (v, ctx) => ctx.post({ hub_groups: { cache_seconds: v } }),
  },

  {
    id: "agents.hub_link_all",
    category: "projects",
    label: "Unclear matches",
    description:
      "Linking ties a project to its Hub project, so its agents file docs, mocks and comments there. Den lists a project here only when it can't tell which Hub project fits. Pick one and press Link. Until then, nothing is filed for that project.",
    keywords: ["hub", "link", "projects", "unclear", "pick", "match"],
    scope: "user",
    control: { type: "custom", render: renderHubLinkAll },
    read: () => null,
  },

  {
    id: "agents.hub_github",
    category: "agents",
    label: "Den Hub's GitHub access",
    description:
      "How many of your company's GitHub repos Den Hub can read, asked live from Hub, with GitHub's link to give it access or change its repos.",
    keywords: ["hub", "github", "access", "app", "install", "repos"],
    scope: "user",
    control: { type: "custom", render: renderHubGithub },
    read: () => null,
  },

  {
    id: "agents.personas",
    category: "agents",
    label: "Personas",
    description:
      "Agent setups you can start from. Built-in ones ship with Den, distribution ones with your distribution, and yours live on this machine. View or Edit, Duplicate, + New persona; only your own can be edited or deleted.",
    keywords: [
      "persona",
      "role",
      "agent",
      "model",
      "version",
      "permission",
      "allowed commands",
      "instructions",
    ],
    scope: "user",
    control: { type: "custom", render: personasPane },
    read: () => null,
  },

  {
    id: "agents.keep_running",
    category: "agents",
    label: "Keep agents running after logout",
    description:
      "On (the default for a new install): __DEN_TITLE__ runs as a LaunchDaemon, so agents keep running after you log out. There they sign in with a long-lived token from your secrets store, not the login keychain: your agents' CLI makes it when you sign in to it, and you paste it into Sign-in token below. Off: agents stop when you log out. __DEN_CLI__ config agents.keep_running_after_logout=true, then __DEN_CLI__ service install",
    keywords: [
      "logout",
      "log out",
      "daemon",
      "launchd",
      "always",
      "background",
    ],
    scope: "user",
    control: { type: "custom", render: renderKeepRunning },
    shell: keepRunningShell,
    act: keepRunningAct,
    read: () => null,
  },

  {
    id: "cli.local_dev",
    category: "cli",
    label: "Local environment",
    description:
      "Off hides Projects and the project APIs for you. __DEN_CLI__ config local_dev=false",
    keywords: ["local", "local dev", "environment", "disable"],
    scope: "user",
    keys: ["local_dev"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.local_dev !== false,
    write: (v, ctx) => ctx.post({ local_dev: v ? null : false }),
  },
  {
    id: "cli.cli_tabs",
    category: "cli",
    label: "Terminal tabs",
    description:
      "Whether up and restart open terminal tabs by default. __DEN_CLI__ config cli_tabs=true",
    keywords: ["tabs", "terminal", "up", "restart", "cli"],
    scope: "user",
    keys: ["cli_tabs"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.cli_tabs === true,
    write: (v, ctx) => ctx.post({ cli_tabs: v ? true : null }),
  },
  {
    id: "cli.log_window_lines",
    category: "cli",
    label: "Log pane lines",
    description:
      "How many lines a Logs pane keeps loaded; full-history search is unaffected. __DEN_CLI__ config log_window_lines=50000",
    keywords: ["logs", "lines", "window", "history", "buffer"],
    scope: "user",
    keys: ["log_window_lines"],
    control: { type: "number", min: 1000, max: 1000000, step: 1000 },
    read: (ctx) => Number(ctx.data.log_window_lines ?? 20000),
    write: (v, ctx) => ctx.post({ log_window_lines: v }),
  },
  {
    id: "cli.web_port",
    category: "cli",
    label: "Your web port",
    description:
      "web.port in config/local/user.yml overrides the distribution's. It applies when the web server next starts.",
    keywords: ["port", "web", "server", "url"],
    scope: "user",
    control: { type: "readonly" },
    read: (ctx) =>
      ctx.data.user_web_port != null
        ? String(ctx.data.user_web_port)
        : L("set.ui.portUnset", "Not set: the distribution's applies"),
  },
  ...SIGNIN_ROWS,
  {
    id: "cli.op_token",
    category: "secrets",
    label: "1Password token",
    description:
      "A 1Password token (it starts with ops_) that agents get when they start, so they can read secrets. Saved on this machine in a file only you can read. It is never shown.",
    keywords: ["secrets", "1password", "op", "service account", "token"],
    scope: "user",
    control: { type: "custom", render: drawOpToken },
    read: () => null,
  },
  {
    id: "cli.github_token",
    category: "secrets",
    label: "GitHub token for agents",
    description:
      "A GitHub token that agents get when they start, so their GitHub commands run as whoever the token belongs to (a machine login, not you). Saved on this machine in a file only you can read. It is never shown.",
    keywords: ["secrets", "github", "gh", "git", "token", "machine login"],
    scope: "user",
    control: { type: "custom", render: drawGithubToken },
    read: () => null,
  },

  ...ACCESS_ROWS,
  ...EMBED_ROWS,

  distRow(
    "brand",
    "Product name",
    "brand.name: the name on pages, the CLI banner and help.",
    ["brand", "name", "product", "title"],
    (d) => d.brand || L("set.ui.notSet", "not set"),
  ),
  distRow(
    "github_org",
    "GitHub org",
    "github_org: the org whose repos Den clones and lists.",
    ["github", "repos", "clone"],
    (d) => d.github_org || L("set.ui.notSet", "not set"),
  ),
  {
    id: "distribution.hub_github",
    category: "hub",
    label: "Den Hub's GitHub access",
    description:
      "How many of your company's GitHub repos Den Hub can read, asked live from Hub. Den Hub reads a repo only through your company's GitHub App install; the button opens GitHub to install it or change its repos. When you come back, Den sends its projects to Hub again and the repos link by themselves.",
    keywords: [
      "distribution",
      "github",
      "hub",
      "access",
      "app",
      "install",
      "repos",
    ],
    scope: "distribution",
    control: { type: "custom", render: renderHubGithub },
    read: () => null,
  },
  distRow(
    "orgs",
    "Org labels",
    "orgs: display names for the GitHub orgs repos belong to.",
    ["orgs", "labels", "names"],
    (d) => {
      const e = Object.entries(d.orgs || {});
      return e.length
        ? e.map(([id, l]) => `${id}: ${l}`).join(", ")
        : L("set.ui.none", "none");
    },
  ),
  distRow(
    "web_port",
    "Web port",
    "web.port: the port the web UI listens on, unless yours overrides it.",
    ["port", "web", "server", "url"],
    (d) =>
      d.web_port != null
        ? String(d.web_port)
        : L("set.ui.portDefault", "not set ({port})", { port: 7777 }),
  ),
  distRow(
    "environments",
    "Environments",
    "environments: the envs the Env menu offers.",
    ["environments", "env", "local", "dev", "prod"],
    (d) =>
      d.environments
        ? d.environments.join(", ")
        : L("set.ui.envsAll", "not set: all"),
  ),
  distRow(
    "domain",
    "Edge domain",
    "edge.domain: services are served at https://<service>.<domain>.",
    ["edge", "domain", "https", "routes"],
    (d) => d.domain || L("set.ui.notSet", "not set"),
  ),
];
