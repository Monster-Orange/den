
function escHtml(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

export function personaOptions(personas) {
  return (personas ?? [])
    .map(
      (p) =>
        `<option value="${escHtml(p.id)}">${escHtml((p.origin === "hub" && p.displayName) || p.id)}</option>`,
    )
    .join("");
}

export function personaHelp(personas, id) {
  const p = (personas ?? []).find((x) => x.id === id);
  return p?.description ?? p?.role ?? "";
}

export function runtimeName(runtimes, id) {
  const r = (runtimes ?? []).find((x) => x.id === id);
  return r?.label || r?.id || id || "";
}

export function defaultRuntimeOf(personas, runtimes, personaId) {
  const p = (personas ?? []).find((x) => x.id === personaId);
  if (p?.runtime) return p.runtime;
  return (runtimes ?? []).find((r) => r.default)?.id ?? "";
}

const notFound = (r) =>
  !r.available &&
  r.denTools !== undefined &&
  r.source !== "setting" &&
  r.source !== "workspace";

export function cantStart(personas, r, personaId, t) {
  if (!r.available) return r.why || t("ag.unavailable");
  if (r.id === "generic") {
    const p = (personas ?? []).find((x) => x.id === personaId);
    if (!p?.argv?.length) return t("ag.rt.needsArgv");
  }
  return "";
}

export function runtimeOptions(personas, runtimes, personaId, t) {
  const name = runtimeName(
    runtimes,
    defaultRuntimeOf(personas, runtimes, personaId),
  );
  const first = name ? t("ag.runtime.default", { name }) : t("ag.runtime.auto");
  return (
    `<option value="">${escHtml(first)}</option>` +
    (runtimes ?? [])
      .map((r) => {
        const label = runtimeName(runtimes, r.id);
        const no = cantStart(personas, r, personaId, t);
        const parts = [
          label,
          r.version,
          r.quarantined ? t("set.ui.rt.quarantined") : "",
          r.denTools === false ? t("ag.rt.denTools") : "",
        ];
        return no
          ? `<option value="${escHtml(r.id)}" disabled>${escHtml(
              `${label} — ${notFound(r) ? t("ag.rt.notInstalled") : no}`,
            )}</option>`
          : `<option value="${escHtml(r.id)}">${escHtml(
              parts.filter(Boolean).join(" · "),
            )}</option>`;
      })
      .join("")
  );
}

const SHOWN_DIRS = 4;

export function readiness(data, personaId, runtimeId, t) {
  const personas = data?.personas ?? [];
  const runtimes = data?.runtimes ?? [];
  const id = runtimeId || defaultRuntimeOf(personas, runtimes, personaId);
  const r = runtimes.find((x) => x.id === id);
  if (!r)
    return {
      ok: false,
      tone: "warn",
      html: escHtml(t("ag.rt.unknown", { id: id || "?" })),
    };
  const name = runtimeName(runtimes, r.id);
  const mono = (x) => `<span class="mono">${escHtml(x)}</span>`;
  if (r.available && r.quarantined && r.path)
    return {
      ok: false,
      tone: "warn",
      html: quarantinedHtml(
        {
          runtime: r.id,
          name,
          path: r.path,
          dir: dirOf(r.path),
          scope: r.source === "workspace" ? "workspace" : "global",
          setting: r.setting || `agents.runtimes.${r.id}.bin`,
          others: r.others ?? [],
        },
        t,
      ),
    };
  if (r.available) {
    const no = cantStart(personas, r, personaId, t);
    if (no)
      return {
        ok: false,
        tone: "warn",
        html: escHtml(t("ag.rt.refused", { name, why: no })),
      };
    if (!r.path) return { ok: true, tone: "none", html: "" };
    return {
      ok: true,
      tone: "",
      html:
        escHtml(
          r.version
            ? t("ag.rt.ready", { name, version: r.version })
            : t("ag.rt.readyNoVer", { name }),
        ) +
        " " +
        mono(r.path) +
        (r.denTools === false
          ? ` <span class="tagx" data-den-tools="coming">${escHtml(t("ag.rt.denTools"))}</span> ${escHtml(t("ag.rt.ownCli"))}`
          : ""),
    };
  }
  const file = data?.userConfig || "config/local/user.yml";
  const fix = t("ag.rt.fix", {
    key: "\u0000k",
    file: "\u0000f",
    cmd: "\u0000c",
  });
  const fixHtml = escHtml(fix)
    .replace("\u0000k", mono(r.setting || `agents.runtimes.${r.id}.bin`))
    .replace("\u0000f", mono(file))
    .replace("\u0000c", mono("__DEN_CLI__ agents doctor"));
  let what;
  if (r.source === "setting" || !r.searched)
    what = escHtml(t("ag.rt.refused", { name, why: r.why || "" }));
  else {
    const dirs = r.searched;
    const shown = dirs.slice(0, SHOWN_DIRS).map(mono).join(", ");
    const more =
      dirs.length > SHOWN_DIRS
        ? " " + escHtml(t("ag.rt.more", { n: dirs.length - SHOWN_DIRS }))
        : "";
    what =
      escHtml(t("ag.rt.notFound", { name })) +
      " " +
      escHtml(t("ag.rt.searched")) +
      " " +
      (shown || escHtml(t("ag.rt.nowhere"))) +
      more +
      ".";
  }
  return { ok: false, tone: "warn", html: `${what} ${fixHtml}` };
}

const dirOf = (p) => {
  const i = String(p).lastIndexOf("/");
  return i > 0 ? p.slice(0, i) : "/";
};

export function quarantinedHtml(q, t) {
  const mono = (x) => `<span class="mono">${escHtml(x)}</span>`;
  const others = (q.others ?? []).filter((o) => !o.quarantined);
  const btn = (attrs, label, aria) =>
    `<button type="button" class="den-btn sm" ${attrs}${aria ? ` aria-label="${escHtml(aria)}"` : ""}>${escHtml(label)}</button>`;
  return (
    `<span data-quarantined="${escHtml(q.runtime)}">` +
    escHtml(t("ag.rt.quarantined", { name: q.name })) +
    " " +
    `<span class="mono ag-q-path" style="user-select:all;-webkit-user-select:all">${escHtml(q.path)}</span> ` +
    btn(`data-q-copy="${escHtml(q.path)}"`, t("ag.rt.copyPath")) +
    (q.dir
      ? " " + btn(`data-q-term="${escHtml(q.dir)}"`, t("ag.rt.openTerminal"))
      : "") +
    (others.length
      ? ` <span class="ag-q-others" role="list">` +
        escHtml(t("ag.rt.useOther")) +
        others
          .map(
            (o) =>
              ` <span role="listitem">${mono(o.path)} (${escHtml(o.version || t("set.ui.rt.versionUnknown"))}) ` +
              btn(
                `data-q-pin="${escHtml(q.runtime)}" data-q-scope="${escHtml(q.scope)}" data-bin="${escHtml(o.path)}"`,
                t("set.ui.rt.useThis"),
                t("set.ui.rt.useThisFor", { path: o.path, name: q.name }),
              ) +
              `</span>`,
          )
          .join("") +
        `</span>`
      : "") +
    " " +
    escHtml(t("ag.rt.clearSelf")) +
    " " +
    btn("data-q-again", t("ag.rt.checkAgain")) +
    `<span class="ag-q-err" role="alert" hidden></span>` +
    `</span>`
  );
}

export function wireQuarantine(
  host,
  { api, reload, ws, t, open = (u) => globalThis.window?.location?.assign(u) },
) {
  if (!host || host.dataset.qWired) return;
  host.dataset.qWired = "1";
  host.addEventListener("click", async (e) => {
    const b = e.target?.closest?.(
      "button[data-q-pin],button[data-q-copy],button[data-q-term],button[data-q-again]",
    );
    if (!b || !host.contains(b)) return;
    e.preventDefault();
    const err = b.closest("[data-quarantined]")?.querySelector(".ag-q-err");
    if (err) err.hidden = true;
    b.disabled = true;
    try {
      if (b.dataset.qPin) {
        const w = typeof ws === "function" ? ws() : ws;
        const scope =
          b.dataset.qScope === "workspace" && w ? "workspace" : "global";
        const url = `/api/agents/runtimes/${encodeURIComponent(b.dataset.qPin)}/path`;
        const body = {
          scope,
          ...(scope === "workspace" ? { workspace: w } : {}),
          bin: b.dataset.bin,
        };
        const done = await globalThis.window?.denShell?.busyAction?.(
          "save",
          (headers) => api("POST", url, body, { headers }),
          { button: b },
        );
        if (done) await reload();
      } else if (b.dataset.qTerm) {
        const w = typeof ws === "function" ? ws() : ws;
        if (!w) throw new Error(t("ag.term.noWs"));
        const url = `/api/workspaces/${encodeURIComponent(w)}/sessions`;
        const run = (headers) =>
          api("POST", url, { cwd: b.dataset.qTerm }, { headers });
        const busy = globalThis.window?.denShell?.busyAction;
        const r = busy
          ? await busy("open-terminal", run, { button: b })
          : await run({});
        const id = r?.session?.id;
        if (id)
          open(
            `/terminals?project=${encodeURIComponent(w)}&open=${encodeURIComponent(id)}`,
          );
      } else if (b.dataset.qCopy) {
        b.textContent = (await copyPath(b))
          ? t("ag.rt.copied")
          : t("ag.rt.copyByHand");
      } else await reload();
    } catch (x) {
      if (err) {
        err.textContent = x?.message || t("ag.rt.notDone");
        err.hidden = false;
      }
    } finally {
      b.disabled = false;
    }
  });
}

async function copyPath(b) {
  try {
    await globalThis.navigator.clipboard.writeText(b.dataset.qCopy);
    return true;
  } catch {
    const el = b.parentElement?.querySelector(".ag-q-path");
    const sel = globalThis.getSelection?.();
    if (el && sel && globalThis.document?.createRange) {
      const r = globalThis.document.createRange();
      r.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    return false;
  }
}

export function runtimeSettingsUrl(q, ws) {
  const p = new URLSearchParams({ runtime: q.runtime });
  if (q.scope === "workspace" && ws) p.set("project", ws);
  return `/settings?${p.toString()}#agents.runtimes`;
}

export function quarantineNext(err, t, ws) {
  const q = err?.data?.quarantined;
  if (!q?.runtime) return null;
  return { label: t("ag.rt.openRuntimes"), href: runtimeSettingsUrl(q, ws) };
}

export function fillStartForm(form, data, t) {
  const personas = data?.personas ?? [];
  const runtimes = data?.runtimes ?? [];
  const ps = form.querySelector('select[name="persona"]');
  const rs = form.querySelector('select[name="runtime"]');
  const help = form.querySelector("[data-persona-help]");
  const ready = form.querySelector("[data-runtime-ready]");
  const go = form.querySelector('button[type="submit"]');
  ps.innerHTML = personaOptions(personas);
  const empty = form.querySelector("[data-no-personas]");
  if (empty) empty.hidden = personas.length > 0;
  const none = form.querySelector("[data-hub-personas]");
  if (none) {
    none.textContent = t(
      data?.personasNote === "personas_connect_hub"
        ? "pe.connectHub"
        : "pe.noHub",
    );
    none.hidden = personas.some((p) => p.origin === "hub");
  }
  const check = () => {
    const r = readiness(data, ps.value, rs.value, t);
    if (ready) {
      ready.innerHTML = r.html;
      ready.hidden = !r.html;
      ready.dataset.tone = r.tone;
    }
    if (go) {
      go.disabled = !r.ok || !personas.length;
      go.dataset.blocked = r.ok ? "" : "runtime";
    }
  };
  const sync = () => {
    const keep = rs.value;
    rs.innerHTML = runtimeOptions(personas, runtimes, ps.value, t);
    if ([...rs.options].some((o) => o.value === keep && !o.disabled))
      rs.value = keep;
    if (help) {
      const role = personaHelp(personas, ps.value);
      help.textContent = role;
      help.hidden = !role;
    }
    check();
  };
  ps.onchange = sync;
  rs.onchange = check;
  sync();
}

export function blockedByRuntime(form) {
  return (
    form.querySelector('button[type="submit"]')?.dataset.blocked === "runtime"
  );
}
