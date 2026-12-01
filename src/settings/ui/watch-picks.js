const GROUPS = [
  ["project", "crit.w.projects"],
  ["repo", "crit.w.repos"],
  ["service", "crit.w.services"],
  ["persona", "crit.w.personas"],
  ["agent", "crit.w.agents"],
];

export async function watchChoices(ctx) {
  const r = await ctx.shell
    .api("GET", "/api/agents/rotation?choices=1")
    .catch(() => null);
  const c = r?.choices ?? {};
  const services = (c.services ?? []).filter((s) => s?.id?.includes("/"));
  const repos = [...new Set(services.map((s) => s.id.split("/")[0]))];
  return {
    project: (c.workspaces ?? []).map((w) => ({ id: w.id, name: w.name })),
    repo: repos.map((id) => ({ id, name: id })),
    service: services.map((s) => ({
      id: s.id,
      name: s.name,
      hint: s.workspace,
    })),
    persona: (c.personas ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      hint: p.category,
    })),
    agent: (c.agents ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      hint: a.workspace,
    })),
  };
}

export function watchGroups(ctx, choices) {
  const t = (k, v) => ctx.shell.t(k, v);
  return GROUPS.map(([kind, key]) => ({
    id: kind,
    label: t(key),
    tag: t(`crit.w.tag.${kind}`),
    items: (choices[kind] ?? []).map((x) => ({
      value: `${kind}:${x.id}`,
      label: x.name,
      ...(x.hint ? { hint: x.hint } : {}),
    })),
  }));
}

const split = (token) => {
  const i = String(token).indexOf(":");
  return i > 0 ? [token.slice(0, i), token.slice(i + 1)] : ["", token];
};

export async function watchShell(ctx, row, list, base = null) {
  const t = (k, v) => ctx.shell.t(k, v);
  const own = Array.isArray(list) ? list : [];
  const choices = await watchChoices(ctx);
  for (const token of [...own, ...(Array.isArray(base) ? base : [])]) {
    const [kind, id] = split(token);
    if (!choices[kind] || choices[kind].some((x) => x.id === id)) continue;
    choices[kind].push({ id, name: id });
  }
  const nameOf = (token) => {
    const [kind, id] = split(token);
    return (choices[kind] ?? []).find((x) => x.id === id)?.name ?? id;
  };
  const help = [String(row.description ?? "").split(" Comma-separated")[0]];
  if (Array.isArray(base) && base.length)
    help.push(t("crit.w.alsoAll", { names: base.map(nameOf).join(", ") }));
  return {
    kind: "multipicker",
    id: `${row.id}|set`,
    label: row.label,
    help: help.join(" "),
    value: own,
    groups: watchGroups(ctx, choices),
    addLabel: t("crit.w.add"),
    empty: t("crit.w.none"),
  };
}
