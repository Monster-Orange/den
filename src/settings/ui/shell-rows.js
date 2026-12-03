const SWATCHES = ["accent", "ok", "warn", "bad", "bg", "surface", "text"];

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

function opts(o, ctx) {
  const v = typeof o === "function" ? o(ctx) : o;
  return Array.isArray(v) ? v : [];
}

function read(r, ctx) {
  try {
    return r.read(ctx);
  } catch {
    return undefined;
  }
}

function option(o) {
  const tags = (o.tags || []).filter(Boolean);
  return {
    value: String(o.value),
    label: o.label,
    ...(tags.length ? { hint: tags.join(" · ") } : {}),
    ...(o.disabled ? { disabled: true } : {}),
  };
}

function swatchesHtml(label) {
  const cs = getComputedStyle(document.documentElement);
  return (
    `<div class="swatches" role="img" aria-label="${esc(label)}">` +
    SWATCHES.map((n) => {
      const c = cs.getPropertyValue(`--${n}`).trim();
      return `<div class="sw" style="background:${esc(c)}" title="--${esc(n)} ${esc(c)}"><span>${esc(n)}</span></div>`;
    }).join("") +
    "</div>"
  );
}

function notice(r, ctx) {
  const n = r.control?.notice?.(ctx);
  return n ? `<p class="set-warn" role="status">${esc(n)}</p>` : "";
}

export const ACTION_SEP = "|";

function act(row, verb, item) {
  return [row, verb, item].join(ACTION_SEP);
}

function listOf(r, items, empty) {
  return {
    kind: "list",
    id: r.id,
    label: r.label,
    help: r.description,
    rows: items,
    ...(empty ? { empty } : {}),
  };
}

function navlist(r, v, ctx) {
  const sh = ctx.shell;
  const L = (k, x) => sh.t(k, x);
  const hidden = (v && v.hidden) || [];
  const items = sh.orderedNav();
  const groups = sh.groups();
  const gl = (id) => {
    const g = groups.find((x) => x.id === id);
    return g ? sh.t(g.label) : id;
  };
  return listOf(
    r,
    items.map((n, i) => {
      const off = hidden.includes(n.id);
      const name = sh.t(n.label);
      const same = (j) => items[j] && items[j].group === n.group;
      return {
        title: name,
        reason: esc(gl(n.group)),
        as: "div",
        attrs: off ? { "data-off": "1" } : {},
        actions: [
          {
            label: "↑",
            action: act(r.id, "up", n.id),
            disabled: !same(i - 1),
            attrs: {
              "aria-label": L("set.ui.moveUp", { name }),
              
            },
          },
          {
            label: "↓",
            action: act(r.id, "down", n.id),
            disabled: !same(i + 1),
            attrs: {
              "aria-label": L("set.ui.moveDown", { name }),
              
            },
          },
          {
            switch: true,
            checked: !off,
            label: L("acd.shown"),
            action: act(r.id, "shown", n.id),
          },
        ],
      };
    }),
  );
}

function pins(r, v, ctx) {
  const L = (k, x) => ctx.shell.t(k, x);
  const list = v || [];
  return {
    ...listOf(
      r,
      list.map((p) => ({
        id: p,
        title: p,
        as: "div",
        actions: [
          {
            label: L("act.unpin"),
            action: act(r.id, "remove", p),
            attrs: { "aria-label": L("set.ui.unpinX", { name: p }) },
          },
        ],
      })),
      L("set.ui.noPins"),
    ),
    move: true,
  };
}

export function hookOf(r, k) {
  if (typeof r?.[k] === "function") return r[k];
  const f = r?.control?.render?.[k];
  return typeof f === "function" ? f : null;
}

