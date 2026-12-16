const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

export const waitsOnPerson = (a) =>
  a?.state === "job" ||
  a?.state === "unknown" ||
  a?.state === "timedOut" ||
  a?.state === "failed";

export function restartLine(a, t) {
  const id = String(a?.id ?? "");
  switch (a?.state) {
    case "job":
      return t("rs.job", {
        id,
        cmd: String(a.job?.command ?? ""),
        min: Number(a.job?.minutes) || 0,
      });
    case "unknown":
      return t("rs.unknown", { id });
    case "turn":
      return t(a.idle ? "rs.idle" : "rs.turn", { id });
    case "done":
    case "restarted":
      return t("rs.done", { id });
    case "timedOut":
      return t("rs.timedOut", { id, min: Number(a.minutes) || 0 });
    case "failed":
      return t("rs.failed", { id });
    default:
      return t("rs.now", { id });
  }
}

export function heldLine(r, a, idle) {
  if (!r.restartQueued) return a ? { ...a, idle } : null;
  const base = a ?? { id: r.agent, workspace: r.workspace, state: "turn" };
  const state =
    r.state === "stopping" ? "now" : base.state === "now" ? "turn" : base.state;
  return { ...base, state, idle: idle || base.state === "now" };
}

export function restartRowHtml(a, t) {
  const id = String(a?.id ?? "");
  const btn = waitsOnPerson(a)
    ? `<button type="button" class="den-btn sm" data-rs-now="${esc(id)}" data-rs-ws="${esc(String(a.workspace ?? ""))}">${esc(t(a.state === "job" ? "rs.nowJob" : "rs.nowBtn"))}</button>`
    : "";
  return `<div class="hub-rs-row" data-rs-agent="${esc(id)}" data-rs-state="${esc(String(a?.state ?? ""))}"${a?.state === "turn" ? ` data-rs-wait="${a.idle ? "idle" : "working"}"` : ""}><span class="set-note" data-rs-line>${esc(restartLine(a, t))}</span>${btn}</div>`;
}

export function restartAllHtml(list, t) {
  const n = (Array.isArray(list) ? list : []).filter(waitsOnPerson).length;
  return n >= 2
    ? `<button type="button" class="den-btn sm primary" data-rs-all>${esc(t("rs.all", { n }))}</button>`
    : "";
}

export const jobCount = (rows) =>
  [...rows].filter((a) => a?.state === "job").length;

export function barText(run, jobs, t) {
  const vars = { done: run.done, total: run.total, n: jobs };
  return t(jobs > 0 ? "rs.barJob" : "rs.barBusy", vars);
}

export function syncRestarts(map, rows, keyOf) {
  let changed = false;
  const seen = new Set();
  for (const b of rows) {
    const k = keyOf(b.workspace, b.id);
    seen.add(k);
    if (map.get(k)?.state !== b.state) {
      map.set(k, b);
      changed = true;
    }
  }
  for (const k of [...map.keys()])
    if (!seen.has(k)) {
      map.delete(k);
      changed = true;
    }
  return changed;
}

