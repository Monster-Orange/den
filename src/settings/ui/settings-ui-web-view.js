export const WEB_VIEW_ROWS = [
  {
    id: "access.local_reads_need_proof",
    category: "access",
    label: "Reading from this machine needs sign-in",
    description:
      "Off, anything on this machine can read Den's pages without signing in, containers included. On, reading needs your sign-in or an agent's own token, so open Den at its https address.",
    keywords: ["container", "docker", "local", "read", "web.local_reads"],
    scope: "user",
    keys: ["web_local_reads.need_proof"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.web_local_reads?.need_proof === true,
    write: (v, ctx) => ctx.post({ web_local_reads: { need_proof: !!v } }),
  },
  {
    id: "access.agent_view",
    category: "access",
    label: "Agents may view pages, read-only",
    description:
      "On, an agent running here may open these pages read-only, as itself, to look or take a screenshot. It changes nothing, and each page it opens is logged with its name. Off, the agent is told views are off.",
    keywords: ["agent", "view", "read-only", "page_view", "web.agent_view"],
    scope: "user",
    keys: ["web_agent_view.on"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.web_agent_view?.on !== false,
    write: (v, ctx) => ctx.post({ web_agent_view: { on: !!v } }),
  },
  {
    id: "access.agent_view_minutes",
    category: "access",
    label: "An agent's view lasts, in minutes",
    description:
      "How long an agent's read-only view of these pages lasts, then it ends. __DEN_CLI__ config web.agent_view_minutes=10",
    keywords: ["agent", "view", "read-only", "minutes", "web.agent_view"],
    scope: "user",
    keys: ["web_agent_view.minutes"],
    control: { type: "number", min: 1, max: 60, step: 1, unit: "min" },
    read: (ctx) => ctx.data.web_agent_view?.minutes ?? 10,
    write: (v, ctx) => ctx.post({ web_agent_view: { minutes: v } }),
  },
];
