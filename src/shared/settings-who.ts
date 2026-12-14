import {
  FIXTURE_PAGE_SETTINGS,
  PERSON_ONLY_SETTINGS,
} from "./settings-cli-rows.js";

export const SETTINGS_ANYONE: Readonly<Record<string, string>> = {
  graph: "the graph page's layout",
  appearance: "light or dark, and the accent",
  language: "the language pages are shown in",
  time_zone: "the time zone pages show date-times in",
  agents_layout: "how the Agents page lays out its cards",
  agents_list_view: "how the Agents list is ordered: need, project or yours",
  agents_pins: "the agents you pinned",
  agents_mine: "your own order of agents",
  agents_helpers_shown: "whether helper agents show on the Agents page",
  coach_counts: "whether the Coach tab shows counts as totals or per day",
  coach: "whether the Coach runs; only a person changes its judge",
  bell_kinds: "which kinds of notice the bell shows",
  bell_fold_days: "how many days before the bell folds old notices",
  bell_dialog_minutes: "how long a dialog waits before the bell says so",
};

function coachJudgeFields(c: unknown): string[] {
  if (c === null || typeof c !== "object" || Array.isArray(c)) return [];
  return Object.keys(c)
    .filter((k) => k !== "enabled")
    .map((k) => `coach.${k}`);
}

export function personOnlyFields(body: object, fixture: boolean): string[] {
  const b = body as Record<string, unknown>;
  return [
    ...PERSON_ONLY_SETTINGS.filter(
      (k) =>
        b[k] !== undefined && !(fixture && FIXTURE_PAGE_SETTINGS.includes(k)),
    ),
    ...coachJudgeFields(b.coach),
  ];
}
