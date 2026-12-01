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
    items: (choices[kind] ?? []).map((x) => ({
      value: `${kind}:${x.id}`,
      label: x.name,
      ...(x.hint ? { hint: x.hint } : {}),
    })),
  }));
}

export async function watchShell(ctx, row, list) {
  const t = (k, v) => ctx.shell.t(k, v);
  const help = String(row.description ?? "").split(" Comma-separated")[0];
  return {
    kind: "multipicker",
    id: `${row.id}|set`,
    label: row.label,
    help,
    value: Array.isArray(list) ? list : [],
    groups: watchGroups(ctx, await watchChoices(ctx)),
    addLabel: t("crit.w.add"),
    empty: t("crit.w.none"),
  };
}
