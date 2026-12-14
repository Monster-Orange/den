const problemOf = (r) => (r?.kind === "agent" ? r.githubToken : undefined);

export function githubTokenNote(r, t, esc) {
  const why = problemOf(r);
  if (!why) return "";
  const cause = t(
    why.code === "bad_source"
      ? "ag.githubToken.badSource"
      : "ag.githubToken.unreadable",
  );
  const fix = why.own
    ? esc(t("ag.githubToken.own"))
    : `<a href="/settings?q=github">${esc(t("ag.githubToken.fix"))}</a>${esc(t("ag.githubToken.then"))}`;
  const tip = t("ag.githubToken.tip", { reason: why.reason ?? why.code });
  return `<span class="agghn" role="status" data-github-token="${esc(why.code)}" title="${esc(tip)}"><b>${esc(cause)}</b> ${fix}</span>`;
}

export function githubTokenChip(r, t, esc) {
  const why = problemOf(r);
  if (!why) return "";
  return `<span class="cp need" data-github-row="${esc(why.code)}">${esc(t("ag.githubToken.row"))}</span>`;
}
