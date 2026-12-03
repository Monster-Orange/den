const SEP = "|";

export async function editorShell(ctx, row) {
  const t = (k, v) => ctx.shell.t(k, v);
  if (!ctx.workspace)
    return {
      kind: "action",
      id: row.id,
      label: row.label,
      help: row.description,
      status: t("set.ui.noProject"),
      buttons: [],
    };
  const eds = ctx.data?.editors || [];
  const def =
    eds.find(
      (e) => e.key === (ctx.data?.editor ?? eds.find((x) => x.available)?.key),
    )?.name || t("set.ui.none");
  return {
    kind: "picker",
    id: `${row.id}${SEP}editor`,
    label: row.label,
    help: row.description,
    style: "radio",
    value: String(ctx.wsSettings?.editor ?? ""),
    options: [
      { value: "", label: t("set.ui.default"), hint: def },
      ...eds
        .filter((e) => e.available)
        .map((e) => ({
          value: e.key,
          label: e.name,
          ...(e.terminal ? { hint: t("set.ui.terminalTag") } : {}),
        })),
    ],
  };
}

export async function editorAct(action, ctx, el, value) {
  const [, verb] = String(action).split(SEP);
  if (verb !== "editor") return false;
  let ok = false;
  try {
    ok = (await ctx.saveWorkspace({ editor: value || null })) !== false;
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(ctx.shell.t("set.ui.saveFailed"));
  return true;
}