export function shellRowOf(r, ctx) {
  const own = hookOf(r, "shell");
  if (own) return own(ctx, r);
  const c = r.control || {};
  const t = c.type || "readonly";
  const v = read(r, ctx);
  const base = { id: r.id, label: r.label, help: r.description };
  const ro = !r.write;
  if (t === "readonly" || (ro && t !== "custom"))
    return {
      kind: "text",
      id: r.id,
      label: r.label,
      help: r.description,
      value: v == null || typeof v === "object" ? "" : String(v),
      readOnly: true,
    };
  if (t === "toggle")
    return {
      kind: "toggle",
      ...base,
      instant: true,
      checked: !!v,
      ...(c.notice?.(ctx)
        ? { help: `${r.description ?? ""} ${c.notice(ctx)}`.trim() }
        : {}),
    };
  if (t === "text")
    return {
      kind: "text",
      ...base,
      value: v == null ? "" : String(v),
      ...(Number.isInteger(c.maxLength) ? { maxLength: c.maxLength } : {}),
    };
  if (t === "number")
    return {
      kind: "text",
      ...base,
      type: "number",
      value: v == null ? "" : String(v),
      ...(c.min != null ? { min: c.min } : {}),
      ...(c.max != null ? { max: c.max } : {}),
      ...(c.step != null ? { step: c.step } : {}),
      ...(c.unit ? { unit: c.unit } : {}),
    };
  if (t === "seg" || t === "radio" || t === "select" || t === "theme") {
    const options = opts(c.options, ctx);
    const sel = options.find((o) => o.selected);
    return {
      kind: "picker",
      ...base,
      options: options.map(option),
      value: String(sel ? sel.value : (v ?? "")),
      style: t === "theme" || t === "seg" ? "seg" : t,
      ...(t === "theme"
        ? {
            preview:
              notice(r, ctx) + swatchesHtml(ctx.shell.t("set.ui.swatches")),
          }
        : notice(r, ctx)
          ? { preview: notice(r, ctx) }
          : {}),
    };
  }
  if (t === "langmap") {
    const map = v || {};
    const eds = opts(c.options, ctx).map(option);
    const inherit = { value: "", label: ctx.shell.t("set.ui.inherit") };
    return {
      kind: "pickers",
      ...base,
      items: opts(c.languages, ctx).map((l) => ({
        id: `${r.id}${ACTION_SEP}${l.key}`,
        label: l.name,
        value: map[l.key] ?? "",
        options: [inherit, ...eds],
      })),
    };
  }
  if (t === "navlist") return navlist(r, v, ctx);
  if (t === "pins") return pins(r, v, ctx);
  return null;
}

export function shellRowsOf(rows, ctx) {
  const out = [];
  const body = [];
  for (const r of rows) {
    const s = shellRowOf(r, ctx);
    if (s == null) body.push(r);
    else out.push(...(Array.isArray(s) ? s : [s]));
  }
  return { rows: out, body };
}

function failed(ctx) {
  return new Error(ctx.shell.t("set.ui.saveFailed"));
}

async function write(r, v, ctx) {
  let ok = false;
  try {
    ok = (await r.write(v, ctx)) !== false;
  } catch {
    ok = false;
  }
  if (!ok) throw failed(ctx);
}

export function shellSaver(rowsFor, ctx) {
  const find = (id) => rowsFor().find((r) => r.id === id);
  async function onChange(id, value) {
    const parts = String(id).split(ACTION_SEP);
    if (parts.length === 3) {
      if (!(await onAction(id, value))) throw failed(ctx);
      return;
    }
    const [rowId, key] = parts;
    const r = find(rowId);
    if (!r?.write) return;
    const t = r.control?.type;
    if (t === "langmap") {
      const map = { ...(read(r, ctx) || {}) };
      if (value) map[key] = value;
      else delete map[key];
      return write(r, map, ctx);
    }
    if (t === "number") {
      const n = Number(value);
      const c = r.control;
      if (
        value == null ||
        !Number.isFinite(n) ||
        (c.min != null && n < c.min) ||
        (c.max != null && n > c.max)
      )
        throw failed(ctx);
      return write(r, n, ctx);
    }
    return write(r, value, ctx);
  }
  async function onAction(action, value, detail) {
    if (action === "move-up" || action === "move-down")
      action = act(
        detail?.row ?? "",
        action === "move-up" ? "up" : "down",
        detail?.item ?? "",
      );
    const [rowId, verb, item] = String(action ?? "").split(ACTION_SEP);
    const r = find(rowId);
    if (!r?.write || !verb) return false;
    const t = r.control?.type;
    const v = read(r, ctx);
    if (t === "navlist") {
      const cur = v || { hidden: [], order: [] };
      if (verb === "hide" || verb === "shown") {
        const was = (cur.hidden || []).includes(item);
        const hide = verb === "shown" ? value === false : !was;
        if (hide === was) return true;
        const hidden = hide
          ? [...(cur.hidden || []), item]
          : cur.hidden.filter((x) => x !== item);
        await write(r, { hidden }, ctx);
        return true;
      }
      const ids = ctx.shell.orderedNav().map((n) => n.id);
      const i = ids.indexOf(item);
      const j = i + (verb === "up" ? -1 : 1);
      if (i < 0 || j < 0 || j >= ids.length) return false;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await write(r, { order: ids }, ctx);
      return true;
    }
    if (t === "pins") {
      const list = (v || []).slice();
      if (verb === "remove") {
        await write(
          r,
          list.filter((p) => p !== item),
          ctx,
        );
        return true;
      }
      const i = list.indexOf(item);
      const j = i + (verb === "up" ? -1 : 1);
      if (i < 0 || j < 0 || j >= list.length) return false;
      [list[i], list[j]] = [list[j], list[i]];
      await write(r, list, ctx);
      return true;
    }
    return false;
  }
  return { onChange, onAction };
}
