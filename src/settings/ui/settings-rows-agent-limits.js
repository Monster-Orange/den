export const AGENT_LIMIT_ROWS = [
  {
    id: "agents.accept_den_asks",
    category: "agents",
    label: "Other Dens may ask my agents to act",
    description:
      "On, an agent in another Den on this machine may ask a project's lead here to act. The lead acts under this Den's own approval policy, and an ask approves nothing. Off, such asks are refused. __DEN_CLI__ config agents.accept_den_asks=false",
    keywords: ["den", "ask", "agents", "lead", "project", "other", "machine"],
    scope: "user",
    keys: ["accept_den_asks"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.accept_den_asks !== false,
    write: (v, ctx) => ctx.post({ accept_den_asks: !!v }),
  },
  {
    id: "agents.max_concurrent",
    category: "agents",
    label: "Agents at once",
    description:
      "How many agents may run at once on this machine. Plain terminals never count. A start past this is refused, and says so. This wins over the distribution's value. __DEN_CLI__ config agents.max_concurrent=4",
    keywords: [
      "agents",
      "limit",
      "max_concurrent",
      "concurrent",
      "at once",
      "cap",
    ],
    scope: "user",
    keys: ["agents_limits.max_concurrent"],
    control: { type: "number", min: 1, max: 1000, step: 1 },
    read: (ctx) => ctx.data.agents_limits?.max_concurrent ?? 4,
    write: (v, ctx) => ctx.post({ agents_limits: { max_concurrent: v } }),
  },
  {
    id: "agents.max_per_project",
    category: "defaults",
    label: "Agents per project",
    description:
      "How many agents one project may run at once. 0 means no limit beyond Agents at once. A project may set a lower value of its own. A start past this is refused, and says which cap holds it. __DEN_CLI__ config agents.max_per_project=10",
    keywords: ["agents", "limit", "max_per_project", "project", "cap"],
    scope: "user",
    keys: ["agents_limits.max_per_project"],
    control: { type: "number", min: 0, max: 1000, step: 1 },
    read: (ctx) => ctx.data.agents_limits?.max_per_project ?? 0,
    write: (v, ctx) => ctx.post({ agents_limits: { max_per_project: v } }),
  },
  {
    id: "agents.max_subagents",
    category: "agents",
    label: "Subagents at once",
    description:
      "How many subagents the agents on this machine may run at once, all together. A start past this is refused, and the agent is told this setting's name. Unset, twice Agents at once. __DEN_CLI__ config agents.max_subagents=8",
    keywords: [
      "agents",
      "subagents",
      "swarm",
      "limit",
      "max_subagents",
      "at once",
    ],
    scope: "user",
    keys: ["agents_limits.max_subagents"],
    control: { type: "number", min: 1, max: 2000, step: 1 },
    read: (ctx) =>
      ctx.data.agents_limits?.max_subagents ??
      2 * (ctx.data.agents_limits?.max_concurrent ?? 4),
    write: (v, ctx) => ctx.post({ agents_limits: { max_subagents: v } }),
  },
  {
    id: "agents.subagents_respect_load_hold",
    category: "agents",
    label: "No new subagents under load",
    description:
      "On, while the machine's load is over the agents' load ceiling, a new subagent is refused, and the agent is told this setting's name. Off, subagents start whatever the load. __DEN_CLI__ config agents.subagents_respect_load_hold=true",
    keywords: [
      "agents",
      "subagents",
      "load",
      "hold",
      "swarm",
      "subagents_respect_load_hold",
    ],
    scope: "user",
    keys: ["agents_limits.subagents_respect_load_hold"],
    control: { type: "toggle" },
    read: (ctx) =>
      ctx.data.agents_limits?.subagents_respect_load_hold !== false,
    write: (v, ctx) =>
      ctx.post({ agents_limits: { subagents_respect_load_hold: !!v } }),
  },
  {
    id: "agents.restart_after_update",
    category: "agents",
    label: "Restart agents after an update",
    description:
      "On, after Den updates itself, each agent still on the old Den's tools restarts once it is idle. It keeps its conversation, and no turn is cut. The bell says which agents restarted. Off, restart them yourself on the Agents page.",
    keywords: [
      "agents",
      "restart",
      "update",
      "tools",
      "idle",
      "restart_after_update",
    ],
    scope: "user",
    keys: ["agents_limits.restart_after_update"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.agents_limits?.restart_after_update !== false,
    write: (v, ctx) =>
      ctx.post({ agents_limits: { restart_after_update: !!v } }),
  },
  {
    id: "agents.handoff_queue_minutes",
    category: "agents",
    label: "Queued handoff wait",
    description:
      "How long a handoff or relaunch asked while an agent is mid-turn waits for the turn to end. Past this, it is dropped and the bell says so. __DEN_CLI__ config agents.handoff_queue_minutes=30",
    keywords: ["agents", "handoff", "relaunch", "queue", "mid-turn", "wait"],
    scope: "user",
    keys: ["agents_limits.handoff_queue_minutes"],
    control: { type: "number", min: 1, max: 1440, step: 1, unit: "min" },
    read: (ctx) => ctx.data.agents_limits?.handoff_queue_minutes ?? 30,
    write: (v, ctx) =>
      ctx.post({ agents_limits: { handoff_queue_minutes: v } }),
  },
];