export function restartAllAnswer(out, t) {
  const seen = new Set();
  const rows = [];
  for (const a of [
    ...(Array.isArray(out?.agents) ? out.agents : []),
    ...(Array.isArray(out?.already) ? out.already : []),
  ]) {
    const k = `${a.workspace}/${a.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push(a);
  }
  const pending = Array.isArray(out?.pending) ? out.pending : [];
  const wait = out?.wait?.why === "load" ? out.wait : null;
  const run = out?.run ?? null;
  if (wait) return { key: "rs.load", vars: { n: Number(wait.n) || 0 }, rows };
  if (!rows.length && !pending.length && !run) return { key: "rs.none", rows };
  const jobs = jobCount(rows);
  return {
    key: jobs > 0 ? "rs.barJob" : "rs.barBusy",
    vars: {
      ...(run
        ? { done: run.done, total: run.total }
        : {
            done: 0,
            total: rows.filter((r) => !waitsOnPerson(r)).length,
          }),
      n: jobs,
    },
    rows,
  };
}

export function restartAllText(out, t) {
  const a = restartAllAnswer(out, t);
  const waiting = a.rows.filter(waitsOnPerson).map((r) => restartLine(r, t));
  if (!waiting.length) return t(a.key, a.vars);
  const going = a.key === "rs.load" || (a.vars?.total ?? 0) > 0;
  return [...(going ? [t(a.key, a.vars)] : []), ...waiting].join(" ");
}

export function restartResultHtml(agents, t) {
  const list = Array.isArray(agents) ? agents : [];
  if (!list.length)
    return `<p class="set-note" role="status" data-rs-result="0">${esc(t("rs.none"))}</p>`;
  return (
    `<div role="status" data-rs-result="${list.length}">` +
    list.map((a) => restartRowHtml(a, t)).join("") +
    restartAllHtml(list, t) +
    `</div>`
  );
}

export async function restartNow(btn, o) {
  const id = btn.dataset.rsNow;
  const ws = btn.dataset.rsWs;
  const run = (headers) =>
    o.api(
      "POST",
      `/api/workspaces/${encodeURIComponent(ws)}/agents/${encodeURIComponent(id)}/restart`,
      { when: "now" },
      { headers },
    );
  try {
    return Boolean(
      o.busyAction
        ? await o.busyAction("restart-agent", run, {
            button: btn,
            vars: { name: id },
          })
        : await run({}),
    );
  } catch {
    return false;
  }
}

export function wireRestartNow(root, o) {
  const removeTo = (b, line) => {
    const active = globalThis.document?.activeElement;
    const had = !!active && !!b.contains?.(active);
    b.remove();
    if (!had || !line) return;
    if (!line.hasAttribute("tabindex")) line.setAttribute("tabindex", "-1");
    line.focus();
  };
  const status = () =>
    root.closest?.("[data-rs-result]") ??
    root.querySelector("[data-rs-result]");
  const one = async (b) => {
    const row = b.closest("[data-rs-agent]");
    const ok = await restartNow(b, o);
    const a = { id: b.dataset.rsNow, state: ok ? "done" : "failed" };
    const line = row?.querySelector("[data-rs-line]");
    if (line) line.textContent = restartLine(a, o.t);
    if (row) row.dataset.rsState = a.state;
    if (ok) removeTo(b, line);
    o.onDone?.(b.dataset.rsNow, b.dataset.rsWs, ok);
    return ok;
  };
  root.querySelectorAll("[data-rs-now]").forEach((b) =>
    b.addEventListener("click", async () => {
      await one(b);
      const all = root.querySelector("[data-rs-all]");
      if (all && root.querySelectorAll("[data-rs-now]").length < 2)
        removeTo(all, status());
    }),
  );
  const all = root.querySelector("[data-rs-all]");
  all?.addEventListener("click", async () => {
    if (all.getAttribute("aria-busy") === "true") return;
    const release = o.holdDots?.(all) ?? (() => {});
    try {
      for (const b of [...root.querySelectorAll("[data-rs-now]")]) await one(b);
    } finally {
      release();
    }
    removeTo(all, status());
  });
}

const same = (a, b) =>
  String(a?.id) === String(b?.id) &&
  String(a?.workspace) === String(b?.workspace);

export function mergeLive(shown, live) {
  const now = Array.isArray(live) ? live : [];
  return (Array.isArray(shown) ? shown : [])
    .map((a) => now.find((b) => same(a, b)))
    .filter(Boolean);
}

export function followRestarts(o) {
  let stopped = false;
  let timer = null;
  const every = o.everyMs ?? 2000;
  const tick = async () => {
    if (stopped) return;
    let rows = null;
    let run = null;
    let wait = null;
    try {
      const r = await o.api("GET", "/api/agents/restart-status");
      rows = Array.isArray(r?.agents) ? r.agents : [];
      run = r?.run ?? null;
      wait = r?.wait ?? null;
    } catch {
      rows = null;
    }
    if (stopped) return;
    if (rows) {
      o.onRows(rows, run, wait);
      if (!rows.length && !run && !wait) {
        stopped = true;
        o.onEnd?.();
        return;
      }
    }
    timer = setTimeout(tick, every);
  };
  timer = setTimeout(tick, every);
  return {
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
