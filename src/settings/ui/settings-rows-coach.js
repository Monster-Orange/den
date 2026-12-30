import { seg } from "./settings-common.js";

export const COACH_ROWS = [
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
    id: "agents.coach_triage",
    category: "agents",
    label: "Triage new reports daily",
    description:
      "Each day at the run time, the Den agent adds a comment and a 'triaged' label on GitHub to new reports filed from __DEN_TITLE__, in each report's own repository, public ones included when agents may write to public repos. It never closes or edits a report.",
    keywords: ["coach", "triage", "reports", "github", "coach.triage"],
    scope: "user",
    keys: ["coach.triage"],
    control: { type: "toggle" },
    read: (ctx) => ctx.data.coach?.triage === true,
    write: (v, ctx) => ctx.post({ coach: { triage: !!v } }),
  },
  {
    id: "agents.coach_idle_minutes",
    category: "agents",
    label: "Coach: count an agent as idle after",
    description:
      "A pause shorter than this, in minutes, is the agent working or thinking. New weeks use the new number; a week already counted keeps the number it was counted with. 10 unless changed.",
    keywords: ["coach", "idle", "pause", "measures", "coach.idle_minutes"],
    scope: "user",
    keys: ["coach.idle_minutes"],
    control: { type: "number", min: 1, max: 240, step: 1, unit: "min" },
    read: (ctx) => ctx.data.coach?.idle_minutes ?? 10,
    write: (v, ctx) => ctx.post({ coach: { idle_minutes: v } }),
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
];
