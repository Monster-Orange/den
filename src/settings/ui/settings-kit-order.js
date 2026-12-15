import { orderProjects, projectLabel } from "/workspace-picker.js";

const SEP = "|";

export async function orderShell(ctx, row) {
  const t = (k, v) => ctx.shell.t(k, v);
  const saved = ctx.data?.shell?.projectOrder;
  const custom = Array.isArray(saved) && saved.length > 0;
  const ws = await Promise.resolve(ctx.shell.api("GET", "/api/workspaces"))
    .then((b) => b ?? null)
    .catch(() => null);
  const slugs = ctx.workspaces?.length
    ? ctx.workspaces
    : Object.keys(ws?.workspaces ?? {});
  const list = orderProjects(
    slugs,
    ws,
    custom ? saved : [],
    ctx.shell.lang?.(),
  );
  return {
    kind: "order",
    id: row.id,
    label: row.label,
    help: row.description,
    items: list.map((s) => ({
      value: s,
      label:
        s === ws?.focus
          ? `${projectLabel(ws, s)} ${ctx.shell.tr?.("ws.defaultTag", "(default)") ?? "(default)"}`
          : projectLabel(ws, s),
    })),
    ...(custom ? { reset: { label: t("ws.order.reset") } } : {}),
  };
}

export async function orderAct(action, ctx, el, value) {
  const verb = String(action).split(SEP)[1];
  if (verb && verb !== "reset") return false;
  const order = verb
    ? null
    : Array.isArray(value) && value.length
      ? value
      : null;
  let ok = false;
  try {
    ok = !!(await ctx.post({ shell: { projectOrder: order } }));
  } catch {
    ok = false;
  }
  if (!ok) throw new Error(ctx.shell.t("set.ui.saveFailed"));
  if (!order && ctx.data?.shell) ctx.data.shell.projectOrder = [];
  return true;
}
