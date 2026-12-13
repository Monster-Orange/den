export function githubTokenTag(r, t, esc) {
  const why = r?.kind === "agent" ? r.githubToken : undefined;
  if (!why) return "";
  const word =
    why.code === "bad_source"
      ? t("ag.githubToken.badSource")
      : t("ag.githubToken.unreadable");
  const tip = t("ag.githubToken.tip", { reason: why.reason ?? why.code });
  return `<span class="tagx warn" data-github-token="${esc(why.code)}" title="${esc(tip)}">${esc(word)}</span>`;
}
