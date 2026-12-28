import type { LaunchInput } from "./runtime.js";

const DEN_RULES_WIN =
  "Den's rules win over a skill's: watch checks with github_watch, never merge or force-push, and hand a green PR to whoever merges.";

const WITHHELD = {
  code: "this version carries code that your company's Owner or Admin hasn't approved on Hub",
  own_plugin: "your own plugin of the same name is used instead",
  unreadable: "Den's kept copy of it can't be read",
};

export const pluginsOf = (input: LaunchInput) => [
  ...(input.skillPacks ?? []),
  ...(input.hubSkills?.plugins ?? []),
];

export const hubSkillWarnings = (input: LaunchInput): string[] =>
  (input.hubSkills?.withheld ?? []).map(
    (w) =>
      (w.why === "uncovered"
        ? `Skill ${w.id}. Held: ${w.file} isn't covered by Hub's approval.`
        : `Skill ${w.id} is held back: ${WITHHELD[w.why]}.`) +
      (w.url ? ` ${w.url}` : ""),
  );

export function skillPacksPrompt(packs: LaunchInput["skillPacks"]): string {
  if (!packs?.length) return "";
  const lines = packs.map(
    (p) =>
      `The ${p.name} skills are loaded as the plugin ${p.name}. Before you use one, read ${p.dir}/docs/harness/claude-code.md once.`,
  );
  lines.push(DEN_RULES_WIN);
  return `\n\n${lines.join("\n")}`;
}

export function skillsPrompt(input: LaunchInput): string {
  const packs = skillPacksPrompt(input.skillPacks);
  return !packs && input.hubSkills?.plugins.length
    ? `\n\n${DEN_RULES_WIN}`
    : packs;
}
