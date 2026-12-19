export const COACH_ROWS = [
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
];
