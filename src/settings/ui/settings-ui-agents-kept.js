const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

function keptRow(key, button, status) {
  const count = (ctx) => ctx.data?.[`${key}_count`] ?? 0;
  const said = (ctx) =>
    status ? ctx.shell.t(status, { n: count(ctx) }) : undefined;
  const forget = async (ctx, el) => {
    await ctx.shell.busyAction(
      "save",
      (headers) =>
        ctx.shell.api("POST", "/api/settings", { [key]: null }, { headers }),
      { button: el },
    );
    if (ctx.data) ctx.data[`${key}_count`] = 0;
  };
  const draw = (host, ctx) => {
    const text = said(ctx);
    host.innerHTML =
      (text ? `<span class="set-state">${esc(text)}</span> ` : "") +
      `<button type="button" class="den-btn sm" data-agents-reset="${key}"${count(ctx) ? "" : " disabled"}>${esc(ctx.shell.t(button))}</button>`;
    host.querySelector("button").addEventListener("click", (e) => {
      forget(ctx, e.currentTarget)
        .then(() => draw(host, ctx))
        .catch((err) => ctx.shell.errorToast?.(err));
    });
  };
  return {
    render: draw,
    shell: (ctx, row) => ({
      kind: "action",
      id: row.id,
      label: row.label,
      help: row.description,
      status: said(ctx),
      buttons: [
        {
          label: ctx.shell.t(button),
          action: "forget",
          disabled: !count(ctx),
          attrs: { "data-agents-reset": key },
        },
      ],
    }),
    act: async (action, ctx, el) => {
      await forget(ctx, el);
      return true;
    },
  };
}

export const unpinAllRow = keptRow(
  "agents_pins",
  "set.agents.pins.clear",
  "set.agents.pins.n",
);
export const resetOrderRow = keptRow(
  "agents_mine",
  "set.agents.my_order.clear",
);
